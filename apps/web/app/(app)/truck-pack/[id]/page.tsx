'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Banner } from '@/components/ui';
import Skeleton from '@/components/Skeleton';
import { api } from '@/lib/api';
import { useTabTitle } from '@/lib/tabs';
import TruckPackEditor from '@/components/truckpack/Editor';
import type { CaseType, Department, Plan, Truck } from '@/lib/truckPack';

function Body() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<{ plan: Plan; trucks: Truck[]; cases: CaseType[]; departments: Department[] } | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [error, setError] = useState('');
  useTabTitle(title);
  useEffect(() => {
    setData(null);
    api<{ plan: Plan; trucks: Truck[]; cases: CaseType[]; departments: Department[] }>(`/api/truck-pack/plans/${id}`)
      .then((r) => { setData(r); setTitle(r.plan.name); })
      .catch((e) => setError(e.message));
  }, [id]);
  if (!data) return error ? <><Banner>{error}</Banner><p><Link href="/truck-pack">Back to load plans</Link></p></> : <Skeleton />;
  return (
    <>
      <p className="small" style={{ margin: '0 0 .4rem' }}>
        <Link href="/truck-pack">Truck pack</Link>
        {data.plan.eventId && <> · <Link href={`/events/${data.plan.eventId}`}>{data.plan.eventName ?? 'Event'}</Link></>}
      </p>
      <TruckPackEditor key={data.plan.id} initial={data.plan} trucks={data.trucks} cases={data.cases} departments={data.departments} onSaved={(p) => setTitle(p.name)} />
    </>
  );
}

export default function Page() {
  return <Shell roles={['admin', 'manager']}>{() => <Body />}</Shell>;
}
