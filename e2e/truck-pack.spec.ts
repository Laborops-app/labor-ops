import { test, expect } from '@playwright/test';
import { api, newCompany } from './helpers';

/** Truck pack: make a plan, place cases with + and drag and drop, move one, weights, autosave, undo and the PDF. */
test('truck pack: build a load plan and download the load sheet', async ({ page }) => {
  // Browsers that haven't decided on notifications get the alerts question first: answer it whenever it shows.
  await page.addLocatorHandler(page.getByRole('dialog', { name: 'Turn on shift alerts' }), async (d) => { await d.getByRole('button', { name: 'Not now' }).click(); });
  await newCompany(page);
  await page.goto('/truck-pack');
  await expect(page.getByText('Plan how road cases and speaker carts go into a trailer')).toBeVisible();

  await page.getByLabel('Name').first().fill('Arena run');
  await page.getByRole('button', { name: 'Create and open' }).click();
  await page.waitForURL(/\/truck-pack\/[0-9a-f-]{36}$/);
  await expect(page.getByLabel('Load plan name')).toHaveValue('Arena run');

  // + places a case; a second one stacks on the first (auto-stack is on)
  await page.getByRole('button', { name: 'Add one Full standard case' }).click();
  await page.getByRole('button', { name: 'Add one Full standard case' }).click();
  const loaded = page.locator('.tp-stat', { hasText: 'Cases loaded' }).locator('b');
  await expect(loaded).toHaveText('2');
  await expect(page.locator('.tp-item')).toHaveCount(1);
  await expect(page.locator('.tp-item').first()).toContainText('×2');

  // a speaker cart is never stacked
  await page.getByRole('button', { name: 'Add one KS28 ×4 on KS28-CHARIOT' }).click();
  await page.getByRole('button', { name: 'Add one KS28 ×4 on KS28-CHARIOT' }).click();
  await expect(page.locator('.tp-item.cart')).toHaveCount(2);

  // drag a case from the library onto the floor, near the rear doors
  const floor = page.locator('.tp-floor');
  const box = (await floor.boundingBox())!;
  await page.getByLabel('Find a case').fill('half');
  await expect(page.locator('.tp-case')).toHaveCount(1);
  await page.locator('.tp-case', { hasText: 'Half case' }).dragTo(floor, { targetPosition: { x: box.width - 40, y: 30 } });
  await page.getByLabel('Find a case').fill('');
  await expect(page.locator('.tp-item')).toHaveCount(4);
  await expect(loaded).toHaveText('5');
  const last = page.locator('tbody tr').last();
  await expect(last).toContainText('Half case');

  // drag that case along the floor toward the nose with the pointer
  const half = page.locator('.tp-item').last();
  const hb = (await half.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x - 120, hb.y + hb.height / 2, { steps: 8 });
  await page.mouse.up();
  const after = (await half.boundingBox())!;
  expect(after.x).toBeLessThan(hb.x - 60);

  // undo puts it back
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => Math.round((await half.boundingBox())!.x)).toBe(Math.round(hb.x));

  // a weight typed in the library updates the totals (and is saved to the company library)
  const w = page.getByLabel('Weight of one Full standard case in pounds');
  await w.fill('275');
  await w.press('Enter');
  const total = page.locator('.tp-stat', { hasText: 'Total weight' }).locator('b');
  await expect(total).toHaveText(`${(2 * 275 + 2 * 814 + 120).toLocaleString('en-US')} lb`);

  // auto-pack keeps every case
  await page.getByRole('button', { name: 'Auto-pack' }).click();
  await expect(loaded).toHaveText('5');

  // it saves on its own; reloading shows the same plan
  await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.locator('.tp-stat', { hasText: 'Cases loaded' }).locator('b')).toHaveText('5');
  const lib = await api<{ cases: { builtinKey: string; weight: number }[] }>(page, 'GET', '/api/truck-pack');
  expect(lib.cases.find((c) => c.builtinKey === 'std:full')!.weight).toBe(275);

  // the 3D view draws every stack
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('.tp-box')).toHaveCount(4);
  if (process.env.TP_SHOTS) await page.screenshot({ path: `${process.env.TP_SHOTS}/truck-3d.png`, fullPage: true });
  await page.getByRole('button', { name: 'Plan + side' }).click();
  if (process.env.TP_SHOTS) await page.screenshot({ path: `${process.env.TP_SHOTS}/truck-plan.png`, fullPage: true });

  // the load sheet downloads as a PDF
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(dl.suggestedFilename()).toBe('Arena-run-truck-pack.pdf');
});
