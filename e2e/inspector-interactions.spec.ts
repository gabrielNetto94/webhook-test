import { expect, test } from '@playwright/test';
import { createBin, sendWebhookOk } from './helpers';

test.describe('Inspector UI interactions, shortcuts, theme & mobile', () => {
  test('supports search, method filtering, keyboard shortcuts (/, Esc, arrows, c, p, r), input guards, and POSIX cURL copy', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    const bin = await createBin(request);

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/stripe/invoice`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event: 'invoice.paid', amount: 14990 }),
    });

    await sendWebhookOk({
      baseURL,
      method: 'QUERY',
      path: `/hook/${bin.id}/github/search`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ repo: 'webhook-inspector' }),
    });

    await page.goto(`/view/${bin.id}`);
    await expect(page.locator('aside')).toContainText('2 requisições');

    // Method filter pills
    const filterGroup = page.getByRole('group', {
      name: 'Filtrar por método HTTP',
    });
    await filterGroup.getByRole('button', { name: 'POST' }).click();
    await expect(page.locator('aside')).toContainText('1 de 2');
    await filterGroup.getByRole('button', { name: 'Todos' }).click();
    await expect(page.locator('aside')).toContainText('2 requisições');

    // '/' focuses search; typing shortcut keys ('p', 'c', 'r') inside search must NOT trigger shortcuts
    const statusPill = page.locator('button[data-polling-toggle="true"]');
    await expect(statusPill).toContainText('Ao vivo');

    await page.keyboard.press('/');
    const searchInput = page.getByLabel('Buscar requisições');
    await expect(searchInput).toBeFocused();
    await page.keyboard.type('pcr');
    await expect(searchInput).toHaveValue('pcr');
    await expect(statusPill).toContainText('Ao vivo');
    await page.keyboard.press('Escape');
    await expect(searchInput).toHaveValue('');

    // Search filtering + Escape clear/blur
    await page.keyboard.press('/');
    await page.keyboard.type('invoice.paid');
    await expect(page.locator('aside')).toContainText('1 de 2');
    await page.keyboard.press('Escape');
    await expect(searchInput).toHaveValue('');
    await expect(page.locator('aside')).toContainText('2 requisições');

    // ArrowDown / ArrowUp navigation
    await expect(page.locator('main')).toContainText('webhook-inspector');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('main')).toContainText('invoice.paid');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('main')).toContainText('webhook-inspector');

    // 'c' copies POSIX cURL command
    await page.keyboard.press('c');
    await expect(
      page.getByRole('button', { name: 'cURL copiado' })
    ).toBeVisible();
    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText()
    );
    expect(clipboardText).toContain('curl -X QUERY');
    expect(clipboardText).toContain(`/hook/${bin.id}/github/search`);

    // 'p' pauses live polling; 'r' refreshes manually while paused
    await page.keyboard.press('p');
    await expect(statusPill).toContainText('Pausado');

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/manual-shortcut-r`,
      body: 'refreshed-via-r',
    });

    await page.keyboard.press('r');
    await expect(page.locator('aside')).toContainText('/manual-shortcut-r');
    await expect(statusPill).toContainText('Pausado');

    // 'p' resumes live polling
    await page.keyboard.press('p');
    await expect(statusPill).toContainText('Ao vivo');
  });

  test('deletes single request, clears history with confirmation, creates new bin, and switches via recent endpoints select', async ({
    page,
    request,
    baseURL,
  }) => {
    const bin = await createBin(request);

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/first`,
      body: 'one',
    });
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/second`,
      body: 'two',
    });

    await page.goto(`/view/${bin.id}`);
    await expect(page.locator('aside')).toContainText('2 requisições');

    // Delete currently selected (/second) -> falls back to /first
    await page.getByRole('button', { name: 'Excluir' }).click();
    await expect(page.locator('aside')).toContainText('1 requisição');
    await expect(page.locator('main')).toContainText('/first');

    // Clear history two-step confirmation
    await page.getByRole('button', { name: 'Limpar histórico' }).click();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.locator('aside')).toContainText('1 requisição');

    await page.getByRole('button', { name: 'Limpar histórico' }).click();
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();

    // Create new bin via header 'Novo' button
    await page
      .getByRole('button', { name: 'Criar novo endpoint UUID' })
      .click();
    await page.waitForURL(
      (url) =>
        url.pathname.startsWith('/view/') && !url.pathname.includes(bin.id)
    );

    const recentSelect = page.getByLabel('Endpoints recentes');
    await expect(recentSelect.locator('option')).toHaveCount(2);

    // Switch back to the prior bin via Endpoints recentes <select>
    await recentSelect.selectOption(bin.id);
    await page.waitForURL(new RegExp(`/view/${bin.id}$`));
  });

  test('toggles dark and light theme and persists across reload', async ({
    page,
    request,
  }) => {
    const bin = await createBin(request);
    await page.goto(`/view/${bin.id}`);

    const html = page.locator('html');
    await expect(html).toHaveClass(/dark/);

    await page.getByRole('button', { name: 'Ativar tema claro' }).click();
    await expect(html).not.toHaveClass(/dark/);

    await page.reload();
    await expect(html).not.toHaveClass(/dark/);
    await expect(
      page.getByRole('button', { name: 'Ativar tema escuro' })
    ).toBeVisible();
  });

  test('renders mobile pane switcher cleanly at 390x844 with zero horizontal overflow', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const bin = await createBin(request);

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/mobile-check`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mobile: true }),
    });

    await page.goto(`/view/${bin.id}`);
    await expect(page.getByRole('tab', { name: /Requisições/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Detalhes' })).toBeVisible();

    await page.getByRole('tab', { name: 'Detalhes' }).click();
    await expect(page.locator('main')).toContainText('mobile-check');

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasOverflow).toBe(false);
  });
});
