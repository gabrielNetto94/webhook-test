import { expect, test } from '@playwright/test';
import { createBin, sendRawHttpRequest, sendWebhookOk } from './helpers';

test.describe('Webhook capture & payload inspection', () => {
  test('bootstraps a UUID v4 bin on /, persists in localStorage, and renders EmptyState', async ({
    page,
  }) => {
    await page.goto('/');

    await page.waitForURL(
      /\/view\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    const firstUrl = page.url();

    await expect(
      page.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Copiar URL' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Enviar requisição de teste' })
    ).toBeVisible();
    await expect(page.getByText('JavaScript fetch')).toHaveCount(0);

    // Revisiting / restores the saved bin from localStorage
    await page.goto('/');
    await page.waitForURL(firstUrl);
  });

  test('sends a test request and inspects formatted JSON above the fold', async ({
    page,
    request,
  }) => {
    const bin = await createBin(request);
    await page.goto(`/view/${bin.id}`);

    await page
      .getByRole('button', { name: 'Enviar requisição de teste' })
      .click();

    await expect(page.locator('aside')).toContainText('/webhook-test');
    await expect(page.locator('aside')).toContainText(/#\d+/);
    await expect(page.getByRole('tab', { name: 'Body' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.locator('main')).toContainText('"event"');
    await expect(page.locator('main')).toContainText('webhook.test');
  });

  test('captures all 8 HTTP methods including RFC 10008 QUERY, subpaths, and repeated query params', async ({
    page,
    request,
    baseURL,
  }) => {
    const bin = await createBin(request);
    await page.goto(`/view/${bin.id}`);
    await expect(
      page.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();

    const methods = [
      'GET',
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
      'OPTIONS',
      'HEAD',
    ] as const;

    for (const method of methods) {
      await sendWebhookOk({
        baseURL,
        method,
        path: `/hook/${bin.id}/events/${method.toLowerCase()}`,
        headers:
          method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
            ? {}
            : { 'content-type': 'application/json' },
        body:
          method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
            ? undefined
            : JSON.stringify({ method }),
      });
    }

    // Native HTTP QUERY with body, subpath, and repeated query params
    await sendWebhookOk({
      baseURL,
      method: 'QUERY',
      path: `/hook/${bin.id}/search/orders?tag=first&tag=second`,
      headers: {
        'content-type': 'application/json',
        'x-custom-trace': 'trace-query-123',
      },
      body: JSON.stringify({ status: 'paid', minAmount: 100 }),
    });

    await page.getByRole('button', { name: 'Atualizar agora' }).click();

    await expect(page.locator('aside')).toContainText('8 requisições');
    await expect(page.locator('aside')).toContainText('QUERY');
    await expect(page.locator('aside')).toContainText('/search/orders');

    // Select the QUERY request
    await page.locator('aside button', { hasText: '/search/orders' }).click();
    await expect(page.locator('main')).toContainText('"status"');
    await expect(page.locator('main')).toContainText('paid');

    // Verify repeated query params in Query tab
    await page.getByRole('tab', { name: /Query/ }).click();
    await expect(page.locator('main')).toContainText('tag');
    await expect(page.locator('main')).toContainText('first');
    await expect(page.locator('main')).toContainText('second');

    // Verify combined Tudo tab renders body, headers, and query together
    await page.getByRole('tab', { name: 'Tudo' }).click();
    await expect(page.locator('main')).toContainText('paid');
    await expect(page.locator('main')).toContainText('x-custom-trace');
    await expect(page.locator('main')).toContainText('trace-query-123');
    await expect(page.locator('main')).toContainText('Query Params');
  });

  test('sanitizes Vercel/Forwarded headers and handles form, multipart, and binary payloads safely', async ({
    page,
    request,
    baseURL,
  }) => {
    const bin = await createBin(request);
    await page.goto(`/view/${bin.id}`);

    // 1. Form-urlencoded + sensitive platform headers
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/form-check`,
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-vercel-oidc-token': 'secret-oidc-token',
        'x-vercel-internal-secret': 'secret-internal',
        forwarded: 'for=1.2.3.4;sig=secret-sig;exp=999999;proto=https',
        'x-custom-client': 'kept-value',
      },
      body: 'item=first-item&item=second-item&note=hello',
    });

    // 2. Multipart form-data (metadata only, no raw file bytes persisted)
    const boundary = '----E2EBoundary789';
    const multipartBody = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="title"',
      '',
      'invoice-pdf',
      `--${boundary}`,
      'Content-Disposition: form-data; name="attachment"; filename="secret.bin"',
      'Content-Type: application/octet-stream',
      '',
      'RAW_SECRET_FILE_CONTENT',
      `--${boundary}--`,
      '',
    ].join('\r\n');

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/upload-check`,
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      body: multipartBody,
    });

    // 3. Binary payload (metadata + hex preview)
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/binary-check`,
      headers: {
        'content-type': 'application/octet-stream',
      },
      body: Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x42]),
    });

    await page.getByRole('button', { name: 'Atualizar agora' }).click();
    await expect(page.locator('aside')).toContainText('3 requisições');

    // Check binary preview
    await page.locator('aside button', { hasText: '/binary-check' }).click();
    await expect(page.locator('main')).toContainText('de ad be ef');

    // Check multipart metadata AND verify raw persisted API payload omits file bytes
    await page.locator('aside button', { hasText: '/upload-check' }).click();
    await expect(page.locator('main')).toContainText('secret.bin');
    await expect(page.locator('main')).not.toContainText(
      'RAW_SECRET_FILE_CONTENT'
    );

    const apiRes = await request.get(`/api/bins/${bin.id}/requests?limit=200`);
    expect(apiRes.status()).toBe(200);
    const apiData = (await apiRes.json()) as {
      requests: Array<{
        subpath: string;
        bodyType: string;
        body: string | null;
      }>;
    };
    const multipartRecord = apiData.requests.find(
      (r) => r.subpath === '/upload-check'
    );
    expect(multipartRecord?.bodyType).toBe('multipart');
    expect(multipartRecord?.body).toContain('secret.bin');
    expect(multipartRecord?.body).not.toContain('RAW_SECRET_FILE_CONTENT');

    // Check form repeated keys + sanitized headers + header filter
    await page.locator('aside button', { hasText: '/form-check' }).click();
    await expect(page.locator('main')).toContainText('first-item');
    await expect(page.locator('main')).toContainText('second-item');
    await expect(page.locator('main')).toContainText('hello');

    await page.getByRole('tab', { name: /Headers/ }).click();
    await expect(page.locator('main')).toContainText('x-custom-client');
    await expect(page.locator('main')).toContainText('kept-value');
    await expect(page.locator('main')).toContainText('for=1.2.3.4;proto=https');
    await expect(page.locator('main')).not.toContainText('x-vercel-oidc-token');
    await expect(page.locator('main')).not.toContainText(
      'x-vercel-internal-secret'
    );
    await expect(page.locator('main')).not.toContainText('secret-oidc-token');
    await expect(page.locator('main')).not.toContainText('secret-internal');
    await expect(page.locator('main')).not.toContainText('secret-sig');
    await expect(page.locator('main')).not.toContainText('exp=');
    await expect(page.locator('main')).not.toContainText('999999');

    // Filter headers input + clear
    const headerFilter = page.getByLabel('Filtrar headers');
    await headerFilter.fill('x-custom-client');
    await expect(page.locator('main')).toContainText('kept-value');
    await expect(page.locator('main')).not.toContainText(
      'for=1.2.3.4;proto=https'
    );
    await page
      .getByRole('button', { name: 'Limpar filtro de headers' })
      .click();
    await expect(headerFilter).toHaveValue('');
    await expect(page.locator('main')).toContainText('for=1.2.3.4;proto=https');
  });

  test('enforces 404 on invalid/missing UUID, 405 on disallowed verb, and 413 on >1MB Content-Length & chunked payloads', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto('/view/not-a-valid-uuid');
    await expect(
      page.getByRole('heading', { name: 'Endpoint não encontrado' })
    ).toBeVisible();

    // Direct /hook 404 checks (invalid format + valid non-existent UUID v4) + CORS
    for (const badPath of [
      '/hook/not-a-valid-uuid',
      '/hook/99999999-9999-4999-8999-999999999999',
    ]) {
      const notFoundRes = await sendRawHttpRequest({
        baseURL,
        method: 'POST',
        path: badPath,
        body: 'ignored',
      });
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.headers['access-control-allow-origin']).toBe('*');
      expect(notFoundRes.headers['cache-control']).toBe('no-store');
    }

    const bin = await createBin(request);

    const disallowedRes = await sendRawHttpRequest({
      baseURL,
      method: 'PROPFIND',
      path: `/hook/${bin.id}`,
    });
    expect(disallowedRes.status).toBe(405);
    expect(disallowedRes.headers.allow).toContain('QUERY');
    expect(disallowedRes.headers['access-control-allow-origin']).toBe('*');
    expect(disallowedRes.headers['cache-control']).toBe('no-store');

    // Oversized Content-Length (> 1 MB)
    const oversizedRes = await sendRawHttpRequest({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/too-big`,
      headers: { 'content-type': 'text/plain' },
      body: 'x'.repeat(1_048_577),
    });
    expect(oversizedRes.status).toBe(413);
    expect(oversizedRes.headers['access-control-allow-origin']).toBe('*');
    expect(oversizedRes.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(oversizedRes.body)).toMatchObject({
      error: 'Payload Too Large',
      maxBytes: 1_048_576,
    });

    // Oversized Transfer-Encoding: chunked (> 1 MB without Content-Length)
    const chunkedRes = await sendRawHttpRequest({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/too-big-chunked`,
      headers: {
        'content-type': 'text/plain',
        'transfer-encoding': 'chunked',
      },
      chunks: [
        Buffer.alloc(524_288, 'a'),
        Buffer.alloc(524_288, 'b'),
        Buffer.from('c'),
      ],
    });
    expect(chunkedRes.status).toBe(413);
    expect(chunkedRes.headers['access-control-allow-origin']).toBe('*');
    expect(chunkedRes.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(chunkedRes.body)).toMatchObject({
      error: 'Payload Too Large',
      maxBytes: 1_048_576,
    });

    await page.goto(`/view/${bin.id}`);
    await expect(
      page.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();
  });
});
