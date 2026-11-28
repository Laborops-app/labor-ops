import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { migrate } from '../src/migrate';
import { buildApp } from '../src/app';
import { pool } from '../src/db';
import { closeAdminPool } from '../src/storage';
import { BUILTIN_CASES, problems, DEFAULT_RESTRAINT_SETTINGS } from '../src/truckPack';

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
  assert.equal(lib.json.trucks.length, 2);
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
