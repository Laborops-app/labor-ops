import { test, expect } from '@playwright/test';
import { api, newCompany } from './helpers';

/** Truck pack: make a plan, place cases with + and drag and drop, move one, weights, autosave, undo and the PDF. */
test('truck pack: build a load plan and download the load sheet', async ({ page }) => {
  // Browsers that haven't decided on notifications get the alerts question first: answer it whenever it shows.
  await page.addLocatorHandler(page.getByRole('dialog', { name: 'Turn on shift alerts' }), async (d) => { await d.getByRole('button', { name: 'Not now' }).click(); });
  await newCompany(page);
  await page.goto('/truck-pack');
  await expect(page.getByText('Plan how road cases, speaker carts and truss go onto')).toBeVisible();

  await page.getByLabel('Name').first().fill('Arena run');
  await page.getByRole('button', { name: 'Create and open' }).click();
  await page.waitForURL(/\/truck-pack\/[0-9a-f-]{36}$/);
  await expect(page.getByLabel('Load plan name')).toHaveValue('Arena run');
  // case groups start closed so the whole library fits; open them all
  await page.getByRole('button', { name: 'Open all' }).click();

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
  await floor.scrollIntoViewIfNeeded();
  const box = (await floor.boundingBox())!;
  await page.getByLabel('Find a case').fill('half');
  await expect(page.locator('.tp-case:not(.tp-rcase)')).toHaveCount(1);
  await floor.scrollIntoViewIfNeeded();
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

  // auto-pack keeps every case (and adds straps and load bars between rows)
  await page.getByRole('button', { name: 'Auto-pack', exact: true }).click();
  await expect(loaded).toHaveText('5');
  await expect(page.locator('.tp-band').first()).toBeVisible();

  // rotate a stack 90° with R, then lock it with L
  const fullStack = page.locator('.tp-item', { hasText: 'FULL' });
  await fullStack.click();
  const foot = page.locator('.tp-dl dd').first();
  const before = (await foot.textContent())!;
  await fullStack.press('r');
  await expect(foot).not.toHaveText(before);
  await fullStack.press('l');
  await expect(fullStack).toHaveClass(/locked/);

  // a strap added by hand counts toward the floor lost to straps and bars
  const bands = await page.locator('.tp-band').count();
  await page.getByRole('button', { name: 'Add a ratchet strap behind the last row' }).click();
  await expect(page.locator('.tp-band')).toHaveCount(bands + 1);
  await expect(page.locator('.tp-stat', { hasText: 'Lost to straps' })).toContainText('strap');

  // Optimize tries many layouts and keeps the best (or says the current one is already best); locked stacks stay put
  const lockedBox = (await fullStack.boundingBox())!;
  await page.getByRole('button', { name: 'Optimize', exact: true }).click();
  await expect(page.getByText(/Optimized: best of \d+ layouts|none beat yours/).first()).toBeVisible();
  expect(Math.round((await fullStack.boundingBox())!.x)).toBe(Math.round(lockedBox.x));
  await expect(loaded).toHaveText('5');
  await expect(page.locator('.tp-stat', { hasText: 'Issues' })).toContainText('0 overlapping');

  // it saves on its own; reloading shows the same plan
  await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.locator('.tp-stat', { hasText: 'Cases loaded' }).locator('b')).toHaveText('5');
  await expect(page.locator('.tp-item.locked')).toHaveCount(1);
  expect(await page.locator('.tp-band').count()).toBeGreaterThan(0);
  const lib = await api<{ cases: { builtinKey: string; weight: number }[] }>(page, 'GET', '/api/truck-pack');
  expect(lib.cases.find((c) => c.builtinKey === 'std:full')!.weight).toBe(275);

  // the 3D view draws every stack
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('.tp-box.tp-sim')).toHaveCount(4);
  await expect(page.locator('.tp-box.rb').first()).toBeAttached();
  // move around the trailer: a preset, then drag to orbit
  await page.getByRole('button', { name: 'From the doors' }).click();
  await expect(page.getByText('looking in from the rear doors')).toBeVisible();
  await page.locator('.tp-3dwrap').scrollIntoViewIfNeeded();
  const wrap = (await page.locator('.tp-3dwrap').boundingBox())!;
  await page.mouse.move(wrap.x + 30, wrap.y + 40);
  await page.mouse.down();
  await page.mouse.move(wrap.x + 230, wrap.y + 20, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText(/custom view · turned/)).toBeVisible();
  if (process.env.TP_SHOTS) await page.screenshot({ path: `${process.env.TP_SHOTS}/truck-3d.png`, fullPage: true });
  await page.getByRole('button', { name: 'Plan + side' }).click();
  if (process.env.TP_SHOTS) await page.screenshot({ path: `${process.env.TP_SHOTS}/truck-plan.png`, fullPage: true });

  // search finds the truss; departments filter the library
  await page.getByLabel('Find a case').fill('tyler gt 10');
  await expect(page.locator('.tp-case:not(.tp-rcase)')).toHaveCount(2); // GT 10' and GT-V 10'
  await page.getByLabel('Find a case').fill('');
  await page.locator('.tp-depts').getByRole('button', { name: 'Audio' }).click();
  await expect(page.locator('.tp-case', { hasText: 'LA-RAK II AVB' })).toBeVisible();
  await expect(page.locator('.tp-case', { hasText: 'Tyler GT 10' })).toHaveCount(0);
  await page.locator('.tp-depts').getByRole('button', { name: 'All' }).click();
  await page.getByRole('button', { name: 'Department', exact: true }).click();
  await expect(page.locator('.tp-dsum').first()).toBeVisible();

  // a flatbed: straps go over the load, the FMCSA minimum is placed, and a road test shows what moves
  await page.getByLabel('Truck', { exact: true }).selectOption({ label: "53' flatbed" });
  const tiesTile = page.locator('.tp-stat').filter({ has: page.locator('span', { hasText: /^Tiedowns$/ }) });
  await expect(tiesTile).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Securement · open deck' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove all' }).click();
  await page.getByRole('button', { name: 'Hard acceleration' }).click();
  await expect(page.locator('.tp-roadout')).toContainText('leave');
  await page.getByRole('button', { name: 'Plan + side' }).click();
  await page.getByRole('button', { name: 'Place FMCSA minimum tiedowns' }).click();
  await expect(tiesTile.locator('b')).not.toHaveText('0');
  await expect(page.locator('.tp-stat', { hasText: 'Issues' })).toContainText('0 overlapping');
  // a drop deck has an upper deck at the nose
  await page.getByLabel('Truck', { exact: true }).selectOption({ label: "53' drop deck (step deck)" });
  await expect(page.locator('.tp-upper')).toBeVisible();
  await expect(page.locator('.tp-stat', { hasText: 'Issues' })).toContainText('0 overlapping');
  if (process.env.TP_SHOTS) {
    await page.screenshot({ path: `${process.env.TP_SHOTS}/drop-plan.png`, fullPage: true });
    await page.getByRole('button', { name: 'Hard brake' }).click();
    await page.waitForTimeout(1200);
    await page.locator('.tp-3dwrap').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.TP_SHOTS}/drop-3d.png` });
    await page.getByRole('button', { name: 'Plan + side' }).click();
  }

  // the load sheet downloads as a PDF
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(dl.suggestedFilename()).toBe('Arena-run-truck-pack.pdf');
});
