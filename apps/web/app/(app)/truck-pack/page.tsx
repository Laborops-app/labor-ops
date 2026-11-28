'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Banner, Empty } from '@/components/ui';
import Skeleton from '@/components/Skeleton';
import { api } from '@/lib/api';
import { askConfirm, undoRemove, useGone } from '@/components/Toasts';
import { lbs, r1, DEFAULT_ETRACK, type CaseType, type Department, type PlanSummary, type Truck, type TruckKind } from '@/lib/truckPack';

type Lib = { plans: PlanSummary[]; trucks: Truck[]; cases: CaseType[]; departments: Department[] };
type Ev = { id: string; name: string; start_date: string | null };
type Tab = 'plans' | 'library' | 'trucks';
const KINDS: Record<TruckKind, string> = { box: 'Box trailers & trucks', flat: 'Flatbeds', step: 'Drop decks' };

function Body() {
  const router = useRouter();
  const params = useSearchParams();
  const forEvent = params?.get('event') ?? '';
  const [tab, setTab] = useState<Tab>((params?.get('tab') as Tab) || 'plans');
  const [lib, setLib] = useState<Lib | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', truckId: '', eventId: forEvent });
  const gone = useGone();
  const load = () => api<Lib>('/api/truck-pack').then((r) => { setLib(r); setForm((f) => ({ ...f, truckId: f.truckId || r.trucks[0]?.id || '' })); }).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    api<{ events: Ev[] }>('/api/events').then((r) => setEvents(r.events)).catch(() => {});
  }, []);
  useEffect(() => { setForm((f) => ({ ...f, eventId: forEvent })); }, [forEvent]);
  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try { await fn(); await load(); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  if (!lib) return error ? <Banner>{error}</Banner> : <Skeleton />;
  const evName = (id: string) => events.find((e) => e.id === id)?.name;
  const plans = lib.plans.filter((p) => !gone.has(`lp:${p.id}`) && (!forEvent || p.eventId === forEvent));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const ev = form.eventId ? evName(form.eventId) : '';
      const truck = lib.trucks.find((t) => t.id === form.truckId);
      const name = form.name.trim() || [ev, truck?.name].filter(Boolean).join(' · ') || 'Load plan';
      const r = await api<{ plan: PlanSummary }>('/api/truck-pack/plans', { body: { name, truckId: form.truckId, eventId: form.eventId || null } });
      router.push(`/truck-pack/${r.plan.id}`);
    } catch (err) { setError((err as Error).message); }
  };

  return (
    <>
      <h1>Truck pack</h1>
      <p className="muted">Plan how road cases, speaker carts and truss go onto a van trailer, box truck, flatbed or drop deck: drag and drop, auto-pack by department, weights and balance, straps and E-track, a road test, and a printable load sheet for the crew.</p>
      {error && <Banner onClose={() => setError('')}>{error}</Banner>}
      <div className="tabs">
        <button className={tab === 'plans' ? 'active' : ''} onClick={() => setTab('plans')}>Load plans</button>
        <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>Case library</button>
        <button className={tab === 'trucks' ? 'active' : ''} onClick={() => setTab('trucks')}>Trucks</button>
      </div>

      {tab === 'plans' && (
        <>
          <section className="card">
            <h2>New load plan</h2>
            <form className="grid grid-form" onSubmit={create}>
              <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Arena run, truck 1" maxLength={120} /></label>
              <label>Truck<select value={form.truckId} onChange={(e) => setForm({ ...form, truckId: e.target.value })} required>
                {(['box', 'flat', 'step'] as const).map((kd) => {
                  const list = lib.trucks.filter((t) => (t.kind ?? 'box') === kd);
                  return list.length ? <optgroup key={kd} label={KINDS[kd]}>{list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup> : null;
                })}
              </select></label>
              <label>Event (optional)<select value={form.eventId} onChange={(e) => setForm({ ...form, eventId: e.target.value })}>
                <option value="">No event</option>
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
              </select></label>
              <button className="btn primary" disabled={!form.truckId}>Create and open</button>
            </form>
          </section>
          {forEvent && <p className="small">Showing plans for {evName(forEvent) ?? 'this event'}. <Link href="/truck-pack">Show all plans</Link></p>}
          {!plans.length && <Empty>{forEvent ? 'No load plans for this event yet.' : 'No load plans yet. Make one above.'}</Empty>}
          {plans.length > 0 && (
            <section className="card">
              <div className="tp-table">
                <table>
                  <thead><tr><th>Plan</th><th>Event</th><th>Truck</th><th>Cases</th><th>Weight</th><th>Updated</th><th /></tr></thead>
                  <tbody>
                    {plans.map((p) => (
                      <tr key={p.id}>
                        <td><Link href={`/truck-pack/${p.id}`}><b>{p.name}</b></Link></td>
                        <td>{p.eventId ? <Link href={`/events/${p.eventId}`}>{p.eventName ?? 'Event'}</Link> : <span className="muted">—</span>}</td>
                        <td>{p.truckName}</td>
                        <td>{p.caseCount}</td>
                        <td className={p.weight > p.payload ? 'tp-over' : ''}>{lbs(p.weight)} lb{p.weight > p.payload ? ' (over)' : ''}</td>
                        <td className="small muted">{new Date(p.updatedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{p.updatedBy ? ` · ${p.updatedBy}` : ''}</td>
                        <td className="row" style={{ justifyContent: 'flex-end' }}>
                          <a className="btn small" href={`/api/truck-pack/plans/${p.id}/pdf`} target="_blank" rel="noopener">PDF</a>
                          <button className="btn small" onClick={() => run(async () => { const r = await api<{ plan: PlanSummary }>(`/api/truck-pack/plans/${p.id}/copy`, { body: {} }); router.push(`/truck-pack/${r.plan.id}`); })}>Copy</button>
                          <button className="btn small ghost" onClick={() => undoRemove(`${p.name} deleted.`, `lp:${p.id}`, () => api(`/api/truck-pack/plans/${p.id}`, { method: 'DELETE' }), load)}>Delete</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'library' && <Library lib={lib} run={run} />}
      {tab === 'trucks' && <Trucks lib={lib} run={run} />}
    </>
  );
}

function Library({ lib, run }: { lib: Lib; run: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [edit, setEdit] = useState<Record<string, Partial<Record<'name' | 'code' | 'width' | 'length' | 'height' | 'weight' | 'color', string>>>>({});
  const val = (k: CaseType, f: 'name' | 'code' | 'width' | 'length' | 'height' | 'weight' | 'color') => edit[k.id]?.[f] ?? String(k[f]);
  const set = (k: CaseType, f: 'name' | 'code' | 'width' | 'length' | 'height' | 'weight' | 'color', v: string) => setEdit({ ...edit, [k.id]: { ...edit[k.id], [f]: v } });
  const save = (k: CaseType) => {
    const e = edit[k.id];
    if (!e) return;
    const body: Record<string, unknown> = {};
    for (const f of ['name', 'code', 'color'] as const) if (e[f] !== undefined && e[f] !== k[f]) body[f] = e[f];
    for (const f of ['width', 'length', 'height', 'weight'] as const) if (e[f] !== undefined && Number(e[f]) !== k[f]) body[f] = Number(e[f]);
    if (!Object.keys(body).length) return;
    run(() => api(`/api/truck-pack/case-types/${k.id}`, { method: 'PATCH', body })).then((ok) => ok && setEdit((x) => { const n = { ...x }; delete n[k.id]; return n; }));
  };
  const cats = [...new Set(lib.cases.map((k) => k.category))];
  return (
    <>
      <section className="card">
        <div className="row space">
          <p className="muted small" style={{ margin: 0 }}>Your company’s cases. Sizes are inches (W × L × H), weights pounds. A ~ marks a placeholder weight and * an approximate size; editing them clears the mark. New custom cases can also be added from any load plan.</p>
          <button className="btn small" onClick={async () => { if (await askConfirm('Add back any built-in cases, carts, racks, truss and stage decks you deleted?', { ok: 'Restore' })) run(() => api('/api/truck-pack/case-types/restore', { body: {} })); }}>Restore built-in cases</button>
        </div>
      </section>
      <Departments lib={lib} run={run} />
      {cats.map((cat) => (
        <section className="card" key={cat}>
          <h2>{cat === 'custom' ? 'Custom cases' : cat}</h2>
          <div className="tp-table">
            <table className="tp-edit">
              <thead><tr><th>Name</th><th>Code</th><th>W</th><th>L</th><th>H</th><th>Weight (lb)</th><th>Color</th><th>Department</th><th>Max stack</th><th>Type</th><th /></tr></thead>
              <tbody>
                {lib.cases.filter((k) => k.category === cat).map((k) => (
                  <tr key={k.id} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) save(k); }}>
                    <td><input value={val(k, 'name')} onChange={(e) => set(k, 'name', e.target.value)} aria-label="Name" maxLength={120} /></td>
                    <td><input value={val(k, 'code')} onChange={(e) => set(k, 'code', e.target.value)} aria-label="Code" maxLength={8} style={{ width: '5.5rem' }} /></td>
                    {(['width', 'length', 'height'] as const).map((f) => <td key={f}><input type="number" min={0.5} step="any" value={val(k, f)} onChange={(e) => set(k, f, e.target.value)} aria-label={f} style={{ width: '5rem' }} />{f === 'height' && k.sizeEstimated ? ' *' : ''}</td>)}
                    <td><input type="number" min={0} step="any" value={val(k, 'weight')} onChange={(e) => set(k, 'weight', e.target.value)} aria-label="Weight in pounds" style={{ width: '6rem' }} />{k.weightEstimated ? ' ~' : ''}</td>
                    <td><input type="color" value={val(k, 'color')} onChange={(e) => set(k, 'color', e.target.value)} aria-label="Color" style={{ width: '3rem', padding: 2 }} /></td>
                    <td><select value={k.departmentId ?? ''} aria-label="Department" onChange={(e) => run(() => api(`/api/truck-pack/case-types/${k.id}`, { method: 'PATCH', body: { departmentId: e.target.value || null } }))}>
                      <option value="">None</option>
                      {lib.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select></td>
                    <td><input type="number" min={1} max={60} step={1} defaultValue={k.maxStack ?? ''} key={`ms${k.id}${k.maxStack}`} placeholder="any" aria-label="Most that may be stacked" style={{ width: '4.5rem' }} disabled={k.cart || !k.stackable}
                      onBlur={(e) => { const v = e.target.value === '' ? null : Math.round(Number(e.target.value)); if (v !== k.maxStack && (v === null || (v >= 1 && v <= 60))) run(() => api(`/api/truck-pack/case-types/${k.id}`, { method: 'PATCH', body: { maxStack: v } })); }} /></td>
                    <td className="small muted">{k.cart ? 'Cart' : k.stackable ? 'Stackable' : 'Don’t stack'}</td>
                    <td><button className="btn small ghost" onClick={async () => { if (await askConfirm(`Delete ${k.name} from the library? Plans that already use it keep their copy.`, { ok: 'Delete', danger: true })) run(() => api(`/api/truck-pack/case-types/${k.id}`, { method: 'DELETE' })); }}>Delete</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <p className="small muted">L-Acoustics weights without ~ are the enclosure net weights from L-Acoustics’ spec sheets plus the published chariot weight; the LA-RAK II AVB is L-Acoustics’ published 223.8 lb with its contents. Tyler GT weights are with legs. Truss weights are empty truss: put in your pre-rigged weight. Check everything against your own gear.</p>
    </>
  );
}

function Departments({ lib, run }: { lib: Lib; run: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<Record<string, string>>({});
  return (
    <section className="card">
      <h2>Departments</h2>
      <p className="muted small">Group your gear (Audio, Lighting, Video, Staging…). Each case type has a department; plans can keep each department together on the truck and color the plan by department.</p>
      <div className="row" style={{ flexWrap: 'wrap', gap: '.5rem' }}>
        {lib.departments.map((d) => (
          <span key={d.id} className="row" style={{ gap: '.3rem', padding: '.2rem .35rem', border: '1px solid var(--border-strong)', borderRadius: 999 }}>
            <input type="color" value={d.color} aria-label={`${d.name} color`} onChange={(e) => run(() => api(`/api/truck-pack/departments/${d.id}`, { method: 'PATCH', body: { color: e.target.value } }))} style={{ width: '1.8rem', height: '1.8rem', padding: 0, border: 0, borderRadius: '50%' }} />
            <input value={edit[d.id] ?? d.name} aria-label="Department name" maxLength={40} style={{ width: '8rem' }} onChange={(e) => setEdit({ ...edit, [d.id]: e.target.value })}
              onBlur={() => { const v = (edit[d.id] ?? '').trim(); if (v && v !== d.name) run(() => api(`/api/truck-pack/departments/${d.id}`, { method: 'PATCH', body: { name: v } })).then(() => setEdit((x) => { const n = { ...x }; delete n[d.id]; return n; })); }} />
            <button className="btn small ghost" disabled={lib.departments.length <= 1} aria-label={`Delete ${d.name}`} onClick={async () => { if (await askConfirm(`Delete the ${d.name} department? Its case types will have no department; plans keep theirs.`, { ok: 'Delete', danger: true })) run(() => api(`/api/truck-pack/departments/${d.id}`, { method: 'DELETE' })); }}>×</button>
          </span>
        ))}
        <form className="row" style={{ gap: '.35rem' }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => api('/api/truck-pack/departments', { body: { name: name.trim() } })).then((ok) => ok && setName('')); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a department, e.g. Rigging" aria-label="New department" maxLength={40} />
          <button className="btn small primary" disabled={!name.trim()}>Add</button>
        </form>
      </div>
    </section>
  );
}

function Trucks({ lib, run }: { lib: Lib; run: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const blank = { name: '', kind: 'box' as TruckKind, length: '', width: '', height: '', payload: '', upL: '', upH: '', rails: '30, 66', vEvery: '0', depth: '0' };
  type Row = typeof blank;
  const [add, setAdd] = useState(blank);
  const [edit, setEdit] = useState<Record<string, Row>>({});
  const row = (t: Truck): Row => edit[t.id] ?? {
    name: t.name, kind: t.kind ?? 'box', length: String(t.length), width: String(t.width), height: String(t.height), payload: String(t.payload),
    upL: t.upperLength == null ? '' : String(t.upperLength), upH: t.upperHeight == null ? '' : String(t.upperHeight),
    rails: (t.etrack ?? DEFAULT_ETRACK).rails.join(', '), vEvery: String((t.etrack ?? DEFAULT_ETRACK).vEvery), depth: String((t.etrack ?? DEFAULT_ETRACK).depth),
  };
  const body = (v: Row) => ({
    name: v.name.trim(), kind: v.kind, length: Number(v.length), width: Number(v.width), height: Number(v.height), payload: Math.round(Number(v.payload)),
    ...(v.kind === 'step' ? { upperLength: Number(v.upL) || 132, upperHeight: Number(v.upH) || Math.min(102, Number(v.height)) } : {}),
    ...(v.kind === 'box' ? { etrack: { rails: v.rails.split(/[\s,]+/).map(Number).filter((h) => h > 0).slice(0, 3), vEvery: Number(v.vEvery) || 0, depth: Math.min(6, Number(v.depth) || 0) } } : {}),
  });
  const shapeCells = (v: Row, set: (n: Row) => void) => (
    <>
      <td><select value={v.kind} aria-label="Kind" onChange={(e) => set({ ...v, kind: e.target.value as TruckKind })}>
        <option value="box">Box / van</option><option value="flat">Flatbed</option><option value="step">Drop deck</option>
      </select></td>
      <td>{v.kind === 'step'
        ? <span className="row" style={{ gap: '.25rem' }}><input type="number" min={12} step="any" value={v.upL} placeholder="132" onChange={(e) => set({ ...v, upL: e.target.value })} aria-label="Upper deck length" style={{ width: '4.8rem' }} /><input type="number" min={12} step="any" value={v.upH} placeholder="102" onChange={(e) => set({ ...v, upH: e.target.value })} aria-label="Upper deck max height" style={{ width: '4.8rem' }} /></span>
        : v.kind === 'box'
          ? <span className="row" style={{ gap: '.25rem' }}><input value={v.rails} onChange={(e) => set({ ...v, rails: e.target.value })} aria-label="E-track rail heights, inches" placeholder="30, 66" style={{ width: '5.5rem' }} /><input type="number" min={0} step={1} value={v.vEvery} onChange={(e) => set({ ...v, vEvery: e.target.value })} aria-label="Vertical E-track every (ft)" style={{ width: '3.6rem' }} /><input type="number" min={0} step={0.125} value={v.depth} onChange={(e) => set({ ...v, depth: e.target.value })} aria-label="Surface-mount depth (in)" style={{ width: '3.6rem' }} /></span>
          : <span className="muted small">—</span>}</td>
    </>
  );
  return (
    <>
      <section className="card">
        <p className="muted small">Inside sizes in inches and the payload limit in pounds. The starting values are typical, not your fleet’s: measure your trucks and put in your real numbers. Changing a truck doesn’t move plans already made; each plan keeps the size it was packed for.</p>
        <div className="tp-table">
          <table className="tp-edit">
            <thead><tr><th>Name</th><th>Kind</th><th>Upper deck L · H / E-track rails · vertical ft · depth</th><th>Length</th><th>Width</th><th>Height</th><th>Payload (lb)</th><th /></tr></thead>
            <tbody>
              {lib.trucks.map((t) => {
                const v = row(t);
                const changed = !!edit[t.id];
                return (
                  <tr key={t.id}>
                    <td><input value={v.name} onChange={(e) => setEdit({ ...edit, [t.id]: { ...v, name: e.target.value } })} aria-label="Truck name" maxLength={80} /></td>
                    {shapeCells(v, (n) => setEdit({ ...edit, [t.id]: n }))}
                    {(['length', 'width', 'height', 'payload'] as const).map((f) => (
                      <td key={f}><input type="number" min={1} step="any" value={v[f]} onChange={(e) => setEdit({ ...edit, [t.id]: { ...v, [f]: e.target.value } })} aria-label={f} style={{ width: '6.5rem' }} /></td>
                    ))}
                    <td className="row" style={{ justifyContent: 'flex-end' }}>
                      {changed && <button className="btn small primary" onClick={() => run(() => api(`/api/truck-pack/trucks/${t.id}`, { method: 'PATCH', body: body(v) })).then((ok) => ok && setEdit((x) => { const n = { ...x }; delete n[t.id]; return n; }))}>Save</button>}
                      <button className="btn small ghost" disabled={lib.trucks.length <= 1} onClick={async () => { if (await askConfirm(`Delete ${t.name}?`, { ok: 'Delete', danger: true })) run(() => api(`/api/truck-pack/trucks/${t.id}`, { method: 'DELETE' })); }}>Delete</button>
                    </td>
                  </tr>
                );
              })}
              <tr>
                <td><input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} placeholder="Add a truck, e.g. 40' flatbed" aria-label="New truck name" maxLength={80} /></td>
                {shapeCells(add, setAdd)}
                {(['length', 'width', 'height', 'payload'] as const).map((f) => (
                  <td key={f}><input type="number" min={1} step="any" value={add[f]} onChange={(e) => setAdd({ ...add, [f]: e.target.value })} aria-label={`New truck ${f}`} style={{ width: '6.5rem' }} /></td>
                ))}
                <td><button className="btn small primary" disabled={!add.name.trim() || !(Number(add.length) > 0 && Number(add.width) > 0 && Number(add.height) > 0 && Number(add.payload) > 0)} onClick={() => run(() => api('/api/truck-pack/trucks', { body: body(add) })).then((ok) => ok && setAdd(blank))}>Add</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="small muted">Box units: inside length × width × height, e.g. a 53&apos; dry van is often about 630 × 100 × 108 and a 26&apos; box truck about 312 × 96 × 96 ({r1(312 / 12)} ft), with E-track rail heights from the floor. Flatbeds and drop decks: deck length and width and the legal freight height (often 8&apos;6&quot; on a flatbed; on a drop deck about 10&apos; over the lower deck and 8&apos;6&quot; over the upper deck at the nose).</p>
        <button className="btn small" onClick={() => run(() => api('/api/truck-pack/trucks/restore', { body: {} }))}>Add standard trucks</button>
      </section>
    </>
  );
}

export default function Page() {
  return <Shell roles={['admin', 'manager']}>{() => <Body />}</Shell>;
}
