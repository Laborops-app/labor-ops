/**
 * Truck pack maths for the editor: auto-pack, snapping, conflicts and weights. Sizes are inches, weights pounds.
 * x runs from the nose (0) to the rear doors, y from the curb-side wall (0) to the driver side.
 */
export type Truck = { id: string; name: string; length: number; width: number; height: number; payload: number };
export type CaseType = {
  id: string; builtinKey: string | null; category: string; name: string; code: string;
  width: number; length: number; height: number; weight: number;
  weightEstimated: boolean; sizeEstimated: boolean; stackable: boolean; cart: boolean; color: string;
};
/** The copy of a case kept on each placed stack (so library edits don't move a packed plan). */
export type CaseCopy = { caseTypeId: string | null; name: string; code: string; cw: number; cl: number; ch: number; lb: number; color: string; cart: boolean; stackable: boolean };
export type Item = CaseCopy & { uid: string; x: number; y: number; l: number; w: number; q: number };
export type Unplaced = CaseCopy & { count: number };
export type Dims = { length: number; width: number; height: number; payload: number };
export type PlanSummary = {
  id: string; name: string; eventId: string | null; eventName: string | null; truckId: string | null; truckName: string;
  length: number; width: number; height: number; payload: number; caseCount: number; weight: number; updatedAt: string; updatedBy: string | null;
};
export type Plan = PlanSummary & { items: Item[]; unplaced: Unplaced[]; notes: string | null; version: number };

export const copyOf = (k: CaseType): CaseCopy => ({
  caseTypeId: k.id, name: k.name, code: k.code, cw: k.width, cl: k.length, ch: k.height, lb: k.weight, color: k.color, cart: k.cart, stackable: k.stackable && !k.cart,
});
export const sameCase = (a: CaseCopy, b: CaseCopy) =>
  a.caseTypeId && b.caseTypeId ? a.caseTypeId === b.caseTypeId : a.name === b.name && a.cw === b.cw && a.cl === b.cl && a.ch === b.ch;

let seq = 0;
export const newUid = () => `i${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const ftin = (v: number) => { const t = Math.round(v); return `${Math.floor(t / 12)}' ${t % 12}"`; };
export const r1 = (v: number) => Math.round(v * 10) / 10;
export const lbs = (v: number) => Math.round(v).toLocaleString('en-US');
export const kLb = (v: number) => (v < 1000 ? String(Math.round(v)) : `${r1(v / 1000)}k`);

/** How many of a case fit in one stack under this ceiling (carts and non-stackable cases: 1). */
export const perStack = (k: CaseCopy, height: number) => (k.cart || !k.stackable ? 1 : Math.max(1, Math.floor((height + 0.01) / k.ch)));

export const hit = (x: number, y: number, l: number, w: number, o: { x: number; y: number; l: number; w: number }) =>
  x < o.x + o.l - 0.01 && x + l > o.x + 0.01 && y < o.y + o.w - 0.01 && y + w > o.y + 0.01;

/** Both ways a footprint can sit: short side along the truck first (that's how rows fill wall to wall). */
const orientations = (k: CaseCopy) => {
  const lo = Math.min(k.cw, k.cl), hi = Math.max(k.cw, k.cl);
  return lo === hi ? [[lo, hi]] : [[lo, hi], [hi, lo]];
};

/** The first free spot nearest the nose (then the curb wall), trying both orientations. */
export function findSpot(items: Item[], k: CaseCopy, d: Dims) {
  const pts = [{ x: 0, y: 0 }];
  for (const o of items) pts.push({ x: o.x + o.l, y: o.y }, { x: o.x, y: o.y + o.w }, { x: o.x + o.l, y: 0 });
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  for (const p of pts)
    for (const [l, w] of orientations(k))
      if (p.x + l <= d.length + 0.01 && p.y + w <= d.width + 0.01 && !items.some((o) => hit(p.x, p.y, l, w, o))) return { x: p.x, y: p.y, l, w };
  return null;
}

/** Pull a position onto nearby walls and neighbors' edges (within 3"), then keep it inside the truck. */
export function snapPos(x: number, y: number, l: number, w: number, items: Item[], d: Dims, skip?: string) {
  const xc = [0, d.length - l], yc = [0, d.width - w];
  for (const o of items) if (o.uid !== skip) { xc.push(o.x + o.l, o.x - l, o.x); yc.push(o.y + o.w, o.y - w, o.y); }
  const snap = (v: number, cands: number[]) => { let best = v, bd = 3; for (const c of cands) { const dd = Math.abs(v - c); if (dd < bd) { bd = dd; best = c; } } return best; };
  return {
    x: Math.max(0, Math.min(Math.max(0, d.length - l), snap(Math.round(x), xc))),
    y: Math.max(0, Math.min(Math.max(0, d.width - w), snap(Math.round(y), yc))),
  };
}

/**
 * Auto-pack: stack each case as high as the ceiling allows, then place the biggest footprints first (they set the
 * rows), heaviest first within a size so heavy gear lands toward the nose, each in the first free spot.
 */
export function pack(groups: { k: CaseCopy; count: number }[], d: Dims) {
  const stacks: { k: CaseCopy; q: number; lb: number }[] = [];
  const unplaced: Unplaced[] = [];
  for (const { k, count } of groups) {
    if (!count) continue;
    if (k.ch > d.height + 0.01) { unplaced.push({ ...k, count }); continue; }
    const per = perStack(k, d.height);
    for (let n = count; n > 0; n -= per) { const q = Math.min(per, n); stacks.push({ k, q, lb: q * k.lb }); }
  }
  stacks.sort((a, b) => Math.round((b.k.cl * b.k.cw) / 288) - Math.round((a.k.cl * a.k.cw) / 288) || b.lb - a.lb || b.q * b.k.ch - a.q * a.k.ch);
  const items: Item[] = [];
  for (const s of stacks) {
    const sp = findSpot(items, s.k, d);
    if (sp) items.push({ ...s.k, uid: newUid(), ...sp, q: s.q });
    else {
      const u = unplaced.find((x) => sameCase(x, s.k));
      if (u) u.count += s.q; else unplaced.push({ ...s.k, count: s.q });
    }
  }
  return { items, unplaced };
}

/** Every case on the plan and on the won't-fit list, grouped by case, for a repack. */
export function allCases(items: Item[], unplaced: Unplaced[]) {
  const groups: { k: CaseCopy; count: number }[] = [];
  const add = (k: CaseCopy, n: number) => {
    const g = groups.find((x) => sameCase(x.k, k));
    const { caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable } = k;
    if (g) g.count += n; else groups.push({ k: { caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable }, count: n });
  };
  for (const it of items) add(it, it.q);
  for (const u of unplaced) add(u, u.count);
  return groups;
}

/** Stacks that overlap another stack or run past a wall or the ceiling. */
export function problems(items: Item[], d: Dims) {
  const bad = new Set<string>();
  items.forEach((a, i) => {
    if (a.x < -0.01 || a.y < -0.01 || a.x + a.l > d.length + 0.01 || a.y + a.w > d.width + 0.01 || a.q * a.ch > d.height + 0.01) bad.add(a.uid);
    for (let j = i + 1; j < items.length; j++) if (hit(a.x, a.y, a.l, a.w, items[j])) { bad.add(a.uid); bad.add(items[j].uid); }
  });
  return bad;
}

export function totals(items: Item[], d: Dims) {
  let count = 0, weight = 0, mx = 0, my = 0, used = 0, floor = 0, cube = 0, front = 0;
  for (const it of items) {
    const w = it.q * it.lb;
    count += it.q; weight += w; mx += w * (it.x + it.l / 2); my += w * (it.y + it.w / 2);
    used = Math.max(used, it.x + it.l); floor += it.l * it.w; cube += it.l * it.w * it.q * it.ch;
    if (it.x + it.l / 2 < d.length / 2) front += w;
  }
  return {
    count, weight, used, front,
    cgX: weight ? mx / weight : 0, cgY: weight ? my / weight : 0,
    floorPct: Math.round((floor / (d.length * d.width)) * 100), cubePct: Math.round((cube / (d.length * d.width * d.height)) * 100),
  };
}

export function rowWeights(items: Item[], length: number, row = 48) {
  const out = new Array<number>(Math.max(1, Math.ceil(length / row))).fill(0);
  for (const it of items) {
    const w = it.q * it.lb;
    for (let r = Math.max(0, Math.floor(it.x / row)); r < out.length && r * row < it.x + it.l; r++) {
      const ov = Math.min(it.x + it.l, (r + 1) * row) - Math.max(it.x, r * row);
      if (ov > 0) out[r] += (w * ov) / it.l;
    }
  }
  return out;
}

/** Light blue → yellow → coral, for coloring by weight. */
export function heat(f: number) {
  const a = [127, 184, 255], b = [242, 209, 107], c = [255, 107, 91];
  f = Math.max(0, Math.min(1, f));
  const [p, q, k] = f < 0.5 ? [a, b, f / 0.5] : [b, c, (f - 0.5) / 0.5];
  return '#' + [0, 1, 2].map((i) => Math.round(p[i] + (q[i] - p[i]) * k).toString(16).padStart(2, '0')).join('');
}
export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.round(((n >> 16) & 255) * f)},${Math.round(((n >> 8) & 255) * f)},${Math.round((n & 255) * f)})`;
}
