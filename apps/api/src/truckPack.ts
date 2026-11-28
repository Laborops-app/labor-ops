import type { PoolClient } from 'pg';
import { z } from 'zod';

/**
 * Truck pack: the built-in case catalog, the default fleet, the shape of a saved plan, and the weight maths shared
 * by the API and the PDF load sheet. The packing itself (auto-pack, drag and drop) runs in the browser.
 *
 * Built-in sizes are in inches and weights in pounds. Road-case weights are placeholders (weightEstimated) because
 * a case's weight depends on what is in it; companies type their own. L-Acoustics weights are the enclosure net
 * weights from L-Acoustics' spec sheets plus the published chariot weight where L-Acoustics gives one; where only
 * part of a cart's size is published the rest is approximated from the enclosure dimensions (sizeEstimated).
 */
export type BuiltinCase = {
  key: string; category: string; name: string; code: string; w: number; l: number; h: number; lb: number;
  estW?: boolean; estS?: boolean; stackable?: boolean; cart?: boolean; color: string;
};

const STD = 'Standard road cases';
const CL = 'CaseLabs 24 × 48';
const PROD = 'Production heavy';
const TP = 'Truck-pack footprints';
const UTIL = 'Mixer & utility';
const LA = 'L-Acoustics on carts';

export const CATEGORY_ORDER = [LA, STD, CL, PROD, TP, UTIL, 'custom'];

export const BUILTIN_CASES: BuiltinCase[] = [
  // L-Acoustics on their chariots (carts roll and are never stacked)
  { key: 'la:ks28x4', category: LA, name: 'KS28 ×4 on KS28-CHARIOT', code: 'KS28', w: 32, l: 57.1, h: 95.1, lb: 814, cart: true, stackable: false, color: '#9EC1E0' },
  { key: 'la:ks28x3', category: LA, name: 'KS28 ×3 on KS28-CHARIOT', code: 'KS28', w: 32, l: 57.1, h: 73.2, lb: 640, cart: true, stackable: false, color: '#B6D2EA' },
  { key: 'la:k1x4', category: LA, name: 'K1 ×4 on K1-CHARIOT2', code: 'K1', w: 24, l: 57.1, h: 80, lb: 1000, estW: true, estS: true, cart: true, stackable: false, color: '#E6A1A1' },
  { key: 'la:k1sbx4', category: LA, name: 'K1-SB ×4 on K1-CHARIOT2', code: 'K1SB', w: 24, l: 57.1, h: 80, lb: 800, estW: true, estS: true, cart: true, stackable: false, color: '#D49494' },
  { key: 'la:k2x4', category: LA, name: 'K2 ×4 on K2-CHARIOT', code: 'K2', w: 32, l: 57, h: 66, lb: 602, estS: true, cart: true, stackable: false, color: '#F0B3C8' },
  { key: 'la:k3x4', category: LA, name: 'K3 ×4 on K3-CHARIOT', code: 'K3', w: 24, l: 42, h: 66, lb: 440, estW: true, estS: true, cart: true, stackable: false, color: '#F5C6A5' },
  { key: 'la:karax4', category: LA, name: 'KARA II ×4 on cart', code: 'KARA', w: 22, l: 32, h: 50, lb: 270, estW: true, estS: true, cart: true, stackable: false, color: '#B9D7F0' },
  { key: 'la:l2', category: LA, name: 'L2 on L2-CHARIOT', code: 'L2', w: 24, l: 43.2, h: 55, lb: 418, estS: true, cart: true, stackable: false, color: '#C9B7F0' },
  { key: 'la:l2d', category: LA, name: 'L2D on L2D-CHARIOT', code: 'L2D', w: 24, l: 43.2, h: 57, lb: 398, estW: true, estS: true, cart: true, stackable: false, color: '#B3A3E0' },
  // Standard road cases (truckpacker.com reference sheet)
  { key: 'std:eighth', category: STD, name: 'Eighth case', code: '8TH', w: 24, l: 24, h: 6, lb: 40, estW: true, color: '#F2D16B' },
  { key: 'std:quarter', category: STD, name: 'Quarter case', code: 'QTR', w: 24, l: 24, h: 12.75, lb: 60, estW: true, color: '#E8A33D' },
  { key: 'std:half', category: STD, name: 'Half case', code: 'HALF', w: 24, l: 24, h: 26, lb: 120, estW: true, color: '#FF8A65' },
  { key: 'std:full', category: STD, name: 'Full standard case', code: 'FULL', w: 24, l: 48, h: 26, lb: 250, estW: true, color: '#4C9AFF' },
  { key: 'std:tall', category: STD, name: 'Tall standard case', code: 'TALL', w: 24, l: 48, h: 37.75, lb: 330, estW: true, color: '#7BC47F' },
  { key: 'std:long', category: STD, name: 'Long standard case', code: 'LONG', w: 24, l: 72, h: 26, lb: 320, estW: true, estS: true, color: '#C79BFF' },
  { key: 'std:double', category: STD, name: 'Double standard case', code: 'DBL', w: 24, l: 96, h: 26, lb: 420, estW: true, estS: true, color: '#3DC6C1' },
  { key: 'cl:225', category: CL, name: 'CaseLabs 24×48 · 22.5" tall', code: 'CL22', w: 24, l: 48, h: 22.5, lb: 220, estW: true, color: '#A9B6C6' },
  { key: 'cl:30', category: CL, name: 'CaseLabs 24×48 · 30" tall', code: 'CL30', w: 24, l: 48, h: 30, lb: 280, estW: true, color: '#93A3B8' },
  { key: 'cl:36', category: CL, name: 'CaseLabs 24×48 · 36" tall', code: 'CL36', w: 24, l: 48, h: 36, lb: 320, estW: true, color: '#C3CEDB' },
  { key: 'prod:fiasco4830', category: PROD, name: 'Fiasco 48 × 30 heavy case', code: 'F48', w: 48, l: 30, h: 30, lb: 400, estW: true, color: '#FF9EC7' },
  { key: 'tp:2245', category: TP, name: 'Truck-pack 22.5 × 45', code: '2245', w: 22.5, l: 45, h: 30, lb: 250, estW: true, estS: true, color: '#C5E384' },
  { key: 'tp:2230', category: TP, name: 'Truck-pack 22.5 × 30', code: '2230', w: 22.5, l: 30, h: 30, lb: 175, estW: true, estS: true, color: '#A8D05C' },
  { key: 'tp:3045', category: TP, name: 'Truck-pack 30 × 45', code: '3045', w: 30, l: 45, h: 30, lb: 300, estW: true, estS: true, color: '#DDEBA8' },
  { key: 'tp:3030', category: TP, name: 'Truck-pack 30 × 30', code: '3030', w: 30, l: 30, h: 30, lb: 200, estW: true, estS: true, color: '#94BF4E' },
  { key: 'util:mix1921', category: UTIL, name: 'G-TOUR 19 × 21 mixer case', code: 'MIX', w: 19, l: 21, h: 12, lb: 60, estW: true, estS: true, color: '#E0BE8E' },
  { key: 'util:2030', category: UTIL, name: 'G-TOUR 20 × 30 road case', code: '2030', w: 20, l: 30, h: 20, lb: 90, estW: true, estS: true, color: '#CDA06A' },
];

/** Typical inside sizes and payloads; every company edits these to match its own fleet. */
export const DEFAULT_TRUCKS = [
  { name: "53' dry van trailer", length: 630, width: 100, height: 108, payload: 45000 },
  { name: "26' box truck", length: 312, width: 96, height: 96, payload: 10000 },
];

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const num = (min: number, max: number) => z.number().finite().min(min).max(max);

/** A copy of the case kept on each placed stack, so later library edits don't change a packed plan. */
const caseCopy = {
  caseTypeId: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(8),
  cw: num(0.5, 200), cl: num(0.5, 600), ch: num(0.5, 200),
  lb: num(0, 20000),
  color: hex,
  cart: z.boolean(),
  stackable: z.boolean(),
};
export const itemSchema = z.object({
  uid: z.string().min(1).max(40),
  ...caseCopy,
  x: num(-200, 1400), y: num(-200, 400),
  l: num(0.5, 600), w: num(0.5, 600),   // footprint as placed (along the truck, across the truck)
  q: z.number().int().min(1).max(60),    // cases in the stack
  locked: z.boolean().optional(),        // kept in place by Auto-pack and Optimize
});
export const unplacedSchema = z.object({ ...caseCopy, count: z.number().int().min(1).max(5000) });
export type Item = z.infer<typeof itemSchema>;

/** A strap or load bar: a band across the full width of the truck that cases can't sit on. */
export const restraintSchema = z.object({ uid: z.string().min(1).max(40), kind: z.enum(['bar', 'strap']), x: num(0, 1200) });
export const restraintSettingsSchema = z.object({
  barT: num(0.25, 12), strapT: num(0.25, 12),       // inches of floor each one takes
  barEvery: num(0, 60), strapEvery: num(0, 60),     // feet between them (0 = none)
  auto: z.boolean(),                                // add them on Auto-pack and Optimize
});
export type Restraint = z.infer<typeof restraintSchema>;
export type RestraintSettings = z.infer<typeof restraintSettingsSchema>;
export const DEFAULT_RESTRAINT_SETTINGS: RestraintSettings = { barT: 2, strapT: 1, barEvery: 8, strapEvery: 4, auto: true };
export const restraintThickness = (r: Restraint, s: RestraintSettings) => (r.kind === 'bar' ? s.barT : s.strapT);

/** Floor taken by straps and load bars. */
export function restraintLoss(rs: Restraint[], s: RestraintSettings, d: { width: number; height: number }) {
  const len = rs.reduce((n, r) => n + restraintThickness(r, s), 0);
  return { bars: rs.filter((r) => r.kind === 'bar').length, straps: rs.filter((r) => r.kind === 'strap').length, len, sqft: (len * d.width) / 144, cuft: (len * d.width * d.height) / 1728 };
}
export type Unplaced = z.infer<typeof unplacedSchema>;

export const truckDims = {
  length: num(1, 1200), width: num(1, 200), height: num(1, 200), payload: z.number().int().min(1).max(200000),
};

export function totals(items: Item[]) {
  let count = 0, weight = 0, mx = 0, my = 0, used = 0, floor = 0, cube = 0;
  for (const it of items) {
    const w = it.q * it.lb;
    count += it.q; weight += w; mx += w * (it.x + it.l / 2); my += w * (it.y + it.w / 2);
    used = Math.max(used, it.x + it.l); floor += it.l * it.w; cube += it.l * it.w * it.q * it.ch;
  }
  return { count, weight: Math.round(weight * 10) / 10, cgX: weight ? mx / weight : 0, cgY: weight ? my / weight : 0, used, floor, cube };
}

/** Weight in each 4 ft row along the truck (a stack over two rows is split by how much of it sits in each). */
export function rowWeights(items: Item[], length: number, row = 48) {
  const n = Math.max(1, Math.ceil(length / row));
  const out = new Array<number>(n).fill(0);
  for (const it of items) {
    const w = it.q * it.lb;
    for (let r = Math.max(0, Math.floor(it.x / row)); r < n && r * row < it.x + it.l; r++) {
      const ov = Math.min(it.x + it.l, (r + 1) * row) - Math.max(it.x, r * row);
      if (ov > 0) out[r] += (w * ov) / it.l;
    }
  }
  return out;
}

/** Stacks that overlap another stack or run past a wall or the ceiling. */
export function problems(items: Item[], d: { length: number; width: number; height: number }, rs: Restraint[] = [], s: RestraintSettings = DEFAULT_RESTRAINT_SETTINGS) {
  const bad = new Set<string>();
  for (const it of items) for (const r of rs) if (it.x < r.x + restraintThickness(r, s) - 0.01 && it.x + it.l > r.x + 0.01) { bad.add(it.uid); bad.add(r.uid); }
  const hit = (a: Item, b: Item) => a.x < b.x + b.l - 0.01 && a.x + a.l > b.x + 0.01 && a.y < b.y + b.w - 0.01 && a.y + a.w > b.y + 0.01;
  items.forEach((a, i) => {
    if (a.x < -0.01 || a.y < -0.01 || a.x + a.l > d.length + 0.01 || a.y + a.w > d.width + 0.01 || a.q * a.ch > d.height + 0.01) bad.add(a.uid);
    for (let j = i + 1; j < items.length; j++) if (hit(a, items[j])) { bad.add(a.uid); bad.add(items[j].uid); }
  });
  return bad;
}

/** Give a company the built-in trucks and cases the first time it opens Truck pack. */
export async function ensureStarterLibrary(c: PoolClient, tid: string) {
  const r = (await c.query('SELECT (SELECT count(*) FROM trucks)::int AS t, (SELECT count(*) FROM case_types)::int AS k')).rows[0];
  if (!r.t) {
    let i = 0;
    for (const t of DEFAULT_TRUCKS)
      await c.query('INSERT INTO trucks (tenant_id, name, length_in, width_in, height_in, payload_lb, sort) VALUES ($1,$2,$3,$4,$5,$6,$7)', [tid, t.name, t.length, t.width, t.height, t.payload, i++]);
  }
  if (!r.k) await addBuiltinCases(c, tid);
}

/** Add any built-in case the company does not have (used on first use and by "Restore built-in cases"). */
export async function addBuiltinCases(c: PoolClient, tid: string) {
  let added = 0;
  for (const [i, k] of BUILTIN_CASES.entries()) {
    const r = await c.query(
      `INSERT INTO case_types (tenant_id, builtin_key, category, name, code, width_in, length_in, height_in, weight_lb, weight_estimated, size_estimated, stackable, cart, color, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (tenant_id, builtin_key) WHERE builtin_key IS NOT NULL DO NOTHING`,
      [tid, k.key, k.category, k.name, k.code, k.w, k.l, k.h, k.lb, !!k.estW, !!k.estS, k.stackable !== false && !k.cart, !!k.cart, k.color, i],
    );
    added += r.rowCount ?? 0;
  }
  return added;
}
