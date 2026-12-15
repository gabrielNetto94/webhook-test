import { expect, test } from '@playwright/test';
import { createBin, sendWebhookOk } from './helpers';

test.describe('Multi-tab Web Locks leader election & BroadcastChannel sync', () => {
  // Note: Run in headless Chromium (default). In `pnpm test:e2e:headed`, two tabs
  // sharing one browser window mark Tab 1 `document.hidden = true`, transferring
  // leadership to Tab 2 by design.
  test('elects one leader poller, syncs additions/deletions/clears, fails over, and isolates paused tabs', async ({
    context,
    request,
    baseURL,
  }) => {
    const bin = await createBin(request);

    const tab1 = await context.newPage();
    await tab1.goto(`/view/${bin.id}`);
    const pill1 = tab1.locator('button[data-polling-toggle="true"]');
    await expect(
      tab1.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();
    await expect(pill1).toContainText(/Ao vivo.*2s/);

    const tab2 = await context.newPage();
    await tab2.goto(`/view/${bin.id}`);
    const pill2 = tab2.locator('button[data-polling-toggle="true"]');

    // Wait for Tab 2 hydration + follower state before counting polls or sending webhooks
    await expect(
      tab2.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();
    await expect(pill2).toContainText('Ao vivo');
    await expect(pill2).not.toContainText('·');
    await expect(pill2).toHaveAttribute(
      'title',
      /Sincronizado por outra aba ativa/
    );

    let tab2PollCount = 0;
    tab2.on('request', (req) => {
      if (req.url().includes('/requests?after=')) {
        tab2PollCount += 1;
      }
    });

    // Send webhook -> Tab 1 polls it and broadcasts to Tab 2
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/sync-one`,
      body: 'one',
    });

    await expect(tab1.locator('aside')).toContainText('/sync-one');
    await expect(tab2.locator('aside')).toContainText('/sync-one');
    expect(tab2PollCount).toBe(0);

    // Delete single in Tab 1 -> synced to Tab 2
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/sync-two`,
      body: 'two',
    });
    await expect(tab2.locator('aside')).toContainText('2 requisições');

    await tab1.getByRole('button', { name: 'Excluir' }).click();
    await expect(tab1.locator('aside')).toContainText('1 requisição');
    await expect(tab2.locator('aside')).toContainText('1 requisição');

    // Clear all in Tab 1 -> synced to Tab 2
    await tab1.getByRole('button', { name: 'Limpar histórico' }).click();
    await tab1.getByRole('button', { name: 'Confirmar' }).click();
    await expect(
      tab2.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();

    // Pause Tab 2 -> stays frozen while Tab 1 captures a new webhook
    await pill2.click();
    await expect(pill2).toContainText('Pausado');

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/while-paused`,
      body: 'paused-test',
    });

    await expect(tab1.locator('aside')).toContainText('/while-paused');
    await expect(tab2.locator('aside')).not.toContainText('/while-paused');

    // Resume Tab 2 -> catches up immediately
    await pill2.click();
    await expect(pill2).toContainText('Ao vivo');
    await expect(tab2.locator('aside')).toContainText('/while-paused');

    // Close Tab 1 -> Tab 2 takes over leadership and polls subsequent webhooks
    await tab1.close();
    await expect(pill2).toContainText(/Ao vivo.*2s/);

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/leader-failover`,
      body: 'failover',
    });
    await expect(tab2.locator('aside')).toContainText('/leader-failover');
  });
});
