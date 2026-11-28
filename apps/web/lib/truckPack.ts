/**
 * Truck pack maths for the editor: auto-pack, snapping, conflicts and weights. Sizes are inches, weights pounds.
 * x runs from the nose (0) to the rear doors, y from the curb-side wall (0) to the driver side.
 */
export type TruckKind = 'box' | 'flat' | 'step';
/** Box units: horizontal E-track rails (inches from the floor), vertical track every N ft, and how far surface-mount track stands off each wall. */
export type ETrack = { rails: number[]; vEvery: number; depth: number };
export const DEFAULT_ETRACK: ETrack = { rails: [30, 66], vEvery: 0, depth: 0 };
export type Truck = {
  id: string; name: string; length: number; width: number; height: number; payload: number;
  kind: TruckKind; upperLength: number | null; upperHeight: number | null; etrack: ETrack; builtinKey: string | null;
};
/** What a plan keeps of its truck besides the size: the kind, a drop deck's upper deck, a box unit's E-track. */
export type TruckSpec = { kind: TruckKind; upL?: number | null; upH?: number | null; etrack?: ETrack };
export const DEFAULT_SPEC: TruckSpec = { kind: 'box', etrack: DEFAULT_ETRACK };
export const specOfTruck = (t: Truck): TruckSpec => ({
  kind: t.kind ?? 'box',
  ...(t.kind === 'step' ? { upL: t.upperLength ?? 132, upH: t.upperHeight ?? t.height } : {}),
  ...(t.kind === 'box' || !t.kind ? { etrack: { ...DEFAULT_ETRACK, ...(t.etrack ?? {}) } } : {}),
});
export type Department = { id: string; key: string | null; name: string; color: string; sort: number };
export type CaseType = {
  id: string; builtinKey: string | null; category: string; name: string; code: string;
  width: number; length: number; height: number; weight: number;
  weightEstimated: boolean; sizeEstimated: boolean; stackable: boolean; cart: boolean; color: string;
  departmentId: string | null; maxStack: number | null;
};
/** The copy of a case kept on each placed stack (so library edits don't move a packed plan). */
export type CaseCopy = {
  caseTypeId: string | null; name: string; code: string; cw: number; cl: number; ch: number; lb: number; color: string; cart: boolean; stackable: boolean;
  /** the department this stack goes on the truck for, and the most of it that may be stacked */
  dept?: string | null; maxStack?: number | null;
};
const copyFields = (k: CaseCopy): CaseCopy => {
  const { caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable, dept, maxStack } = k;
  return { caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable, dept: dept ?? null, maxStack: maxStack ?? null };
};
export type Item = CaseCopy & { uid: string; x: number; y: number; l: number; w: number; q: number; locked?: boolean };
/** A strap or load bar: a band across the full width of the truck, `x` inches from the nose. */
export type Restraint = { uid: string; kind: 'bar' | 'strap'; x: number };
/** barT / strapT: inches of floor each takes; barEvery / strapEvery: feet between them (0 = none); auto: add on Auto-pack and Optimize. */
/** wll: one tiedown's working load limit (lb); headboard: an open deck has one at the nose; keepDept: pack department by department. */
export type RestraintSettings = { barT: number; strapT: number; barEvery: number; strapEvery: number; auto: boolean; wll?: number; headboard?: boolean; keepDept?: boolean };
export const DEFAULT_RS: RestraintSettings = { barT: 2, strapT: 1, barEvery: 8, strapEvery: 4, auto: true, wll: 3333, headboard: true, keepDept: true };
/** Floor a strap or bar takes. On an open deck a strap goes over the load and takes none. */
export const thick = (r: Restraint, rs: RestraintSettings, d?: { open?: boolean }) => (r.kind === 'bar' ? rs.barT : d?.open ? 0 : rs.strapT);
/** Anything that takes floor: a placed stack, or a strap/bar band (obstacle). */
export type Box = { uid: string; x: number; y: number; l: number; w: number; obstacle?: boolean; locked?: boolean };
export type Unplaced = CaseCopy & { count: number };
export type Dims = { length: number; width: number; height: number; payload: number };
/**
 * The usable space of a unit, as the packing code works with it. `width` is the floor between the walls (less any
 * surface-mount E-track); `width0` the truck's own width. Drop decks: the upper deck runs from the nose to `upL` and
 * takes freight up to `upH`; `rise` is how much higher it sits than the lower deck.
 */
export type Geo = Dims & { kind: TruckKind; open: boolean; width0: number; upL: number; upH: number; rise: number; rails: number[]; vEvery: number; etDepth: number };
export function geo(d: Dims, spec: TruckSpec = DEFAULT_SPEC): Geo {
  const kind = spec.kind ?? 'box';
  const g: Geo = { ...d, kind, open: kind !== 'box', width0: d.width, upL: 0, upH: d.height, rise: 0, rails: [], vEvery: 0, etDepth: 0 };
  if (kind === 'step') { g.upL = Math.max(12, Math.min(spec.upL ?? 132, d.length - 24)); g.upH = Math.min(spec.upH ?? d.height, d.height); g.rise = d.height - g.upH; }
  if (kind === 'box') {
    const et = { ...DEFAULT_ETRACK, ...(spec.etrack ?? {}) };
    g.rails = et.rails.filter((h) => h > 0 && h < d.height).sort((a, b) => a - b);
    g.vEvery = et.vEvery || 0;
    g.etDepth = g.rails.length || g.vEvery ? Math.max(0, et.depth || 0) : 0;
    g.width = d.width - 2 * g.etDepth;
  }
  return g;
}
type MaybeGeo = Dims & Partial<Geo>;
/** Can a stack this tall sit from x to x + l? On a drop deck it must sit wholly on the upper or the lower deck. */
export function heightOk(d: MaybeGeo, x: number, l: number, h: number) {
  if (d.kind === 'step' && d.upL) {
    if (x + l <= d.upL + 0.01) return h <= (d.upH ?? d.height) + 0.01;
    if (x >= d.upL - 0.01) return h <= d.height + 0.01;
    return false;
  }
  return h <= d.height + 0.01;
}
export const baseZ = (d: MaybeGeo, it: { x: number }) => (d.kind === 'step' && d.upL && it.x < d.upL - 0.01 ? d.rise ?? 0 : 0);
export type PlanSummary = {
  id: string; name: string; eventId: string | null; eventName: string | null; truckId: string | null; truckName: string;
  length: number; width: number; height: number; payload: number; caseCount: number; weight: number; updatedAt: string; updatedBy: string | null;
};
export type Plan = PlanSummary & { items: Item[]; unplaced: Unplaced[]; notes: string | null; version: number; restraints: Restraint[]; restraintSettings: RestraintSettings; truckSpec: TruckSpec };

export const copyOf = (k: CaseType): CaseCopy => ({
  caseTypeId: k.id, name: k.name, code: k.code, cw: k.width, cl: k.length, ch: k.height, lb: k.weight, color: k.color, cart: k.cart, stackable: k.stackable && !k.cart,
  dept: k.departmentId ?? null, maxStack: k.maxStack ?? null,
});
/** Same case and loaded for the same department: these can share a stack. */
export const sameStack = (a: CaseCopy, b: CaseCopy) => sameCase(a, b) && (a.dept ?? null) === (b.dept ?? null);
export const sameCase = (a: CaseCopy, b: CaseCopy) =>
  a.caseTypeId && b.caseTypeId ? a.caseTypeId === b.caseTypeId : a.name === b.name && a.cw === b.cw && a.cl === b.cl && a.ch === b.ch;

let seq = 0;
export const newUid = () => `i${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const ftin = (v: number) => { const t = Math.round(v); return `${Math.floor(t / 12)}' ${t % 12}"`; };
export const r1 = (v: number) => Math.round(v * 10) / 10;
export const lbs = (v: number) => Math.round(v).toLocaleString('en-US');
export const kLb = (v: number) => (v < 1000 ? String(Math.round(v)) : `${r1(v / 1000)}k`);

/** How many of a case fit in one stack under this ceiling (carts and non-stackable cases: 1). */
export const perStack = (k: CaseCopy, height: number) => (k.cart || !k.stackable ? 1 : Math.max(1, Math.min(k.maxStack || 60, Math.floor((height + 0.01) / k.ch))));

export const hit = (x: number, y: number, l: number, w: number, o: { x: number; y: number; l: number; w: number }) =>
  x < o.x + o.l - 0.01 && x + l > o.x + 0.01 && y < o.y + o.w - 0.01 && y + w > o.y + 0.01;

export type Pref = 'short' | 'long' | 'fixed';
/** Ways a footprint can sit: short side along the truck first (rows fill wall to wall), long side first, or exactly as given. */
const orientations = (k: { cw: number; cl: number }, pref: Pref = 'short', fixed?: [number, number]) => {
  if (pref === 'fixed' && fixed) return [fixed];
  const lo = Math.min(k.cw, k.cl), hi = Math.max(k.cw, k.cl);
  return lo === hi ? [[lo, hi]] : pref === 'long' ? [[hi, lo], [lo, hi]] : [[lo, hi], [hi, lo]];
};

/** The first free spot nearest the nose (then the curb wall). With `h`, only spots whose deck takes a stack that tall. */
export function findSpot(items: Box[], k: { cw: number; cl: number }, d: MaybeGeo, pref: Pref = 'short', fixed?: [number, number], h?: number) {
  const pts = [{ x: 0, y: 0 }];
  if (d.kind === 'step' && d.upL) pts.push({ x: d.upL, y: 0 });
  for (const o of items) pts.push({ x: o.x + o.l, y: o.y }, { x: o.x, y: o.y + o.w }, { x: o.x + o.l, y: 0 });
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  for (const p of pts)
    for (const [l, w] of orientations(k, pref, fixed))
      if (p.x + l <= d.length + 0.01 && p.y + w <= d.width + 0.01 && (h == null || heightOk(d, p.x, l, h)) && !items.some((o) => hit(p.x, p.y, l, w, o))) return { x: p.x, y: p.y, l, w };
  return null;
}

/** Pull a position onto nearby walls and neighbors' edges (within 3"), then keep it inside the truck. */
export function snapPos(x: number, y: number, l: number, w: number, items: Box[], d: Dims, skip?: string) {
  const xc = [0, d.length - l], yc = [0, d.width - w];
  for (const o of items) if (o.uid !== skip) { xc.push(o.x + o.l, o.x - l, o.x); yc.push(o.y + o.w, o.y - w, o.y); }
  const snap = (v: number, cands: number[]) => { let best = v, bd = 3; for (const c of cands) { const dd = Math.abs(v - c); if (dd < bd) { bd = dd; best = c; } } return best; };
  return {
    x: Math.max(0, Math.min(Math.max(0, d.length - l), snap(Math.round(x), xc))),
    y: Math.max(0, Math.min(Math.max(0, d.width - w), snap(Math.round(y), yc))),
  };
}

type Stack = { k: CaseCopy; q: number; lb: number };
const area = (s: Stack) => Math.round((s.k.cl * s.k.cw) / 288);
/** Orders Optimize tries (the first is Auto-pack's: big footprints set the rows, heavy gear toward the nose). */
export const SORTS: { name: string; fn: (a: Stack, b: Stack) => number }[] = [
  { name: 'big footprints first', fn: (a, b) => area(b) - area(a) || b.lb - a.lb || b.q * b.k.ch - a.q * a.k.ch },
  { name: 'heaviest first', fn: (a, b) => b.lb - a.lb || area(b) - area(a) },
  { name: 'tallest first', fn: (a, b) => b.q * b.k.ch - a.q * a.k.ch || area(b) - area(a) },
  { name: 'longest first', fn: (a, b) => Math.max(b.k.cl, b.k.cw) - Math.max(a.k.cl, a.k.cw) || b.lb - a.lb },
  { name: 'widest first', fn: (a, b) => Math.min(b.k.cl, b.k.cw) - Math.min(a.k.cl, a.k.cw) || area(b) - area(a) },
];

function addUnplaced(list: Unplaced[], k: CaseCopy, n: number) {
  const u = list.find((x) => sameStack(x, k));
  if (u) u.count += n;
  else list.push({ ...copyFields(k), count: n });
}
function stacksOf(groups: { k: CaseCopy; count: number }[], d: Dims) {
  const stacks: Stack[] = [];
  const unplaced: Unplaced[] = [];
  for (const { k, count } of groups) {
    if (!count) continue;
    if (k.ch > d.height + 0.01) { addUnplaced(unplaced, k, count); continue; }
    const per = perStack(k, d.height);
    for (let n = count; n > 0; n -= per) { const q = Math.min(per, n); stacks.push({ k, q, lb: q * k.lb }); }
  }
  return { stacks, unplaced };
}
const placed = (s: Stack, p: { x: number; y: number; l: number; w: number }): Item => ({ ...copyFields(s.k), uid: newUid(), ...p, q: s.q });

/**
 * Auto-pack: stack each case as high as the ceiling allows, then place the stacks in order (biggest footprints first by
 * default), each in the first free spot, around any locked cases and strap/bar bands.
 */
export function pack(groups: { k: CaseCopy; count: number }[], d: MaybeGeo, opts: { sort?: (a: Stack, b: Stack) => number; pref?: Pref; fixed?: Item[]; obstacles?: Box[]; deptOrder?: string[] } = {}) {
  const { stacks, unplaced } = stacksOf(groups, d);
  const so = opts.sort ?? SORTS[0].fn, order = opts.deptOrder;
  // keep departments together: one department at a time, in the order given (stacks with no department last)
  const di = (s: Stack) => { const i = order ? order.indexOf(s.k.dept ?? '') : -1; return i < 0 ? 999 : i; };
  stacks.sort(order ? (a, b) => di(a) - di(b) || so(a, b) : so);
  const items: Item[] = [...(opts.fixed ?? [])];
  const obs = opts.obstacles ?? [];
  for (const s of stacks) {
    const sp = findSpot([...items, ...obs], s.k, d, opts.pref, undefined, s.q * s.k.ch);
    if (sp) items.push(placed(s, sp)); else addUnplaced(unplaced, s.k, s.q);
  }
  return { items, unplaced };
}

/** Row by row, the way a crew loads: each row is as deep as its first stack and filled wall to wall with the best fits. */
export function rowPack(groups: { k: CaseCopy; count: number }[], d: Dims, pref: Pref = 'short') {
  const { stacks: rem, unplaced } = stacksOf(groups, d);
  rem.sort(SORTS[0].fn);
  const items: Item[] = [];
  let x = 0;
  while (rem.length) {
    const seed = rem[0];
    const so = orientations(seed.k, pref).find((o) => o[1] <= d.width + 0.01);
    if (!so || x + so[0] > d.length + 0.01) { addUnplaced(unplaced, seed.k, seed.q); rem.shift(); continue; }
    const depth = so[0];
    let y = 0;
    for (;;) {
      let best: { i: number; o: number[]; sc: number } | null = null;
      rem.forEach((s, i) => {
        for (const o of orientations(s.k, pref)) {
          if (o[0] > depth + 0.01 || y + o[1] > d.width + 0.01) continue;
          const sc = (depth - o[0]) * 4 + (d.width - y - o[1]) * 0.5 - (i === 0 ? 1 : 0);
          if (!best || sc < best.sc) best = { i, o, sc };
        }
      });
      if (!best) break;
      const b: { i: number; o: number[] } = best;
      const s = rem.splice(b.i, 1)[0];
      items.push(placed(s, { x, y, l: b.o[0], w: b.o[1] }));
      y += b.o[1];
    }
    x += depth;
  }
  return { items, unplaced };
}

/** Slide every unlocked stack toward the nose, then toward the curb wall, until nothing moves (never off the lower deck onto the upper one). */
export function compact(items: Item[], obstacles: Box[] = [], d?: MaybeGeo) {
  const all: Box[] = [...items, ...obstacles];
  const ov = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 - 0.01 && a1 > b0 + 0.01;
  for (let pass = 0; pass < 5; pass++) {
    let moved = false;
    for (const it of [...items].sort((a, b) => a.x - b.x)) {
      if (it.locked) continue;
      let nx = 0;
      for (const o of all) if (o !== it && ov(it.y, it.y + it.w, o.y, o.y + o.w) && o.x + o.l <= it.x + 0.01) nx = Math.max(nx, o.x + o.l);
      if (d?.kind === 'step' && d.upL && it.x >= d.upL - 0.01 && !heightOk(d, nx, it.l, it.q * it.ch)) nx = Math.max(nx, d.upL);
      if (nx < it.x - 0.01) { it.x = nx; moved = true; }
    }
    for (const it of [...items].sort((a, b) => a.y - b.y)) {
      if (it.locked) continue;
      let ny = 0;
      for (const o of all) if (o !== it && ov(it.x, it.x + it.l, o.x, o.x + o.l) && o.y + o.w <= it.y + 0.01) ny = Math.max(ny, o.y + o.w);
      if (ny < it.y - 0.01) { it.y = ny; moved = true; }
    }
    if (!moved) break;
  }
  return items;
}

export const obstacles = (rs: Restraint[], set: RestraintSettings, d: MaybeGeo): Box[] =>
  rs.filter((r) => thick(r, set, d) > 0).map((r) => ({ uid: r.uid, obstacle: true, x: r.x, y: 0, l: thick(r, set, d), w: d.width }));

/**
 * Put a load bar every `barEvery` ft and a strap every `strapEvery` ft at the row break nearest each target that the
 * fewest stacks straddle, plus one behind the last row; slide the cases behind each one back by its thickness, re-seat any
 * stack that straddled a break, and return cases pushed past the doors as overflow.
 */
export function insertRestraints(items: Item[], d: Dims, set: RestraintSettings) {
  const out = items.map((it) => ({ ...it }));
  const overflow: Unplaced[] = [];
  if ((!set.barEvery && !set.strapEvery) || !out.length) return { items: out, restraints: [] as Restraint[], overflow };
  const t = (k: Restraint['kind']) => (k === 'bar' ? set.barT : set.strapT);
  const used = Math.max(...out.map((it) => it.x + it.l));
  const ends = [...new Set(out.map((it) => Math.round((it.x + it.l) * 100) / 100))].sort((a, b) => a - b).filter((c) => c < used - 6);
  const crosses = (it: Item, c: number) => it.x < c - 0.01 && it.x + it.l > c + 0.01;
  const straddle = (c: number) => out.filter((it) => !it.locked && crosses(it, c)).length;
  // a strap or bar can't go through a locked stack (locked stacks don't move out of the way)
  const lockedOk = (c: number) => !out.some((it) => it.locked && (crosses(it, c) || (c > it.x - 3 && c < it.x + it.l)));
  const chosen: { c: number; kind: Restraint['kind'] }[] = [];
  let lastBar = 0, lastAny = 0;
  for (let guard = 0; guard < 120; guard++) {
    const nb = set.barEvery ? lastBar + set.barEvery * 12 : Infinity, ns = set.strapEvery ? lastAny + set.strapEvery * 12 : Infinity;
    const target = Math.min(nb, ns), kind = nb <= ns + 0.01 ? 'bar' : 'strap';
    if (!Number.isFinite(target) || target >= used - 6) break;
    let cands = ends.filter((c) => lockedOk(c) && c > lastAny + 12 && c >= target - 18 && c <= target + 18);
    if (!cands.length) cands = ends.filter((c) => lockedOk(c) && c > lastAny + 12 && c >= target - 18).slice(0, 1);
    if (!cands.length) break;
    const best = cands.reduce((m, c) => { const sc = straddle(c) * 1000 + Math.abs(c - target); return !m || sc < m.sc ? { c, sc } : m; }, null as { c: number; sc: number } | null)!.c;
    chosen.push({ c: best, kind });
    lastAny = best;
    if (kind === 'bar') lastBar = best;
  }
  chosen.push({ c: used, kind: set.barEvery ? 'bar' : 'strap' });
  const closing = lockedOk(used);
  if (!closing) chosen.pop();
  const strad = out.filter((it) => !it.locked && chosen.some((ch) => crosses(it, ch.c)));
  let rest = out.filter((it) => !strad.includes(it));
  for (const it of rest) if (!it.locked) it.x += chosen.reduce((n, ch) => n + (ch.c <= it.x + 0.01 ? t(ch.kind) : 0), 0);
  let before = 0;
  let restraints: Restraint[] = chosen.map((ch) => { const r = { uid: newUid(), kind: ch.kind, x: r1(ch.c + before) }; before += t(ch.kind); return r; });
  const obs = obstacles(restraints, set, d);
  // stacks that slid into a locked stack or onto a band are re-seated too
  const locked = rest.filter((it) => it.locked);
  const clash = rest.filter((it) => !it.locked && [...locked, ...obs].some((o) => hit(it.x, it.y, it.l, it.w, o)));
  rest = rest.filter((it) => !clash.includes(it));
  strad.push(...clash);
  for (const it of strad.sort((a, b) => b.l * b.w - a.l * a.w)) {
    const sp = findSpot([...rest, ...obs], it, d, it.l > it.w ? 'long' : 'short', undefined, it.q * it.ch);
    if (sp) rest.push({ ...it, ...sp }); else addUnplaced(overflow, it, it.q);
  }
  // a re-seated stack can land behind the last row: keep the closing bar or strap behind everything
  if (closing && restraints.length && rest.length) {
    const endR = restraints[restraints.length - 1], mx = Math.max(...rest.map((it) => it.x + it.l));
    if (mx > endR.x + 0.01 && !rest.some((it) => it.locked && it.x < mx + t(endR.kind) && it.x + it.l > mx)) endR.x = r1(mx);
  }
  const keep: Item[] = [];
  for (const it of rest) if (it.x + it.l > d.length + 0.01) addUnplaced(overflow, it, it.q); else keep.push(it);
  restraints = restraints.filter((r) => r.x + t(r.kind) <= d.length + 0.01);
  return { items: keep, restraints, overflow };
}

/** Take straps and bars out and close up the gaps they left. */
export function removeRestraints(items: Item[], rs: Restraint[], set: RestraintSettings, d?: MaybeGeo) {
  return items.map((it) => {
    if (it.locked) return it;
    const sh = rs.reduce((n, r) => n + (r.x + thick(r, set, d) <= it.x + 0.01 ? thick(r, set, d) : 0), 0);
    return sh ? { ...it, x: Math.max(0, it.x - sh) } : it;
  });
}
export const mergeUnplaced = (a: Unplaced[], b: Unplaced[]) => { const out = a.map((u) => ({ ...u })); for (const u of b) addUnplaced(out, u, u.count); return out; };

export function layoutScore(items: Item[], unplaced: Unplaced[], rs: Restraint[], set: RestraintSettings, d: MaybeGeo) {
  let used = 0, w = 0, my = 0;
  for (const it of items) { const lb = it.q * it.lb; used = Math.max(used, it.x + it.l); w += lb; my += lb * (it.y + it.w / 2); }
  for (const r of rs) used = Math.max(used, r.x + thick(r, set, d));
  const n = unplaced.reduce((x, u) => x + u.count, 0);
  const side = w ? Math.abs(my / w - d.width / 2) : 0;
  return { used, unplaced: n, side, score: n * 1e7 + Math.round(used) * 1000 + Math.round(side) * 10 };
}

/**
 * Optimize: try every order with both orientations (plus row-by-row packing when nothing is locked), squeeze each toward
 * the nose, add straps and bars when that's on, and keep the layout that fits the most cases in the least floor, then the
 * best side-to-side balance. Returns null when nothing beats the current layout.
 */
export function optimize(items: Item[], unplaced: Unplaced[], rs: Restraint[], set: RestraintSettings, d: MaybeGeo, deptOrder?: string[]) {
  const fixed = items.filter((o) => o.locked);
  const groups = allCases(items.filter((o) => !o.locked), unplaced);
  const auto = set.auto && (!!d.open || set.barEvery > 0 || set.strapEvery > 0);
  const manual = auto ? [] : obstacles(rs, set, d);
  const before = layoutScore(items, unplaced, rs, set, d);
  type Cand = { name: string; items: Item[]; unplaced: Unplaced[]; restraints: Restraint[]; sc: ReturnType<typeof layoutScore>; current?: boolean };
  const cands: Cand[] = [];
  if (!problems(items, d, rs, set).size) cands.push({ name: 'your current layout', items, unplaced, restraints: rs, sc: before, current: true });
  const finish = (name: string, r: { items: Item[]; unplaced: Unplaced[] }) => {
    let its = compact(r.items, manual, d), un = r.unplaced, res = auto ? [] : rs;
    if (auto) { const ins = autoRestrain(its, d, set); its = ins.items; res = ins.restraints; un = mergeUnplaced(un, ins.overflow); }
    cands.push({ name, items: its, unplaced: un, restraints: res, sc: layoutScore(its, un, res, set, d) });
  };
  for (const pref of ['short', 'long'] as const) {
    const how = pref === 'long' ? 'long side along the truck' : 'short side along the truck';
    for (const so of SORTS) finish(`${so.name}, ${how}`, pack(groups, d, { sort: so.fn, pref, fixed, obstacles: manual, deptOrder }));
    if (!fixed.length && !manual.length && d.kind !== 'step' && !deptOrder) finish(`row by row, ${how}`, rowPack(groups, d, pref));
  }
  const best = cands.reduce((a, b) => (b.sc.score < a.sc.score ? b : a));
  const tried = cands.filter((c) => !c.current).length;
  return { best: best.current ? null : best, tried, before, locked: fixed.length, withRestraints: auto };
}

/**
 * Turn a stack 90° about its center. If that spot is taken it slides to the nearest clear spot (up to 6 ft away), then
 * to the first free spot in the truck; `nofit` when it can't sit turned anywhere (it is turned anyway and flagged).
 */
export function rotateItem(items: Item[], uid: string, d: MaybeGeo, obs: Box[]) {
  const it = items.find((o) => o.uid === uid)!;
  const l = it.w, w = it.l;
  const others: Box[] = [...items.filter((o) => o.uid !== uid), ...obs];
  const cX = (x: number) => Math.max(0, Math.min(Math.max(0, d.length - l), x)), cY = (y: number) => Math.max(0, Math.min(Math.max(0, d.width - w), y));
  const free = (x: number, y: number) => heightOk(d, x, l, it.q * it.ch) && !others.some((o) => hit(x, y, l, w, o));
  const x0 = cX(Math.round(it.x + it.l / 2 - l / 2)), y0 = cY(Math.round(it.y + it.w / 2 - w / 2));
  let bx = x0, by = y0, how: 'here' | 'slid' | 'moved' | 'nofit' = free(x0, y0) ? 'here' : 'nofit';
  for (let r = 1; how === 'nofit' && r <= 72; r++)
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) {
      const x = cX(x0 + dx), y = cY(y0 + dy);
      if (free(x, y)) { bx = x; by = y; how = 'slid'; break; }
    }
  if (how === 'nofit') { const sp = findSpot(others, it, d, 'fixed', [l, w], it.q * it.ch); if (sp) { bx = sp.x; by = sp.y; how = 'moved'; } }
  return { items: items.map((o) => (o.uid === uid ? { ...o, x: bx, y: by, l, w } : o)), how, x: bx };
}

/** Every case on the plan and on the won't-fit list, grouped by case, for a repack. */
export function allCases(items: Item[], unplaced: Unplaced[]) {
  const groups: { k: CaseCopy; count: number }[] = [];
  const add = (k: CaseCopy, n: number) => {
    const g = groups.find((x) => sameStack(x.k, k));
    if (g) g.count += n; else groups.push({ k: copyFields(k), count: n });
  };
  for (const it of items) add(it, it.q);
  for (const u of unplaced) add(u, u.count);
  return groups;
}

/** Stacks that overlap another stack or a strap/bar band, or run past a wall, the ceiling or a deck's height limit. */
export function problems(items: Item[], d: MaybeGeo, rs: Restraint[] = [], set: RestraintSettings = DEFAULT_RS) {
  const bad = new Set<string>();
  for (const it of items) for (const r of rs) { const th = thick(r, set, d); if (th > 0 && it.x < r.x + th - 0.01 && it.x + it.l > r.x + 0.01) { bad.add(it.uid); bad.add(r.uid); } }
  items.forEach((a, i) => {
    if (a.x < -0.01 || a.y < -0.01 || a.x + a.l > d.length + 0.01 || a.y + a.w > d.width + 0.01 || !heightOk(d, a.x, a.l, a.q * a.ch)) bad.add(a.uid);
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

// ---- Securement: tiedowns on open decks, and a road test for every unit

/**
 * FMCSA 49 CFR 393.110 minimum tiedowns for an article not blocked against moving forward: 1 if 5 ft or shorter and
 * 1,100 lb or lighter; 2 if 5 ft or shorter and heavier, or longer than 5 ft up to 10 ft; then 1 more for every 10 ft
 * (or part of 10 ft) beyond the first 10 ft.
 */
export function tiedownsNeeded(it: { l: number; q: number; lb: number }) {
  const lb = it.q * it.lb, L = it.l;
  return L <= 60 ? (lb <= 1100 ? 1 : 2) : L <= 120 ? 2 : 2 + Math.ceil((L - 120) / 120);
}
/** Straps over a stack that bear on it. A strap rides on the tallest stack under it, so a shorter one beside it isn't held (`rides`). */
export function tiedownsOn(it: Item, items: Item[], rs: Restraint[], d: MaybeGeo) {
  const top = (o: Item) => baseZ(d, o) + o.q * o.ch, mine = top(it);
  let have = 0, rides = 0;
  for (const r of rs) {
    if (r.kind !== 'strap' || r.x < it.x - 0.01 || r.x > it.x + it.l + 0.01) continue;
    let tallest = 0;
    for (const o of items) if (r.x >= o.x - 0.01 && r.x <= o.x + o.l + 0.01) tallest = Math.max(tallest, top(o));
    if (mine >= tallest - 6) have++; else rides++;
  }
  return { have, rides };
}
/** Where a strap sits: over the tallest stack under it on an open deck, or at the E-track rail it hooks into in a box. */
export function strapHeight(r: Restraint, items: Item[], d: MaybeGeo) {
  let base = 0, top = 0, near = 0;
  for (const o of items) {
    const b = baseZ(d, o), tp = b + o.q * o.ch;
    if (r.x >= o.x - 0.01 && r.x <= o.x + o.l + 0.01 && tp > top) { top = tp; base = b; }
    if (o.x < r.x + 14 && o.x + o.l > r.x - 14) near = Math.max(near, o.q * o.ch);
  }
  if (d.open) { if (!top && d.kind === 'step' && d.upL && r.x < d.upL) { base = d.rise ?? 0; top = base; } return { z: top + 0.5, base }; }
  const rails = d.rails ?? [];
  if (!rails.length) return { z: 0, base: 0 };
  const want = ((near || d.height * 0.6) * 2) / 3;
  let pick = rails[0];
  for (const h of rails) if (Math.abs(h - want) < Math.abs(pick - want)) pick = h;
  return { z: pick, base: 0 };
}
/** Open decks: the FMCSA minimum number of straps over every stack, spread along its length. */
export function insertTiedowns(items: Item[], d: MaybeGeo) {
  const out = items.map((it) => ({ ...it }));
  const res: Restraint[] = [];
  for (const it of [...out].sort((a, b) => a.x - b.x)) {
    const need = tiedownsNeeded(it);
    for (let k = 0; k < need; k++) {
      if (tiedownsOn(it, out, res, d).have >= need) break;
      const x = Math.round(it.x + ((k + 0.5) * it.l) / need);
      if (res.some((r) => Math.abs(r.x - x) < 4)) continue;
      res.push({ uid: newUid(), kind: 'strap', x });
    }
  }
  return { items: out, restraints: res.sort((a, b) => a.x - b.x), overflow: [] as Unplaced[] };
}
/** Straps and bars between rows in a box unit, or FMCSA tiedowns over the load on an open deck. */
export const autoRestrain = (items: Item[], d: MaybeGeo, set: RestraintSettings) => (d.open ? insertTiedowns(items, d) : insertRestraints(items, d, set));

export type RoadTest = 'brake' | 'accel' | 'turn';
export type SimMove = { dx: number; dy: number; off: boolean; drop: boolean; door: boolean };
/**
 * Road test. Each stack that isn't held slides (in load order) until it meets something that is: another stack, the
 * headboard or nose wall, the step face, a load bar or an anchored strap, a wall. On an open deck a stack with its full
 * tiedown count stays put, and one without it slides off the deck if nothing stops it. A rule-of-thumb check of
 * blocking and bracing, not an engineering calculation.
 */
export function simulate(kind: RoadTest, items: Item[], rs: Restraint[], set: RestraintSettings, d: MaybeGeo) {
  const anchored = rs.filter((r) => !d.open && (r.kind === 'bar' || (d.rails ?? []).length)).map((r) => ({ x: r.x, t: thick(r, set, d) }));
  const held = new Set(d.open ? items.filter((it) => tiedownsOn(it, items, rs, d).have >= tiedownsNeeded(it)).map((it) => it.uid) : []);
  const deck = (it: Item) => (d.kind === 'step' && d.upL ? (it.x < d.upL - 0.01 ? 'up' : 'low') : 'main');
  const ovY = (a: Item, b: Item) => a.y < b.y + b.w - 0.01 && a.y + a.w > b.y + 0.01, ovX = (a: Item, b: Item) => a.x < b.x + b.l - 0.01 && a.x + a.l > b.x + 0.01;
  const nx = new Map(items.map((it) => [it.uid, it.x])), ny = new Map(items.map((it) => [it.uid, it.y]));
  const off = new Map<string, { dx: number; dy: number; drop: boolean }>(), door = new Set<string>();
  const gone = (o: Item) => off.has(o.uid);
  if (kind === 'brake') {
    for (const it of [...items].sort((a, b) => a.x - b.x)) {
      if (held.has(it.uid)) continue;
      let pos = deck(it) === 'low' ? d.upL! : !d.open || set.headboard !== false ? 0 : -Infinity;
      for (const o of items) if (o !== it && !gone(o) && deck(o) === deck(it) && ovY(o, it) && o.x + o.l <= it.x + 0.01) pos = Math.max(pos, nx.get(o.uid)! + o.l);
      for (const b of anchored) if (b.x + b.t <= it.x + 0.01) pos = Math.max(pos, b.x + b.t);
      if (pos === -Infinity) off.set(it.uid, { dx: -80, dy: 0, drop: false }); else nx.set(it.uid, Math.min(it.x, pos));
    }
  } else if (kind === 'accel') {
    for (const it of [...items].sort((a, b) => b.x + b.l - (a.x + a.l))) {
      if (held.has(it.uid)) continue;
      let pos = d.open || deck(it) === 'up' ? Infinity : d.length;
      for (const o of items) if (o !== it && !gone(o) && deck(o) === deck(it) && ovY(o, it) && o.x >= it.x + it.l - 0.01) pos = Math.min(pos, nx.get(o.uid)!);
      for (const b of anchored) if (b.x >= it.x + it.l - 0.01) pos = Math.min(pos, b.x);
      if (pos === Infinity) off.set(it.uid, { dx: 80, dy: 0, drop: deck(it) === 'up' });
      else { const x = Math.max(it.x, pos - it.l); nx.set(it.uid, x); if (!d.open && x + it.l >= d.length - 0.01 && x > it.x + 0.5) door.add(it.uid); }
    }
  } else {
    for (const it of [...items].sort((a, b) => b.y + b.w - (a.y + a.w))) {
      if (held.has(it.uid)) continue;
      let pos = d.open ? Infinity : d.width;
      for (const o of items) if (o !== it && !gone(o) && deck(o) === deck(it) && ovX(o, it) && o.y >= it.y + it.w - 0.01) pos = Math.min(pos, ny.get(o.uid)!);
      if (pos === Infinity) off.set(it.uid, { dx: 0, dy: 70, drop: false }); else ny.set(it.uid, Math.max(it.y, pos - it.w));
    }
  }
  const moves = new Map<string, SimMove>();
  let max = 0;
  for (const it of items) {
    const o = off.get(it.uid);
    const dx = o ? o.dx : nx.get(it.uid)! - it.x, dy = o ? o.dy : ny.get(it.uid)! - it.y;
    if (!o && Math.abs(dx) + Math.abs(dy) < 2) continue; // an inch or so of play is normal
    moves.set(it.uid, { dx, dy, off: !!o, drop: !!o?.drop, door: door.has(it.uid) });
    if (!o) max = Math.max(max, Math.abs(dx) + Math.abs(dy));
  }
  const list = items.filter((it) => moves.has(it.uid)).map((it) => ({ it, m: moves.get(it.uid)! }))
    .sort((a, b) => Number(b.m.off) - Number(a.m.off) || Math.abs(b.m.dx) + Math.abs(b.m.dy) - (Math.abs(a.m.dx) + Math.abs(a.m.dy)));
  return { moves, list, max, off: off.size, door: door.size };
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
