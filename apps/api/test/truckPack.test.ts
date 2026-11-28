import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { migrate } from '../src/migrate';
import { buildApp } from '../src/app';
import { pool } from '../src/db';
import { closeAdminPool } from '../src/storage';
import { BUILTIN_CASES, DEFAULT_TRUCKS, DEFAULT_DEPARTMENTS, problems, tiedownsNeeded, tiedownsOn, geo, DEFAULT_RESTRAINT_SETTINGS } from '../src/truckPack';
import { withTenant } from '../src/db';

let app: FastifyInstance;
const run = Date.now().toString(36);
before(async () => {
  await migrate();
  app = await buildApp();
});
after(async () => {
  await app.close();
  await pool.end();
  await closeAdminPool();
});

type S = { cookie: string };
async function call(s: S | null, method: string, url: string, payload?: unknown) {
  const r = await app.inject({ method: method as any, url, payload: payload as any, headers: s ? { cookie: s.cookie } : {} });
  let json: any;
  try { json = r.json(); } catch { /* pdf */ }
  return { status: r.statusCode, json, body: r.rawPayload, headers: r.headers };
}
async function register(tag: string): Promise<S> {
  const r = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { company: `Truck ${tag} ${run}`, name: `Boss ${tag}`, email: `tp-${tag}-${run}@test.example`, password: 'password123' } });
  assert.equal(r.statusCode, 200, r.body);
  return { cookie: `lo_token=${r.cookies.find((x) => x.name === 'lo_token')!.value}` };
}
async function login(email: string): Promise<S> {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'password123' } });
  assert.equal(r.statusCode, 200, r.body);
  return { cookie: `lo_token=${r.cookies.find((x) => x.name === 'lo_token')!.value}` };
}

const item = (uid: string, k: { id: string; name: string; code: string; width: number; length: number; height: number; weight: number; color: string; cart: boolean; stackable: boolean }, x: number, y: number, q = 1) => ({
  uid, caseTypeId: k.id, name: k.name, code: k.code, cw: k.width, cl: k.length, ch: k.height, lb: k.weight, color: k.color, cart: k.cart, stackable: k.stackable,
  x, y, l: Math.min(k.width, k.length), w: Math.max(k.width, k.length), q,
});

test('truck pack: starter library, plan save with version check, PDF, copy and delete', async () => {
  const a = await register('a');
  const lib = await call(a, 'GET', '/api/truck-pack');
  assert.equal(lib.status, 200, JSON.stringify(lib.json));
  assert.equal(lib.json.trucks.length, DEFAULT_TRUCKS.length);
  assert.equal(lib.json.cases.length, BUILTIN_CASES.length);
  assert.deepEqual(lib.json.plans, []);
  // opening it again does not add the starter library twice
  assert.equal((await call(a, 'GET', '/api/truck-pack')).json.cases.length, BUILTIN_CASES.length);

  const trailer = lib.json.trucks.find((t: any) => t.length === 630);
  assert.ok(trailer);
  const full = lib.json.cases.find((k: any) => k.builtinKey === 'std:full');
  const ks28 = lib.json.cases.find((k: any) => k.builtinKey === 'la:ks28x4');
  assert.equal(ks28.cart, true);
  assert.equal(ks28.stackable, false);
  assert.equal(ks28.weight, 814);

  const created = await call(a, 'POST', '/api/truck-pack/plans', { name: 'Arena run', truckId: trailer.id });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const plan = created.json.plan;
  assert.equal(plan.truckName, trailer.name);
  assert.equal(plan.length, 630);
  assert.equal(plan.version, 1);

  const body = {
    name: 'Arena run', eventId: null, truckId: trailer.id, truckName: trailer.name, length: 630, width: 100, height: 108, payload: 45000,
    items: [item('a1', ks28, 0, 0), item('a2', full, 32, 0, 4)], unplaced: [], notes: 'Subs first', version: 1,
  };
  const saved = await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, body);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.plan.version, 2);
  assert.equal(saved.json.plan.caseCount, 5);
  assert.equal(saved.json.plan.weight, 814 + 4 * 250);
  assert.equal(saved.json.plan.items.length, 2);

  // a second editor still holding version 1 is refused and shown the newer plan
  const stale = await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, { ...body, items: [] });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.plan.version, 2);
  // duplicate uids and bad numbers are rejected
  assert.equal((await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, { ...body, version: 2, items: [item('x', full, 0, 0), item('x', full, 30, 0)] })).status, 400);
  assert.equal((await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, { ...body, version: 2, items: [{ ...item('y', full, 0, 0), q: 0 }] })).status, 400);

  const list = await call(a, 'GET', '/api/truck-pack');
  assert.equal(list.json.plans.length, 1);
  assert.equal(list.json.plans[0].caseCount, 5);

  // straps, load bars, their spacing and locked cases are saved with the plan (and default sensibly)
  assert.deepEqual(saved.json.plan.restraints, []);
  assert.equal(saved.json.plan.restraintSettings.barT, 2);
  const withR = await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, {
    ...body, version: 2, items: [{ ...item('a1', ks28, 0, 0), locked: true }, { ...item('a2', full, 34, 0, 4) }],
    restraints: [{ uid: 'r1', kind: 'strap', x: 32 }, { uid: 'r2', kind: 'bar', x: 58 }],
    restraintSettings: { barT: 2.5, strapT: 1, barEvery: 10, strapEvery: 0, auto: false },
  });
  assert.equal(withR.status, 200, JSON.stringify(withR.json));
  assert.equal(withR.json.plan.items[0].locked, true);
  assert.deepEqual(withR.json.plan.restraints.map((r: any) => r.kind), ['strap', 'bar']);
  assert.equal(withR.json.plan.restraintSettings.barT, 2.5);
  assert.equal(withR.json.plan.restraintSettings.auto, false);
  // a save without restraints keeps the ones already there
  const keep = await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, { ...body, version: 3 });
  assert.equal(keep.json.plan.restraints.length, 2);
  body.version = 4;
  assert.equal((await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, { ...body, restraints: [{ uid: 'x', kind: 'strap', x: 1 }, { uid: 'x', kind: 'bar', x: 9 }] })).status, 400);
  assert.equal((await call(a, 'PUT', `/api/truck-pack/plans/${plan.id}`, { ...body, restraints: [{ uid: 'x', kind: 'rope', x: 1 }] })).status, 400);

  const pdf = await call(a, 'GET', `/api/truck-pack/plans/${plan.id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(String(pdf.headers['content-disposition']), /Arena-run-truck-pack\.pdf/);

  const copy = await call(a, 'POST', `/api/truck-pack/plans/${plan.id}/copy`, {});
  assert.equal(copy.status, 201);
  assert.equal(copy.json.plan.name, 'Arena run (copy)');
  assert.equal(copy.json.plan.items.length, 2);
  assert.equal(copy.json.plan.restraints.length, 2);
  assert.equal(copy.json.plan.restraintSettings.barT, 2.5);

  // editing the library later does not change a saved plan's copy of the case
  assert.equal((await call(a, 'PATCH', `/api/truck-pack/case-types/${full.id}`, { weight: 300 })).json.caseType.weight, 300);
  assert.equal((await call(a, 'GET', `/api/truck-pack/plans/${plan.id}`)).json.plan.items[1].lb, 250);

  assert.equal((await call(a, 'DELETE', `/api/truck-pack/plans/${copy.json.plan.id}`)).status, 200);
  assert.equal((await call(a, 'GET', `/api/truck-pack/plans/${copy.json.plan.id}`)).status, 404);
});

test('truck pack: custom cases, trucks, restoring built-ins', async () => {
  const a = await register('b');
  await call(a, 'GET', '/api/truck-pack');
  const k = await call(a, 'POST', '/api/truck-pack/case-types', { name: 'Amp rack', width: 24, length: 30, height: 40, weight: 310, stackable: false });
  assert.equal(k.status, 201, JSON.stringify(k.json));
  assert.equal(k.json.caseType.code, 'AMPR');
  assert.equal(k.json.caseType.category, 'custom');
  assert.equal(k.json.caseType.stackable, false);
  // a cart is never stackable
  const cart = await call(a, 'POST', '/api/truck-pack/case-types', { name: 'Sub dolly', width: 30, length: 50, height: 60, weight: 500, cart: true, stackable: true });
  assert.equal(cart.json.caseType.stackable, false);
  assert.equal((await call(a, 'POST', '/api/truck-pack/case-types', { name: 'Bad', width: 0, length: 30, height: 40, weight: 1 })).status, 400);

  // confirming a placeholder weight clears the "estimated" mark
  const half = (await call(a, 'GET', '/api/truck-pack')).json.cases.find((c: any) => c.builtinKey === 'std:half');
  assert.equal(half.weightEstimated, true);
  assert.equal((await call(a, 'PATCH', `/api/truck-pack/case-types/${half.id}`, { weight: 135 })).json.caseType.weightEstimated, false);

  assert.equal((await call(a, 'DELETE', `/api/truck-pack/case-types/${half.id}`)).status, 200);
  const restored = await call(a, 'POST', '/api/truck-pack/case-types/restore', {});
  assert.equal(restored.json.added, 1);
  assert.ok(restored.json.cases.some((c: any) => c.builtinKey === 'std:half'));

  const t = await call(a, 'POST', '/api/truck-pack/trucks', { name: "48' trailer", length: 570, width: 100, height: 108, payload: 40000 });
  assert.equal(t.status, 201);
  assert.equal((await call(a, 'PATCH', `/api/truck-pack/trucks/${t.json.truck.id}`, { name: "48' reefer", length: 560, width: 98, height: 104, payload: 38000 })).json.truck.length, 560);
  const trucks = (await call(a, 'GET', '/api/truck-pack')).json.trucks;
  for (const x of trucks.slice(1)) assert.equal((await call(a, 'DELETE', `/api/truck-pack/trucks/${x.id}`)).status, 200);
  assert.equal((await call(a, 'DELETE', `/api/truck-pack/trucks/${trucks[0].id}`)).status, 409); // keep at least one
});

test('truck pack: plans are per company and closed to crew', async () => {
  const a = await register('c');
  const b = await register('d');
  const lib = (await call(a, 'GET', '/api/truck-pack')).json;
  const p = (await call(a, 'POST', '/api/truck-pack/plans', { name: 'Private', truckId: lib.trucks[0].id })).json.plan;
  assert.equal((await call(b, 'GET', `/api/truck-pack/plans/${p.id}`)).status, 404);
  assert.equal((await call(b, 'GET', `/api/truck-pack/plans/${p.id}/pdf`)).status, 404);
  assert.equal((await call(b, 'DELETE', `/api/truck-pack/plans/${p.id}`)).status, 404);
  assert.equal((await call(b, 'GET', '/api/truck-pack')).json.plans.length, 0);
  // company B cannot make a plan on company A's truck
  assert.equal((await call(b, 'POST', '/api/truck-pack/plans', { name: 'Nope', truckId: lib.trucks[0].id })).status, 404);

  const email = `tp-crew-${run}@test.example`;
  assert.equal((await call(a, 'POST', '/api/crew', { name: 'Crew Person', email, password: 'password123' })).status, 201);
  const crew = await login(email);
  assert.equal((await call(crew, 'GET', '/api/truck-pack')).status, 403);
  assert.equal((await call(crew, 'GET', `/api/truck-pack/plans/${p.id}`)).status, 403);
  assert.equal((await call(null, 'GET', '/api/truck-pack')).status, 401);
});

test('truck pack: a case sitting on a strap or load bar is flagged', () => {
  const k = { caseTypeId: null, name: 'Full', code: 'FULL', cw: 24, cl: 48, ch: 26, lb: 250, color: '#4C9AFF', cart: false, stackable: true };
  const d = { length: 630, width: 100, height: 108 };
  const items = [{ ...k, uid: 'a', x: 0, y: 0, l: 24, w: 48, q: 1 }, { ...k, uid: 'b', x: 26, y: 0, l: 24, w: 48, q: 1 }];
  assert.equal(problems(items, d, [{ uid: 'r', kind: 'bar', x: 24 }], DEFAULT_RESTRAINT_SETTINGS).size, 0); // 24..26 is clear
  const bad = problems(items, d, [{ uid: 'r', kind: 'bar', x: 25 }], DEFAULT_RESTRAINT_SETTINGS);
  assert.ok(bad.has('b') && bad.has('r') && !bad.has('a'));
});

test('truck pack: departments, flatbeds and drop decks, new built-in gear', async () => {
  const a = await register('e');
  const lib = (await call(a, 'GET', '/api/truck-pack')).json;
  assert.deepEqual(lib.departments.map((d: any) => d.key), DEFAULT_DEPARTMENTS.map((d) => d.key));
  const dept = (key: string) => lib.departments.find((d: any) => d.key === key).id;
  const byKey = (k: string) => lib.cases.find((c: any) => c.builtinKey === k);
  assert.equal(byKey('rak:larak2avb').departmentId, dept('audio'));
  assert.equal(byKey('rak:larak2avb').weight, 223.8);
  assert.equal(byKey('tyl:gt10').departmentId, dept('lighting'));
  assert.equal(byKey('tyl:gt10').maxStack, 2);
  assert.equal(byKey('deck:8x4').departmentId, dept('staging'));
  assert.ok(byKey('tom:2020x10'));
  assert.equal(byKey('std:full').departmentId, dept('other'));

  const step = lib.trucks.find((t: any) => t.kind === 'step' && t.length === 636);
  assert.equal(step.upperLength, 132);
  assert.equal(step.upperHeight, 102);
  assert.ok(lib.trucks.some((t: any) => t.kind === 'flat' && t.length === 576));
  const van = lib.trucks.find((t: any) => t.kind === 'box' && t.length === 630);
  assert.deepEqual(van.etrack.rails, [30, 66]);

  // a plan keeps the truck's shape
  const p = (await call(a, 'POST', '/api/truck-pack/plans', { name: 'Drop deck run', truckId: step.id })).json.plan;
  assert.equal(p.truckSpec.kind, 'step');
  assert.equal(p.truckSpec.upL, 132);
  const gt = byKey('tyl:gt10');
  const it = { ...item('g1', gt, 0, 0, 2), dept: gt.departmentId, maxStack: 2 };
  const save = await call(a, 'PUT', `/api/truck-pack/plans/${p.id}`, {
    name: p.name, truckId: step.id, truckName: step.name, length: 636, width: 102, height: 120, payload: 46000,
    items: [it, { ...item('g2', gt, 0, 30, 1), dept: '00000000-0000-4000-8000-000000000000' }], unplaced: [], version: p.version,
    restraints: [{ uid: 's1', kind: 'strap', x: 30 }, { uid: 's2', kind: 'strap', x: 90 }],
    restraintSettings: { ...DEFAULT_RESTRAINT_SETTINGS, wll: 5000, headboard: false }, truckSpec: { ...p.truckSpec, upL: 140 },
  });
  assert.equal(save.status, 200, JSON.stringify(save.json));
  assert.equal(save.json.plan.truckSpec.upL, 140);
  assert.equal(save.json.plan.restraintSettings.wll, 5000);
  assert.equal(save.json.plan.items[0].dept, gt.departmentId);
  assert.equal(save.json.plan.items[1].dept, null); // a department from somewhere else is dropped
  const pdf = await call(a, 'GET', `/api/truck-pack/plans/${p.id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');
  const copy = (await call(a, 'POST', `/api/truck-pack/plans/${p.id}/copy`, {})).json.plan;
  assert.equal(copy.truckSpec.upL, 140);

  // departments
  const rig = await call(a, 'POST', '/api/truck-pack/departments', { name: 'Rigging' });
  assert.equal(rig.status, 201);
  assert.equal((await call(a, 'POST', '/api/truck-pack/departments', { name: 'rigging' })).status, 409);
  assert.equal((await call(a, 'PATCH', `/api/truck-pack/departments/${rig.json.department.id}`, { color: '#112233' })).json.department.color, '#112233');
  const moved = await call(a, 'PATCH', `/api/truck-pack/case-types/${byKey('tom:2020x10').id}`, { departmentId: rig.json.department.id, maxStack: 4 });
  assert.equal(moved.json.caseType.departmentId, rig.json.department.id);
  assert.equal(moved.json.caseType.maxStack, 4);
  assert.equal(moved.json.caseType.weightEstimated, true); // a department change isn't a weight
  assert.equal((await call(a, 'PATCH', `/api/truck-pack/case-types/${byKey('tom:2020x10').id}`, { departmentId: '00000000-0000-4000-8000-000000000000' })).status, 404);
  assert.equal((await call(a, 'DELETE', `/api/truck-pack/departments/${rig.json.department.id}`)).status, 200);
  assert.equal((await call(a, 'GET', '/api/truck-pack')).json.cases.find((c: any) => c.builtinKey === 'tom:2020x10').departmentId, null);

  // trucks: kinds and the standard fleet
  const flat = await call(a, 'POST', '/api/truck-pack/trucks', { name: 'Lowboy', kind: 'step', length: 600, width: 102, height: 120, payload: 40000, upperLength: 120 });
  assert.equal(flat.status, 201, JSON.stringify(flat.json));
  assert.equal(flat.json.truck.upperLength, 120);
  assert.equal(flat.json.truck.upperHeight, 102);
  const asFlat = await call(a, 'PATCH', `/api/truck-pack/trucks/${flat.json.truck.id}`, { name: 'Flat', kind: 'flat', length: 600, width: 102, height: 102, payload: 40000 });
  assert.equal(asFlat.json.truck.kind, 'flat');
  assert.equal(asFlat.json.truck.upperLength, null);
  const et = await call(a, 'PATCH', `/api/truck-pack/trucks/${van.id}`, { name: van.name, length: 630, width: 100, height: 108, payload: 45000, etrack: { rails: [24, 48, 72], vEvery: 4, depth: 0.5 } });
  assert.deepEqual(et.json.truck.etrack, { rails: [24, 48, 72], vEvery: 4, depth: 0.5 });
  assert.equal((await call(a, 'DELETE', `/api/truck-pack/trucks/${step.id}`)).status, 200);
  const back = await call(a, 'POST', '/api/truck-pack/trucks/restore', {});
  assert.equal(back.json.added, 1);
  assert.ok(back.json.trucks.some((t: any) => t.builtinKey === 'step53'));
});

test('truck pack: a company from before departments is upgraded once', async () => {
  const a = await register('f');
  await call(a, 'GET', '/api/truck-pack');
  const tid = JSON.parse(Buffer.from(a.cookie.split('=')[1].split('.')[1], 'base64url').toString()).tid as string;
  // what an older company looks like: no departments, no new built-ins, only the first two trucks
  await withTenant(tid, async (c) => {
    await c.query('DELETE FROM pack_departments');
    await c.query("DELETE FROM case_types WHERE builtin_key ~ '^(rak|tom|tyl|deck):'");
    await c.query("DELETE FROM trucks WHERE builtin_key NOT IN ('van53', 'box26')");
    await c.query('UPDATE trucks SET builtin_key = NULL');
  });
  const lib = (await call(a, 'GET', '/api/truck-pack')).json;
  assert.equal(lib.departments.length, DEFAULT_DEPARTMENTS.length);
  assert.equal(lib.cases.length, BUILTIN_CASES.length);
  assert.ok(lib.cases.every((c: any) => c.departmentId));
  assert.equal(lib.trucks.length, DEFAULT_TRUCKS.length); // the two it had are matched by name, not added twice
  // and only once: a case deleted after the upgrade stays deleted
  const gt = lib.cases.find((c: any) => c.builtinKey === 'tyl:gt5');
  await call(a, 'DELETE', `/api/truck-pack/case-types/${gt.id}`);
  assert.equal((await call(a, 'GET', '/api/truck-pack')).json.cases.length, BUILTIN_CASES.length - 1);
});

test('truck pack: deck height zones and FMCSA tiedown counts', () => {
  const k = { caseTypeId: null, name: 'Tall', code: 'T', cw: 24, cl: 48, ch: 26, lb: 250, color: '#4C9AFF', cart: false, stackable: true };
  const d = { length: 636, width: 102, height: 120 };
  const spec = { kind: 'step' as const, upL: 132, upH: 102 };
  const on = (uid: string, x: number, q: number) => ({ ...k, uid, x, y: 0, l: 48, w: 24, q });
  assert.equal(problems([on('a', 0, 3)], d, [], DEFAULT_RESTRAINT_SETTINGS, spec).size, 0); // 78" on the upper deck
  assert.ok(problems([on('a', 0, 4)], d, [], DEFAULT_RESTRAINT_SETTINGS, spec).has('a')); // 104" is over 102" there
  assert.equal(problems([on('a', 140, 4)], d, [], DEFAULT_RESTRAINT_SETTINGS, spec).size, 0); // fine on the lower deck
  assert.ok(problems([on('a', 110, 1)], d, [], DEFAULT_RESTRAINT_SETTINGS, spec).has('a')); // across the step
  // on an open deck a strap takes no floor, so a case under it is fine
  assert.equal(problems([on('a', 140, 1)], d, [{ uid: 's', kind: 'strap', x: 160 }], DEFAULT_RESTRAINT_SETTINGS, spec).size, 0);

  assert.equal(tiedownsNeeded({ l: 48, q: 1, lb: 250 }), 1);
  assert.equal(tiedownsNeeded({ l: 48, q: 5, lb: 250 }), 2); // over 1,100 lb
  assert.equal(tiedownsNeeded({ l: 96, q: 1, lb: 100 }), 2);
  assert.equal(tiedownsNeeded({ l: 122, q: 1, lb: 212 }), 3);
  assert.equal(tiedownsNeeded({ l: 250, q: 1, lb: 500 }), 4);
  const g = geo({ length: 636, width: 102, height: 102 }, { kind: 'flat' });
  const tall = { uid: 't', x: 0, l: 48, q: 3, ch: 26, lb: 250 }, low = { uid: 'l', x: 0, l: 48, q: 1, ch: 26, lb: 250 };
  const rs = [{ uid: 's', kind: 'strap' as const, x: 24 }];
  assert.deepEqual(tiedownsOn(tall, [tall, low], rs, g), { have: 1, rides: 0 });
  assert.deepEqual(tiedownsOn(low, [tall, low], rs, g), { have: 0, rides: 1 }); // the strap rides on the taller stack
});
