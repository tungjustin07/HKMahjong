import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe.configure({ mode: 'serial' });

/** GameBoard mounted; turn indicator may still be in dealing transition briefly. */
async function expectGameBoardReady(page: Page) {
  await expect(page.getByTestId('game-board-root')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('game-phase-banner')).toBeVisible({ timeout: 60_000 });
}

async function expectContrast(page: Page, selector: string) {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withRules(['color-contrast'])
    .analyze();
  expect(results.violations).toEqual([]);
}

test.describe('Solo play', () => {
  test('selected level and timer stay readable at rest, with keyboard focus and on hover', async ({ page }) => {
    await page.goto('/play');
    const selected = '[role="group"] button[aria-pressed="true"]';
    await expect(page.locator(selected)).toHaveCount(2);
    await expectContrast(page, selected);

    const level = page.getByRole('group', { name: 'Guided hand level' }).getByRole('button', { name: '1', exact: true });
    await level.focus();
    await expect(level).toBeFocused();
    await level.hover();
    await level.evaluate(async button => {
      await Promise.all(button.getAnimations().map(animation => animation.finished));
    });
    await expectContrast(page, selected);
  });

  test('play menu opens a guided hand at the picked level', async ({ page }) => {
    await page.goto('/play');
    await page.getByRole('group', { name: 'Guided hand level' }).getByRole('button', { name: '3', exact: true }).click();
    await page.getByRole('link', { name: 'Play a guided hand' }).click();

    await expect(page).toHaveURL(/\/play\/game\?table=guided&level=3/);
    await expectGameBoardReady(page);
  });

  test('direct game URL (easy) reaches playable board', async ({ page }) => {
    await page.goto('/play/game?difficulty=easy');
    await expectGameBoardReady(page);
  });
});

test.describe('Practice mode', () => {
  test('menu card opens in-game HUD', async ({ page }) => {
    await page.goto('/practice');
    // Redesigned practice menu: "Play with Hints" is a mode card (button),
    // not a separate setup screen with its own "Start Practice" button.
    const playWithHints = page.getByRole('button', { name: /Play with Hints/i });
    await expect(playWithHints).toBeVisible();
    await playWithHints.click();
    await expectGameBoardReady(page);
  });
});

test.describe('Minimal interaction smoke', () => {
  test('when it is your discard turn, discard button enables after selecting a tile', async ({
    page,
  }) => {
    await page.goto('/play/game?difficulty=easy');
    await expectGameBoardReady(page);

    const discardBtn = page.getByTestId('discard-tile-button');
    await discardBtn.waitFor({ state: 'visible', timeout: 60_000 });

    const tiles = page.locator('[data-testid="human-hand-tile"]');
    const count = await tiles.count();
    expect(count).toBeGreaterThan(0);

    await tiles.first().click();
    await expect(discardBtn).toBeEnabled();
  });
});
