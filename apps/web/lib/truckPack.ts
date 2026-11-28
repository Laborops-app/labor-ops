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
export type Item = CaseCopy & { uid: string; x: number; y: number; l: number; w: number; q: number; locked?: boolean };
/** A strap or load bar: a band across the full width of the truck, `x` inches from the nose. */
export type Restraint = { uid: string; kind: 'bar' | 'strap'; x: number };
/** barT / strapT: inches of floor each takes; barEvery / strapEvery: feet between them (0 = none); auto: add on Auto-pack and Optimize. */
export type RestraintSettings = { barT: number; strapT: number; barEvery: number; strapEvery: number; auto: boolean };
export const DEFAULT_RS: RestraintSettings = { barT: 2, strapT: 1, barEvery: 8, strapEvery: 4, auto: true };
export const thick = (r: Restraint, rs: RestraintSettings) => (r.kind === 'bar' ? rs.barT : rs.strapT);
/** Anything that takes floor: a placed stack, or a strap/bar band (obstacle). */
export type Box = { uid: string; x: number; y: number; l: number; w: number; obstacle?: boolean; locked?: boolean };
export type Unplaced = CaseCopy & { count: number };
export type Dims = { length: number; width: number; height: number; payload: number };
export type PlanSummary = {
  id: string; name: string; eventId: string | null; eventName: string | null; truckId: string | null; truckName: string;
  length: number; width: number; height: number; payload: number; caseCount: number; weight: number; updatedAt: string; updatedBy: string | null;
};
export type Plan = PlanSummary & { items: Item[]; unplaced: Unplaced[]; notes: string | null; version: number; restraints: Restraint[]; restraintSettings: RestraintSettings };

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

export type Pref = 'short' | 'long' | 'fixed';
/** Ways a footprint can sit: short side along the truck first (rows fill wall to wall), long side first, or exactly as given. */
const orientations = (k: { cw: number; cl: number }, pref: Pref = 'short', fixed?: [number, number]) => {
  if (pref === 'fixed' && fixed) return [fixed];
  const lo = Math.min(k.cw, k.cl), hi = Math.max(k.cw, k.cl);
  return lo === hi ? [[lo, hi]] : pref === 'long' ? [[hi, lo], [lo, hi]] : [[lo, hi], [hi, lo]];
};

/** The first free spot nearest the nose (then the curb wall). */
export function findSpot(items: Box[], k: { cw: number; cl: number }, d: Dims, pref: Pref = 'short', fixed?: [number, number]) {
  const pts = [{ x: 0, y: 0 }];
  for (const o of items) pts.push({ x: o.x + o.l, y: o.y }, { x: o.x, y: o.y + o.w }, { x: o.x + o.l, y: 0 });
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  for (const p of pts)
    for (const [l, w] of orientations(k, pref, fixed))
      if (p.x + l <= d.length + 0.01 && p.y + w <= d.width + 0.01 && !items.some((o) => hit(p.x, p.y, l, w, o))) return { x: p.x, y: p.y, l, w };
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
  const u = list.find((x) => sameCase(x, k));
  if (u) u.count += n;
  else { const { caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable } = k; list.push({ caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable, count: n }); }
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
const placed = (s: Stack, p: { x: number; y: number; l: number; w: number }): Item => {
  const { caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable } = s.k;
  return { caseTypeId, name, code, cw, cl, ch, lb, color, cart, stackable, uid: newUid(), ...p, q: s.q };
};

/**
 * Auto-pack: stack each case as high as the ceiling allows, then place the stacks in order (biggest footprints first by
 * default), each in the first free spot, around any locked cases and strap/bar bands.
 */
export function pack(groups: { k: CaseCopy; count: number }[], d: Dims, opts: { sort?: (a: Stack, b: Stack) => number; pref?: Pref; fixed?: Item[]; obstacles?: Box[] } = {}) {
  const { stacks, unplaced } = stacksOf(groups, d);
  stacks.sort(opts.sort ?? SORTS[0].fn);
  const items: Item[] = [...(opts.fixed ?? [])];
  const obs = opts.obstacles ?? [];
  for (const s of stacks) {
    const sp = findSpot([...items, ...obs], s.k, d, opts.pref);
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

/** Slide every unlocked stack toward the nose, then toward the curb wall, until nothing moves. */
export function compact(items: Item[], obstacles: Box[] = []) {
  const all: Box[] = [...items, ...obstacles];
  const ov = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 - 0.01 && a1 > b0 + 0.01;
  for (let pass = 0; pass < 5; pass++) {
    let moved = false;
    for (const it of [...items].sort((a, b) => a.x - b.x)) {
      if (it.locked) continue;
      let nx = 0;
      for (const o of all) if (o !== it && ov(it.y, it.y + it.w, o.y, o.y + o.w) && o.x + o.l <= it.x + 0.01) nx = Math.max(nx, o.x + o.l);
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

export const obstacles = (rs: Restraint[], set: RestraintSettings, d: Dims): Box[] =>
  rs.map((r) => ({ uid: r.uid, obstacle: true, x: r.x, y: 0, l: thick(r, set), w: d.width }));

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
  if (!lockedOk(used)) chosen.pop();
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
    const sp = findSpot([...rest, ...obs], it, d, it.l > it.w ? 'long' : 'short');
    if (sp) rest.push({ ...it, ...sp }); else addUnplaced(overflow, it, it.q);
  }
  const keep: Item[] = [];
  for (const it of rest) if (it.x + it.l > d.length + 0.01) addUnplaced(overflow, it, it.q); else keep.push(it);
  restraints = restraints.filter((r) => r.x + t(r.kind) <= d.length + 0.01);
  return { items: keep, restraints, overflow };
}

/** Take straps and bars out and close up the gaps they left. */
export function removeRestraints(items: Item[], rs: Restraint[], set: RestraintSettings) {
  return items.map((it) => {
    if (it.locked) return it;
    const sh = rs.reduce((n, r) => n + (r.x + thick(r, set) <= it.x + 0.01 ? thick(r, set) : 0), 0);
    return sh ? { ...it, x: Math.max(0, it.x - sh) } : it;
  });
}
export const mergeUnplaced = (a: Unplaced[], b: Unplaced[]) => { const out = a.map((u) => ({ ...u })); for (const u of b) addUnplaced(out, u, u.count); return out; };

export function layoutScore(items: Item[], unplaced: Unplaced[], rs: Restraint[], set: RestraintSettings, d: Dims) {
  let used = 0, w = 0, my = 0;
  for (const it of items) { const lb = it.q * it.lb; used = Math.max(used, it.x + it.l); w += lb; my += lb * (it.y + it.w / 2); }
  for (const r of rs) used = Math.max(used, r.x + thick(r, set));
  const n = unplaced.reduce((x, u) => x + u.count, 0);
  const side = w ? Math.abs(my / w - d.width / 2) : 0;
  return { used, unplaced: n, side, score: n * 1e7 + Math.round(used) * 1000 + Math.round(side) * 10 };
}

/**
 * Optimize: try every order with both orientations (plus row-by-row packing when nothing is locked), squeeze each toward
 * the nose, add straps and bars when that's on, and keep the layout that fits the most cases in the least floor, then the
 * best side-to-side balance. Returns null when nothing beats the current layout.
 */
export function optimize(items: Item[], unplaced: Unplaced[], rs: Restraint[], set: RestraintSettings, d: Dims) {
  const fixed = items.filter((o) => o.locked);
  const groups = allCases(items.filter((o) => !o.locked), unplaced);
  const auto = set.auto && (set.barEvery > 0 || set.strapEvery > 0);
  const manual = auto ? [] : obstacles(rs, set, d);
  const before = layoutScore(items, unplaced, rs, set, d);
  type Cand = { name: string; items: Item[]; unplaced: Unplaced[]; restraints: Restraint[]; sc: ReturnType<typeof layoutScore>; current?: boolean };
  const cands: Cand[] = [];
  if (!problems(items, d, rs, set).size) cands.push({ name: 'your current layout', items, unplaced, restraints: rs, sc: before, current: true });
  const finish = (name: string, r: { items: Item[]; unplaced: Unplaced[] }) => {
    let its = compact(r.items, manual), un = r.unplaced, res = auto ? [] : rs;
    if (auto) { const ins = insertRestraints(its, d, set); its = ins.items; res = ins.restraints; un = mergeUnplaced(un, ins.overflow); }
    cands.push({ name, items: its, unplaced: un, restraints: res, sc: layoutScore(its, un, res, set, d) });
  };
  for (const pref of ['short', 'long'] as const) {
    const how = pref === 'long' ? 'long side along the truck' : 'short side along the truck';
    for (const so of SORTS) finish(`${so.name}, ${how}`, pack(groups, d, { sort: so.fn, pref, fixed, obstacles: manual }));
    if (!fixed.length && !manual.length) finish(`row by row, ${how}`, rowPack(groups, d, pref));
  }
  const best = cands.reduce((a, b) => (b.sc.score < a.sc.score ? b : a));
  const tried = cands.filter((c) => !c.current).length;
  return { best: best.current ? null : best, tried, before, locked: fixed.length, withRestraints: auto };
}

/**
 * Turn a stack 90° about its center. If that spot is taken it slides to the nearest clear spot (up to 6 ft away), then
 * to the first free spot in the truck; `nofit` when it can't sit turned anywhere (it is turned anyway and flagged).
 */
export function rotateItem(items: Item[], uid: string, d: Dims, obs: Box[]) {
  const it = items.find((o) => o.uid === uid)!;
  const l = it.w, w = it.l;
  const others: Box[] = [...items.filter((o) => o.uid !== uid), ...obs];
  const cX = (x: number) => Math.max(0, Math.min(Math.max(0, d.length - l), x)), cY = (y: number) => Math.max(0, Math.min(Math.max(0, d.width - w), y));
  const free = (x: number, y: number) => !others.some((o) => hit(x, y, l, w, o));
  const x0 = cX(Math.round(it.x + it.l / 2 - l / 2)), y0 = cY(Math.round(it.y + it.w / 2 - w / 2));
  let bx = x0, by = y0, how: 'here' | 'slid' | 'moved' | 'nofit' = free(x0, y0) ? 'here' : 'nofit';
  for (let r = 1; how === 'nofit' && r <= 72; r++)
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) {
      const x = cX(x0 + dx), y = cY(y0 + dy);
      if (free(x, y)) { bx = x; by = y; how = 'slid'; break; }
    }
  if (how === 'nofit') { const sp = findSpot(others, it, d, 'fixed', [l, w]); if (sp) { bx = sp.x; by = sp.y; how = 'moved'; } }
  return { items: items.map((o) => (o.uid === uid ? { ...o, x: bx, y: by, l, w } : o)), how, x: bx };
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
export function problems(items: Item[], d: Dims, rs: Restraint[] = [], set: RestraintSettings = DEFAULT_RS) {
  const bad = new Set<string>();
  for (const it of items) for (const r of rs) if (it.x < r.x + thick(r, set) - 0.01 && it.x + it.l > r.x + 0.01) { bad.add(it.uid); bad.add(r.uid); }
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
