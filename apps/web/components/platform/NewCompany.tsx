'use client';
import Link from 'next/link';
import { useState } from 'react';
import Modal from '@/components/Modal';
import { papi, planLabel } from './Console';

const ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'America/Toronto', 'America/Vancouver', 'Europe/London', 'Australia/Sydney'];

/** Create a company and its first admin; the admin gets an email with a link to set their password. */
export default function NewCompany({ plans, onClose, onCreated }: { plans: string[]; onClose: () => void; onCreated: () => void }) {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [name, setName] = useState('');
  const [plan, setPlan] = useState('trial');
  const [tz, setTz] = useState(ZONES.includes(here) ? here : 'America/Denver');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ id: string; link: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await papi<{ id: string; link: string }>('/api/platform/companies', {
        body: { name: name.trim(), plan, timezone: tz, adminName: adminName.trim(), adminEmail: adminEmail.trim(), notes: notes.trim() || undefined },
      });
      setDone(r);
      onCreated();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  if (done)
    return (
      <Modal title={`${name.trim()} is set up`} onClose={onClose}>
        <p>We emailed <b>{adminEmail.trim()}</b> a link to choose their password. It works for 7 days.</p>
        <p className="muted small">If email isn’t set up yet, or they can’t find it, send them this link yourself:</p>
        <div className="cs-link-row">
          <input readOnly value={done.link} aria-label="Set-password link" onFocus={(e) => e.target.select()} />
          <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(done.link); setCopied(true); } catch { /* select and copy by hand */ } }}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>Done</button>
          <Link className="btn primary" href={`/platform/companies/${done.id}`}>Open company</Link>
        </div>
      </Modal>
    );

  return (
    <Modal title="New company" onClose={onClose}>
      <div className="cs-form">
        <label>Company name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Summit Stage Crew" autoFocus /></label>
        <div className="cs-form-2">
          <label>Plan
            <select value={plan} onChange={(e) => setPlan(e.target.value)}>
              {plans.map((p) => <option key={p} value={p}>{planLabel(p)}</option>)}
            </select>
          </label>
          <label>Time zone
            <select value={tz} onChange={(e) => setTz(e.target.value)}>
              {ZONES.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="cs-fieldset">
          <legend>First admin</legend>
          <div className="cs-form-2">
            <label>Name<input value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Jamie Owner" /></label>
            <label>Email<input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="jamie@summitstage.com" /></label>
          </div>
          <p className="muted small">They get an email to choose their password, then they can add the rest of their team.</p>
        </fieldset>
        <label><span>Internal notes <span className="muted small">(optional, only platform admins see these)</span></span>
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Contract terms, contacts, onboarding status…" />
        </label>
        {err && <p className="cr-err" role="alert">{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || name.trim().length < 2 || !adminName.trim() || !/^\S+@\S+\.\S+$/.test(adminEmail.trim())} onClick={save}>{busy ? 'Creating…' : 'Create company'}</button>
        </div>
      </div>
    </Modal>
  );
}
