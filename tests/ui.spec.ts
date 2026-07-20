import { test, expect } from '@playwright/test';

test.describe('live transcription web UI', () => {
  test('loads the bundled frontend and exposes recording controls', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/transcription|whisper|live/i);
    await expect(page.locator('#recordButton')).toBeVisible();
    await expect(page.locator('#status')).toBeVisible();
    await expect(page.locator('#linesTranscript')).toBeVisible();
  });

  test('can request microphone access without navigating away', async ({ page }) => {
    await page.goto('/');
    await page.context().grantPermissions(['microphone']);
    await expect(page.locator('#recordButton')).toBeEnabled();
    // Audio capture and model inference are covered by the integration suite;
    // this browser test only verifies the permission-ready UI contract.
  });
});
