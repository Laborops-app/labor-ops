'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Banner } from '@/components/ui';
import { show, askConfirm } from '@/components/Toasts';
import {
  allCases, copyOf, findSpot, ftin, heat, hit, kLb, lbs, newUid, pack, perStack, problems, r1, rowWeights, sameCase, sameStack, shade, snapPos, totals,
  DEFAULT_RS, DEFAULT_SPEC, DEFAULT_ETRACK, autoRestrain, baseZ, geo, heightOk, layoutScore, mergeUnplaced, obstacles, optimize, removeRestraints, rotateItem,
  simulate, specOfTruck, strapHeight, thick, tiedownsNeeded, tiedownsOn,
  type CaseType, type Department, type Dims, type Item, type Plan, type Restraint, type RestraintSettings, type RoadTest, type Truck, type TruckSpec, type Unplaced,
} from '@/lib/truckPack';

type Snap = { items: Item[]; unplaced: Unplaced[]; dims: Dims; truckId: string | null; truckName: string; restraints: Restraint[]; rset: RestraintSettings; spec: TruckSpec };
type Ghost = { mode: 'place' | 'stack' | 'restraint'; uid?: string; x: number; y: number; l: number; w: number; ok: boolean; q?: number };
type OptInfo = { tried: number; name: string; before: ReturnType<typeof layoutScore>; after: ReturnType<typeof layoutScore>; locked: number; withRestraints: boolean };
type Cam = { yaw: number; pitch: number; zoom: number; panX: number; panY: number };
const CAM0: Cam = { yaw: 20, pitch: 58, zoom: 1, panX: 0, panY: 0 };
const VIEWS = [
  { k: 'corner', label: 'Corner', yaw: 20, pitch: 58, desc: 'from the rear doors, driver side' },
  { k: 'doors', label: 'From the doors', yaw: 90, pitch: 62, desc: 'looking in from the rear doors' },
  { k: 'driver', label: 'Driver side', yaw: 0, pitch: 78, desc: 'from the driver side' },
  { k: 'curb', label: 'Curb side', yaw: 180, pitch: 78, desc: 'from the curb side' },
  { k: 'nose', label: 'From the nose', yaw: -90, pitch: 62, desc: 'looking back from the nose' },
  { k: 'top', label: 'Top', yaw: 0, pitch: 0, desc: 'straight down' },
];
const RLABEL = { bar: 'Load bar', strap: 'Ratchet strap' } as const;
const KIND_LABEL = { box: 'Box trailers & trucks', flat: 'Flatbeds', step: 'Drop decks' } as const;
const SIM_LABEL: Record<RoadTest, string> = { brake: 'Hard brake', accel: 'Hard acceleration', turn: 'Sharp right turn' };
const NO_DEPT: Department = { id: '', key: null, name: 'No department', color: '#9AA7B8', sort: 999 };
type Ev = { id: string; name: string; start_date: string | null };
type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

const CAT_LABEL = (c: string) => (c === 'custom' ? 'Custom cases' : c);
const fileName = (name: string) => `${name.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'load-plan'}-truck-pack.pdf`;

export default function TruckPackEditor({ initial, trucks: trucks0, cases: cases0, departments: depts0 = [], onSaved }: {
  initial: Plan; trucks: Truck[]; cases: CaseType[]; departments?: Department[]; onSaved?: (p: Plan) => void;
}) {
  const id = initial.id;
  // ---- persisted state
  const [name, setName] = useState(initial.name);
  const [eventId, setEventId] = useState<string | null>(initial.eventId);
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [snap, setSnap] = useState<Snap>({
    items: initial.items, unplaced: initial.unplaced, truckId: initial.truckId, truckName: initial.truckName,
    dims: { length: initial.length, width: initial.width, height: initial.height, payload: initial.payload },
    restraints: initial.restraints ?? [], rset: { ...DEFAULT_RS, ...(initial.restraintSettings ?? {}) },
    spec: { ...DEFAULT_SPEC, ...(initial.truckSpec ?? {}) },
  });
  const { items, unplaced, dims, restraints, rset, spec } = snap;
  /** the usable space: walls or open deck, drop-deck zones, E-track */
  const g = useMemo(() => geo(dims, spec), [dims, spec]);
  const th = (r: Restraint) => thick(r, rset, g);
  // ---- library
  const [cases, setCases] = useState(cases0);
  const [trucks] = useState(trucks0);
  const [events, setEvents] = useState<Ev[]>([]);
  const [depts, setDepts] = useState<Department[]>(depts0);
  const [deptFilter, setDeptFilter] = useState('');
  const [newDept, setNewDept] = useState<string | null>(null);
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({});
  const [sim, setSim] = useState<RoadTest | null>(null);
  // ---- view state
  const [sel, setSel] = useState<string | null>(null);
  const [view, setView] = useState<'plan' | '3d'>('plan');
  const [colorBy, setColorBy] = useState<'type' | 'dept' | 'weight'>('type');
  const [zoom, setZoom] = useState(1);
  const [autoStack, setAutoStack] = useState(true);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [msg, setMsg] = useState('Drag cases from the library onto the plan, or press + to place them automatically.');
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [conflict, setConflict] = useState<{ message: string; plan: Plan | null } | null>(null);
  const [wrapW, setWrapW] = useState(900);
  const [custom, setCustom] = useState({ name: '', w: '24', l: '36', h: '24', lb: '150', stackable: true, cart: false });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [selR, setSelR] = useState<string | null>(null);
  const [dropRot, setDropRot] = useState(false);
  const [opt, setOpt] = useState<OptInfo | null>(null);
  const [cam, setCam] = useState<Cam>(CAM0);
  const [camMode, setCamMode] = useState<'orbit' | 'pan'>('orbit');
  const [walls, setWalls] = useState(true);

  // ---- undo / redo
  const past = useRef<Snap[]>([]);
  const future = useRef<Snap[]>([]);
  const [, bump] = useState(0);
  const commit = (next: Partial<Snap>, note?: string) => {
    past.current.push(snap);
    if (past.current.length > 60) past.current.shift();
    future.current = [];
    setSnap({ ...snap, ...next });
    if (note) setMsg(note);
    setSim(null);
    touch();
  };
  const undo = () => { const p = past.current.pop(); if (!p) return; future.current.push(snap); setSnap(p); setSel(null); touch(); setMsg('Undone.'); };
  const redo = () => { const f = future.current.pop(); if (!f) return; past.current.push(snap); setSnap(f); setSel(null); touch(); setMsg('Redone.'); };

  // ---- autosave (debounced; one save at a time; a save from an older version is refused by the server)
  const version = useRef(initial.version);
  const latest = useRef({ name, eventId, notes, snap });
  latest.current = { name, eventId, notes, snap };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const dirty = useRef(false);
  const touch = () => {
    dirty.current = true;
    setSaveState((s) => (s === 'conflict' ? s : 'dirty'));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save(); }, 1200);
    bump((n) => n + 1);
  };
  const save = async (): Promise<void> => {
    if (saving.current) { again.current = true; return saving.current; }
    if (!dirty.current || conflictRef.current) return;
    dirty.current = false;
    const s = latest.current;
    setSaveState('saving');
    saving.current = (async () => {
      try {
        const r = await api<{ plan: Plan }>(`/api/truck-pack/plans/${id}`, {
          method: 'PUT',
          body: {
            name: s.name.trim() || 'Untitled load plan', eventId: s.eventId, truckId: s.snap.truckId, truckName: s.snap.truckName,
            length: s.snap.dims.length, width: s.snap.dims.width, height: s.snap.dims.height, payload: s.snap.dims.payload,
            items: s.snap.items, unplaced: s.snap.unplaced, notes: s.notes || null, version: version.current,
            restraints: s.snap.restraints, restraintSettings: s.snap.rset, truckSpec: s.snap.spec,
          },
        });
        version.current = r.plan.version;
        setSaveState(dirty.current ? 'dirty' : 'saved');
        setError('');
        onSaved?.(r.plan);
      } catch (e) {
        dirty.current = true;
        if (e instanceof ApiError && e.status === 409) {
          conflictRef.current = true;
          setConflict({ message: e.message, plan: (e.data?.plan as Plan) ?? null });
          setSaveState('conflict');
        } else {
          setSaveState('error');
          setError((e as Error).message);
        }
      } finally {
        saving.current = null;
        if (again.current) { again.current = false; if (dirty.current && !conflictRef.current) void save(); }
      }
    })();
    return saving.current;
  };
  const conflictRef = useRef(false);
  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (saving.current) await saving.current;
    if (dirty.current) await save();
  };
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  useEffect(() => { api<{ events: Ev[] }>('/api/events').then((r) => setEvents(r.events)).catch(() => {}); }, []);

  const resolveConflict = (keepMine: boolean) => {
    const theirs = conflict?.plan;
    conflictRef.current = false;
    setConflict(null);
    if (!theirs) return;
    version.current = theirs.version;
    if (keepMine) { dirty.current = true; void save(); return; }
    dirty.current = false;
    past.current = []; future.current = [];
    setName(theirs.name); setEventId(theirs.eventId); setNotes(theirs.notes ?? '');
    setSnap({ items: theirs.items, unplaced: theirs.unplaced, truckId: theirs.truckId, truckName: theirs.truckName, dims: { length: theirs.length, width: theirs.width, height: theirs.height, payload: theirs.payload },
      restraints: theirs.restraints ?? [], rset: { ...DEFAULT_RS, ...(theirs.restraintSettings ?? {}) }, spec: { ...DEFAULT_SPEC, ...(theirs.truckSpec ?? {}) } });
    setOpt(null);
    setSaveState('saved');
    setMsg('Loaded the latest saved version.');
  };

  // ---- size the drawing to the space available
  const wrapRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWrapW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const avail = Math.max(520, wrapW - 24);
  const s = (avail / dims.length) * zoom;
  const fw = Math.round(dims.length * s), fh = Math.round(g.width * s);

  // ---- derived
  const obs = useMemo(() => obstacles(restraints, rset, g), [restraints, rset, g]);
  const bad = useMemo(() => problems(items, g, restraints, rset), [items, g, restraints, rset]);
  const loss = useMemo(() => {
    const len = restraints.reduce((n, r) => n + thick(r, rset, g), 0);
    const usedAll = Math.max(items.reduce((m, it) => Math.max(m, it.x + it.l), 0), restraints.reduce((m, r) => Math.max(m, r.x + thick(r, rset, g)), 0));
    const floor = items.reduce((n, it) => n + it.l * it.w, 0);
    const gap = Math.max(0, usedAll * g.width - floor - len * g.width) / 144;
    return { len, bars: restraints.filter((r) => r.kind === 'bar').length, straps: restraints.filter((r) => r.kind === 'strap').length, sqft: (len * g.width) / 144, cuft: (len * g.width * dims.height) / 1728, gap, usedAll };
  }, [items, restraints, rset, g, dims.height]);
  const t = useMemo(() => totals(items, g), [items, g]);
  // ---- departments and securement
  const deptOf = (id?: string | null) => depts.find((d) => d.id === id) ?? NO_DEPT;
  const deptOrder = rset.keepDept !== false && depts.length ? depts.map((d) => d.id) : undefined;
  const ties = useMemo(() => new Map(g.open ? items.map((it) => [it.uid, { need: tiedownsNeeded(it), ...tiedownsOn(it, items, restraints, g) }]) : []), [items, restraints, g]);
  const short = [...ties.values()].filter((x) => x.have < x.need);
  const nStraps = loss.straps, wll = rset.wll ?? 3333, wllOk = !g.open || !t.weight || nStraps * wll >= t.weight / 2;
  const anchorIssue = !g.open && nStraps > 0 && !g.rails.length;
  const road = useMemo(() => (sim ? simulate(sim, items, restraints, rset, g) : null), [sim, items, restraints, rset, g]);
  const deptSummary = useMemo(() => {
    const m = new Map<string, { n: number; lb: number; x0: number; x1: number }>();
    for (const it of items) {
      const k = it.dept ?? '', o = m.get(k) ?? { n: 0, lb: 0, x0: Infinity, x1: 0 };
      o.n += it.q; o.lb += it.q * it.lb; o.x0 = Math.min(o.x0, it.x); o.x1 = Math.max(o.x1, it.x + it.l);
      m.set(k, o);
    }
    return [...depts, NO_DEPT].filter((d) => m.has(d.id)).map((d) => ({ d, ...m.get(d.id)! }));
  }, [items, depts]);
  const rows = useMemo(() => [...items].sort((a, b) => a.x - b.x || a.y - b.y), [items]);
  const order = useMemo(() => new Map(rows.map((it, i) => [it.uid, i + 1])), [rows]);
  const rw = useMemo(() => rowWeights(items, dims.length), [items, dims.length]);
  const maxRow = Math.max(1, ...rw);
  const dens = (it: Item) => (it.q * it.lb) / ((it.l * it.w) / 144);
  const maxDens = Math.max(1, ...items.map(dens));
  const colorOf = (it: Item) => (colorBy === 'weight' ? heat(dens(it) / maxDens) : colorBy === 'dept' ? deptOf(it.dept).color : it.color);
  const unplacedCount = unplaced.reduce((n, u) => n + u.count, 0);
  const over = t.weight > dims.payload;
  const selItem = items.find((i) => i.uid === sel) ?? null;
  const selRes = restraints.find((r) => r.uid === selR) ?? null;
  const pick = (uid: string | null, isR = false) => { if (isR) { setSelR(uid); setSel(null); } else { setSel(uid); setSelR(null); } };
  const countFor = (k: CaseType) => items.reduce((n, it) => n + (sameCase(it, copyOf(k)) ? it.q : 0), 0) + unplaced.reduce((n, u) => n + (sameCase(u, copyOf(k)) ? u.count : 0), 0);

  // ---- placing and removing
  const addCase = (k: CaseType) => {
    const c = copyOf(k);
    if (c.ch > dims.height) return setMsg(`${k.name} is taller than the ${g.open ? 'legal freight height' : 'ceiling'} (${dims.height}").`);
    if (autoStack && perStack(c, dims.height) > 1) {
      const st = items.find((o) => sameStack(o, c) && o.q < perStack(o, dims.height) && heightOk(g, o.x, o.l, (o.q + 1) * o.ch));
      if (st) { setSel(st.uid); return commit({ items: items.map((o) => (o.uid === st.uid ? { ...o, q: o.q + 1 } : o)) }, `Stacked ${k.name}, now ${st.q + 1} high.`); }
    }
    const sp = findSpot([...items, ...obs], c, g, dropRot ? 'long' : 'short', undefined, c.ch);
    setOpt(null);
    if (!sp) {
      const u = unplaced.find((x) => sameCase(x, c));
      return commit({ unplaced: u ? unplaced.map((x) => (x === u ? { ...x, count: x.count + 1 } : x)) : [...unplaced, { ...c, count: 1 }] }, `No floor space left. ${k.name} added to the won’t-fit list.`);
    }
    const it: Item = { ...c, uid: newUid(), ...sp, q: 1 };
    pick(it.uid);
    commit({ items: [...items, it] }, `Loaded ${k.name} at ${ftin(sp.x)} from the nose.`);
  };
  const removeOne = (k: CaseType) => {
    const c = copyOf(k);
    const u = unplaced.find((x) => sameCase(x, c));
    if (u) return commit({ unplaced: u.count > 1 ? unplaced.map((x) => (x === u ? { ...x, count: x.count - 1 } : x)) : unplaced.filter((x) => x !== u) });
    const last = items.filter((o) => sameCase(o, c)).sort((a, b) => b.x - a.x || b.y - a.y)[0];
    if (!last) return;
    if (last.q > 1) commit({ items: items.map((o) => (o.uid === last.uid ? { ...o, q: o.q - 1 } : o)) });
    else { if (sel === last.uid) setSel(null); commit({ items: items.filter((o) => o.uid !== last.uid) }); }
  };
  const patchSel = (fn: (o: Item) => Item | null, note?: string) => {
    if (!selItem) return;
    const n = fn(selItem);
    if (!n) setSel(null);
    setOpt(null);
    commit({ items: n ? items.map((o) => (o.uid === selItem.uid ? n : o)) : items.filter((o) => o.uid !== selItem.uid) }, note);
  };
  const repack = (d: Dims, extra: Partial<Snap> = {}, note = 'Auto-packed: big footprints first, heaviest toward the nose.') => {
    const sameTruck = d === dims && !extra.spec;
    const gg = geo(d, extra.spec ?? spec);
    const fixed = sameTruck ? items.filter((o) => o.locked) : [];
    const auto = rset.auto && (gg.open || rset.barEvery > 0 || rset.strapEvery > 0);
    const keepR = sameTruck && !auto ? restraints : [];
    const r = pack(allCases(items.filter((o) => !fixed.includes(o)), unplaced), gg, { fixed, obstacles: obstacles(keepR, rset, gg), deptOrder });
    let its = sameTruck ? r.items : r.items.map(({ locked: _l, ...o }) => o), un = r.unplaced, res = keepR;
    if (auto) { const ins = autoRestrain(its, gg, rset); its = ins.items; res = ins.restraints; un = mergeUnplaced(un, ins.overflow); }
    const n = un.reduce((x, u) => x + u.count, 0);
    pick(null); setOpt(null);
    commit({ items: its, unplaced: un, restraints: res, dims: d, ...extra }, `${note}${auto ? ` ${res.length} ${gg.open ? 'tiedowns' : 'straps/bars'} added.` : ''} ${n ? `${n} case${n === 1 ? '' : 's'} won’t fit.` : 'Everything fits.'}`);
  };
  const runOptimize = () => {
    const r = optimize(items, unplaced, restraints, rset, g, deptOrder);
    if (!r.best) { setOpt(null); setMsg(`Optimize tried ${r.tried} layouts and none beat yours: it’s already as tight and balanced as it gets.`); return; }
    pick(null);
    commit({ items: r.best.items, unplaced: r.best.unplaced, restraints: r.best.restraints }, `Optimized: best of ${r.tried} layouts.`);
    setOpt({ tried: r.tried, name: r.best.name, before: r.before, after: r.best.sc, locked: r.locked, withRestraints: r.withRestraints });
  };
  const rotate = (uid: string) => {
    const it = items.find((o) => o.uid === uid);
    if (!it) return;
    if (it.locked) return setMsg(`Unlock ${it.name} to rotate it.`);
    const r = rotateItem(items, uid, g, obs);
    pick(uid); setOpt(null);
    commit({ items: r.items }, r.how === 'here' ? `Rotated ${it.name} 90°.` : r.how === 'slid' ? `Rotated ${it.name} 90° and slid it to the nearest clear spot.`
      : r.how === 'moved' ? `Rotated ${it.name} 90°. No room where it was, so it moved to the first free spot, ${ftin(r.x)} from the nose.`
      : `Rotated ${it.name} 90°, but it doesn’t fit turned that way anywhere. It’s marked red: rotate it back or make room.`);
  };
  const toggleLock = (uid: string) => {
    const it = items.find((o) => o.uid === uid);
    if (!it) return;
    pick(uid);
    commit({ items: items.map((o) => (o.uid === uid ? { ...o, locked: !o.locked } : o)) }, it.locked ? `Unlocked ${it.name}.` : `Locked ${it.name} in place. Auto-pack and Optimize work around it.`);
  };
  // ---- straps and load bars
  const addRestraint = (kind: Restraint['kind'], at?: number) => {
    if (kind === 'bar' && g.open) return setMsg('Load bars brace between walls, so they’re for box trailers and trucks. Use straps over the load on an open deck.');
    const tk = thick({ uid: '', kind, x: 0 }, rset, g);
    let x0 = at;
    if (x0 == null && g.open) {
      // over the first stack that's short of tiedowns, clear of the straps already there
      const it = [...items].sort((a, b) => a.x - b.x).find((o) => { const tt = ties.get(o.uid); return tt && tt.have < tt.need; });
      if (it) x0 = [0.5, 0.25, 0.75, 0.1, 0.9].map((f) => Math.round(it.x + f * it.l)).find((c) => !restraints.some((r) => Math.abs(r.x - c) < 4)) ?? Math.round(it.x + it.l / 2);
    }
    const x = Math.max(0, Math.min(dims.length - tk, Math.round(x0 ?? items.reduce((m, it) => Math.max(m, it.x + it.l), 0))));
    const r: Restraint = { uid: newUid(), kind, x };
    pick(r.uid, true); setOpt(null);
    commit({ restraints: [...restraints, r] }, g.open ? `Tiedown strap added over the load ${ftin(x)} from the nose. Drag it along the deck to move it.`
      : `${RLABEL[kind]} added ${ftin(x)} from the nose. Drag it along the truck to move it.${kind === 'strap' && !g.rails.length ? ' This truck has no E-track set, so the strap has nothing to hook into.' : ''}`);
  };
  const placeRestraints = () => {
    if (!g.open && !rset.barEvery && !rset.strapEvery) return setMsg('Set how often a load bar or strap goes in (feet) first.');
    const ins = autoRestrain(removeRestraints(items, restraints, rset, g), g, rset);
    const nb = ins.restraints.filter((r) => r.kind === 'bar').length, ns = ins.restraints.length - nb;
    pick(null); setOpt(null);
    commit({ items: ins.items, restraints: ins.restraints, unplaced: mergeUnplaced(unplaced, ins.overflow) }, g.open
      ? `Placed ${ns} tiedown strap${ns === 1 ? '' : 's'}: the FMCSA minimum count over every stack.`
      : `Placed ${nb} load bar${nb === 1 ? '' : 's'} and ${ns} strap${ns === 1 ? '' : 's'} between rows.${ins.overflow.length ? ' Some cases no longer fit.' : ''}`);
  };
  const clearRestraints = () => { pick(null); setOpt(null); commit({ items: removeRestraints(items, restraints, rset, g), restraints: [] }, g.open ? 'Tiedowns removed.' : 'Straps and load bars removed; the gaps they left are closed up.'); };
  const setSpec = (next: Partial<TruckSpec>, note: string) => commit({ spec: { ...spec, ...next } }, note);
  const setRail = (i: number, v: string) => {
    const n = Number(v);
    if (!(n >= 0) || v === '') return;
    const et = { ...DEFAULT_ETRACK, ...(spec.etrack ?? {}) }, rails = [0, 1, 2].map((j) => (j === i ? n : et.rails[j] ?? 0)).filter((h) => h > 0);
    if (rails.join() === et.rails.join()) return;
    setSpec({ etrack: { ...et, rails } }, rails.length ? `E-track rails at ${rails.join('", ')}". Straps hook into the rail nearest two thirds of the row height.` : 'No E-track rails: straps have nothing to hook into.');
  };
  const setEt = (k: 'vEvery' | 'depth', v: string) => {
    const n = Number(v);
    const et = { ...DEFAULT_ETRACK, ...(spec.etrack ?? {}) };
    if (!(n >= 0) || v === '' || n === et[k]) return;
    setSpec({ etrack: { ...et, [k]: Math.min(k === 'depth' ? 6 : 60, n) } }, k === 'depth' ? `Surface-mount track narrows the floor by ${r1(n * 2)}". Press Auto-pack to repack around it.` : n ? `Vertical E-track every ${n} ft.` : 'No vertical E-track.');
  };
  const setRs = (k: keyof RestraintSettings, v: string) => {
    if (k === 'auto' || k === 'headboard' || k === 'keepDept') return;
    if (k === 'wll') { const n = Number(v); if (n > 0 && n !== rset.wll) commit({ rset: { ...rset, wll: Math.min(50000, n) } }, `Each tiedown is rated ${lbs(n)} lb.`); return; }
    const n = Number(v);
    if (!(n >= 0) || v === '') return;
    const val = k === 'barT' || k === 'strapT' ? Math.max(0.25, Math.min(12, n)) : Math.min(60, n);
    if (val === rset[k]) return;
    commit({ rset: { ...rset, [k]: val } }, k === 'barT' || k === 'strapT' ? 'Thickness changed. Press “Place between rows now” to re-space the load.' : 'Spacing changed. Press “Place between rows now”, Auto-pack or Optimize to apply it.');
  };
  const switchTruck = (tid: string) => {
    const tr = trucks.find((x) => x.id === tid);
    if (!tr) return;
    repack({ length: tr.length, width: tr.width, height: tr.height, payload: tr.payload }, { truckId: tr.id, truckName: tr.name, spec: specOfTruck(tr) }, `Switched to ${tr.name} and repacked.`);
  };
  const setDim = (k: keyof Dims, v: string) => {
    const n = Number(v);
    if (!(n > 0)) return;
    commit({ dims: { ...dims, [k]: k === 'payload' ? Math.round(n) : n } }, k === 'payload' ? undefined : `${g.open ? 'Deck' : 'Inside'} size changed for this plan. Press Auto-pack to repack.`);
  };
  const setUpper = (k: 'upL' | 'upH', v: string) => {
    const n = Number(v);
    if (!(n >= 12) || n === (k === 'upL' ? g.upL : g.upH)) return;
    setSpec({ [k]: n }, k === 'upL' ? `Upper deck is ${ftin(n)} long. Press Auto-pack to repack.` : `Upper deck takes freight up to ${r1(n)}".`);
  };
  /** Change which department one stack goes on the truck for. */
  const setStackDept = (dept: string) => patchSel((o) => ({ ...o, dept: dept || null }), `${selItem?.name} now loads with ${deptOf(dept || null).name}.`);

  // ---- departments (saved to the company library)
  const cycleDept = async (k: CaseType) => {
    if (!depts.length) return;
    const i = depts.findIndex((d) => d.id === k.departmentId), next = depts[(i + 1) % depts.length];
    try {
      const r = await api<{ caseType: CaseType }>(`/api/truck-pack/case-types/${k.id}`, { method: 'PATCH', body: { departmentId: next.id } });
      setCases((cs) => cs.map((x) => (x.id === k.id ? r.caseType : x)));
      setMsg(`${k.name} now belongs to ${next.name}. Cases already on this plan keep their department; change one in Selected case.`);
    } catch (e) { setError((e as Error).message); }
  };
  const addDept = async () => {
    const nm = (newDept ?? '').trim();
    if (!nm) return setError('Give the department a name.');
    try {
      const r = await api<{ department: Department }>('/api/truck-pack/departments', { body: { name: nm } });
      setDepts((ds) => [...ds, r.department]);
      setNewDept(null); setDeptFilter(r.department.id);
      setMsg(`Added ${nm}. Click a case’s department dot to move it there.`);
    } catch (e) { setError((e as Error).message); }
  };

  // ---- library edits (saved to the company library; this plan's copies follow)
  const saveWeight = async (k: CaseType, v: string) => {
    const lb = Number(v);
    if (!(lb >= 0) || v === '' || lb === k.weight) return;
    try {
      const r = await api<{ caseType: CaseType }>(`/api/truck-pack/case-types/${k.id}`, { method: 'PATCH', body: { weight: lb } });
      setCases((cs) => cs.map((x) => (x.id === k.id ? r.caseType : x)));
      if (items.some((o) => o.caseTypeId === k.id) || unplaced.some((o) => o.caseTypeId === k.id))
        commit({ items: items.map((o) => (o.caseTypeId === k.id ? { ...o, lb } : o)), unplaced: unplaced.map((o) => (o.caseTypeId === k.id ? { ...o, lb } : o)) }, `${k.name} now weighs ${lbs(lb)} lb.`);
    } catch (e) { setError((e as Error).message); }
  };
  const addCustom = async () => {
    const w = Number(custom.w), l = Number(custom.l), h = Number(custom.h), lb = Number(custom.lb);
    if (!custom.name.trim()) return setError('Give the custom case a name.');
    if (!(w > 0 && l > 0 && h > 0)) return setError('Enter the width, length and height in inches.');
    if (!(lb >= 0) || custom.lb === '') return setError('Enter the weight in pounds (0 if you don’t know it yet).');
    try {
      const r = await api<{ caseType: CaseType }>('/api/truck-pack/case-types', { body: { name: custom.name.trim(), width: w, length: l, height: h, weight: lb, stackable: custom.stackable, cart: custom.cart } });
      setCases((cs) => [...cs, r.caseType]);
      setCustom({ ...custom, name: '' });
      setError('');
      setMsg(`Added ${r.caseType.name} to your case library.`);
    } catch (e) { setError((e as Error).message); }
  };

  // ---- dragging cases already on the floor (pointer events: mouse, pen and touch)
  const drag = useRef<{ uid: string; ox: number; oy: number; before: Snap; moved: boolean; restraint?: boolean } | null>(null);
  const onBandDown = (r: Restraint, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const floor = e.currentTarget.parentElement!;
    const rect = floor.getBoundingClientRect(), k = dims.length / rect.width;
    drag.current = { uid: r.uid, ox: (e.clientX - rect.left) * k - r.x, oy: 0, before: snap, moved: false, restraint: true };
    try { floor.setPointerCapture(e.pointerId); } catch { /* old browser */ }
    pick(r.uid, true);
  };
  const onItemDown = (it: Item, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (it.locked) { pick(it.uid); setMsg(`${it.name} is locked in place. Unlock it (L, or the lock button) to move it.`); return; }
    const floor = e.currentTarget.parentElement!;
    const r = floor.getBoundingClientRect(), k = dims.length / r.width;
    drag.current = { uid: it.uid, ox: (e.clientX - r.left) * k - it.x, oy: (e.clientY - r.top) * k - it.y, before: snap, moved: false };
    try { floor.setPointerCapture(e.pointerId); } catch { /* old browser */ }
    pick(it.uid);
    setDragging(it.uid);
  };
  const onFloorMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect(), k = dims.length / r.width;
    if (d.restraint) {
      const cur = restraints.find((o) => o.uid === d.uid);
      if (!cur) return;
      const tk = th(cur);
      let nx = Math.round((e.clientX - r.left) * k - d.ox);
      if (tk > 0) for (const it of items) { if (Math.abs(it.x + it.l - nx) < 4) nx = it.x + it.l; if (Math.abs(it.x - tk - nx) < 4) nx = it.x - tk; }
      nx = Math.max(0, Math.min(dims.length - tk, nx));
      if (nx === cur.x) return;
      d.moved = true;
      setSnap((sn) => ({ ...sn, restraints: sn.restraints.map((o) => (o.uid === d.uid ? { ...o, x: nx } : o)) }));
      return;
    }
    const it = items.find((o) => o.uid === d.uid);
    if (!it) return;
    const p = snapPos((e.clientX - r.left) * k - d.ox, (e.clientY - r.top) * k - d.oy, it.l, it.w, [...items, ...obs], g, it.uid);
    if (p.x === it.x && p.y === it.y) return;
    d.moved = true;
    setSnap((sn) => ({ ...sn, items: sn.items.map((o) => (o.uid === d.uid ? { ...o, x: p.x, y: p.y } : o)) }));
  };
  const onFloorUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(null);
    if (d.moved) { past.current.push(d.before); future.current = []; touch(); setOpt(null); }
  };
  const onItemKey = (it: Item, e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 12 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv) {
      e.preventDefault();
      if (it.locked) return setMsg(`${it.name} is locked in place.`);
      const x = Math.max(0, Math.min(dims.length - it.l, it.x + mv[0])), y = Math.max(0, Math.min(g.width - it.w, it.y + mv[1]));
      commit({ items: items.map((o) => (o.uid === it.uid ? { ...o, x, y } : o)) });
    } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setSel(null); commit({ items: items.filter((o) => o.uid !== it.uid) }, `Removed ${it.name}.`); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); rotate(it.uid); }
    else if (e.key === 'l' || e.key === 'L') { e.preventDefault(); toggleLock(it.uid); }
  };
  const onBandKey = (r: Restraint, e: React.KeyboardEvent) => {
    const tk = th(r);
    const mv = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (mv) { e.preventDefault(); commit({ restraints: restraints.map((o) => (o.uid === r.uid ? { ...o, x: Math.max(0, Math.min(dims.length - tk, o.x + mv * (e.shiftKey ? 12 : 1))) } : o)) }); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setSelR(null); commit({ restraints: restraints.filter((o) => o.uid !== r.uid) }, `${RLABEL[r.kind]} removed.`); }
  };

  // ---- drag and drop from the library (HTML drag and drop; + still works everywhere, phones included)
  const dnd = useRef<CaseType | null>(null);
  const dndR = useRef<Restraint['kind'] | null>(null);
  const onBandDragStart = (kind: Restraint['kind'], e: React.DragEvent) => {
    dndR.current = kind; dnd.current = null;
    try { e.dataTransfer.setData('text/plain', `laborops-restraint:${kind}`); e.dataTransfer.effectAllowed = 'copy'; } catch { /* ignore */ }
    if (view !== 'plan') setView('plan');
  };
  const onLibDragStart = (k: CaseType, e: React.DragEvent) => {
    dnd.current = k; dndR.current = null;
    try { e.dataTransfer.setData('text/plain', `laborops-case:${k.id}`); e.dataTransfer.effectAllowed = 'copy'; } catch { /* ignore */ }
    if (view !== 'plan') setView('plan');
  };
  const onFloorDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    const k = dnd.current, kr = dndR.current;
    if (!k && !kr) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const r = e.currentTarget.getBoundingClientRect(), sc = dims.length / r.width;
    const px = (e.clientX - r.left) * sc, py = (e.clientY - r.top) * sc;
    if (kr) {
      const tk = thick({ uid: '', kind: kr, x: 0 }, rset, g);
      let rx = Math.round(px - tk / 2);
      if (tk > 0) for (const it of items) if (Math.abs(it.x + it.l - rx) < 6) rx = it.x + it.l;
      rx = Math.max(0, Math.min(dims.length - tk, rx));
      const ok = (kr === 'strap' || !g.open) && (tk === 0 || !items.some((o) => hit(rx, 0, tk, g.width, o)));
      if (!(ghost && ghost.mode === 'restraint' && ghost.x === rx && ghost.ok === ok)) setGhost({ mode: 'restraint', x: rx, y: 0, l: tk, w: g.width, ok });
      return;
    }
    const c = copyOf(k!);
    let gh: Ghost | null = null;
    if (perStack(c, dims.height) > 1) {
      const tg = items.find((o) => sameStack(o, c) && px >= o.x && px <= o.x + o.l && py >= o.y && py <= o.y + o.w && o.q < perStack(o, dims.height) && heightOk(g, o.x, o.l, (o.q + 1) * o.ch));
      if (tg) gh = { mode: 'stack', uid: tg.uid, x: tg.x, y: tg.y, l: tg.l, w: tg.w, ok: true, q: tg.q + 1 };
    }
    if (!gh) {
      const lo = Math.min(c.cw, c.cl), hi = Math.max(c.cw, c.cl);
      for (const [l, w] of lo === hi ? [[lo, hi]] : dropRot ? [[hi, lo], [lo, hi]] : [[lo, hi], [hi, lo]]) {
        const p = snapPos(px - l / 2, py - w / 2, l, w, [...items, ...obs], g);
        const ok = heightOk(g, p.x, l, c.ch) && l <= dims.length && w <= g.width && ![...items, ...obs].some((o) => hit(p.x, p.y, l, w, o));
        const cand: Ghost = { mode: 'place', x: p.x, y: p.y, l, w, ok };
        if (!gh || (ok && !gh.ok)) gh = cand;
        if (ok) break;
      }
    }
    if (gh && !(ghost && ghost.mode === gh.mode && ghost.x === gh.x && ghost.y === gh.y && ghost.l === gh.l && ghost.ok === gh.ok)) setGhost(gh);
  };
  const onFloorDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const k = dnd.current, kr = dndR.current;
    if (!k && !kr) return;
    e.preventDefault();
    dnd.current = null; dndR.current = null;
    const gh = ghost;
    setGhost(null);
    if (!gh) return;
    if (kr) { if (gh.mode === 'restraint') addRestraint(kr, gh.x); return; }
    if (!k) return;
    setOpt(null);
    if (gh.mode === 'stack' && gh.uid) { pick(gh.uid); return commit({ items: items.map((o) => (o.uid === gh.uid ? { ...o, q: o.q + 1 } : o)) }, `Stacked ${k.name}, now ${gh.q} high.`); }
    const it: Item = { ...copyOf(k), uid: newUid(), x: gh.x, y: gh.y, l: gh.l, w: gh.w, q: 1 };
    pick(it.uid);
    commit({ items: [...items, it] }, gh.ok ? `Dropped ${k.name} at ${ftin(gh.x)} from the nose.` : `Dropped ${k.name}, but it overlaps or doesn’t fit there. Drag it to a clear spot.`);
  };
  const onFloorDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if ((!dnd.current && !dndR.current) || !ghost) return;
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return;
    setGhost(null);
  };
  const onLibDragEnd = () => { dnd.current = null; dndR.current = null; setGhost(null); };

  // ---- 3D camera: drag to orbit, Shift-drag (or Pan mode) to slide
  const camDrag = useRef<{ x: number; y: number; c: Cam; pan: boolean; moved: boolean } | null>(null);
  const camMovedAt = useRef(0);
  const onCamDown = (e: React.PointerEvent) => { camDrag.current = { x: e.clientX, y: e.clientY, c: cam, pan: e.shiftKey || camMode === 'pan', moved: false }; };
  const onCamMove = (e: React.PointerEvent) => {
    const d = camDrag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    d.moved = true;
    setCam(d.pan ? { ...d.c, panX: d.c.panX + dx, panY: d.c.panY + dy } : { ...d.c, yaw: d.c.yaw + dx * 0.4, pitch: Math.max(0, Math.min(88, d.c.pitch - dy * 0.35)) });
  };
  const onCamUp = () => { if (camDrag.current?.moved) camMovedAt.current = Date.now(); camDrag.current = null; };
  const pick3d = (uid: string, isR = false) => { if (Date.now() - camMovedAt.current < 300) return; pick(uid, isR); };

  // ---- PDF
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      await flush();
      const res = await fetch(`/api/truck-pack/plans/${id}/pdf`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Could not make the PDF');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = fileName(name);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      show('Load sheet downloaded.');
    } catch (e) { setError((e as Error).message); } finally { setPdfBusy(false); }
  };

  // ---- library grouped by category; search matches every word against name, code, size, category and department
  const groups = useMemo(() => {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out: { cat: string; list: CaseType[] }[] = [];
    for (const k of cases) {
      if (deptFilter && k.departmentId !== deptFilter) continue;
      const hay = `${k.name} ${k.code} ${k.category} ${r1(k.width)}x${r1(k.length)} ${r1(k.width)} × ${r1(k.length)} ${deptOf(k.departmentId).name}`.toLowerCase();
      if (words.length && !words.every((w) => hay.includes(w))) continue;
      let g = out.find((x) => x.cat === k.category);
      if (!g) out.push((g = { cat: k.category, list: [] }));
      g.list.push(k);
    }
    return out;
  }, [cases, filter, deptFilter, depts]);
  const searching = !!filter.trim();
  const isOpenCat = (cat: string) => searching || (openCats[cat] ?? !!deptFilter);
  const nMatch = groups.reduce((n, gr) => n + gr.list.length, 0);

  const ticks = [];
  for (let f = 0; f * 12 <= dims.length; f++) ticks.push(f);
  const s3 = ((avail * 0.86) / dims.length) * zoom, fw3 = dims.length * s3, fh3 = g.width * s3, hh3 = dims.height * s3;
  const stateLabel = { saved: 'All changes saved', dirty: 'Unsaved changes…', saving: 'Saving…', error: 'Not saved', conflict: 'Not saved: changed elsewhere' }[saveState];

  return (
    <div className="tp">
      <div className="tp-bar">
        <input className="tp-title" value={name} onChange={(e) => { setName(e.target.value); touch(); }} aria-label="Load plan name" maxLength={120} />
        <span className={`tp-save ${saveState}`} aria-live="polite">{stateLabel}</span>
        <span className="tp-grow" />
        <label className="tp-inline">
          <span className="muted small">Truck</span>
          <select value={snap.truckId ?? ''} onChange={(e) => switchTruck(e.target.value)} aria-label="Truck">
            {!snap.truckId && <option value="">{snap.truckName}</option>}
            {(['box', 'flat', 'step'] as const).filter((kd) => trucks.some((tr) => (tr.kind ?? 'box') === kd)).map((kd) => (
              <optgroup key={kd} label={KIND_LABEL[kd]}>
                {trucks.filter((tr) => (tr.kind ?? 'box') === kd).map((tr) => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <button className="btn small" onClick={undo} disabled={!past.current.length} title="Undo">Undo</button>
        <button className="btn small" onClick={redo} disabled={!future.current.length} title="Redo">Redo</button>
        <button className="btn small primary tp-ico" onClick={runOptimize} title="Try many layouts and keep the tightest, best-balanced one"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" /></svg>Optimize</button>
        <button className="btn small" onClick={() => repack(dims)}>Auto-pack</button>
        <button className="btn small" disabled={!items.length && !unplaced.length} onClick={async () => { if (await askConfirm('Take every case off this truck?', { ok: 'Clear truck', danger: true })) { setSel(null); commit({ items: [], unplaced: [] }, 'Truck cleared. Undo brings it back.'); } }}>Clear</button>
        <button className="btn small" onClick={downloadPdf} disabled={pdfBusy}>{pdfBusy ? 'Making PDF…' : 'Download PDF'}</button>
      </div>

      {error && <Banner onClose={() => setError('')}>{error}</Banner>}
      {conflict && (
        <Banner kind="info">
          {conflict.message}{' '}
          <span className="row" style={{ marginTop: '.4rem' }}>
            <button className="btn small primary" onClick={() => resolveConflict(false)}>Load their version</button>
            <button className="btn small" onClick={() => resolveConflict(true)}>Keep mine (replace theirs)</button>
          </span>
        </Banner>
      )}

      <div className="tp-layout">
        {/* ---------------- Case library ---------------- */}
        <aside className="card tp-lib" aria-label="Case library">
          <div className="row space"><h2 style={{ margin: 0 }}>Case library</h2><Link className="small" href="/truck-pack?tab=library">Manage</Link></div>
          <p className="muted small" style={{ margin: '.3rem 0 .6rem' }}>W × L × H in inches. Drag a row onto the plan to drop it where you want, or press + to place it automatically. Drop on a matching stack to add to it.</p>
          <div className="tp-search">
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search: GT, 20.5, rack, KS28, lighting…" aria-label="Find a case" />
            {searching && <span className="muted small" aria-live="polite">{nMatch} match{nMatch === 1 ? '' : 'es'}{deptFilter ? ` in ${deptOf(deptFilter).name}` : ''}</span>}
          </div>
          <button type="button" className="tp-toggle" aria-pressed={autoStack} onClick={() => setAutoStack(!autoStack)}>
            <span>Auto-stack matching cases</span><span className={autoStack ? 'tp-pill on' : 'tp-pill'}>{autoStack ? 'On' : 'Off'}</span>
          </button>
          <button type="button" className="tp-toggle" aria-pressed={dropRot} onClick={() => { setDropRot(!dropRot); setMsg(dropRot ? 'New cases go on short side along the truck.' : 'New cases now go on turned 90°: long side along the truck.'); }} title="New cases go on the truck turned 90° (long side along the truck)">
            <span className="tp-ico"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>Place new cases turned 90°</span><span className={dropRot ? 'tp-pill on' : 'tp-pill'}>{dropRot ? 'On' : 'Off'}</span>
          </button>
          <h3 className="tp-cat">Departments</h3>
          <div className="tp-depts" role="group" aria-label="Show cases for a department">
            <button type="button" className={!deptFilter ? 'on' : ''} onClick={() => setDeptFilter('')}>All</button>
            {depts.map((d) => <button key={d.id} type="button" className={deptFilter === d.id ? 'on' : ''} onClick={() => setDeptFilter(deptFilter === d.id ? '' : d.id)}><i style={{ background: d.color }} />{d.name}</button>)}
            <button type="button" className="add" aria-expanded={newDept !== null} onClick={() => setNewDept(newDept === null ? '' : null)}>+ Group</button>
          </div>
          {newDept !== null && (
            <form className="row" style={{ gap: '.4rem' }} onSubmit={(e) => { e.preventDefault(); void addDept(); }}>
              <input value={newDept} onChange={(e) => setNewDept(e.target.value)} placeholder="e.g. Rigging, Backline, SFX" aria-label="New department name" maxLength={40} style={{ flex: '1 1 0', minWidth: 0 }} autoFocus />
              <button className="btn small primary">Add</button>
            </form>
          )}
          <button type="button" className="tp-toggle" aria-pressed={rset.keepDept !== false} onClick={() => commit({ rset: { ...rset, keepDept: rset.keepDept === false } }, rset.keepDept === false ? 'Auto-pack and Optimize now keep each department together, in the order above.' : 'Departments can mix on Auto-pack and Optimize.')}>
            <span>Keep departments together</span><span className={rset.keepDept !== false ? 'tp-pill on' : 'tp-pill'}>{rset.keepDept !== false ? 'On' : 'Off'}</span>
          </button>
          <div className="row space" style={{ marginTop: '.5rem' }}>
            <h3 className="tp-cat" style={{ margin: 0 }}>Cases</h3>
            {!searching && <span className="row" style={{ gap: '.3rem' }}>
              <button type="button" className="btn small ghost" onClick={() => setOpenCats(Object.fromEntries(groups.map((gr) => [gr.cat, true])))}>Open all</button>
              <button type="button" className="btn small ghost" onClick={() => setOpenCats({})}>Close all</button>
            </span>}
          </div>
          {groups.map((gr) => {
            const open = isOpenCat(gr.cat), loadedN = gr.list.reduce((n, k) => n + countFor(k), 0);
            return (
              <div key={gr.cat} className="tp-group">
                <button type="button" className="tp-ghead" aria-expanded={open} onClick={() => setOpenCats({ ...openCats, [gr.cat]: !open })}>
                  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? 'rotate(90deg)' : undefined }}><path d="m9 6 6 6-6 6" /></svg>
                  <span>{CAT_LABEL(gr.cat)}</span>
                  <small>{gr.list.length} type{gr.list.length === 1 ? '' : 's'}{loadedN ? ` · ${loadedN} on truck` : ''}</small>
                </button>
                {open && gr.list.map((k) => {
                  const n = countFor(k), sc = 22 / Math.max(k.width, k.length), dp = deptOf(k.departmentId);
                  return (
                    <div key={k.id} className="tp-case" draggable onDragStart={(e) => onLibDragStart(k, e)} onDragEnd={onLibDragEnd} title="Drag onto the plan">
                      <span className="tp-sw" aria-hidden="true"><span style={{ width: Math.round(k.length * sc), height: Math.round(k.width * sc), background: k.color, borderRadius: k.cart ? 4 : 2 }} /></span>
                      <span className="tp-case-main">
                        <span className="tp-case-name" title={k.name}>{k.name}</span>
                        <span className="tp-case-meta">
                          <span>{r1(k.width)} × {r1(k.length)} × {r1(k.height)}&quot;{k.sizeEstimated ? ' *' : ''}</span>
                          <label className="tp-lb">
                            <input type="number" min={0} step="any" defaultValue={k.weight} key={`${k.id}:${k.weight}`} aria-label={`Weight of one ${k.name} in pounds`}
                              onBlur={(e) => saveWeight(k, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                            lb{k.weightEstimated ? ' ~' : ''}
                          </label>
                          {depts.length > 0 && <button type="button" className="tp-deptdot" onClick={() => cycleDept(k)} title={`${dp.name}: click to change department`} aria-label={`${k.name} is in ${dp.name}. Change department`}><i style={{ background: dp.color }} /></button>}
                        </span>
                      </span>
                      <span className={n ? 'tp-count on' : 'tp-count'}>{n}</span>
                      <button className="btn small tp-pm" onClick={() => removeOne(k)} aria-label={`Remove one ${k.name}`} disabled={!n}>−</button>
                      <button className="btn small primary tp-pm" onClick={() => addCase(k)} aria-label={`Add one ${k.name}`}>+</button>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {!groups.length && <p className="muted small">No case matches “{filter}”{deptFilter ? ` in ${deptOf(deptFilter).name}` : ''}. Try a size like 24, a brand like Tomcat, or add it as a custom case below.</p>}

          {!searching && <>
          <h3 className="tp-cat">{g.open ? 'Tiedown straps' : 'Straps & load bars'}</h3>
          <p className="muted small" style={{ margin: '0 0 .2rem' }}>{g.open
            ? 'On an open deck a strap goes over the load to the rub rail and takes no floor. Drag one onto the plan over a stack, or press + to cover the first stack that’s short.'
            : 'Each one takes a band of floor across the truck. Drag onto the plan between rows, or press + to put one behind the last row.'}</p>
          {(g.open ? (['strap'] as const) : (['bar', 'strap'] as const)).map((kind) => {
            const n = restraints.filter((r) => r.kind === kind).length;
            return (
              <div key={kind} className="tp-case tp-rcase" draggable onDragStart={(e) => onBandDragStart(kind, e)} onDragEnd={onLibDragEnd} title="Drag onto the plan">
                <span className="tp-sw" aria-hidden="true"><span className={`tp-bandsw ${kind}`} /></span>
                <span className="tp-case-main">
                  <span className="tp-case-name">{g.open ? 'Tiedown strap' : RLABEL[kind]}</span>
                  <span className="tp-case-meta">{g.open ? `over the load · WLL ${lbs(wll)} lb` : kind === 'bar' ? `across the trailer · ${r1(rset.barT)}" of floor` : `${g.rails.length ? `E-track ${g.rails.join('" / ')}"` : 'no E-track set'} · ${r1(rset.strapT)}" of floor`}</span>
                </span>
                <span className={n ? 'tp-count on' : 'tp-count'}>{n}</span>
                <button className="btn small primary tp-pm" onClick={() => addRestraint(kind)} aria-label={g.open ? 'Add a tiedown strap' : `Add a ${RLABEL[kind].toLowerCase()} behind the last row`}>+</button>
              </div>
            );
          })}
          {g.open ? (
            <>
              <div className="tp-custom" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginTop: '.5rem' }}>
                <label>Strap WLL (lb)<input type="number" min={1} step={1} key={`wll${wll}`} defaultValue={wll} onBlur={(e) => setRs('wll', e.target.value)} /></label>
                <label className="tp-check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={rset.headboard !== false} onChange={(e) => commit({ rset: { ...rset, headboard: e.target.checked } }, e.target.checked ? 'Headboard on: it stops stacks at the nose under hard braking.' : 'No headboard: nothing stops an unsecured stack at the nose.')} /> Headboard</label>
              </div>
              <p className="muted small" style={{ margin: '.2rem 0 0' }}>The minimum count per stack follows FMCSA 49 CFR 393.110 for cargo not blocked forward: 1 if 5 ft or shorter and 1,100 lb or less, 2 up to 10 ft, then 1 more for every 10 ft. All the straps together must be rated for at least half the cargo weight. 3,333 lb is a common 2&quot; ratchet strap; use the rating on yours.</p>
            </>
          ) : (
            <div className="tp-custom" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginTop: '.5rem' }}>
              <label>Load bar every (ft)<input type="number" min={0} step={1} key={`be${rset.barEvery}`} defaultValue={rset.barEvery} onBlur={(e) => setRs('barEvery', e.target.value)} /></label>
              <label>Strap every (ft)<input type="number" min={0} step={1} key={`se${rset.strapEvery}`} defaultValue={rset.strapEvery} onBlur={(e) => setRs('strapEvery', e.target.value)} /></label>
              <label>Bar takes (in)<input type="number" min={0.25} step={0.25} key={`bt${rset.barT}`} defaultValue={rset.barT} onBlur={(e) => setRs('barT', e.target.value)} /></label>
              <label>Strap takes (in)<input type="number" min={0.25} step={0.25} key={`st${rset.strapT}`} defaultValue={rset.strapT} onBlur={(e) => setRs('strapT', e.target.value)} /></label>
            </div>
          )}
          <button type="button" className="tp-toggle" aria-pressed={rset.auto} onClick={() => commit({ rset: { ...rset, auto: !rset.auto } })}>
            <span>Add them on Auto-pack &amp; Optimize</span><span className={rset.auto ? 'tp-pill on' : 'tp-pill'}>{rset.auto ? 'On' : 'Off'}</span>
          </button>
          <div className="row" style={{ marginTop: '.4rem' }}>
            <button className="btn small" style={{ flex: '1 1 0' }} onClick={placeRestraints}>{g.open ? 'Place FMCSA minimum tiedowns' : 'Place between rows now'}</button>
            <button className="btn small" disabled={!restraints.length} onClick={clearRestraints}>Remove all</button>
          </div>
          {!g.open && <p className="muted small" style={{ marginTop: '.4rem' }}>Spacing and thickness are saved with this plan. Set them to your crew’s rules; 0 ft turns that one off.</p>}

          {!g.open && <>
            <h3 className="tp-cat">E-track placement</h3>
            <p className="muted small" style={{ margin: '0 0 .2rem' }}>Rails on both walls, heights from the floor (0 turns one off). Saved with this plan; set your truck’s own under Trucks.</p>
            <div className="tp-custom">
              {[0, 1, 2].map((i) => {
                const v = { ...DEFAULT_ETRACK, ...(spec.etrack ?? {}) }.rails[i] ?? 0;
                return <label key={i}>Rail {i + 1} (in)<input type="number" min={0} step={1} key={`r${i}${v}`} defaultValue={v} onBlur={(e) => setRail(i, e.target.value)} /></label>;
              })}
              <label>Vertical every (ft)<input type="number" min={0} step={1} key={`v${g.vEvery}`} defaultValue={{ ...DEFAULT_ETRACK, ...(spec.etrack ?? {}) }.vEvery} onBlur={(e) => setEt('vEvery', e.target.value)} /></label>
              <label className="span2">Surface-mount depth (in, 0 = flush)<input type="number" min={0} step={0.125} key={`d${{ ...DEFAULT_ETRACK, ...(spec.etrack ?? {}) }.depth}`} defaultValue={{ ...DEFAULT_ETRACK, ...(spec.etrack ?? {}) }.depth} onBlur={(e) => setEt('depth', e.target.value)} /></label>
            </div>
          </>}
          </>}

          <h3 className="tp-cat">Add a custom case</h3>
          <div className="tp-custom">
            <label className="span3">Name<input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder="e.g. Amp rack" maxLength={120} /></label>
            <label>W (in)<input type="number" min={1} step="any" value={custom.w} onChange={(e) => setCustom({ ...custom, w: e.target.value })} /></label>
            <label>L (in)<input type="number" min={1} step="any" value={custom.l} onChange={(e) => setCustom({ ...custom, l: e.target.value })} /></label>
            <label>H (in)<input type="number" min={1} step="any" value={custom.h} onChange={(e) => setCustom({ ...custom, h: e.target.value })} /></label>
            <label>Weight (lb)<input type="number" min={0} step="any" value={custom.lb} onChange={(e) => setCustom({ ...custom, lb: e.target.value })} /></label>
            <label className="tp-check"><input type="checkbox" checked={custom.stackable && !custom.cart} disabled={custom.cart} onChange={(e) => setCustom({ ...custom, stackable: e.target.checked })} /> Can be stacked</label>
            <label className="tp-check"><input type="checkbox" checked={custom.cart} onChange={(e) => setCustom({ ...custom, cart: e.target.checked })} /> On a cart</label>
          </div>
          <button className="btn block" onClick={addCustom}>Add to library</button>
          <p className="muted small" style={{ marginTop: '.6rem' }}>* Part of the size is approximate. ~ The weight is a placeholder: type your real weight and press Enter. Weights are saved to your company’s library.</p>
        </aside>

        {/* ---------------- Truck ---------------- */}
        <div className="tp-main" ref={wrapRef}>
          <div className="tp-stats">
            <div className="tp-stat"><span>Cases loaded</span><b>{t.count}</b><small>{items.length} floor positions</small></div>
            <div className="tp-stat"><span>Linear feet used</span><b>{ftin(t.used)}</b><small>of {ftin(dims.length)} {g.open ? 'deck' : 'inside'}</small></div>
            <div className="tp-stat"><span>Floor · cube</span><b>{t.floorPct}% · {t.cubePct}%</b><small><span className="tp-meter"><i style={{ width: `${Math.min(100, t.floorPct)}%` }} /></span></small></div>
            <div className={over ? 'tp-stat bad' : 'tp-stat'}><span>Total weight</span><b>{lbs(t.weight)} lb</b><small>{Math.round((t.weight / dims.payload) * 100)}% of {lbs(dims.payload)} lb<span className="tp-meter"><i className={over ? 'bad' : t.weight > dims.payload * 0.9 ? 'warn' : 'ok'} style={{ width: `${Math.min(100, (t.weight / dims.payload) * 100)}%` }} /></span></small></div>
            <div className="tp-stat"><span>Center of gravity</span><b>{t.weight ? ftin(t.cgX) : '—'}</b><small>{t.weight ? `from nose (${Math.round((t.cgX / dims.length) * 100)}%) · ${Math.abs(t.cgY - dims.width / 2) < 1 ? 'centered' : `${Math.round(Math.abs(t.cgY - dims.width / 2))}" to ${t.cgY > dims.width / 2 ? 'driver' : 'curb'} side`}` : 'Nothing loaded yet'}</small></div>
            {g.open
              ? <div className={short.length || !wllOk ? 'tp-stat bad' : 'tp-stat good'}><span>Tiedowns</span><b>{nStraps}</b><small>{short.length ? `${short.length} stack${short.length === 1 ? '' : 's'} short` : 'every stack has its minimum'} · WLL {lbs(nStraps * wll)} of {lbs(t.weight / 2)} lb</small></div>
              : <div className="tp-stat strap"><span>Lost to straps &amp; bars</span><b>{ftin(loss.len)}</b><small title={`${r1(loss.sqft)} sq ft · ${r1(loss.cuft)} cu ft`}>{loss.bars} bar{loss.bars === 1 ? '' : 's'} · {loss.straps} strap{loss.straps === 1 ? '' : 's'} · {r1(loss.sqft)} sq ft ({r1((loss.len / dims.length) * 100)}%){g.etDepth ? ` · E-track ${r1(g.etDepth * 2)}" of width` : ''}</small></div>}
            <div className="tp-stat"><span>Gaps in the load</span><b>{r1(loss.gap)} sq ft</b><small>empty floor inside the load ({loss.usedAll ? Math.round(((loss.gap * 144) / (loss.usedAll * dims.width)) * 100) : 0}%)</small></div>
            {(() => {
              const n = bad.size + unplacedCount + (over ? 1 : 0) + short.length + (anchorIssue ? 1 : 0) + (wllOk ? 0 : 1);
              return <div className={n ? 'tp-stat bad' : 'tp-stat good'}><span>Issues</span><b>{n}</b><small>{bad.size} overlapping · {unplacedCount} won’t fit{over ? ' · overweight' : ''}{short.length ? ` · ${short.length} short of tiedowns` : ''}{anchorIssue ? ' · straps without E-track' : ''}{wllOk ? '' : ' · WLL too low'}</small></div>;
            })()}
          </div>

          <div className="card tp-settings">
            <label>Event<select value={eventId ?? ''} onChange={(e) => { setEventId(e.target.value || null); touch(); }}>
              <option value="">No event</option>
              {eventId && !events.some((ev) => ev.id === eventId) && <option value={eventId}>{initial.eventName ?? 'Linked event'}</option>}
              {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}{ev.start_date ? ` · ${new Date(`${String(ev.start_date).slice(0, 10)}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</option>)}
            </select></label>
            <label>Length (in)<input type="number" min={1} step="any" key={`L${dims.length}`} defaultValue={dims.length} onBlur={(e) => Number(e.target.value) !== dims.length && setDim('length', e.target.value)} /></label>
            <label>Width (in)<input type="number" min={1} step="any" key={`W${dims.width}`} defaultValue={dims.width} onBlur={(e) => Number(e.target.value) !== dims.width && setDim('width', e.target.value)} /></label>
            <label>{g.kind === 'step' ? 'Lower deck max H (in)' : g.open ? 'Max freight H (in)' : 'Height (in)'}<input type="number" min={1} step="any" key={`H${dims.height}`} defaultValue={dims.height} onBlur={(e) => Number(e.target.value) !== dims.height && setDim('height', e.target.value)} /></label>
            {g.kind === 'step' && <>
              <label>Upper deck L (in)<input type="number" min={12} step="any" key={`uL${g.upL}`} defaultValue={g.upL} onBlur={(e) => setUpper('upL', e.target.value)} /></label>
              <label>Upper deck max H (in)<input type="number" min={12} step="any" key={`uH${g.upH}`} defaultValue={g.upH} onBlur={(e) => setUpper('upH', e.target.value)} /></label>
            </>}
            <label>Payload (lb)<input type="number" min={1} step={100} key={`P${dims.payload}`} defaultValue={dims.payload} onBlur={(e) => Number(e.target.value) !== dims.payload && setDim('payload', e.target.value)} /></label>
            <div className="tp-zoom" role="group" aria-label="Zoom">
              <button className="btn small" onClick={() => setZoom(Math.max(0.6, r1(zoom - 0.2)))} aria-label="Zoom out">−</button>
              <span className="small">{Math.round(zoom * 100)}%</span>
              <button className="btn small" onClick={() => setZoom(Math.min(2.4, r1(zoom + 0.2)))} aria-label="Zoom in">+</button>
            </div>
            <p className="tp-msg small" aria-live="polite">{msg}</p>
          </div>

          {over && <Banner>Over payload: this load is {lbs(t.weight - dims.payload)} lb over the {lbs(dims.payload)} lb limit set for this plan.</Banner>}
          {unplacedCount > 0 && (
            <div className="tp-unplaced">
              <b>Won’t fit:</b>
              {unplaced.map((u, i) => <span key={i} className="tp-chip">{u.count} × {u.name}</span>)}
              <button className="btn small" onClick={() => repack(dims)}>Try auto-pack again</button>
              <button className="btn small ghost" onClick={() => commit({ unplaced: [] }, 'Won’t-fit list cleared.')}>Clear list</button>
            </div>
          )}

          {opt && (
            <div className="tp-opt" role="status">
              <div className="tp-opt-main">
                <b className="tp-ico"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" /></svg>Optimized: best of {opt.tried} layouts</b>
                <span className="tp-opt-facts">
                  <span>Floor used {ftin(opt.before.used)} → {ftin(opt.after.used)}{opt.before.used - opt.after.used >= 1 ? ` (${ftin(opt.before.used - opt.after.used)} freed)` : ''}</span>
                  <span>{opt.before.unplaced || opt.after.unplaced ? `Won’t fit ${opt.before.unplaced} → ${opt.after.unplaced}` : 'Everything fits'}</span>
                  <span>Side-to-side balance {Math.round(opt.before.side)}&quot; → {Math.round(opt.after.side)}&quot; off center</span>
                </span>
                <small>Winning layout: {opt.name}. Tried 5 orderings × both orientations{opt.locked ? '' : ', plus row-by-row packing'}, each squeezed toward the nose{opt.withRestraints ? ', with straps and load bars added' : ''}.{opt.locked ? ` ${opt.locked} locked case${opt.locked === 1 ? '' : 's'} stayed put.` : ''}</small>
              </div>
              <button className="btn small primary" onClick={() => { setOpt(null); setMsg('Kept the optimized layout.'); }}>Keep it</button>
              <button className="btn small" onClick={() => { setOpt(null); undo(); }}>Undo optimize</button>
            </div>
          )}

          <section className="card tp-secure">
            <div className="tp-secure-main">
              <h2>{g.open ? 'Securement · open deck' : 'Securement · E-track, straps & load bars'}</h2>
              {g.open ? <>
                <p className={wllOk ? 'good' : 'bad'}>{nStraps} tiedown strap{nStraps === 1 ? '' : 's'} over the load · together rated {lbs(nStraps * wll)} lb, {wllOk ? 'at least' : 'less than'} the {lbs(t.weight / 2)} lb needed (half the cargo weight).</p>
                <p className={short.length ? 'warn' : 'good'}>{short.length
                  ? `${short.length} of ${items.length} stacks have fewer tiedowns than the FMCSA minimum for their length and weight (dashed amber on the plan)${short.some((x) => x.rides) ? '; some because their strap rides on a taller stack beside them, so level the row or add dunnage' : ''}.`
                  : items.length ? 'Every stack has at least the FMCSA minimum count of tiedowns for its length and weight.' : 'Nothing loaded yet.'}</p>
                <p className="muted">{rset.headboard !== false ? 'Headboard on: it stops stacks at the nose under hard braking.' : 'No headboard: nothing stops an unsecured stack at the nose.'}</p>
              </> : <>
                <p className={anchorIssue ? 'bad' : ''}>{g.rails.length ? `E-track rails at ${g.rails.join('" and ')}" on both walls${g.vEvery ? `, vertical track every ${g.vEvery} ft` : ''}. Straps hook in at the rail nearest two thirds of the row height.` : `No E-track set on this truck.${nStraps ? ` The ${nStraps} strap${nStraps === 1 ? ' has' : 's have'} nothing to hook into.` : ''}`}</p>
                {g.etDepth > 0 && <p className="warn">Surface-mount track takes {r1(g.etDepth * 2)}&quot; of floor width ({r1((g.etDepth * 2 * dims.length) / 144)} sq ft).</p>}
                <p className="muted">{loss.bars} load bar{loss.bars === 1 ? '' : 's'} and {nStraps} strap{nStraps === 1 ? '' : 's'} hold the rows. Run a road test to see what still moves.</p>
              </>}
              <div className="row tp-road" role="group" aria-label="Road test">
                <span className="muted small">Road test</span>
                {(['brake', 'accel', 'turn'] as const).map((k) => <button key={k} type="button" className={`btn small${sim === k ? ' primary' : ''}`} aria-pressed={sim === k} onClick={() => { setSim(k); setView('3d'); }}>{SIM_LABEL[k]}</button>)}
                {sim && <button type="button" className="btn small ghost" onClick={() => setSim(null)}>Reset</button>}
              </div>
              {road && sim && (
                <div className="tp-roadout" aria-live="polite">
                  <b className={road.moves.size ? 'bad' : 'good'}>{!road.moves.size ? `${SIM_LABEL[sim]}: nothing moves. The load is blocked and braced.`
                    : `${SIM_LABEL[sim]}: ${road.moves.size} stack${road.moves.size === 1 ? '' : 's'} move${road.moves.size === 1 ? 's' : ''}${road.max ? `, up to ${r1(road.max)}"` : ''}${road.off ? ` · ${road.off} leave${road.off === 1 ? 's' : ''} the deck` : ''}${road.door ? ` · ${road.door} push${road.door === 1 ? 'es' : ''} on the rear doors` : ''}`}</b>
                  {road.list.slice(0, 6).map(({ it, m }) => (
                    <button key={it.uid} type="button" className={`tp-link ${m.off || m.door ? 'bad' : 'warn'}`} onClick={() => pick(it.uid)}>
                      {it.name} at {ftin(it.x)}: {m.off ? (m.drop ? 'drops off the upper deck' : 'slides off the deck') : `slides ${r1(Math.abs(m.dx) + Math.abs(m.dy))}" ${sim === 'turn' ? 'toward the driver side' : sim === 'brake' ? 'forward' : 'back'}`}{m.door ? ' and loads the rear doors' : ''}
                    </button>
                  ))}
                  {road.list.length > 6 && <span className="muted small">+ {road.list.length - 6} more</span>}
                  <span className="muted small">Moved stacks turn red in the 3D view. A rule-of-thumb check of blocking and bracing, not an engineering calculation.</span>
                </div>
              )}
            </div>
            <div className="tp-secure-side">
              <h2>Departments on this truck</h2>
              {deptSummary.length ? deptSummary.map(({ d, n, lb, x0, x1 }) => (
                <div key={d.id || 'none'} className="tp-dsum"><i style={{ background: d.color }} /><span><b>{d.name}</b><small>{n} case{n === 1 ? '' : 's'} · {lbs(lb)} lb · {ftin(x0)} to {ftin(x1)} from nose</small></span></div>
              )) : <p className="muted small">Nothing loaded yet.</p>}
            </div>
          </section>

          <div className="row space" style={{ margin: '.2rem 0 .6rem' }}>
            <div className="tabs" style={{ margin: 0 }}>
              <button className={view === 'plan' ? 'active' : ''} onClick={() => setView('plan')}>Plan + side</button>
              <button className={view === '3d' ? 'active' : ''} onClick={() => setView('3d')}>3D</button>
            </div>
            <div className="tabs" style={{ margin: 0 }} role="group" aria-label="Color cases by">
              <button className={colorBy === 'type' ? 'active' : ''} onClick={() => setColorBy('type')}>Color by case</button>
              <button className={colorBy === 'dept' ? 'active' : ''} onClick={() => setColorBy('dept')}>Department</button>
              <button className={colorBy === 'weight' ? 'active' : ''} onClick={() => setColorBy('weight')}>Color by weight</button>
            </div>
          </div>

          {view === 'plan' && (
            <>
              <section className="card tp-view">
                <div className="row space"><h2 style={{ margin: 0 }}>Plan view <span className="muted">· top down</span></h2><span className="muted small">Drag to move · click a case for Rotate, Lock, Remove · keys: R rotates 90°, arrows nudge 1&quot; (Shift 1 ft), L locks, Delete removes</span></div>
                {colorBy === 'weight' && <div className="tp-legend small muted">Lighter per sq ft <i /> Heavier per sq ft</div>}
                <div className="tp-scroll">
                  <div style={{ width: fw }}>
                    <div className="tp-ends"><span>{g.open ? 'Headboard / nose' : 'Nose / bulkhead'}</span><span>Curb side</span><span>{g.open ? 'Rear of deck' : 'Rear doors'}</span></div>
                    <div className="tp-ruler" style={{ width: fw }}>
                      {ticks.map((f) => <i key={f} className={f % 4 === 0 ? 'major' : ''} style={{ left: f * 12 * s }} />)}
                      {ticks.filter((f) => f % 4 === 0).map((f) => <span key={`l${f}`} className="tp-rl" style={{ left: f * 12 * s + 3 }}>{f}&apos;</span>)}
                    </div>
                    <div className={`tp-floor${g.open ? ' open' : ''}`} style={{ width: fw, height: fh, backgroundSize: `${48 * s}px 100%, ${12 * s}px 100%` }}
                      onPointerDown={(e) => { if (e.target === e.currentTarget) pick(null); }} onPointerMove={onFloorMove} onPointerUp={onFloorUp} onPointerCancel={onFloorUp}
                      onDragOver={onFloorDragOver} onDragLeave={onFloorDragLeave} onDrop={onFloorDrop}>
                      {g.kind === 'step' && <div className="tp-upper" aria-hidden="true" style={{ width: g.upL * s, height: fh }}><span>Upper deck · {ftin(g.upL)} · {r1(g.upH)}&quot; max</span></div>}
                      {g.rails.length > 0 && <><i className="tp-rail" aria-hidden="true" style={{ top: -4, width: fw }} /><i className="tp-rail" aria-hidden="true" style={{ top: fh + 1, width: fw }} /></>}
                      {g.vEvery > 0 && Array.from({ length: Math.max(0, Math.ceil(dims.length / (g.vEvery * 12)) - 1) }, (_, i) => (i + 1) * g.vEvery * 12).map((vx) => (
                        <i key={vx} className="tp-vtrack" aria-hidden="true" style={{ left: vx * s }} />
                      ))}
                      {restraints.map((r) => (
                        <button key={r.uid} type="button" className={`tp-band ${r.kind}${g.open ? ' over' : ''}${selR === r.uid ? ' sel' : ''}${bad.has(r.uid) ? ' bad' : ''}`}
                          style={{ left: g.open ? r.x * s - 1.5 : r.x * s, width: Math.max(3, th(r) * s), height: fh }}
                          onPointerDown={(e) => onBandDown(r, e)} onKeyDown={(e) => onBandKey(r, e)} onFocus={() => pick(r.uid, true)}
                          aria-label={g.open ? `Tiedown strap over the load at ${ftin(r.x)} from the nose. Drag or use the arrow keys to move it.` : `${RLABEL[r.kind]} at ${ftin(r.x)} from the nose, ${r1(th(r))} inches. Drag or use the arrow keys to move it.`} title={`${g.open ? 'Tiedown strap' : RLABEL[r.kind]} · ${ftin(r.x)} from nose`} />
                      ))}
                      {items.map((it) => (
                        <button key={it.uid} type="button" className={`tp-item${it.cart ? ' cart' : ''}${bad.has(it.uid) ? ' bad' : ''}${sel === it.uid ? ' sel' : ''}${dragging === it.uid ? ' drag' : ''}${it.locked ? ' locked' : ''}${(ties.get(it.uid)?.have ?? 1) < (ties.get(it.uid)?.need ?? 0) ? ' short' : ''}`}
                          style={{ left: it.x * s, top: it.y * s, width: it.l * s, height: it.w * s, background: colorOf(it) }}
                          onPointerDown={(e) => onItemDown(it, e)} onKeyDown={(e) => onItemKey(it, e)} onFocus={() => pick(it.uid)}
                          aria-label={`${order.get(it.uid)}. ${it.name}, ${it.q} high, ${lbs(it.q * it.lb)} lb, ${ftin(it.x)} from nose${it.locked ? ', locked' : ''}${g.open ? `, ${ties.get(it.uid)?.have ?? 0} of ${ties.get(it.uid)?.need ?? 0} tiedowns` : ''}`}>
                          {it.l * s >= 26 && it.w * s >= 20 && <><span>{it.code}</span><span>{it.q > 1 ? `×${it.q}` : colorBy === 'weight' ? kLb(it.q * it.lb) : ''}</span></>}
                          {it.locked && <span className="tp-lockmark" aria-hidden="true"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></span>}
                        </button>
                      ))}
                      {selItem && (
                        <div className="tp-tools" style={{ left: Math.max(0, Math.min(fw - 116, selItem.x * s)), top: selItem.y * s >= 44 ? selItem.y * s - 44 : (selItem.y + selItem.w) * s + 6 }}>
                          <button type="button" onClick={() => rotate(selItem.uid)} aria-label="Rotate 90 degrees" title="Rotate 90° (R)"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg></button>
                          <button type="button" className={selItem.locked ? 'on' : ''} onClick={() => toggleLock(selItem.uid)} aria-label={selItem.locked ? 'Unlock this case' : 'Lock this case in place'} title={selItem.locked ? 'Unlock (L)' : 'Lock in place (L)'}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></button>
                          <button type="button" className="danger" onClick={() => patchSel(() => null, `Removed ${selItem.name}.`)} aria-label="Remove this case" title="Remove (Delete)"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                        </div>
                      )}
                      {selRes && (
                        <div className="tp-tools wide" style={{ left: Math.max(0, Math.min(fw - 250, selRes.x * s - 110)), top: -44 }}>
                          <span>{g.open ? 'Tiedown strap' : RLABEL[selRes.kind]} · {ftin(selRes.x)} from nose{g.open ? '' : ` · ${r1(th(selRes))}" of floor`}</span>
                          <button type="button" className="danger" onClick={() => { setSelR(null); commit({ restraints: restraints.filter((r) => r.uid !== selRes.uid) }, `${RLABEL[selRes.kind]} removed.`); }} aria-label={`Remove this ${RLABEL[selRes.kind].toLowerCase()}`}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                        </div>
                      )}
                      {ghost && <div className={`${ghost.ok ? 'tp-ghost' : 'tp-ghost no'}${ghost.mode === 'restraint' ? ' band' : ''}`} style={{ left: ghost.x * s, top: ghost.y * s, width: Math.max(4, ghost.l * s), height: ghost.w * s }}>{ghost.mode === 'restraint' ? '' : ghost.mode === 'stack' ? `STACK ×${ghost.q}` : ghost.ok ? 'DROP' : 'NO FIT'}</div>}
                      {t.weight > 0 && <><div className="tp-cgline" style={{ left: t.cgX * s }} /><div className="tp-cgdot" style={{ left: t.cgX * s, top: t.cgY * s }} title="Center of gravity" /></>}
                    </div>
                    <div className="tp-ends tp-ends-c"><span>Driver side</span></div>
                  </div>
                </div>
              </section>

              <section className="card tp-view">
                <div className="row space"><h2 style={{ margin: 0 }}>Side view <span className="muted">· from the driver side</span></h2><span className="muted small">{g.open
                  ? `Dashed line: the ${r1(dims.height)}" legal freight height${g.kind === 'step' ? ` (${r1(g.upH)}" over the upper deck)` : ''}. Orange lines are tiedowns over the load.`
                  : `Dashed line: the ${r1(dims.height)}" ceiling. Grey lines are E-track rails, grey ticks load bars, orange marks straps at their rail.`}</span></div>
                <div className="tp-scroll">
                  <div className="tp-elev" style={{ width: fw, height: Math.round(dims.height * s) }}>
                    {g.kind === 'step' && <div className="tp-edeck" aria-hidden="true" style={{ width: g.upL * s, height: g.rise * s }} />}
                    {g.rails.map((h) => <i key={h} className="tp-erail" aria-hidden="true" style={{ bottom: h * s }} />)}
                    {[...items].sort((a, b) => a.y - b.y).map((it) => (
                      <div key={it.uid} className={`tp-eitem${sel === it.uid ? ' sel' : ''}${bad.has(it.uid) ? ' bad' : ''}`}
                        style={{ left: it.x * s, bottom: baseZ(g, it) * s, width: it.l * s, height: it.q * it.ch * s, backgroundColor: colorOf(it), backgroundImage: `repeating-linear-gradient(to top, transparent 0 ${it.ch * s - 1}px, rgba(0,0,0,.45) ${it.ch * s - 1}px ${it.ch * s}px)`, borderRadius: it.cart ? '5px 5px 0 0' : undefined }} />
                    ))}
                    {restraints.map((r) => {
                      const sz = strapHeight(r, items, g);
                      const st: React.CSSProperties = r.kind === 'bar'
                        ? { left: r.x * s, width: Math.max(2, th(r) * s), bottom: Math.round(Math.min(dims.height - 6, 48) * s), height: Math.max(4, 3 * s) }
                        : g.open ? { left: r.x * s - 1, width: 3, bottom: sz.base * s, height: Math.max(4, (sz.z - sz.base) * s + 3) }
                        : g.rails.length ? { left: r.x * s - 1, width: Math.max(3, th(r) * s), bottom: sz.z * s - 5, height: 10, borderRadius: 2 }
                        : { left: r.x * s, width: Math.max(2, th(r) * s), bottom: 0, height: '100%' };
                      return <div key={r.uid} aria-hidden="true" className={`tp-emark ${r.kind}${!g.open && r.kind === 'strap' && g.rails.length ? ' rail' : ''}${!g.open && r.kind === 'strap' && !g.rails.length ? ' loose' : ''}`} style={st} />;
                    })}
                  </div>
                </div>
              </section>

              <section className="card tp-view">
                <div className="row space"><h2 style={{ margin: 0 }}>Weight along the truck <span className="muted">· per 4 ft row</span></h2><span className="muted small">{t.weight ? `Front half ${lbs(t.front)} lb (${Math.round((t.front / t.weight) * 100)}%) · rear half ${lbs(t.weight - t.front)} lb` : 'Nothing loaded yet'}</span></div>
                <div className="tp-scroll">
                  <div className="tp-bars" style={{ width: fw }}>
                    {rw.map((w, i) => (
                      <div key={i} className="tp-barcol" style={{ left: i * 48 * s + 2, width: Math.max(4, 48 * s - 4) }}>
                        <span>{w ? kLb(w) : ''}</span>
                        <i style={{ height: Math.round((w / maxRow) * 92), background: w ? heat(w / maxRow) : 'transparent' }} />
                      </div>
                    ))}
                    {t.weight > 0 && <div className="tp-cgline" style={{ left: t.cgX * s }} />}
                  </div>
                </div>
              </section>
            </>
          )}

          {view === '3d' && (() => {
            const yr = (cam.yaw * Math.PI) / 180, dirX = Math.sin(yr), dirY = Math.cos(yr), topish = cam.pitch < 22;
            const wallOn = { nose: (g.open ? rset.headboard !== false : walls) && (topish || -dirX < 0.35), curb: !g.open && walls && (topish || -dirY < 0.35), driver: !g.open && walls && (topish || dirY < 0.35) };
            /** a plain block (deck, cab, rail, strap): x / y / z / l / w / h in inches */
            const slab = (key: string, b: { x: number; y: number; z: number; l: number; w: number; h: number }, cls: string, label?: string, onPick?: () => void, sel?: boolean) => {
              const L = Math.max(1.5, b.l * s3), W = Math.max(1.5, b.w * s3), Hh = Math.max(1, b.h * s3);
              return (
                <div key={key} className={`tp-box tp-slab ${cls}`} style={{ left: b.x * s3, top: b.y * s3, width: L, height: W, transform: `translateZ(${b.z * s3}px)`, pointerEvents: onPick ? undefined : 'none' }}>
                  {face('front', { top: W, width: L, height: Hh })}
                  {face('front', { top: 0, width: L, height: Hh })}
                  {face('side', { left: L, width: Hh, height: W })}
                  {face('side', { left: 0, width: Hh, height: W })}
                  {onPick
                    ? <button type="button" className={sel ? 'tp-face top sel' : 'tp-face top'} style={{ transform: `translateZ(${Hh}px)` }} onClick={onPick} aria-label={label} />
                    : <div className="tp-face top" style={{ transform: `translateZ(${Hh}px)`, cursor: 'default' }}>{label}</div>}
                </div>
              );
            };
            const cabL = (trucks.find((tr) => tr.id === snap.truckId)?.length ?? dims.length) < 400 ? 92 : 110;
            const vsel = VIEWS.find((v) => Math.abs((((cam.yaw - v.yaw) % 360) + 540) % 360 - 180) < 1 && Math.abs(cam.pitch - v.pitch) < 1);
            const h3 = Math.round(Math.max(460, Math.min(760, Math.hypot(fw3, fh3) * 0.62 + hh3 * 0.9 + 60)));
            const lift = Math.round(hh3 * 0.35 * Math.sin((cam.pitch * Math.PI) / 180));
            const barZ = Math.min(dims.height - 6, 48) * s3;
            const face = (cls: string, style: React.CSSProperties) => <div className={`tp-face ${cls}`} style={style} />;
            return (
              <section className="card tp-view">
                <div className="row space"><h2 style={{ margin: 0 }}>3D view <span className="muted">· {vsel ? vsel.desc : `custom view · turned ${(((Math.round(cam.yaw) % 360) + 360) % 360)}°, tilted ${Math.round(cam.pitch)}°`}</span></h2><span className="muted small">Drag to orbit around the trailer · Shift-drag (or Pan) to slide · click a case to select it</span></div>
                <div className="tp-3dbar">
                  <div className="tp-views" role="group" aria-label="Camera views">
                    {VIEWS.map((v) => <button key={v.k} type="button" className={vsel?.k === v.k ? 'on' : ''} onClick={() => setCam({ ...cam, yaw: v.yaw, pitch: v.pitch, panX: 0, panY: 0 })}>{v.label}</button>)}
                  </div>
                  <span className="tp-grow" />
                  <div className="row" role="group" aria-label="Turn and tilt" style={{ gap: '.25rem' }}>
                    <button className="btn small tp-sq" onClick={() => setCam({ ...cam, yaw: cam.yaw - 15 })} aria-label="Turn left" title="Turn left">⟲</button>
                    <button className="btn small tp-sq" onClick={() => setCam({ ...cam, yaw: cam.yaw + 15 })} aria-label="Turn right" title="Turn right">⟳</button>
                    <button className="btn small tp-sq" onClick={() => setCam({ ...cam, pitch: Math.min(88, cam.pitch + 8) })} aria-label="Tilt toward a side view" title="Tilt toward side view">▲</button>
                    <button className="btn small tp-sq" onClick={() => setCam({ ...cam, pitch: Math.max(0, cam.pitch - 8) })} aria-label="Tilt toward a top view" title="Tilt toward top view">▼</button>
                  </div>
                  <div className="tabs" style={{ margin: 0 }} role="group" aria-label="Drag mode">
                    <button className={camMode === 'orbit' ? 'active' : ''} onClick={() => setCamMode('orbit')}>Orbit</button>
                    <button className={camMode === 'pan' ? 'active' : ''} onClick={() => setCamMode('pan')}>Pan</button>
                  </div>
                  <div className="tp-zoom" role="group" aria-label="3D zoom">
                    <button className="btn small" onClick={() => setCam({ ...cam, zoom: Math.max(0.4, r1(cam.zoom - 0.2)) })} aria-label="Zoom the 3D view out">−</button>
                    <span className="small">{Math.round(cam.zoom * 100)}%</span>
                    <button className="btn small" onClick={() => setCam({ ...cam, zoom: Math.min(3, r1(cam.zoom + 0.2)) })} aria-label="Zoom the 3D view in">+</button>
                  </div>
                  <button className="btn small" aria-pressed={walls} onClick={() => setWalls(!walls)}>{walls ? (g.open ? 'Hide cab' : 'Hide walls & cab') : (g.open ? 'Show cab' : 'Show walls & cab')}</button>
                  <button className="btn small" onClick={() => setCam(CAM0)}>Reset view</button>
                </div>
                {(selItem || selRes) && (
                  <div className="tp-3dsel">
                    {selItem ? <>
                      <span className="tp-dot" style={{ background: selItem.color }} /><b>{selItem.name}</b><span className="muted small">{r1(selItem.l)}&quot; L × {r1(selItem.w)}&quot; W · {ftin(selItem.x)} from nose</span>
                      <span className="tp-grow" />
                      <button className="btn small tp-ico" onClick={() => rotate(selItem.uid)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>Rotate 90°</button>
                      <button className="btn small tp-ico" onClick={() => toggleLock(selItem.uid)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>{selItem.locked ? 'Unlock' : 'Lock in place'}</button>
                      <button className="btn small danger" onClick={() => patchSel(() => null, `Removed ${selItem.name}.`)}>Remove</button>
                    </> : selRes && <>
                      <b>{g.open ? 'Tiedown strap' : RLABEL[selRes.kind]}</b><span className="muted small">{ftin(selRes.x)} from nose{g.open ? '' : ` · ${r1(th(selRes))}" of floor`}</span>
                      <span className="tp-grow" />
                      <button className="btn small danger" onClick={() => { setSelR(null); commit({ restraints: restraints.filter((r) => r.uid !== selRes.uid) }, `${RLABEL[selRes.kind]} removed.`); }}>Remove</button>
                    </>}
                  </div>
                )}
                <div className={`tp-3dwrap${camMode === 'pan' ? ' pan' : ''}`} style={{ height: h3 }} onPointerDown={onCamDown} onPointerMove={onCamMove} onPointerUp={onCamUp} onPointerLeave={onCamUp} onPointerCancel={onCamUp}>
                  <div className={`tp-3dfloor${g.open ? ' open' : ''}`} style={{ width: fw3, height: fh3, backgroundSize: `${48 * s3}px 100%, ${12 * s3}px 100%`, transform: `translate(${cam.panX}px, ${cam.panY + lift}px) scale(${cam.zoom}) rotateX(${cam.pitch}deg) rotateZ(${cam.yaw}deg)` }}>
                    {wallOn.nose && <div className="tp-wall nose" style={g.open ? { width: 54 * s3, height: fh3, transform: `translateZ(${g.rise * s3}px) rotateY(-90deg)` } : { width: hh3, height: fh3 }} />}
                    {g.kind === 'step' && slab('upper', { x: 0, y: 0, z: 0, l: g.upL, w: g.width, h: g.rise }, 'deck', `UPPER DECK · ${r1(g.upH)}" max`)}
                    {walls && slab('cab', { x: -cabL - 10, y: (g.width - Math.min(g.width0, 96)) / 2, z: g.open ? -8 : -30, l: cabL, w: Math.min(g.width0, 96), h: cabL < 100 ? 92 : 112 }, 'cab', cabL < 100 ? 'CAB' : 'TRACTOR')}
                    {g.rails.flatMap((h) => [slab(`rc${h}`, { x: 0, y: 0, z: h - 1, l: dims.length, w: 1.2, h: 2 }, 'rail'), slab(`rd${h}`, { x: 0, y: g.width - 1.2, z: h - 1, l: dims.length, w: 1.2, h: 2 }, 'rail')])}
                    {g.vEvery > 0 && Array.from({ length: Math.max(0, Math.ceil(dims.length / (g.vEvery * 12)) - 1) }, (_, i) => (i + 1) * g.vEvery * 12).flatMap((vx) => [
                      slab(`vc${vx}`, { x: vx, y: 0, z: 0, l: 1.5, w: 1.2, h: dims.height }, 'rail'), slab(`vd${vx}`, { x: vx, y: g.width - 1.2, z: 0, l: 1.5, w: 1.2, h: dims.height }, 'rail')])}
                    {wallOn.curb && <div className="tp-wall far" style={{ width: fw3, height: hh3 }} />}
                    {wallOn.driver && <div className="tp-wall far" style={{ top: fh3, width: fw3, height: hh3 }} />}
                    {items.map((it) => {
                      const mv = road?.moves.get(it.uid), z0 = baseZ(g, it) * s3;
                      const hb = it.q * it.ch * s3, hs = it.ch * s3, col = bad.has(it.uid) || mv ? '#FF6B6B' : colorOf(it);
                      const fg = (c: string, dir: string) => `repeating-linear-gradient(${dir}, ${c} 0 ${hs - 1}px, rgba(0,0,0,.55) ${hs - 1}px ${hs}px)`;
                      const tf = `translate3d(${(mv?.dx ?? 0) * s3}px, ${(mv?.dy ?? 0) * s3}px, ${mv?.off ? z0 - 46 * s3 : z0}px)${mv?.off ? ` rotateY(${mv.dx > 0 ? 18 : mv.dx < 0 ? -18 : 0}deg) rotateX(${mv.dy ? -22 : 0}deg)` : ''}`;
                      return (
                        <div key={it.uid} className={`tp-box tp-sim${mv?.off ? ' off' : ''}`} style={{ left: it.x * s3, top: it.y * s3, width: it.l * s3, height: it.w * s3, transform: tf }}>
                          {face('front', { top: it.w * s3, width: it.l * s3, height: hb, backgroundImage: fg(shade(col, 0.74), 'to bottom') })}
                          {face('front', { top: 0, width: it.l * s3, height: hb, backgroundImage: fg(shade(col, 0.74), 'to bottom') })}
                          {face('side', { left: it.l * s3, width: hb, height: it.w * s3, backgroundImage: fg(shade(col, 0.56), 'to right') })}
                          {face('side', { left: 0, width: hb, height: it.w * s3, backgroundImage: fg(shade(col, 0.56), 'to right') })}
                          <button type="button" className={sel === it.uid ? 'tp-face top sel' : 'tp-face top'} style={{ transform: `translateZ(${hb}px)`, background: col, fontSize: Math.max(7, Math.min(11, (it.w * s3) / 3.2)) }}
                            onClick={() => pick3d(it.uid)} aria-label={`Select ${it.name}`}>{it.code}{it.q > 1 ? ` ×${it.q}` : ''}</button>
                        </div>
                      );
                    })}
                    {restraints.map((r) => {
                      if (r.kind === 'strap' && (g.open || g.rails.length)) {
                        const sz = strapHeight(r, items, g), pk = () => pick3d(r.uid, true), on = selR === r.uid;
                        return g.open
                          ? [slab(`${r.uid}t`, { x: r.x - 0.75, y: 0, z: sz.z, l: 1.5, w: g.width, h: 0.6 }, `strap${on ? ' on' : ''}`, `Select the tiedown strap at ${ftin(r.x)}`, pk, on),
                            slab(`${r.uid}c`, { x: r.x - 0.75, y: 0, z: sz.base, l: 1.5, w: 0.6, h: Math.max(1, sz.z - sz.base) }, 'strap'),
                            slab(`${r.uid}d`, { x: r.x - 0.75, y: g.width - 0.6, z: sz.base, l: 1.5, w: 0.6, h: Math.max(1, sz.z - sz.base) }, 'strap')]
                          : slab(r.uid, { x: r.x, y: 0, z: sz.z - 1, l: Math.max(1, th(r)), w: g.width, h: 2 }, `strap${on ? ' on' : ''}`, `Select the strap at ${ftin(r.x)}, E-track ${sz.z} inches`, pk, on);
                      }
                      const tw = Math.max(2, th(r) * s3), isBar = r.kind === 'bar';
                      const near = items.filter((it) => it.x < r.x + 14 && it.x + it.l > r.x - 14).reduce((m, it) => Math.max(m, it.q * it.ch), 0);
                      const hb = isBar ? 3 * s3 : Math.max(12, Math.min(dims.height, near || dims.height * 0.6)) * s3;
                      return (
                        <div key={r.uid} className={`tp-box rb ${r.kind}`} style={{ left: r.x * s3, top: 0, width: tw, height: fh3, transform: isBar ? `translateZ(${barZ}px)` : undefined }}>
                          {face('front', { top: fh3, width: tw, height: hb })}
                          {face('front', { top: 0, width: tw, height: hb })}
                          {face('side', { left: tw, width: hb, height: fh3 })}
                          {face('side', { left: 0, width: hb, height: fh3 })}
                          <button type="button" className={selR === r.uid ? 'tp-face top sel' : 'tp-face top'} style={{ transform: `translateZ(${hb}px)` }} onClick={() => pick3d(r.uid, true)} aria-label={`Select the ${RLABEL[r.kind].toLowerCase()} at ${ftin(r.x)}`} />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          })()}

          <div className="tp-bottom">
            <section className="card">
              <h2>Selected case</h2>
              {selItem ? (
                <>
                  <div className="row"><span className="tp-dot" style={{ background: selItem.color }} /><b>{selItem.name}</b><span className="muted small">{selItem.code}{selItem.cart ? ' · cart, not stackable' : ''}</span></div>
                  <dl className="tp-dl">
                    <div><dt>Footprint</dt><dd>{r1(selItem.l)}&quot; L × {r1(selItem.w)}&quot; W</dd></div>
                    <div><dt>Stack</dt><dd>{selItem.q} × {r1(selItem.ch)}&quot; = {r1(selItem.q * selItem.ch)}&quot;</dd></div>
                    <div><dt>From nose (in)</dt><dd><input type="number" step="any" key={`x${selItem.uid}${selItem.x}`} defaultValue={selItem.x} onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== selItem.x) patchSel((o) => ({ ...o, x: Math.max(0, v) })); }} aria-label="Distance from the nose in inches" /></dd></div>
                    <div><dt>From curb wall (in)</dt><dd><input type="number" step="any" key={`y${selItem.uid}${selItem.y}`} defaultValue={selItem.y} onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== selItem.y) patchSel((o) => ({ ...o, y: Math.max(0, v) })); }} aria-label="Distance from the curb-side wall in inches" /></dd></div>
                    <div><dt>Weight each (lb)</dt><dd><input type="number" min={0} step="any" key={`w${selItem.uid}${selItem.lb}`} defaultValue={selItem.lb} onBlur={(e) => { const v = Number(e.target.value); if (v >= 0 && e.target.value !== '' && v !== selItem.lb) patchSel((o) => ({ ...o, lb: v })); }} aria-label="Weight of one case in this stack, in pounds" /></dd></div>
                    <div><dt>Stack weight</dt><dd>{lbs(selItem.q * selItem.lb)} lb</dd></div>
                    <div><dt>Department</dt><dd><select value={selItem.dept ?? ''} onChange={(e) => setStackDept(e.target.value)} aria-label="Department this stack loads for">
                      <option value="">No department</option>
                      {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select></dd></div>
                    <div><dt>Sits on</dt><dd>{g.kind === 'step' ? (selItem.x < g.upL ? `Upper deck (${r1(g.upH)}" max)` : `Lower deck (${r1(dims.height)}" max)`) : g.open ? 'Deck' : 'Floor'}</dd></div>
                    {g.open && (() => { const tt = ties.get(selItem.uid); return tt && <div><dt>Tiedowns</dt><dd className={tt.have < tt.need ? 'tp-warn' : ''}>{tt.have} of {tt.need} needed{tt.rides ? ` · ${tt.rides} ride on a taller stack` : ''}</dd></div>; })()}
                  </dl>
                  {bad.has(selItem.uid) && <p className="small" style={{ color: 'var(--bad)' }}>This stack overlaps another one or runs past a wall, the ceiling{g.kind === 'step' ? ' or the height allowed on its deck (or sits across the step)' : ''}.</p>}
                  <div className="row">
                    <button className="btn small" onClick={() => patchSel((o) => (o.q > 1 ? { ...o, q: o.q - 1 } : null))}>Stack −1</button>
                    <button className="btn small" disabled={perStack(selItem, dims.height) <= selItem.q || !heightOk(g, selItem.x, selItem.l, (selItem.q + 1) * selItem.ch)} onClick={() => patchSel((o) => ({ ...o, q: o.q + 1 }))}>Stack +1</button>
                    <button className="btn small tp-ico" onClick={() => rotate(selItem.uid)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>Rotate 90°</button>
                    <button className="btn small tp-ico" onClick={() => toggleLock(selItem.uid)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>{selItem.locked ? 'Unlock' : 'Lock in place'}</button>
                    <button className="btn small danger" onClick={() => patchSel(() => null, `Removed ${selItem.name}.`)}>Remove</button>
                  </div>
                </>
              ) : <p className="muted small">Select a case on the truck to rotate it 90°, lock it in place, or change its stack, position or weight. Red-striped cases overlap something or are out of bounds.</p>}
              <label className="tp-notes">Notes for the load crew<textarea value={notes} onChange={(e) => { setNotes(e.target.value); touch(); }} maxLength={4000} rows={3} placeholder="e.g. Subs on the nose, strap every row" /></label>
            </section>

            <section className="card">
              <div className="row space"><h2 style={{ margin: 0 }}>Load order</h2><span className="muted small">Nose first, curb side first</span></div>
              <div className="tp-table">
                <table>
                  <thead><tr><th>#</th><th>Case</th><th>Dept</th><th>Qty</th><th>From nose</th><th>From curb</th><th>L × W</th><th>Stack H</th><th>Weight</th></tr></thead>
                  <tbody>
                    {[...rows.map((it) => ({ it, x: it.x })), ...restraints.map((r) => ({ r, x: r.x - 0.001 }))].sort((a, b) => a.x - b.x).map((row) => {
                      if ('r' in row && row.r) {
                        const r = row.r;
                        return (
                          <tr key={r.uid} className={`tp-rrow ${r.kind}${selR === r.uid ? ' on' : ''}`}>
                            <td />
                            <td><button type="button" className="tp-link" onClick={() => pick(r.uid, true)}><span className={`tp-dot ${r.kind}`} />{r.kind === 'bar' ? 'Load bar (across the trailer)' : g.open ? 'Tiedown strap (over the load)' : 'Ratchet strap (across the row)'}</button></td>
                            <td /><td>1</td><td>{ftin(r.x)}</td><td>{g.open ? 'over the top' : 'wall to wall'}</td><td>{g.open ? '—' : `${r1(th(r))} × ${r1(g.width)}`}</td>
                            <td>{r.kind === 'bar' ? `at ~${Math.min(dims.height - 6, 48)}"` : g.open ? `over ${r1(strapHeight(r, items, g).z)}"` : g.rails.length ? `E-track ${strapHeight(r, items, g).z}"` : 'no E-track'}</td><td>—</td>
                          </tr>
                        );
                      }
                      const it = (row as { it: Item }).it;
                      return (
                        <tr key={it.uid} className={sel === it.uid ? 'on' : ''}>
                          <td>{order.get(it.uid)}</td>
                          <td><button type="button" className="tp-link" onClick={() => pick(it.uid)}><span className="tp-dot" style={{ background: it.color }} />{it.name}{it.locked ? ' (locked)' : ''}</button></td>
                          <td className="muted">{it.dept ? deptOf(it.dept).name : '—'}</td>
                          <td>{it.q}</td><td>{ftin(it.x)}</td><td>{r1(it.y)}&quot;</td><td>{r1(it.l)} × {r1(it.w)}</td><td>{r1(it.q * it.ch)}&quot;{g.kind === 'step' && it.x < g.upL ? ' up' : ''}</td><td>{lbs(it.q * it.lb)} lb</td>
                        </tr>
                      );
                    })}
                    {!rows.length && <tr><td colSpan={9} className="muted">Nothing on the truck yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

