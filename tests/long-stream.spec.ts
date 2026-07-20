import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const audioFixture = '/tmp/parakeet-e2e-long.wav';

test.use({
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${audioFixture}`,
    ],
  },
});

test.describe('long microphone stream', () => {
  test('streams speech through VAD/chunking and renders subtitles', async ({ browser }) => {
    test.setTimeout(180_000);
    test.skip(!fs.existsSync(audioFixture), 'long audio fixture unavailable; run with network access');

    const context = await browser.newContext({
      permissions: ['microphone'],
    });
    // Chromium feeds this WAV to getUserMedia. The fixture is generated at
    // test runtime and is deliberately not stored in the repository.
    await context.grantPermissions(['microphone']);
    const page = await context.newPage();
    await page.goto('/');

    await page.locator('#recordButton').click();
    await expect(page.locator('#status')).toContainText(/listening|connecting/i, { timeout: 10_000 });

    // A repeated real speech fixture crosses several speech/silence boundaries.
    // Wait for at least two finalized subtitle lines, not merely a WebSocket open.
    await expect.poll(
      async () => page.locator('#linesTranscript p').count(),
      { timeout: 140_000, intervals: [1000, 2000, 5000] },
    ).toBeGreaterThanOrEqual(2);

    const lines = await page.locator('#linesTranscript p').allTextContents();
    expect(lines.join(' ').length).toBeGreaterThan(20);

    await page.locator('#recordButton').click();
    await expect(page.locator('#status')).toHaveText(/Ready|Finishing/i, { timeout: 20_000 });
    await context.close();
  });
});
