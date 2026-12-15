import { expect, test } from '@playwright/test';
import { createBin, pausePageClock, sendWebhookOk } from './helpers';

test.describe('Adaptive polling, idle auto-sleep, offline & error backoff', () => {
  test('hydrates bin + requests in a single initial API call', async ({
    page,
    request,
  }) => {
    const bin = await createBin(request);
    const apiUrls: string[] = [];

    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith(`/api/bins/${bin.id}`)) {
        apiUrls.push(`${url.pathname}${url.search}`);
      }
    });

    await page.goto(`/view/${bin.id}`);
    await expect(
      page.getByRole('heading', {
        name: 'Aguardando requisições neste endpoint',
      })
    ).toBeVisible();

    // Initial hydration must never issue a separate GET /api/bins/:id request.
    expect(apiUrls[0]).toBe(`/api/bins/${bin.id}/requests?limit=200`);
    expect(apiUrls.filter((u) => !u.includes('?after='))).toEqual([
      `/api/bins/${bin.id}/requests?limit=200`,
    ]);
  });

  test('steps back 2s -> 5s -> 10s -> 20s -> 30s and snaps back to 2s on new webhook', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.clock.install();
    const bin = await createBin(request);

    await page.goto(`/view/${bin.id}`);
    const statusPill = page.locator('button[data-polling-toggle="true"]');
    const refreshBtn = page.getByRole('button', { name: 'Atualizar agora' });

    await expect(statusPill).toContainText(/Ao vivo.*2s/);
    await expect(refreshBtn).toBeEnabled();

    // Freeze clock after initial hydration so only explicit clock advances fire polls.
    await pausePageClock(page);

    const advancePolls = async (count: number, stepMs: number) => {
      for (let i = 0; i < count; i++) {
        const resPromise = page.waitForResponse(
          (res) =>
            res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
            res.status() === 200
        );
        await page.clock.runFor(stepMs);
        await resPromise;
        // Waiting for the refresh button to re-enable confirms poll finally + scheduleNext() committed.
        await expect(refreshBtn).toBeEnabled();
      }
    };

    // 5 empty polls at 2s -> moves to 5s
    await advancePolls(5, 2_000);
    await expect(statusPill).toContainText('· 5s');

    // 5 empty polls at 5s -> moves to 10s
    await advancePolls(5, 5_000);
    await expect(statusPill).toContainText('· 10s');

    // 6 empty polls at 10s -> moves to 20s
    await advancePolls(6, 10_000);
    await expect(statusPill).toContainText('· 20s');

    // 6 empty polls at 20s -> moves to 30s cap
    await advancePolls(6, 20_000);
    await expect(statusPill).toContainText('· 30s');

    // Incoming webhook snaps cadence back to 2s
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/snap-back`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ snap: true }),
    });

    await advancePolls(1, 30_000);
    await expect(page.locator('aside')).toContainText('/snap-back');
    await expect(statusPill).toContainText('· 2s');
  });

  test('enters Em espera after 10 minutes idle and wakes cleanly via click or P shortcut without pausing', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.clock.install();
    const bin = await createBin(request);

    await page.goto(`/view/${bin.id}`);
    const statusPill = page.locator('button[data-polling-toggle="true"]');
    const refreshBtn = page.getByRole('button', { name: 'Atualizar agora' });

    await expect(statusPill).toContainText(/Ao vivo.*2s/);
    await expect(refreshBtn).toBeEnabled();

    await pausePageClock(page);

    // Jump past the 10-minute idle threshold cleanly
    await page.clock.fastForward(10 * 60 * 1_000 + 35_000);

    await expect(statusPill).toContainText('Em espera');
    await expect(statusPill).toHaveAttribute('aria-pressed', 'false');
    await expect(refreshBtn).toBeEnabled();

    let pollCountWhileIdle = 0;
    page.on('request', (req) => {
      if (req.url().includes('/requests?after=')) {
        pollCountWhileIdle += 1;
      }
    });

    await page.clock.fastForward(60_000);
    expect(pollCountWhileIdle).toBe(0);

    // 1. Wake via clicking the "Em espera" pill directly
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/wake-click`,
      body: 'woke-by-click',
    });

    const clickWakeRes = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
        res.status() === 200
    );
    await statusPill.click();
    await clickWakeRes;
    await expect(refreshBtn).toBeEnabled();

    await expect(statusPill).toContainText(/Ao vivo.*2s/);
    await expect(statusPill).not.toContainText('Pausado');
    await expect(page.locator('aside')).toContainText('/wake-click');

    // 2. Re-enter Em espera and wake via pressing 'p' shortcut
    await page.clock.fastForward(10 * 60 * 1_000 + 35_000);
    await expect(statusPill).toContainText('Em espera');

    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/wake-shortcut-p`,
      body: 'woke-by-p',
    });

    const keyWakeRes = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
        res.status() === 200
    );
    await page.keyboard.press('p');
    await keyWakeRes;
    await expect(refreshBtn).toBeEnabled();

    await expect(statusPill).toContainText(/Ao vivo.*2s/);
    await expect(statusPill).not.toContainText('Pausado');
    await expect(page.locator('aside')).toContainText('/wake-shortcut-p');
  });

  test('pauses polling while offline and catches up automatically on reconnect', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await page.clock.install();
    const bin = await createBin(request);
    await page.goto(`/view/${bin.id}`);

    const statusPill = page.locator('button[data-polling-toggle="true"]');
    const refreshBtn = page.getByRole('button', { name: 'Atualizar agora' });
    await expect(statusPill).toContainText(/Ao vivo.*2s/);
    await expect(refreshBtn).toBeEnabled();
    await pausePageClock(page);

    let pollsWhileOffline = 0;
    page.on('request', (req) => {
      if (req.url().includes('/requests?after=')) {
        pollsWhileOffline += 1;
      }
    });

    await context.setOffline(true);
    await expect(statusPill).toContainText('Offline');

    pollsWhileOffline = 0;
    await page.clock.fastForward(10_000);
    expect(pollsWhileOffline).toBe(0);

    // Send webhook directly to server while browser is offline
    await sendWebhookOk({
      baseURL,
      method: 'POST',
      path: `/hook/${bin.id}/offline-catchup`,
      body: 'back-online',
    });

    const catchupRes = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
        res.status() === 200
    );
    await context.setOffline(false);
    await catchupRes;
    await expect(statusPill).toContainText('Ao vivo');
    await expect(page.locator('aside')).toContainText('/offline-catchup');
  });

  test('applies exponential error backoff and preserves it when manual refresh fails', async ({
    page,
    request,
  }) => {
    // Deterministic 1.0x jitter (4s -> 8s -> 16s) for computeErrorBackoffMs
    await page.addInitScript(() => {
      Math.random = () => 0.5;
    });
    await page.clock.install();
    const bin = await createBin(request);

    let forceError = false;
    await page.route(
      `**/api/bins/${bin.id}/requests?after=*`,
      async (route) => {
        if (forceError) {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Internal server error' }),
          });
          return;
        }
        await route.continue();
      }
    );

    await page.goto(`/view/${bin.id}`);
    const statusPill = page.locator('button[data-polling-toggle="true"]');
    const refreshBtn = page.getByRole('button', { name: 'Atualizar agora' });
    await expect(statusPill).toContainText(/Ao vivo.*2s/);
    await expect(refreshBtn).toBeEnabled();

    await pausePageClock(page);
    forceError = true;

    // 1st error at 2s -> schedules exact 4s backoff
    const err1 = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
        res.status() === 500
    );
    await page.clock.runFor(2_000);
    await err1;
    await expect(refreshBtn).toBeEnabled();

    // 2nd error at +4s -> enters Reconectando with exact 8s backoff
    const err2 = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
        res.status() === 500
    );
    await page.clock.runFor(4_000);
    await err2;
    await expect(refreshBtn).toBeEnabled();

    await expect(statusPill).toContainText('Reconectando');
    await expect(statusPill).toContainText('· 8s');

    // Manual refresh failure must settle AND preserve the 8s backoff (not reset to 2s)
    const manualErr = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
        res.status() === 500
    );
    await refreshBtn.click();
    await manualErr;
    await expect(refreshBtn).toBeEnabled();

    await expect(statusPill).toContainText('Reconectando');
    await expect(statusPill).toContainText('· 8s');
    await expect(statusPill).not.toContainText('· 2s');

    // Recover backend and advance exactly past the 8s backoff timer
    forceError = false;
    const recoveryRes = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/bins/${bin.id}/requests?after=`) &&
        res.status() === 200
    );
    await page.clock.runFor(8_000);
    await recoveryRes;
    await expect(refreshBtn).toBeEnabled();
    await expect(statusPill).toContainText(/Ao vivo.*2s/);
  });
});
