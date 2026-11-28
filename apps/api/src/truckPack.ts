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
  /** starting department (a DEFAULT_DEPARTMENTS key) and the most that may be stacked (beyond what the ceiling allows) */
  dept?: string; maxStack?: number;
};

const STD = 'Standard road cases';
const CL = 'CaseLabs 24 × 48';
const PROD = 'Production heavy';
const TP = 'Truck-pack footprints';
const UTIL = 'Mixer & utility';
const LA = 'L-Acoustics on carts';
const RAK = 'L-Acoustics amp racks';
const TOM = 'Tomcat truss on carts';
const TYL = 'Tyler GT truss';
const DECK = 'Stage decks';

export const CATEGORY_ORDER = [LA, RAK, TOM, TYL, DECK, STD, CL, PROD, TP, UTIL, 'custom'];

export const BUILTIN_CASES: BuiltinCase[] = [
  // L-Acoustics on their chariots (carts roll and are never stacked)
  { key: 'la:ks28x4', category: LA, name: 'KS28 ×4 on KS28-CHARIOT', code: 'KS28', w: 32, l: 57.1, h: 95.1, lb: 814, cart: true, stackable: false, dept: 'audio', color: '#9EC1E0' },
  { key: 'la:ks28x3', category: LA, name: 'KS28 ×3 on KS28-CHARIOT', code: 'KS28', w: 32, l: 57.1, h: 73.2, lb: 640, cart: true, stackable: false, dept: 'audio', color: '#B6D2EA' },
  { key: 'la:k1x4', category: LA, name: 'K1 ×4 on K1-CHARIOT2', code: 'K1', w: 24, l: 57.1, h: 80, lb: 1000, estW: true, estS: true, cart: true, stackable: false, dept: 'audio', color: '#E6A1A1' },
  { key: 'la:k1sbx4', category: LA, name: 'K1-SB ×4 on K1-CHARIOT2', code: 'K1SB', w: 24, l: 57.1, h: 80, lb: 800, estW: true, estS: true, cart: true, stackable: false, dept: 'audio', color: '#D49494' },
  { key: 'la:k2x4', category: LA, name: 'K2 ×4 on K2-CHARIOT', code: 'K2', w: 32, l: 57, h: 66, lb: 602, estS: true, cart: true, stackable: false, dept: 'audio', color: '#F0B3C8' },
  { key: 'la:k3x4', category: LA, name: 'K3 ×4 on K3-CHARIOT', code: 'K3', w: 24, l: 42, h: 66, lb: 440, estW: true, estS: true, cart: true, stackable: false, dept: 'audio', color: '#F5C6A5' },
  { key: 'la:karax4', category: LA, name: 'KARA II ×4 on cart', code: 'KARA', w: 22, l: 32, h: 50, lb: 270, estW: true, estS: true, cart: true, stackable: false, dept: 'audio', color: '#B9D7F0' },
  { key: 'la:l2', category: LA, name: 'L2 on L2-CHARIOT', code: 'L2', w: 24, l: 43.2, h: 55, lb: 418, estS: true, cart: true, stackable: false, dept: 'audio', color: '#C9B7F0' },
  { key: 'la:l2d', category: LA, name: 'L2D on L2D-CHARIOT', code: 'L2D', w: 24, l: 43.2, h: 57, lb: 398, estW: true, estS: true, cart: true, stackable: false, dept: 'audio', color: '#B3A3E0' },
  // L-Acoustics amp racks. LA-RAK II AVB: 609 × 662 × 513 mm and 101.5 kg with its contents (L-Acoustics spec sheet).
  // LA-RAK III and the original LA-RAK are mechanically compatible; their size and weight here are placeholders.
  { key: 'rak:larak2avb', category: RAK, name: 'LA-RAK II AVB touring rack', code: 'RAK2', w: 24, l: 26.1, h: 20.2, lb: 223.8, maxStack: 3, dept: 'audio', color: '#8FB3D9' },
  { key: 'rak:larak3', category: RAK, name: 'LA-RAK III touring rack', code: 'RAK3', w: 24, l: 26.1, h: 20.2, lb: 230, estW: true, estS: true, maxStack: 3, dept: 'audio', color: '#A7C4E2' },
  { key: 'rak:larak', category: RAK, name: 'LA-RAK (LA8) touring rack', code: 'RAK', w: 24, l: 26.1, h: 20.2, lb: 220, estW: true, estS: true, maxStack: 3, dept: 'audio', color: '#7FA3C9' },
  // Tomcat truss as it rolls on the truck. Cross sections are Tomcat's; cart / caster sizes and all weights are placeholders
  // (empty truss: put in your pre-rigged weight).
  { key: 'tom:1212x10', category: TOM, name: 'Tomcat 12 × 12 light duty 10′ · cart of 4', code: 'TC12', w: 26, l: 124, h: 32, lb: 330, estW: true, estS: true, cart: true, stackable: false, dept: 'lighting', color: '#D9D2C3' },
  { key: 'tom:1212x8', category: TOM, name: 'Tomcat 12 × 12 light duty 8′ · cart of 4', code: 'TC12', w: 26, l: 100, h: 32, lb: 280, estW: true, estS: true, cart: true, stackable: false, dept: 'lighting', color: '#CFC6B3' },
  { key: 'tom:1212x5', category: TOM, name: 'Tomcat 12 × 12 light duty 5′ · cart of 4', code: 'TC12', w: 26, l: 64, h: 32, lb: 200, estW: true, estS: true, cart: true, stackable: false, dept: 'lighting', color: '#C4BAA4' },
  { key: 'tom:1616x10', category: TOM, name: 'Tomcat 16 × 16 middle duty 10′ · cart of 4', code: 'TC16', w: 34, l: 124, h: 40, lb: 420, estW: true, estS: true, cart: true, stackable: false, dept: 'lighting', color: '#E4CFA0' },
  { key: 'tom:2020x10', category: TOM, name: 'Tomcat 20.5 × 20.5 medium duty 10′ · casters', code: 'TC20', w: 20.5, l: 120, h: 26, lb: 120, estW: true, estS: true, maxStack: 3, dept: 'lighting', color: '#EAD9B0' },
  { key: 'tom:2020x8', category: TOM, name: 'Tomcat 20.5 × 20.5 medium duty 8′ · casters', code: 'TC20', w: 20.5, l: 96, h: 26, lb: 100, estW: true, estS: true, maxStack: 3, dept: 'lighting', color: '#E0CC9C' },
  { key: 'tom:2020x5', category: TOM, name: 'Tomcat 20.5 × 20.5 medium duty 5′ · casters', code: 'TC20', w: 20.5, l: 60, h: 26, lb: 75, estW: true, estS: true, maxStack: 3, dept: 'lighting', color: '#D6C08A' },
  { key: 'tom:2030x10', category: TOM, name: 'Tomcat 20.5 × 30 heavy duty 10′ · casters', code: 'TC30', w: 20.5, l: 120, h: 36, lb: 160, estW: true, estS: true, maxStack: 2, dept: 'lighting', color: '#F0C987' },
  { key: 'tom:prerig93', category: TOM, name: 'Tomcat pre-rig 26 × 30 · 7′9″ double hung', code: 'TCPR', w: 26, l: 93, h: 36, lb: 260, estW: true, estS: true, cart: true, stackable: false, dept: 'lighting', color: '#F2B880' },
  { key: 'tom:prerig120', category: TOM, name: 'Tomcat pre-rig 26 × 30 · 10′', code: 'TCPR', w: 26, l: 120, h: 36, lb: 310, estW: true, estS: true, cart: true, stackable: false, dept: 'lighting', color: '#EBA86E' },
  { key: 'tom:nemesis10', category: TOM, name: 'Tomcat Nemesis pre-rig 14 × 24 · 10′', code: 'NEM', w: 24, l: 122, h: 42, lb: 220, estW: true, estS: true, cart: true, stackable: false, dept: 'lighting', color: '#E39A5F' },
  // Tyler GT on its wheeled legs: 24" wide × 42" tall; weights with legs from rental spec sheets. Stacks two high.
  { key: 'tyl:gt10', category: TYL, name: 'Tyler GT 10′ · wheeled legs', code: 'GT10', w: 24, l: 122, h: 42, lb: 212, estS: true, maxStack: 2, dept: 'lighting', color: '#8ED1A5' },
  { key: 'tyl:gt8', category: TYL, name: 'Tyler GT 8′ · wheeled legs', code: 'GT8', w: 24, l: 98, h: 42, lb: 192, estS: true, maxStack: 2, dept: 'lighting', color: '#7CC494' },
  { key: 'tyl:gt5', category: TYL, name: 'Tyler GT 5′ · wheeled legs', code: 'GT5', w: 24, l: 62, h: 42, lb: 160, estS: true, maxStack: 2, dept: 'lighting', color: '#6AB683' },
  { key: 'tyl:gtv10', category: TYL, name: 'Tyler GT-V 10′ · wheeled legs', code: 'GTV', w: 24, l: 122, h: 42, lb: 215, estW: true, estS: true, maxStack: 2, dept: 'lighting', color: '#5BA874' },
  // Stage decks, stacked flat (thickness and weight are placeholders)
  { key: 'deck:8x4', category: DECK, name: 'Stage deck 8 × 4', code: 'D8×4', w: 48, l: 96, h: 6, lb: 100, estW: true, estS: true, maxStack: 12, dept: 'staging', color: '#B8D86B' },
  { key: 'deck:4x4', category: DECK, name: 'Stage deck 4 × 4', code: 'D4×4', w: 48, l: 48, h: 6, lb: 55, estW: true, estS: true, maxStack: 12, dept: 'staging', color: '#A3C95A' },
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
  { key: 'util:mix1921', category: UTIL, name: 'G-TOUR 19 × 21 mixer case', code: 'MIX', w: 19, l: 21, h: 12, lb: 60, estW: true, estS: true, dept: 'audio', color: '#E0BE8E' },
  { key: 'util:2030', category: UTIL, name: 'G-TOUR 20 × 30 road case', code: '2030', w: 20, l: 30, h: 20, lb: 90, estW: true, estS: true, dept: 'audio', color: '#CDA06A' },
];

export type TruckKind = 'box' | 'flat' | 'step';
export type ETrack = { rails: number[]; vEvery: number; depth: number };
export const DEFAULT_ETRACK: ETrack = { rails: [30, 66], vEvery: 0, depth: 0 };
/**
 * Typical sizes and payloads; every company edits these to match its own fleet. Box units: inside size. Open decks:
 * deck length and width and the legal freight height (8'6" on a flatbed; on a drop deck 10' over the lower deck and
 * 8'6" over the 11' upper deck at the nose).
 */
export const DEFAULT_TRUCKS: { key: string; name: string; kind: TruckKind; length: number; width: number; height: number; payload: number; upL?: number; upH?: number; etrack?: ETrack }[] = [
  { key: 'van53', name: "53' dry van trailer", kind: 'box', length: 630, width: 100, height: 108, payload: 45000, etrack: DEFAULT_ETRACK },
  { key: 'box26', name: "26' box truck", kind: 'box', length: 312, width: 96, height: 96, payload: 10000, etrack: { rails: [30, 60], vEvery: 0, depth: 0 } },
  { key: 'van48', name: "48' dry van trailer", kind: 'box', length: 570, width: 100, height: 108, payload: 45000, etrack: DEFAULT_ETRACK },
  { key: 'flat53', name: "53' flatbed", kind: 'flat', length: 636, width: 102, height: 102, payload: 48000 },
  { key: 'flat48', name: "48' flatbed", kind: 'flat', length: 576, width: 102, height: 102, payload: 48000 },
  { key: 'step53', name: "53' drop deck (step deck)", kind: 'step', length: 636, width: 102, height: 120, payload: 46000, upL: 132, upH: 102 },
  { key: 'step48', name: "48' drop deck (step deck)", kind: 'step', length: 576, width: 102, height: 120, payload: 46000, upL: 132, upH: 102 },
];
export const DEFAULT_DEPARTMENTS = [
  { key: 'audio', name: 'Audio', color: '#4C9AFF' }, { key: 'lighting', name: 'Lighting', color: '#F2D16B' },
  { key: 'video', name: 'Video', color: '#C79BFF' }, { key: 'staging', name: 'Staging', color: '#7BC47F' }, { key: 'other', name: 'Other', color: '#9AA7B8' },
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
  dept: z.string().uuid().nullable().optional(),   // the department this stack is loaded for
  maxStack: z.number().int().min(1).max(60).nullable().optional(),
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
  barT: num(0.25, 12), strapT: num(0.25, 12),       // inches of floor each one takes (box units)
  barEvery: num(0, 60), strapEvery: num(0, 60),     // feet between them (0 = none)
  auto: z.boolean(),                                // add them on Auto-pack and Optimize
  wll: num(1, 50000).optional(),                    // working load limit of one tiedown strap, lb (open decks)
  headboard: z.boolean().optional(),                // open decks: a headboard stops the load at the nose
  keepDept: z.boolean().optional(),                 // Auto-pack and Optimize keep each department together
});
export const etrackSchema = z.object({ rails: z.array(num(1, 200)).max(3), vEvery: num(0, 60), depth: num(0, 6) });
export const truckSpecSchema = z.object({
  kind: z.enum(['box', 'flat', 'step']),
  upL: num(12, 600).nullable().optional(), upH: num(12, 200).nullable().optional(),
  etrack: etrackSchema.optional(),
});
export type TruckSpec = z.infer<typeof truckSpecSchema>;
export const DEFAULT_SPEC: TruckSpec = { kind: 'box', etrack: DEFAULT_ETRACK };
export type Restraint = z.infer<typeof restraintSchema>;
export type RestraintSettings = z.infer<typeof restraintSettingsSchema>;
export const DEFAULT_RESTRAINT_SETTINGS: RestraintSettings = { barT: 2, strapT: 1, barEvery: 8, strapEvery: 4, auto: true, wll: 3333, headboard: true, keepDept: true };
/** Floor a strap or bar takes. On an open deck a strap goes over the load and takes none. */
export const restraintThickness = (r: Restraint, s: RestraintSettings, spec: TruckSpec = DEFAULT_SPEC) => (r.kind === 'bar' ? s.barT : spec.kind === 'box' ? s.strapT : 0);

/** The usable space: walls or open deck, drop-deck zones, E-track rails and the width surface-mount track takes. */
export type Geo = { length: number; width: number; width0: number; height: number; kind: TruckKind; open: boolean; upL: number; upH: number; rise: number; rails: number[]; vEvery: number; etDepth: number };
export function geo(d: { length: number; width: number; height: number }, spec: TruckSpec = DEFAULT_SPEC): Geo {
  const kind = spec.kind ?? 'box';
  const g: Geo = { length: d.length, width: d.width, width0: d.width, height: d.height, kind, open: kind !== 'box', upL: 0, upH: d.height, rise: 0, rails: [], vEvery: 0, etDepth: 0 };
  if (kind === 'step') { g.upL = Math.min(spec.upL ?? 132, d.length - 24); g.upH = Math.min(spec.upH ?? d.height, d.height); g.rise = d.height - g.upH; }
  if (kind === 'box') {
    const et = spec.etrack ?? DEFAULT_ETRACK;
    g.rails = [...et.rails].filter((h) => h > 0 && h < d.height).sort((a, b) => a - b);
    g.vEvery = et.vEvery || 0;
    g.etDepth = g.rails.length || g.vEvery ? Math.max(0, et.depth || 0) : 0;
    g.width = d.width - 2 * g.etDepth;
  }
  return g;
}
/** Can a stack this tall sit from x to x + l? On a drop deck it must sit wholly on the upper or the lower deck. */
export function heightOk(g: Geo, x: number, l: number, h: number) {
  if (g.kind === 'step') {
    if (x + l <= g.upL + 0.01) return h <= g.upH + 0.01;
    if (x >= g.upL - 0.01) return h <= g.height + 0.01;
    return false;
  }
  return h <= g.height + 0.01;
}
export const baseZ = (g: Geo, it: { x: number }) => (g.kind === 'step' && it.x < g.upL - 0.01 ? g.rise : 0);

/**
 * FMCSA 49 CFR 393.110 minimum tiedowns for an article not blocked against moving forward: 1 if it is 5 ft or shorter
 * and 1,100 lb or lighter; 2 if 5 ft or shorter and heavier, or longer than 5 ft up to 10 ft; then 1 more for every
 * 10 ft (or part of 10 ft) beyond the first 10 ft.
 */
export function tiedownsNeeded(it: { l: number; q: number; lb: number }) {
  const lb = it.q * it.lb, L = it.l;
  return L <= 60 ? (lb <= 1100 ? 1 : 2) : L <= 120 ? 2 : 2 + Math.ceil((L - 120) / 120);
}
type TieItem = { uid: string; x: number; l: number; q: number; ch: number; lb: number };
/** Straps over a stack that bear on it: a strap rides on the tallest stack under it, so a shorter one beside it isn't held. */
export function tiedownsOn(it: TieItem, items: TieItem[], rs: Restraint[], g: Geo) {
  const top = (o: TieItem) => baseZ(g, o) + o.q * o.ch, mine = top(it);
  let have = 0, rides = 0;
  for (const r of rs) {
    if (r.kind !== 'strap' || r.x < it.x - 0.01 || r.x > it.x + it.l + 0.01) continue;
    let tallest = 0;
    for (const o of items) if (r.x >= o.x - 0.01 && r.x <= o.x + o.l + 0.01) tallest = Math.max(tallest, top(o));
    if (mine >= tallest - 6) have++; else rides++;
  }
  return { have, rides };
}
/** Where a strap sits: over the tallest stack under it (open deck), or the E-track rail it hooks into (box). */
export function strapHeight(r: Restraint, items: TieItem[], g: Geo) {
  let base = 0, top = 0, near = 0;
  for (const o of items) {
    const b = baseZ(g, o), tp = b + o.q * o.ch;
    if (r.x >= o.x - 0.01 && r.x <= o.x + o.l + 0.01 && tp > top) { top = tp; base = b; }
    if (o.x < r.x + 14 && o.x + o.l > r.x - 14) near = Math.max(near, o.q * o.ch);
  }
  if (g.open) { if (!top && g.kind === 'step' && r.x < g.upL) { base = g.rise; top = g.rise; } return { z: top + 0.5, base }; }
  if (!g.rails.length) return { z: 0, base: 0 };
  const want = ((near || g.height * 0.6) * 2) / 3;
  let pick = g.rails[0];
  for (const h of g.rails) if (Math.abs(h - want) < Math.abs(pick - want)) pick = h;
  return { z: pick, base: 0 };
}

/** Floor taken by straps and load bars. */
export function restraintLoss(rs: Restraint[], s: RestraintSettings, d: { width: number; height: number }, spec: TruckSpec = DEFAULT_SPEC) {
  const len = rs.reduce((n, r) => n + restraintThickness(r, s, spec), 0);
  return { bars: rs.filter((r) => r.kind === 'bar').length, straps: rs.filter((r) => r.kind === 'strap').length, len, sqft: (len * d.width) / 144, cuft: (len * d.width * d.height) / 1728 };
}
export type Unplaced = z.infer<typeof unplacedSchema>;

export const truckDims = {
  length: num(1, 1200), width: num(1, 200), height: num(1, 200), payload: z.number().int().min(1).max(200000),
};
export const truckShape = {
  kind: z.enum(['box', 'flat', 'step']).optional(),
  upperLength: num(12, 600).nullable().optional(), upperHeight: num(12, 200).nullable().optional(),
  etrack: etrackSchema.optional(),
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

/** Stacks that overlap another stack, a strap or bar band, or run past a wall, the ceiling or a deck's height limit. */
export function problems(items: Item[], d: { length: number; width: number; height: number }, rs: Restraint[] = [], s: RestraintSettings = DEFAULT_RESTRAINT_SETTINGS, spec: TruckSpec = DEFAULT_SPEC) {
  const bad = new Set<string>();
  const g = geo(d, spec);
  for (const it of items) for (const r of rs) { const th = restraintThickness(r, s, spec); if (th > 0 && it.x < r.x + th - 0.01 && it.x + it.l > r.x + 0.01) { bad.add(it.uid); bad.add(r.uid); } }
  const hit = (a: Item, b: Item) => a.x < b.x + b.l - 0.01 && a.x + a.l > b.x + 0.01 && a.y < b.y + b.w - 0.01 && a.y + a.w > b.y + 0.01;
  items.forEach((a, i) => {
    if (a.x < -0.01 || a.y < -0.01 || a.x + a.l > g.length + 0.01 || a.y + a.w > g.width + 0.01 || !heightOk(g, a.x, a.l, a.q * a.ch)) bad.add(a.uid);
    for (let j = i + 1; j < items.length; j++) if (hit(a, items[j])) { bad.add(a.uid); bad.add(items[j].uid); }
  });
  return bad;
}

/** Built-in cases added after the first catalog: a company that already had Truck pack gets these once, on upgrade. */
const SINCE_V3 = (k: BuiltinCase) => /^(rak|tom|tyl|deck):/.test(k.key);

/**
 * Give a company the built-in trucks, departments and cases the first time it opens Truck pack. A company that already
 * used it (it has cases but no departments yet) is upgraded once: departments are added, its built-in cases are put in
 * their department, and the cases and standard trucks added since are added.
 */
export async function ensureStarterLibrary(c: PoolClient, tid: string) {
  const r = (await c.query('SELECT (SELECT count(*) FROM trucks)::int AS t, (SELECT count(*) FROM case_types)::int AS k, (SELECT count(*) FROM pack_departments)::int AS d')).rows[0];
  if (r.d) return;
  const depts = new Map<string, string>();
  for (const [i, d] of DEFAULT_DEPARTMENTS.entries()) {
    const row = (await c.query(
      `INSERT INTO pack_departments (tenant_id, key, name, color, sort) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, lower(name)) DO UPDATE SET key = EXCLUDED.key RETURNING id`, [tid, d.key, d.name, d.color, i])).rows[0];
    depts.set(d.key, row.id);
  }
  await addStandardTrucks(c, tid, !r.t);
  if (!r.k) { await addBuiltinCases(c, tid, depts); return; }
  // upgrade: departments for the built-in cases already there, then the new built-ins
  for (const k of BUILTIN_CASES) {
    await c.query('UPDATE case_types SET department_id = COALESCE(department_id, $2), max_stack = COALESCE(max_stack, $3) WHERE builtin_key = $1',
      [k.key, depts.get(k.dept ?? 'other'), k.maxStack ?? null]);
  }
  await c.query("UPDATE case_types SET department_id = $1 WHERE department_id IS NULL", [depts.get('other')]);
  await addBuiltinCases(c, tid, depts, SINCE_V3);
}

/** Add the standard trucks the company doesn't have yet (matched by key, or by name for the first two). */
export async function addStandardTrucks(c: PoolClient, tid: string, fresh = false) {
  let added = 0;
  const have = (await c.query('SELECT builtin_key, lower(name) AS n FROM trucks')).rows as { builtin_key: string | null; n: string }[];
  for (const [i, t] of DEFAULT_TRUCKS.entries()) {
    const named = have.find((h) => h.n === t.name.toLowerCase());
    if (named) { if (!named.builtin_key) await c.query('UPDATE trucks SET builtin_key = $1 WHERE lower(name) = $2 AND builtin_key IS NULL', [t.key, t.name.toLowerCase()]); continue; }
    if (have.some((h) => h.builtin_key === t.key)) continue;
    const r = await c.query(
      `INSERT INTO trucks (tenant_id, builtin_key, name, kind, length_in, width_in, height_in, payload_lb, upper_length_in, upper_height_in, etrack, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,${fresh ? '$12' : '(SELECT COALESCE(max(sort),0)+1 FROM trucks)'}) ON CONFLICT (tenant_id, builtin_key) WHERE builtin_key IS NOT NULL DO NOTHING`,
      [tid, t.key, t.name, t.kind, t.length, t.width, t.height, t.payload, t.upL ?? null, t.upH ?? null, JSON.stringify(t.etrack ?? DEFAULT_ETRACK), ...(fresh ? [i] : [])],
    );
    added += r.rowCount ?? 0;
  }
  return added;
}

/** Add any built-in case the company does not have (used on first use and by "Restore built-in cases"). */
export async function addBuiltinCases(c: PoolClient, tid: string, depts?: Map<string, string>, only: (k: BuiltinCase) => boolean = () => true) {
  if (!depts) depts = new Map((await c.query('SELECT key, id FROM pack_departments WHERE key IS NOT NULL')).rows.map((d) => [d.key as string, d.id as string]));
  let added = 0;
  for (const [i, k] of BUILTIN_CASES.entries()) {
    if (!only(k)) continue;
    const r = await c.query(
      `INSERT INTO case_types (tenant_id, builtin_key, category, name, code, width_in, length_in, height_in, weight_lb, weight_estimated, size_estimated, stackable, cart, color, sort, department_id, max_stack)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (tenant_id, builtin_key) WHERE builtin_key IS NOT NULL DO NOTHING`,
      [tid, k.key, k.category, k.name, k.code, k.w, k.l, k.h, k.lb, !!k.estW, !!k.estS, k.stackable !== false && !k.cart, !!k.cart, k.color, i,
        depts.get(k.dept ?? 'other') ?? null, k.maxStack ?? null],
    );
    added += r.rowCount ?? 0;
  }
  return added;
}
