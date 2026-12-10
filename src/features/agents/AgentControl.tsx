import { Play, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Badge } from '../../components/Badge';
import { PageHeading } from '../../components/PageHeading';
import { Panel } from '../../components/Panel';
import { supabase, writeRecord } from '../../data/database';
import { useDatabase } from '../../data/DatabaseProvider';
import { AgentNetwork } from './AgentNetwork';

type Run = {
  id: number;
  request_id: string;
  status: string;
  reason: string;
  mode: 'gemini' | 'fallback' | 'mixed' | null;
  created_at: string;
  finished_at: string | null;
  explanation: string | null;
  proposal: {
    vehicle_code: string; route_name: string; warehouse_name: string; distance_km: number;
    quantity: number; product: string | null; passengers: number; priority_rank: number;
    travel_minutes?: number; path_segments?: string[];
  } | null;
};
type Condition = { disaster_id: string; rainfall_mm: number; water_cm: number; blocked_segments: string[]; observed_at: string };
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export default function AgentControl() {
  const { snapshot, role, refresh, simulationId } = useDatabase();
  const [runs, setRuns] = useState<Run[]>();
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [verifyApproval, setVerifyApproval] = useState<number | null>(null);
  const [zoneId, setZoneId] = useState('');
  const [selectedRun, setSelectedRun] = useState('');

  useEffect(() => {
    if (!supabase || !snapshot) return;
    let cancelled = false;
    const requestIds = snapshot.relief_requests.map(({ id }) => id);
    void Promise.all([
      requestIds.length
        ? supabase.from('agent_runs').select('id,request_id,status,reason,mode,created_at,finished_at,explanation,proposal').in('request_id', requestIds).order('id', { ascending: false }).limit(60)
        : Promise.resolve({ data: [], error: null }),
      supabase.from('response_conditions').select('disaster_id,rainfall_mm,water_cm,blocked_segments,observed_at'),
    ]).then(([result, observations]) => {
      if (cancelled) return;
      const loadError = result.error ?? observations.error;
      setError(loadError?.message ?? '');
      if (result.data) setRuns(result.data as Run[]);
      if (observations.data) setConditions(observations.data as Condition[]);
    }).catch(() => { if (!cancelled) setError('Could not reach the orchestration database.'); });
    return () => { cancelled = true; };
  }, [snapshot]);

  async function perform(action: () => Promise<string>) {
    if (busy) return;
    setActionError('');
    setFeedback('');
    setBusy(true);
    try {
      setFeedback(await action());
      refresh();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to complete the action.');
      refresh();
    } finally {
      setVerifyApproval(null);
      setBusy(false);
    }
  }

  const queue = () => perform(async () => {
    const { data, error } = simulationId
      ? await supabase!.rpc('run_simulation_agents', { scope: simulationId })
      : await supabase!.rpc('run_response_agents');
    if (error) throw new Error(error.message);
    return data ? `Queued ${data} request(s) for the agent worker.` : 'No additional unassigned requests were eligible to queue.';
  });

  const approve = (runId: number) => perform(async () => {
    const { error } = await supabase!.rpc('approve_agent_plan', { run_id: runId });
    if (error) throw new Error(error.message);
    return 'Plan approved. The vehicle and stock are reserved. Dispatch remains a separate action.';
  });

  const changeDelivery = (id: string, status: string) => perform(async () => {
    await writeRecord('deliveries', 'update', { status }, id);
    return `Delivery status updated to ${status.toLowerCase()}.`;
  });

  function saveConditions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void perform(async () => {
      const { error } = await supabase!.from('response_conditions').upsert({
        disaster_id: zoneId, rainfall_mm: Number(data.get('rainfall')), water_cm: Number(data.get('water')),
        blocked_segments: [...new Set(String(data.get('blocked')).split(',').map((part) => part.trim().toLowerCase()).filter(Boolean))],
        observed_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
      return 'Simulated conditions saved. Eligible requests will be replanned automatically.';
    });
  }

  if (!snapshot) return null;
  const observation = conditions.find((row) => row.disaster_id === zoneId);
  const visibleRequests = new Set(snapshot.relief_requests.map(({ id }) => id));
  const visibleRuns = runs?.filter(({ request_id }) => visibleRequests.has(request_id));
  const activeRun = visibleRuns?.find(({ id }) => String(id) === selectedRun) ?? visibleRuns?.[0];
  const recentRequestRuns = new Map<string, number>();
  for (const run of visibleRuns ?? []) if (!recentRequestRuns.has(run.request_id)) recentRequestRuns.set(run.request_id, run.id);

  return <>
    <PageHeading title="AI Agent Control Center" description="Review agent decisions, approve proposals, and manage dispatch for the simulated flood exercise." eyebrow="Hyderabad flood exercise"
      action={<button className="primary-button" disabled={busy || !runs} onClick={() => void queue()}><Play size={16} aria-hidden="true" /> Run AI Agents</button>} />
    {error && <p className="empty-state mb-3" role="alert">{error} <button className="text-link" onClick={refresh}>Retry</button></p>}
    {(feedback || actionError) && <p className={`empty-state mb-3 ${actionError ? 'text-red-800' : 'text-emerald-800'}`} role={actionError ? 'alert' : 'status'}>{actionError || feedback}</p>}
    {activeRun && <label className="run-picker">Inspect execution run
      <select value={activeRun.id} onChange={(event) => setSelectedRun(event.target.value)}>
        {visibleRuns?.map((run) => <option key={run.id} value={run.id}>Run {run.id} · {run.status} · {date.format(new Date(run.created_at))}</option>)}
      </select>
    </label>}
    <AgentNetwork logs={snapshot.agent_logs.filter(({ run_id }) => run_id === activeRun?.id && Boolean(activeRun))} />
    <Panel title="Agent runs and delivery proposals" subtitle="Execution modes include Gemini and deterministic fallback. Road and field observations are simulated.">
      {!runs && !error && <p role="status">Loading execution history…</p>}
      {visibleRuns?.length === 0 && <p className="empty-state">No runs recorded. Submit a relief request or select Run AI Agents.</p>}
      {visibleRuns?.some(({ status }) => status === 'queued') && <p className="panel-note">Queued requests are picked up by the server worker. Start the worker if they remain queued.</p>}
      <div className="divide-y divide-slate-200">
        {visibleRuns?.map((run) => {
          const request = snapshot.relief_requests.find(({ id }) => id === run.request_id);
          const area = snapshot.disasters.find(({ id }) => id === request?.disaster_id)?.name;
          const delivery = snapshot.deliveries.find(({ agent_run_id }) => agent_run_id === run.id);
          const deliveryRoute = snapshot.routes.find(({ id }) => id === delivery?.route_id);
          const conditionsAtRoute = conditions.find(({ disaster_id }) => disaster_id === delivery?.disaster_id);
          const roadSegments = delivery?.planned_segments ?? deliveryRoute?.road_segments ?? [];
          const logs = snapshot.agent_logs.filter(({ run_id }) => run_id === run.id);
          const current = recentRequestRuns.get(run.request_id) === run.id;
          const canApprove = role === 'admin' && current && run.status === 'proposed' && request?.status === 'Pending';
          return <article key={run.id} className="space-y-3 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="font-semibold">{area ?? 'Disaster zone'} · {request?.kind ?? 'Relief request'}</h3><p className="text-xs text-slate-600">Run {run.id} · {run.reason} · {date.format(new Date(run.finished_at ?? run.created_at))} IST</p></div>
              <div className="flex flex-wrap gap-2"><Badge tone={run.status === 'approved' ? 'success' : 'neutral'}>{run.status}</Badge>
                {run.mode && <Badge tone={run.mode === 'gemini' ? 'success' : 'warning'}>{run.mode === 'gemini' ? 'Gemini' : run.mode === 'mixed' ? 'Gemini and fallback' : 'Deterministic fallback'}</Badge>}</div>
            </div>
            {run.explanation && <p className="text-sm">{run.explanation}</p>}
            {run.proposal && <p className="text-sm text-slate-700">
              {run.proposal.vehicle_code} · {run.proposal.route_name} ({run.proposal.distance_km} km{run.proposal.travel_minutes != null ? `, about ${run.proposal.travel_minutes} min simulated` : ''}) · {run.proposal.warehouse_name} ·{' '}
              {run.proposal.product ? `${run.proposal.quantity} units of ${run.proposal.product}` : `${run.proposal.passengers} passenger seats`}
            </p>}
            {run.proposal?.path_segments?.length ? <p className="text-xs text-slate-600">Simulated path: {run.proposal.path_segments.join(' → ')}</p> : null}
            {logs.length > 0 && <details><summary className="cursor-pointer text-sm font-semibold">Agent decisions ({logs.length})</summary>
              <ul className="mt-2 space-y-2 pl-3 text-sm">{logs.map((log) => <li key={log.id}><strong>{log.name}</strong> · {log.mode === 'gemini' ? 'Gemini' : 'Deterministic fallback'} · {date.format(new Date(log.occurred_at))} IST<p>{log.detail}</p></li>)}</ul>
            </details>}
            {canApprove && <div className="flex flex-wrap gap-3">
              {verifyApproval === run.id ? <>
                <button className="primary-button" disabled={busy} onClick={() => void approve(run.id)}>Confirm approval and reserve resources</button>
                <button className="text-link" disabled={busy} onClick={() => setVerifyApproval(null)}>Cancel</button>
              </> : <button className="primary-button" disabled={busy} onClick={() => setVerifyApproval(run.id)}><ShieldCheck size={16} aria-hidden="true" /> Review for approval</button>}
            </div>}
            {delivery && <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge>{delivery.status}</Badge>
              {delivery.status === 'In progress' && (!conditionsAtRoute || !deliveryRoute?.operational || !roadSegments.length
                || (deliveryRoute?.max_water_cm ?? 0) < conditionsAtRoute.water_cm
                || deliveryRoute?.road_graph?.edges.some((edge) => roadSegments.includes(edge.id) && edge.max_water_cm < conditionsAtRoute.water_cm)
                || roadSegments.some((segment) => conditionsAtRoute.blocked_segments.some((blocked) => blocked.trim().toLowerCase() === segment.trim().toLowerCase()))
                || !snapshot.disasters.some(({ id, active }) => id === delivery.disaster_id && active))
                && <Badge tone="critical">Route changed · dispatcher review required</Badge>}
              {role === 'admin' && delivery.status === 'Planned' && <button className="primary-button" disabled={busy} onClick={() => void changeDelivery(delivery.id, 'In progress')}>Start dispatch</button>}
              {role === 'admin' && delivery.status === 'Planned' && <button className="text-link" disabled={busy} onClick={() => void changeDelivery(delivery.id, 'Cancelled')}>Cancel and replan</button>}
              {role === 'admin' && delivery.status === 'In progress' && <button className="text-link" disabled={busy} onClick={() => void changeDelivery(delivery.id, 'Completed')}>Mark delivered</button>}
            </div>}
          </article>;
        })}
      </div>
    </Panel>
    {role === 'admin' && <Panel title="Simulated weather and road conditions" subtitle="Edit exercise observations to queue new plans. Blocked segment names must match route records." className="mt-5">
      <form key={zoneId + (observation?.observed_at ?? '')} className="form-grid" onSubmit={saveConditions}>
        <label>Disaster zone<select value={snapshot.disasters.some(({ id }) => id === zoneId) ? zoneId : ''} onChange={(event) => setZoneId(event.target.value)} required><option value="">Select a zone</option>{snapshot.disasters.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>
        {zoneId && <>
          <label>Rainfall (mm)<input name="rainfall" type="number" min={0} step="any" defaultValue={observation?.rainfall_mm} required /></label>
          <label>Standing water (cm)<input name="water" type="number" min={0} step={1} defaultValue={observation?.water_cm} required /></label>
          <label>Blocked road segments<input name="blocked" defaultValue={observation?.blocked_segments.join(', ')} placeholder="Comma-separated segment names" /></label>
          <div className="form-wide"><button className="primary-button" disabled={busy}>Save conditions and replan</button></div>
        </>}
      </form>
    </Panel>}
  </>;
}
