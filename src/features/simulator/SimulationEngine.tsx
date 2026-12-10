import { Activity, FlaskConical, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { DataTable } from '../../components/DataTable';
import { Panel } from '../../components/Panel';
import { supabase } from '../../data/database';
import { useDatabase } from '../../data/DatabaseProvider';
import { useIntelligence } from '../disaster-map/useIntelligence';
import { IncidentMap } from '../disaster-map/IncidentMap';
import { formatNumber } from '../scenario';

const scenarios = {
  flood: 'Flash Flood', block: 'Road Blockage', breakdown: 'Vehicle Breakdown',
  medical: 'Medical Emergency', shortage: 'Warehouse Shortage', reopen: 'Road Reopening',
};
type Scenario = keyof typeof scenarios;
type Plan = {
  id: string; area: string; kind: string; priority: string; people: number; status: string; run_id: number | null;
  run_status: string | null; mode: string | null; explanation: string | null;
  proposal: { vehicle_code: string; warehouse_name: string; route_name: string; travel_minutes: number; distance_km: number; path_segments: string[]; product: string | null; quantity: number; passengers: number } | null;
};
type Report = {
  plans: Plan[]; fulfilled: number; unmet_people: number; eta_minutes: number | null; rerouted: number;
  logs: { id: string; run_id: number; name: string; mode: string; detail: string; started_at: string; occurred_at: string }[];
};
type Event = { id: number; kind: Scenario | 'start'; detail: string; occurred_at: string; before_state: Report };
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Kolkata' });

async function rpc<T>(name: string, params?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase!.rpc(name, params);
  if (error) throw new Error(error.message);
  return data as T;
}

export function SimulationEngine() {
  const { snapshot, role, simulationId, selectSimulation, refresh } = useDatabase();
  const [session, setSession] = useState<string | null>();
  const [report, setReport] = useState<Report>();
  const [events, setEvents] = useState<Event[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!supabase || role !== 'admin') return;
    let disposed = false;
    void supabase.from('simulation_sessions').select('id').maybeSingle().then(({ data, error }) => {
      if (disposed) return;
      if (error) setLoadError(error.message);
      setSession(data?.id ?? null);
    });
    return () => { disposed = true; };
  }, [role]);

  const open = Boolean(session && simulationId === session);
  useEffect(() => {
    if (!open || !session) return;
    let disposed = false;
    void Promise.all([
      rpc<Report>('simulation_state', { scope: session }),
      supabase!.from('simulation_events').select('id,kind,detail,occurred_at,before_state')
        .eq('simulation_id', session).order('id', { ascending: false }).limit(40),
    ]).then(([data, history]) => {
      if (disposed) return;
      if (history.error) throw new Error(history.error.message);
      setReport(data);
      setEvents(history.data as Event[]);
      setLoadError('');
    }).catch((cause: unknown) => {
      if (!disposed) setLoadError(cause instanceof Error ? cause.message : 'Could not load exercise results.');
    });
    return () => { disposed = true; };
  }, [open, session, snapshot]);

  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try {
      await action();
      refresh();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'The exercise action failed.');
    } finally {
      setBusy(false);
    }
  }

  const activate = (id: string) => {
    setSession(id);
    selectSimulation(id);
    setReport(undefined);
    setSelected(null);
    setEvents([]);
    setReset(false);
  };

  if (!snapshot) return <Panel title="Interactive response exercise" className="mb-5">
    <p className="empty-state">Connect Supabase and start the agent worker to run the six interactive scenarios.</p>
  </Panel>;
  if (role !== 'admin') return <Panel title="Interactive response exercise" className="mb-5"><p className="empty-state">An administrator can start and run an isolated exercise.</p></Panel>;
  const selectedIndex = Math.max(0, events.findIndex(({ id }) => id === selected));
  const event = events[selectedIndex];
  const after = selectedIndex > 0 ? events[selectedIndex - 1]?.before_state : report;
  const earlierLogs = new Set(event?.before_state.logs.map(({ id }) => id));
  const eventLogs = after?.logs.filter(({ id }) => !earlierLogs.has(id)) ?? [];

  return <div className="mb-5 space-y-4">
    <Panel title="Interactive response exercise" subtitle="Simulated events and resources · separate from the operational workspace and live weather"
      action={!open && <button className="primary-button" disabled={busy || session === undefined} onClick={() => void perform(async () => {
        activate(session ?? await rpc<string>('start_response_simulation'));
      })}><FlaskConical size={17} aria-hidden="true" /> {session ? 'Open simulation' : 'Start simulation'}</button>}>
      {loadError && <p className="empty-state" role="alert">{loadError}</p>}
      {actionError && <p className="empty-state text-red-800" role="alert">{actionError}</p>}
      {!open ? <p className="text-sm text-slate-600">Run the Amberpet exercise with its own warehouse stock, vehicles, roads, and requests. The agent worker must be running to generate plans.</p> : <>
        <div className="flex flex-wrap justify-between gap-3">
          <Link className="text-link" to="/ai-agents">Open agent decisions and approvals</Link>
          {!reset ? <button className="text-link text-red-800" disabled={busy} onClick={() => setReset(true)}><RotateCcw size={15} aria-hidden="true" /> Reset simulation</button>
            : <div className="flex flex-wrap items-center gap-3 text-sm">
              <p>Discard this exercise’s records and restore the starting scenario?</p>
              <button className="primary-button" disabled={busy} onClick={() => void perform(async () => activate(
                await rpc<string>('reset_response_simulation', { scope: session })
              ))}>Confirm reset</button>
              <button className="text-link" disabled={busy} onClick={() => setReset(false)}>Keep exercise</button>
            </div>}
        </div>
        {report && <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ['Fulfilled requests', formatNumber(report.fulfilled)],
            ['People on pending requests', formatNumber(report.unmet_people)],
            ['Average estimated delivery time', report.eta_minutes == null ? 'Unavailable' : report.eta_minutes + ' min'],
            ['Requests with a revised path', formatNumber(report.rerouted)],
          ].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 text-xl font-bold">{value}</dd>
          </div>)}
        </dl>}
      </>}
    </Panel>
    {open && <div className="simulation-workspace"><Panel title="Exercise area" subtitle="Incidents, exercise assets and candidate routes">
      <IncidentMap expanded compact />
    </Panel><Panel title="Apply a simulated event" subtitle="Each event is written to the exercise database and queues eligible requests for planning.">
      <ScenarioForm key={session} busy={busy} apply={(scenario, input) => void perform(async () => {
        await rpc('apply_response_simulation', { scope: session, scenario, input });
        setSelected(null);
      })} />
    </Panel></div>}
    {open && <Panel title="Simulation timeline" subtitle="Select an event to compare its recorded before and after states.">
      {!report && !loadError && <p role="status">Loading exercise history…</p>}
      {events.map((item) => <button key={item.id} type="button" aria-pressed={item.id === event?.id}
        className={`mb-2 flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm ${item.id === event?.id ? 'border-blue-400 bg-blue-50' : 'border-slate-200'}`}
        onClick={() => setSelected(item.id)}>
        <span><strong>{item.kind === 'start' ? 'Exercise started' : scenarios[item.kind]}</strong> · {item.detail}</span>
        <span className="text-xs text-slate-600">{date.format(new Date(item.occurred_at))} IST</span>
      </button>)}
    </Panel>}
    {open && event && after && <>
      <Panel title="Impact comparison" subtitle="Values at the start and end of the selected event window">
        <dl className="workspace-cards">
          {[
            ['Fulfilled requests', event.before_state.fulfilled, after.fulfilled],
            ['People on pending requests', event.before_state.unmet_people, after.unmet_people],
            ['Average estimated travel (min)', event.before_state.eta_minutes, after.eta_minutes],
            ['Revised paths', event.before_state.rerouted, after.rerouted],
          ].map(([label, before, current]) => <div className="workspace-card" key={label}><dt>{label}</dt>
            <dd><strong>{before ?? 'Unavailable'} → {current ?? 'Unavailable'}</strong></dd></div>)}
        </dl>
      </Panel>
      <div className="dashboard-grid">
        <PlanList title="Before event" plans={event.before_state.plans} />
        <PlanList title="After event" plans={after.plans} />
      </div>
      <Panel title="Agent execution for this event" subtitle="Actual worker results from the selected event window.">
        {!eventLogs.length ? <p className="empty-state" role="status">No completed executions recorded for this event window.</p>
          : <ul className="stack-list">{eventLogs.map((log) => <li key={log.id}><div>
            <strong>{log.name}</strong> <Badge tone={log.mode === 'gemini' ? 'success' : 'warning'}>{log.mode === 'gemini' ? 'Gemini' : 'Deterministic fallback'}</Badge>
            <p>Run {log.run_id} · {date.format(new Date(log.started_at))} – {date.format(new Date(log.occurred_at))} IST</p>
            <p>{log.detail}</p>
          </div></li>)}</ul>}
      </Panel>
    </>}
  </div>;
}

function ScenarioForm({ busy, apply }: { busy: boolean; apply: (scenario: Scenario, values: Record<string, string>) => void }) {
  const { snapshot } = useDatabase();
  const { conditions } = useIntelligence();
  const [scenario, setScenario] = useState<Scenario>('flood');
  const [zone, setZone] = useState('');
  if (!snapshot) return null;
  const assigned = new Set(snapshot.deliveries.filter(({ agent_run_id, status }) => agent_run_id != null && ['Planned', 'In progress'].includes(status)).map(({ vehicle_id }) => vehicle_id));
  const blocked = new Set(conditions.find(({ disaster_id }) => disaster_id === zone)?.blocked_segments.map((segment) => segment.trim().toLowerCase()));
  const roads = [...new Set(snapshot.routes.filter(({ disaster_id }) => disaster_id === zone)
    .flatMap((route) => [...(route.road_segments ?? []), ...(route.road_graph?.edges.map(({ id }) => id) ?? [])])
    .map((segment) => segment.trim().toLowerCase()))].filter((segment) => scenario === 'reopen' ? blocked.has(segment) : !blocked.has(segment));
  const needsZone = scenario === 'medical' || scenario === 'block' || scenario === 'reopen';
  const roadEvent = scenario === 'block' || scenario === 'reopen';
  const cannotSubmit = (needsZone && !zone) || (roadEvent && !roads.length) || (scenario === 'breakdown' && !assigned.size);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(scenario, Object.fromEntries([...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value)])));
  }

  return <form className="form-grid" onSubmit={submit}>
    <label>Scenario<select value={scenario} onChange={(event) => { setScenario(event.target.value as Scenario); setZone(''); }}>
      {Object.entries(scenarios).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
    </select></label>
    {needsZone && <label>Exercise zone<select name="zone_id" value={zone} onChange={(event) => setZone(event.target.value)} required>
      <option value="">Select zone</option>{snapshot.disasters.filter(({ active }) => active).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>}
    {roadEvent && <label>Road segment<select key={zone + scenario} name="segment" required defaultValue="">
      <option value="">Select road segment</option>{roads.map((road) => <option key={road}>{road}</option>)}
    </select></label>}
    {(scenario === 'flood' || scenario === 'medical') && <label>Affected people<input key={scenario} name="people" type="number" min={1} max={10000} defaultValue={scenario === 'flood' ? 110 : 30} required /></label>}
    {scenario === 'breakdown' && <label>Assigned exercise vehicle<select name="vehicle_id" defaultValue="" required>
      <option value="">Select assigned vehicle</option>{snapshot.vehicles.filter(({ id }) => assigned.has(id)).map(({ id, code }) => <option key={id} value={id}>{code}</option>)}
    </select></label>}
    {scenario === 'shortage' && <>
      <label>Exercise inventory<select name="inventory_id" required defaultValue=""><option value="">Select inventory</option>
        {snapshot.inventory.map(({ id, warehouse_id, name, available }) => <option key={id} value={id}>{name} · {snapshot.warehouses.find((warehouse) => warehouse.id === warehouse_id)?.name} · {available} available</option>)}
      </select></label>
      <label>Remaining units<input name="remaining" type="number" min={0} step={1} defaultValue={0} required /></label>
    </>}
    {scenario === 'breakdown' && !assigned.size && <p className="form-wide text-sm text-slate-600">Approve an exercise proposal first to assign a vehicle.</p>}
    {roadEvent && zone && !roads.length && <p className="form-wide text-sm text-slate-600">No road segments are eligible for this event in the selected zone.</p>}
    <div className="form-wide"><button className="primary-button" disabled={busy || cannotSubmit}><Activity size={16} aria-hidden="true" /> {busy ? 'Recording event…' : 'Apply event'}</button></div>
  </form>;
}

function PlanList({ title, plans }: { title: string; plans: Plan[] }) {
  return <Panel title={title} subtitle="Latest proposal and request status">
    {plans.length === 0 ? <p className="empty-state">No relief requests recorded at this point.</p> :
      <DataTable label={title} rows={plans} rowKey={(plan) => plan.id} columns={[
        { title: 'Request', render: (plan) => <><strong>{plan.kind}</strong><small>{plan.area} · {plan.priority} · {plan.people} people</small></> },
        { title: 'Plan', render: (plan) => <><Badge>{plan.run_status ?? plan.status}</Badge>{plan.proposal && <>
          <small>{plan.proposal.warehouse_name} · {plan.proposal.vehicle_code}</small>
          <small>{plan.proposal.product ? `${plan.proposal.quantity} units · ${plan.proposal.product}` : `${plan.proposal.passengers} passenger seats`}</small>
          <small>{plan.proposal.route_name} · {plan.proposal.distance_km} km · {plan.proposal.travel_minutes} min</small>
          <small>{plan.proposal.path_segments?.join(' → ')}</small>
        </>}<small>{plan.explanation}</small></> },
      ]} />}
  </Panel>;
}
