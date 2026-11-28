import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { withTenant, audit } from '../db';
import { guard } from '../auth';
import {
  addBuiltinCases, addStandardTrucks, ensureStarterLibrary, itemSchema, unplacedSchema, restraintSchema, restraintSettingsSchema, totals, truckDims, truckShape, truckSpecSchema,
  CATEGORY_ORDER, DEFAULT_ETRACK, DEFAULT_RESTRAINT_SETTINGS, DEFAULT_SPEC, type Item, type Unplaced, type Restraint, type RestraintSettings, type TruckSpec,
} from '../truckPack';
import { renderTruckPackPdf } from '../truckPackPdf';

const uuid = z.string().uuid();
const mgr = guard('admin', 'manager');
const n = (v: unknown) => Number(v);

const truckOut = (r: any) => ({
  id: r.id, name: r.name, length: n(r.length_in), width: n(r.width_in), height: n(r.height_in), payload: n(r.payload_lb),
  kind: r.kind ?? 'box', upperLength: r.upper_length_in == null ? null : n(r.upper_length_in), upperHeight: r.upper_height_in == null ? null : n(r.upper_height_in),
  etrack: { ...DEFAULT_ETRACK, ...(r.etrack ?? {}) }, builtinKey: r.builtin_key ?? null,
});
/** The part of a truck a plan keeps a copy of, besides its size. */
const specOf = (t: any): TruckSpec => ({
  kind: t.kind ?? 'box', ...(t.kind === 'step' ? { upL: t.upper_length_in == null ? 132 : n(t.upper_length_in), upH: t.upper_height_in == null ? n(t.height_in) : n(t.upper_height_in) } : {}),
  ...(t.kind === 'box' || !t.kind ? { etrack: { ...DEFAULT_ETRACK, ...(t.etrack ?? {}) } } : {}),
});
const deptOut = (r: any) => ({ id: r.id, key: r.key, name: r.name, color: r.color, sort: r.sort });
const caseOut = (r: any) => ({
  id: r.id, builtinKey: r.builtin_key, category: r.category, name: r.name, code: r.code,
  width: n(r.width_in), length: n(r.length_in), height: n(r.height_in), weight: n(r.weight_lb),
  weightEstimated: r.weight_estimated, sizeEstimated: r.size_estimated, stackable: r.stackable, cart: r.cart, color: r.color,
  departmentId: r.department_id ?? null, maxStack: r.max_stack ?? null,
});
const planSummary = (r: any) => ({
  id: r.id, name: r.name, eventId: r.event_id, eventName: r.event_name ?? null, truckId: r.truck_id, truckName: r.truck_name,
  length: n(r.length_in), width: n(r.width_in), height: n(r.height_in), payload: n(r.payload_lb),
  caseCount: r.case_count, weight: n(r.weight_lb), updatedAt: r.updated_at, updatedBy: r.updated_by_name ?? null,
});
const planOut = (r: any) => ({
  ...planSummary(r), items: r.items as Item[], unplaced: r.unplaced as Unplaced[], notes: r.notes, version: r.version,
  restraints: (r.restraints ?? []) as Restraint[], restraintSettings: { ...DEFAULT_RESTRAINT_SETTINGS, ...(r.restraint_settings ?? {}) } as RestraintSettings,
  truckSpec: { ...DEFAULT_SPEC, ...(r.truck_spec ?? {}) } as TruckSpec,
});

const PLAN_SELECT = `SELECT p.*, e.name AS event_name, u.name AS updated_by_name
  FROM load_plans p LEFT JOIN events e ON e.id = p.event_id LEFT JOIN users u ON u.id = p.updated_by`;

async function library(c: PoolClient) {
  const trucks = (await c.query('SELECT * FROM trucks ORDER BY sort, lower(name)')).rows.map(truckOut);
  const cases = (await c.query('SELECT * FROM case_types ORDER BY sort, lower(name)')).rows.map(caseOut);
  cases.sort((a, b) => (CATEGORY_ORDER.indexOf(a.category) + 1 || 99) - (CATEGORY_ORDER.indexOf(b.category) + 1 || 99));
  const departments = (await c.query('SELECT * FROM pack_departments ORDER BY sort, lower(name)')).rows.map(deptOut);
  return { trucks, cases, departments };
}

const caseBody = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(8).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  width: z.number().finite().gt(0).max(200), length: z.number().finite().gt(0).max(600), height: z.number().finite().gt(0).max(200),
  weight: z.number().finite().min(0).max(20000),
  stackable: z.boolean().optional(), cart: z.boolean().optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  departmentId: uuid.nullable().optional(),
  maxStack: z.number().int().min(1).max(60).nullable().optional(),
});
const truckBody = z.object({ name: z.string().trim().min(1).max(80), ...truckDims, ...truckShape });
const deptBody = z.object({ name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional() });
const DEPT_COLORS = ['#FF9EC7', '#3DC6C1', '#FF8A65', '#E0BE8E', '#C5E384', '#FFB86B', '#A3B8FF'];
/** Upper deck only on drop decks, E-track only on box units. */
const shapeCols = (b: z.infer<typeof truckBody>, cur?: any) => {
  const kind = b.kind ?? cur?.kind ?? 'box';
  return {
    kind,
    upL: kind === 'step' ? (b.upperLength !== undefined ? b.upperLength : cur?.upper_length_in ?? null) ?? 132 : null,
    upH: kind === 'step' ? (b.upperHeight !== undefined ? b.upperHeight : cur?.upper_height_in ?? null) ?? Math.min(102, b.height) : null,
    etrack: JSON.stringify(b.etrack ?? cur?.etrack ?? DEFAULT_ETRACK),
  };
};

const planBody = z.object({
  name: z.string().trim().min(1).max(120),
  eventId: uuid.nullable().optional(),
  truckId: uuid.nullable().optional(),
  truckName: z.string().trim().min(1).max(80),
  ...truckDims,
  items: z.array(itemSchema).max(800),
  unplaced: z.array(unplacedSchema).max(200),
  notes: z.string().max(4000).nullable().optional(),
  restraints: z.array(restraintSchema).max(200).optional(),
  restraintSettings: restraintSettingsSchema.optional(),
  truckSpec: truckSpecSchema.optional(),
  version: z.number().int().min(1),
});

const PALETTE = ['#FFB86B', '#7FD8FF', '#E9A6FF', '#FFE08A', '#9FF0C8', '#FFA3A3', '#A3B8FF'];
const codeFrom = (name: string) => (name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'CASE');

export async function truckPackRoutes(app: FastifyInstance) {
  // Everything the list page needs: plans (optionally for one event), the fleet and the case library.
  app.get('/api/truck-pack', { preHandler: mgr }, async (req) => {
    const { eventId } = z.object({ eventId: uuid.optional() }).parse(req.query);
    return withTenant(req.user.tid, async (c) => {
      await ensureStarterLibrary(c, req.user.tid);
      const plans = (await c.query(`${PLAN_SELECT} ${eventId ? 'WHERE p.event_id = $1' : ''} ORDER BY p.updated_at DESC LIMIT 500`, eventId ? [eventId] : [])).rows.map(planSummary);
      return { plans, ...(await library(c)) };
    });
  });

  // ---- Plans
  app.post('/api/truck-pack/plans', { preHandler: mgr }, async (req, reply) => {
    const b = z.object({ name: z.string().trim().min(1).max(120), truckId: uuid, eventId: uuid.nullable().optional() }).parse(req.body);
    const r = await withTenant(req.user.tid, async (c) => {
      const t = (await c.query('SELECT * FROM trucks WHERE id = $1', [b.truckId])).rows[0];
      if (!t) return { code: 404, error: 'Truck not found' };
      if (b.eventId && !(await c.query('SELECT 1 FROM events WHERE id = $1', [b.eventId])).rowCount) return { code: 404, error: 'Event not found' };
      const p = (await c.query(
        `INSERT INTO load_plans (tenant_id, name, event_id, truck_id, truck_name, length_in, width_in, height_in, payload_lb, created_by, updated_by, truck_spec)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11) RETURNING id`,
        [req.user.tid, b.name, b.eventId ?? null, t.id, t.name, t.length_in, t.width_in, t.height_in, t.payload_lb, req.user.sub, JSON.stringify(specOf(t))],
      )).rows[0];
      await audit(c, req.user.tid, req.user.sub, 'load_plan.create', 'load_plan', p.id, { name: b.name, truck: t.name });
      return { code: 201, plan: planOut((await c.query(`${PLAN_SELECT} WHERE p.id = $1`, [p.id])).rows[0]) };
    });
    return reply.code(r.code).send('error' in r ? { error: r.error } : { plan: r.plan });
  });

  app.get('/api/truck-pack/plans/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const r = await withTenant(req.user.tid, async (c) => {
      const row = (await c.query(`${PLAN_SELECT} WHERE p.id = $1`, [id])).rows[0];
      return row ? { plan: planOut(row), ...(await library(c)) } : null;
    });
    return r ?? reply.code(404).send({ error: 'Load plan not found' });
  });

  // Save the whole plan. `version` must be the one the editor loaded; a save over someone else's newer save is refused.
  app.put('/api/truck-pack/plans/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = planBody.parse(req.body);
    const uids = new Set(b.items.map((i) => i.uid));
    if (uids.size !== b.items.length) return reply.code(400).send({ error: 'items: each placed case needs its own uid' });
    if (new Set((b.restraints ?? []).map((r) => r.uid)).size !== (b.restraints ?? []).length) return reply.code(400).send({ error: 'restraints: each strap or load bar needs its own uid' });
    const r = await withTenant(req.user.tid, async (c) => {
      const cur = (await c.query('SELECT version FROM load_plans WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) return { code: 404, error: 'Load plan not found' };
      if (cur.version !== b.version) {
        const row = (await c.query(`${PLAN_SELECT} WHERE p.id = $1`, [id])).rows[0];
        return { code: 409, error: `${row.updated_by_name ?? 'Someone'} saved this plan after you opened it. Reload to see their changes.`, plan: planOut(row) };
      }
      if (b.eventId && !(await c.query('SELECT 1 FROM events WHERE id = $1', [b.eventId])).rowCount) return { code: 404, error: 'Event not found' };
      if (b.truckId && !(await c.query('SELECT 1 FROM trucks WHERE id = $1', [b.truckId])).rowCount) return { code: 404, error: 'Truck not found' };
      const known = new Set((await c.query('SELECT id FROM pack_departments')).rows.map((d) => d.id as string));
      for (const it of [...b.items, ...b.unplaced]) if (it.dept && !known.has(it.dept)) it.dept = null;
      const t = totals(b.items);
      await c.query(
        `UPDATE load_plans SET name = $2, event_id = $3, truck_id = $4, truck_name = $5, length_in = $6, width_in = $7, height_in = $8, payload_lb = $9,
           items = $10, unplaced = $11, notes = $12, case_count = $13, weight_lb = $14, version = version + 1, updated_by = $15, updated_at = now(),
           restraints = COALESCE($16::jsonb, restraints), restraint_settings = COALESCE($17::jsonb, restraint_settings), truck_spec = COALESCE($18::jsonb, truck_spec)
         WHERE id = $1`,
        [id, b.name, b.eventId ?? null, b.truckId ?? null, b.truckName, b.length, b.width, b.height, b.payload,
          JSON.stringify(b.items), JSON.stringify(b.unplaced), b.notes?.trim() || null, t.count, t.weight, req.user.sub,
          b.restraints ? JSON.stringify(b.restraints) : null, b.restraintSettings ? JSON.stringify(b.restraintSettings) : null, b.truckSpec ? JSON.stringify(b.truckSpec) : null],
      );
      return { code: 200, plan: planOut((await c.query(`${PLAN_SELECT} WHERE p.id = $1`, [id])).rows[0]) };
    });
    return reply.code(r.code).send('error' in r ? { error: r.error, plan: (r as any).plan } : { plan: r.plan });
  });

  app.post('/api/truck-pack/plans/:id/copy', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = z.object({ name: z.string().trim().min(1).max(120).optional(), eventId: uuid.nullable().optional() }).parse(req.body ?? {});
    const r = await withTenant(req.user.tid, async (c) => {
      const src = (await c.query('SELECT * FROM load_plans WHERE id = $1', [id])).rows[0];
      if (!src) return null;
      if (b.eventId && !(await c.query('SELECT 1 FROM events WHERE id = $1', [b.eventId])).rowCount) return null;
      const p = (await c.query(
        `INSERT INTO load_plans (tenant_id, name, event_id, truck_id, truck_name, length_in, width_in, height_in, payload_lb, items, unplaced, notes, case_count, weight_lb, created_by, updated_by, restraints, restraint_settings, truck_spec)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15,$16,$17,$18) RETURNING id`,
        [req.user.tid, b.name ?? `${src.name} (copy)`.slice(0, 120), b.eventId !== undefined ? b.eventId : src.event_id, src.truck_id, src.truck_name, src.length_in, src.width_in, src.height_in, src.payload_lb,
          JSON.stringify(src.items), JSON.stringify(src.unplaced), src.notes, src.case_count, src.weight_lb, req.user.sub, JSON.stringify(src.restraints ?? []), JSON.stringify(src.restraint_settings ?? DEFAULT_RESTRAINT_SETTINGS), JSON.stringify(src.truck_spec ?? DEFAULT_SPEC)],
      )).rows[0];
      await audit(c, req.user.tid, req.user.sub, 'load_plan.copy', 'load_plan', p.id, { from: id });
      return planOut((await c.query(`${PLAN_SELECT} WHERE p.id = $1`, [p.id])).rows[0]);
    });
    return r ? reply.code(201).send({ plan: r }) : reply.code(404).send({ error: 'Load plan not found' });
  });

  app.delete('/api/truck-pack/plans/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const ok = await withTenant(req.user.tid, async (c) => {
      const r = await c.query('DELETE FROM load_plans WHERE id = $1 RETURNING name', [id]);
      if (r.rowCount) await audit(c, req.user.tid, req.user.sub, 'load_plan.delete', 'load_plan', id, { name: r.rows[0].name });
      return !!r.rowCount;
    });
    return ok ? { ok: true } : reply.code(404).send({ error: 'Load plan not found' });
  });

  app.get('/api/truck-pack/plans/:id/pdf', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const pdf = await withTenant(req.user.tid, async (c) => {
      const row = (await c.query(`${PLAN_SELECT} WHERE p.id = $1`, [id])).rows[0];
      if (!row) return null;
      const company = (await c.query('SELECT name FROM tenants WHERE id = $1', [req.user.tid])).rows[0]?.name ?? 'LaborOps';
      const p = planOut(row);
      const departments = (await c.query('SELECT * FROM pack_departments ORDER BY sort')).rows.map(deptOut);
      return {
        name: p.name,
        buf: await renderTruckPackPdf({ company, name: p.name, eventName: p.eventName, truckName: p.truckName, length: p.length, width: p.width, height: p.height, payload: p.payload, items: p.items, unplaced: p.unplaced, notes: p.notes, updatedAt: new Date(p.updatedAt), restraints: p.restraints, restraintSettings: p.restraintSettings, truckSpec: p.truckSpec, departments }),
      };
    });
    if (!pdf) return reply.code(404).send({ error: 'Load plan not found' });
    const file = `${pdf.name.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'load-plan'}-truck-pack.pdf`;
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="${file}"`).header('cache-control', 'no-store').send(pdf.buf);
  });

  // ---- Fleet
  app.post('/api/truck-pack/trucks', { preHandler: mgr }, async (req, reply) => {
    const b = truckBody.parse(req.body);
    const t = await withTenant(req.user.tid, async (c) => {
      const sh = shapeCols(b);
      const r = (await c.query(
        `INSERT INTO trucks (tenant_id, name, length_in, width_in, height_in, payload_lb, kind, upper_length_in, upper_height_in, etrack, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(SELECT COALESCE(max(sort),0)+1 FROM trucks)) RETURNING *`,
        [req.user.tid, b.name, b.length, b.width, b.height, b.payload, sh.kind, sh.upL, sh.upH, sh.etrack],
      )).rows[0];
      await audit(c, req.user.tid, req.user.sub, 'truck.create', 'truck', r.id, b);
      return truckOut(r);
    });
    return reply.code(201).send({ truck: t });
  });

  app.patch('/api/truck-pack/trucks/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = truckBody.parse(req.body);
    const t = await withTenant(req.user.tid, async (c) => {
      const cur = (await c.query('SELECT * FROM trucks WHERE id = $1', [id])).rows[0];
      if (!cur) return null;
      const sh = shapeCols(b, cur);
      const r = (await c.query(
        `UPDATE trucks SET name=$2, length_in=$3, width_in=$4, height_in=$5, payload_lb=$6, kind=$7, upper_length_in=$8, upper_height_in=$9, etrack=$10, updated_at=now()
         WHERE id=$1 RETURNING *`, [id, b.name, b.length, b.width, b.height, b.payload, sh.kind, sh.upL, sh.upH, sh.etrack])).rows[0];
      if (r) await audit(c, req.user.tid, req.user.sub, 'truck.update', 'truck', id, b);
      return r && truckOut(r);
    });
    return t ? { truck: t } : reply.code(404).send({ error: 'Truck not found' });
  });

  // Add back the standard units (vans, box truck, flatbeds, drop decks) the company doesn't have.
  app.post('/api/truck-pack/trucks/restore', { preHandler: mgr }, async (req) =>
    withTenant(req.user.tid, async (c) => {
      await ensureStarterLibrary(c, req.user.tid);
      const added = await addStandardTrucks(c, req.user.tid);
      if (added) await audit(c, req.user.tid, req.user.sub, 'truck.restore', 'truck', null, { added });
      return { added, ...(await library(c)) };
    }),
  );

  // ---- Departments
  app.post('/api/truck-pack/departments', { preHandler: mgr }, async (req, reply) => {
    const b = deptBody.parse(req.body);
    const r = await withTenant(req.user.tid, async (c) => {
      await ensureStarterLibrary(c, req.user.tid);
      if ((await c.query('SELECT 1 FROM pack_departments WHERE lower(name) = lower($1)', [b.name])).rowCount) return { code: 409, error: `There’s already a ${b.name} department` };
      const count = (await c.query('SELECT count(*)::int AS n FROM pack_departments')).rows[0].n as number;
      const row = (await c.query(
        'INSERT INTO pack_departments (tenant_id, name, color, sort) VALUES ($1,$2,$3,(SELECT COALESCE(max(sort),0)+1 FROM pack_departments)) RETURNING *',
        [req.user.tid, b.name, b.color ?? DEPT_COLORS[count % DEPT_COLORS.length]])).rows[0];
      await audit(c, req.user.tid, req.user.sub, 'pack_department.create', 'pack_department', row.id, b);
      return { code: 201, department: deptOut(row) };
    });
    return reply.code(r.code).send('error' in r ? { error: r.error } : { department: r.department });
  });

  app.patch('/api/truck-pack/departments/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = deptBody.partial().parse(req.body);
    const r = await withTenant(req.user.tid, async (c) => {
      if (b.name && (await c.query('SELECT 1 FROM pack_departments WHERE lower(name) = lower($1) AND id <> $2', [b.name, id])).rowCount) return { code: 409, error: `There’s already a ${b.name} department` };
      const row = (await c.query('UPDATE pack_departments SET name = COALESCE($2, name), color = COALESCE($3, color) WHERE id = $1 RETURNING *', [id, b.name ?? null, b.color ?? null])).rows[0];
      if (!row) return { code: 404, error: 'Department not found' };
      await audit(c, req.user.tid, req.user.sub, 'pack_department.update', 'pack_department', id, b);
      return { code: 200, department: deptOut(row) };
    });
    return reply.code(r.code).send('error' in r ? { error: r.error } : { department: r.department });
  });

  // Deleting a department moves its case types to no department (shown as Other); plans keep their stacks.
  app.delete('/api/truck-pack/departments/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const r = await withTenant(req.user.tid, async (c) => {
      if ((await c.query('SELECT count(*)::int AS n FROM pack_departments')).rows[0].n <= 1) return { code: 409, error: 'Keep at least one department' };
      const d = await c.query('DELETE FROM pack_departments WHERE id = $1 RETURNING name', [id]);
      if (!d.rowCount) return { code: 404, error: 'Department not found' };
      await audit(c, req.user.tid, req.user.sub, 'pack_department.delete', 'pack_department', id, { name: d.rows[0].name });
      return { code: 200 };
    });
    return reply.code(r.code).send('error' in r ? { error: r.error } : { ok: true });
  });

  app.delete('/api/truck-pack/trucks/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const r = await withTenant(req.user.tid, async (c) => {
      if ((await c.query('SELECT count(*)::int AS n FROM trucks')).rows[0].n <= 1) return { code: 409, error: 'Keep at least one truck' };
      const d = await c.query('DELETE FROM trucks WHERE id = $1 RETURNING name', [id]);
      if (!d.rowCount) return { code: 404, error: 'Truck not found' };
      await audit(c, req.user.tid, req.user.sub, 'truck.delete', 'truck', id, { name: d.rows[0].name });
      return { code: 200 };
    });
    return reply.code(r.code).send('error' in r ? { error: r.error } : { ok: true });
  });

  // ---- Case library
  app.post('/api/truck-pack/case-types', { preHandler: mgr }, async (req, reply) => {
    const b = caseBody.parse(req.body);
    const k = await withTenant(req.user.tid, async (c) => {
      const count = (await c.query("SELECT count(*)::int AS n FROM case_types WHERE category = 'custom'")).rows[0].n as number;
      if (b.departmentId && !(await c.query('SELECT 1 FROM pack_departments WHERE id = $1', [b.departmentId])).rowCount) return null;
      const r = (await c.query(
        `INSERT INTO case_types (tenant_id, category, name, code, width_in, length_in, height_in, weight_lb, stackable, cart, color, sort, department_id, max_stack)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,(SELECT COALESCE(max(sort),0)+1 FROM case_types),$12,$13) RETURNING *`,
        [req.user.tid, b.category ?? 'custom', b.name, b.code ?? codeFrom(b.name), b.width, b.length, b.height, b.weight, !b.cart && b.stackable !== false, !!b.cart, b.color ?? PALETTE[count % PALETTE.length],
          b.departmentId ?? null, b.maxStack ?? null],
      )).rows[0];
      await audit(c, req.user.tid, req.user.sub, 'case_type.create', 'case_type', r.id, b);
      return caseOut(r);
    });
    return k ? reply.code(201).send({ caseType: k }) : reply.code(404).send({ error: 'Department not found' });
  });

  app.patch('/api/truck-pack/case-types/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const b = caseBody.partial().parse(req.body);
    const k = await withTenant(req.user.tid, async (c) => {
      const cur = (await c.query('SELECT * FROM case_types WHERE id = $1', [id])).rows[0];
      if (!cur) return null;
      const cart = b.cart ?? cur.cart;
      if (b.departmentId && !(await c.query('SELECT 1 FROM pack_departments WHERE id = $1', [b.departmentId])).rowCount) return null;
      const r = (await c.query(
        `UPDATE case_types SET name=$2, code=$3, category=$4, width_in=$5, length_in=$6, height_in=$7, weight_lb=$8, stackable=$9, cart=$10, color=$11,
           weight_estimated = weight_estimated AND $12, size_estimated = size_estimated AND $13, department_id = $14, max_stack = $15, updated_at=now() WHERE id=$1 RETURNING *`,
        [id, b.name ?? cur.name, b.code ?? cur.code, b.category ?? cur.category, b.width ?? cur.width_in, b.length ?? cur.length_in, b.height ?? cur.height_in,
          b.weight ?? cur.weight_lb, !cart && (b.stackable ?? cur.stackable), cart, b.color ?? cur.color,
          b.weight === undefined, b.width === undefined && b.length === undefined && b.height === undefined,
          b.departmentId !== undefined ? b.departmentId : cur.department_id, b.maxStack !== undefined ? b.maxStack : cur.max_stack],
      )).rows[0];
      await audit(c, req.user.tid, req.user.sub, 'case_type.update', 'case_type', id, b);
      return caseOut(r);
    });
    return k ? { caseType: k } : reply.code(404).send({ error: 'Case not found' });
  });

  app.delete('/api/truck-pack/case-types/:id', { preHandler: mgr }, async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const ok = await withTenant(req.user.tid, async (c) => {
      const r = await c.query('DELETE FROM case_types WHERE id = $1 RETURNING name', [id]);
      if (r.rowCount) await audit(c, req.user.tid, req.user.sub, 'case_type.delete', 'case_type', id, { name: r.rows[0].name });
      return !!r.rowCount;
    });
    return ok ? { ok: true } : reply.code(404).send({ error: 'Case not found' });
  });

  // Put back any built-in case that was deleted.
  app.post('/api/truck-pack/case-types/restore', { preHandler: mgr }, async (req) =>
    withTenant(req.user.tid, async (c) => {
      await ensureStarterLibrary(c, req.user.tid);
      const added = await addBuiltinCases(c, req.user.tid);
      if (added) await audit(c, req.user.tid, req.user.sub, 'case_type.restore', 'case_type', null, { added });
      return { added, ...(await library(c)) };
    }),
  );
}
