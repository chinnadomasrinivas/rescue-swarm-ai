import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, statusTone } from '../../components/Badge';
import { DataTable } from '../../components/DataTable';
import { PageHeading } from '../../components/PageHeading';
import { Panel } from '../../components/Panel';
import { SelectFilter } from '../../components/SelectFilter';
import { RecordDrawer } from '../../components/RecordDrawer';
import { AlertList, FleetOverview } from '../command-center/ResponsePanels';
import { useScenario } from '../../data/useScenario';
import { formatNumber } from '../scenario';
import { useDatabase } from '../../data/DatabaseProvider';
import AgentControl from '../agents/AgentControl';
import { AgentNetwork } from '../agents/AgentNetwork';
import { useWorkspaceRuns } from '../../data/useWorkspaceRuns';
import { supabase, writeRecord } from '../../data/database';

const stockStatus = (coverage: number) => coverage < 40 ? 'Low stock' : coverage < 70 ? 'Watch' : 'Ready';
const SupplyChart = lazy(() => import('../command-center/SupplyChart'));

export function InventoryManagement() {
  const { supplies } = useScenario();
  const { snapshot } = useDatabase();
  const [hub, setHub] = useState('');
  const [query, setQuery] = useState('');
  const matching = supplies.filter((supply) => (!hub || supply.hub === hub) &&
    `${supply.name} ${supply.hub}`.toLowerCase().includes(query.trim().toLowerCase()));
  const allocations = snapshot?.deliveries.filter(({ reserved_inventory_id }) => reserved_inventory_id) ?? [];
  const reserved = new Map<string, number>();
  for (const allocation of allocations) {
    if (allocation.status !== 'Planned' || !allocation.reserved_inventory_id) continue;
    const key = allocation.reserved_inventory_id;
    reserved.set(key, (reserved.get(key) ?? 0) + (allocation.reserved_quantity ?? 0));
  }
  const hubs = [...new Set(supplies.map((supply) => supply.hub))];
  return (
    <>
      <PageHeading title="Inventory Management" description="Monitor stock coverage across relief hubs and medical depots." eyebrow="Hyderabad flood exercise" />
      <div className="workspace-cards mb-4">{hubs.map((name) => {
        const items = supplies.filter((supply) => supply.hub === name);
        const stock = snapshot?.inventory.filter(({ warehouse_id }) => snapshot.warehouses.some((row) => row.id === warehouse_id && row.name === name));
        return <button type="button" className="workspace-card" key={name} aria-pressed={hub === name} onClick={() => setHub(hub === name ? '' : name)}>
          <strong>{name}</strong><span>{items.length} supply lines · {items.filter(({ coverage }) => coverage < 40).length} low</span>
          {stock && <span>{stock.filter(({ id }) => reserved.has(id)).length} supply lines with reservations</span>}
        </button>;
      })}</div>
      <Panel title="Supply stock" subtitle="Simulated quantities by storage location" action={<SelectFilter label="Hubs" value={hub} options={hubs} onChange={setHub} />}>
        <label className="search-input mb-3"><span className="sr-only">Search supplies</span><input type="search" placeholder="Search supplies or warehouses" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <DataTable label="Supply inventory" rows={matching} rowKey={(row) => row.hub + '/' + row.name} columns={[
          { title: 'Supply', render: (row) => <strong>{row.name}</strong> },
          { title: 'Hub', render: (row) => row.hub },
          { title: 'Available', render: (row) => `${formatNumber(row.available)} ${row.unit}` },
          ...(snapshot ? [{ title: 'Reserved', render: (row: typeof matching[number]) => {
            const item = snapshot.inventory.find(({ name, warehouse_id }) => name === row.name && snapshot.warehouses.some((warehouse) => warehouse.id === warehouse_id && warehouse.name === row.hub));
            return formatNumber(item ? reserved.get(item.id) ?? 0 : 0);
          } }] : []),
          { title: 'Target coverage', render: (row) => `${row.coverage}%` },
          { title: 'Stock status', render: (row) => <Badge tone={statusTone(stockStatus(row.coverage))}>{stockStatus(row.coverage)}</Badge> },
        ]} />
      </Panel>
      {snapshot && <Panel title="Allocation history" subtitle="Recorded stock allocations and their current mission status" className="mt-5">
        <DataTable label="Allocation history" rows={allocations} rowKey={(row) => row.id} columns={[
          { title: 'Mission', render: (row) => row.name },
          { title: 'Supply', render: (row) => snapshot.inventory.find(({ id }) => id === row.reserved_inventory_id)?.name ?? 'Supply record unavailable' },
          { title: 'Allocated units', render: (row) => row.reserved_quantity ?? 0 },
          { title: 'Mission status', render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge> },
        ]} />
      </Panel>}
      <Panel title="Emergency supply availability" subtitle="Stock on hand across all hubs" className="mt-5">
        <Suspense fallback={<p className="empty-state" role="status">Loading supply chart…</p>}><SupplyChart /></Suspense>
      </Panel>
    </>
  );
}

export function FleetManagement() {
  const { fleet } = useScenario();
  const { snapshot } = useDatabase();
  const [type, setType] = useState('');
  return (
    <>
      <PageHeading title="Fleet Management" description="Check rescue transport availability and readiness for deployment." eyebrow="Hyderabad flood exercise" />
      <div className="dashboard-grid">
        <Panel title="Fleet by vehicle type" subtitle="Simulated fleet allocation" action={<SelectFilter label="Vehicle types" value={type} options={fleet.map((row) => row.type)} onChange={setType} />}>
          <DataTable label="Vehicle readiness" rows={fleet.filter((row) => !type || row.type === type)} rowKey={(row) => row.type} columns={[
            { title: 'Vehicle type', render: (row) => <strong>{row.type}</strong> },
            { title: 'Available', render: (row) => row.available },
            { title: 'Deployed', render: (row) => row.deployed },
            { title: 'Maintenance', render: (row) => row.maintenance },
          ]} />
        </Panel>
        <FleetOverview linkToFleet={false} />
      </div>
      {snapshot && <div className="workspace-cards mt-5">{fleet.map(({ type: vehicleType, available, deployed, maintenance }) =>
        <button key={vehicleType} type="button" className="workspace-card" aria-pressed={type === vehicleType} onClick={() => setType(type === vehicleType ? '' : vehicleType)}>
          <strong>{vehicleType}</strong><span>{available} available · {deployed} assigned · {maintenance} in maintenance</span>
        </button>)}</div>}
      {snapshot && <Panel title="Vehicle register" subtitle="Exercise capacities, assignments and simulated positions" className="mt-5">
        <DataTable label="Vehicle register" rows={snapshot.vehicles.filter((row) => !type || row.type === type)} rowKey={(row) => row.id} columns={[
          { title: 'Vehicle', render: (row) => <><strong>{row.code}</strong><small>{row.type}</small></> },
          { title: 'Capacity', render: (row) => <>{row.capacity_people ?? '—'} people · {row.capacity_units ?? '—'} supply units</> },
          { title: 'Readiness', render: (row) => <Badge tone={statusTone(row.condition)}>{row.condition}</Badge> },
          { title: 'Active mission', render: (row) => {
            const mission = snapshot.deliveries.find(({ status, vehicle_id }) => vehicle_id === row.id && ['Planned', 'In progress'].includes(status));
            return mission ? <>{mission.name}<small>{mission.status}</small></> : 'Unassigned';
          } },
          { title: 'Location', render: (row) => row.latitude != null && row.longitude != null
            ? <Link className="text-link" to={`/disaster-map?location=${encodeURIComponent(row.code)}`}>Locate {row.code}</Link>
            : 'Location unavailable' },
        ]} />
      </Panel>}
    </>
  );
}

export function AgentControlCenter() {
  const { snapshot } = useDatabase();
  if (snapshot) return <AgentControl />;
  return (
    <>
      <PageHeading title="AI Agent Control Center" description="Review agent decisions, approve proposals, and manage dispatch." eyebrow="Hyderabad flood exercise" />
      <AgentNetwork />
      <Panel title="Agent activity log"><p className="empty-state">Connect Supabase and start the server worker to run agents.</p></Panel>
    </>
  );
}

export function ReliefOperations() {
  const { operations } = useScenario();
  const { snapshot, role, refresh } = useDatabase();
  const { approvals, runs, loading, error } = useWorkspaceRuns();
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<{ mission: string } | { run: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const mission = detail && 'mission' in detail ? operations.find(({ id }) => id === detail.mission) : undefined;
  const delivery = snapshot?.deliveries.find(({ id }) => id === mission?.id);
  const deliveryRun = runs.find(({ id }) => id === delivery?.agent_run_id);
  const deliveryRoute = snapshot?.routes.find(({ id }) => id === delivery?.route_id);
  const supply = snapshot?.inventory.find(({ id }) => id === delivery?.reserved_inventory_id);
  const approval = detail && 'run' in detail ? approvals.find(({ id }) => id === detail.run) : undefined;
  const proposal = approval?.proposal;
  async function perform(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setFeedback(undefined);
    try { await action(); setFeedback({ text: message, error: false }); }
    catch (cause) { setFeedback({ text: cause instanceof Error ? cause.message : 'The operation failed.', error: true }); }
    finally { setBusy(false); refresh(); }
  }
  return (
    <>
      <PageHeading title="Relief Operations" description="Track evacuation and relief delivery missions across the exercise area." eyebrow="Hyderabad flood exercise" />
      {feedback && <p className="empty-state mb-3" role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      {snapshot && <Panel title="Approval queue" subtitle="Current proposals awaiting review and resource reservation" className="mb-4">
        {error ? <p role="alert">{error} <button className="text-link" onClick={refresh}>Retry</button></p>
          : loading ? <p role="status">Loading proposals…</p>
            : <DataTable label="Pending approvals" rows={approvals} rowKey={(row) => String(row.id)} columns={[
              { title: 'Request', render: (row) => { const request = snapshot.relief_requests.find(({ id }) => id === row.request_id); return <><strong>{request?.kind}</strong><small>{snapshot.disasters.find(({ id }) => id === request?.disaster_id)?.name}</small></>; } },
              { title: 'Assignment', render: (row) => row.proposal?.vehicle_code },
              { title: 'Estimated travel', render: (row) => `${row.proposal?.travel_minutes ?? '—'} min` },
              { title: 'Review', render: (row) => <button className="text-link" onClick={() => setDetail({ run: row.id })}>Review proposal</button> },
            ]} />}
      </Panel>}
      <div className="dashboard-grid">
          <Panel title="Mission tracker" subtitle="Simulated field assignments" action={<SelectFilter label="Statuses" value={status} options={['In progress', 'Planned', 'Completed', 'Cancelled']} onChange={setStatus} />}>
          <label className="search-input mb-3"><span className="sr-only">Search missions</span><input type="search" placeholder="Search missions" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <DataTable label="Relief missions" rows={operations.filter((row) => (!status || row.status === status) && `${row.name} ${row.area} ${row.lead}`.toLowerCase().includes(query.trim().toLowerCase()))} rowKey={(row) => row.id} columns={[
            { title: 'Mission', render: (row) => <><strong>{row.name}</strong><small>{row.id} · {row.area}</small></> },
            { title: 'Assigned team', render: (row) => row.lead },
            { title: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge> },
            { title: 'Details', render: (row) => <button className="text-link" onClick={() => setDetail({ mission: row.id })}>View mission</button> },
          ]} />
        </Panel>
        <Panel title="Emergency alerts" subtitle="Details from the exercise timeline"><AlertList detailed /></Panel>
      </div>
      {detail && <RecordDrawer title={mission?.name ?? 'Review delivery proposal'} onClose={() => setDetail(null)}>
        <div className="record-details">
          {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
          {mission && <>
            <Badge tone={statusTone(mission.status)}>{mission.status}</Badge>
            <p>{mission.area} · {mission.lead}</p>
            {delivery && <><p>Vehicle: {snapshot?.vehicles.find(({ id }) => delivery.vehicle_id === id)?.code ?? 'Unavailable'}</p>
              <p>Warehouse: {snapshot?.warehouses.find(({ id }) => id === deliveryRoute?.warehouse_id)?.name ?? 'Unavailable'}</p>
              <p>Route: {deliveryRoute?.name ?? 'Unavailable'}</p>
              {supply && <p>Allocation: {delivery.reserved_quantity} {supply.unit} · {supply.name}</p>}
              {delivery.planned_segments?.length ? <p>{delivery.planned_segments.join(' → ')}</p> : null}
              {deliveryRun?.explanation && <p><strong>Agent decision</strong> · {deliveryRun.explanation}</p>}
              {role === 'admin' && delivery.status === 'Planned' && <button className="primary-button" disabled={busy} onClick={() => void perform(
                () => writeRecord('deliveries', 'update', { status: 'In progress' }, delivery.id), 'Dispatch started.')}>Start dispatch</button>}
              {role === 'admin' && delivery.status === 'In progress' && <button className="primary-button" disabled={busy} onClick={() => void perform(
                () => writeRecord('deliveries', 'update', { status: 'Completed' }, delivery.id), 'Delivery marked complete.')}>Mark delivered</button>}
            </>}
            <Link className="text-link" to={`/disaster-map?location=${encodeURIComponent(mission.area)}`}>View destination on map</Link>
          </>}
          {proposal && approval && <>
            <p><strong>{proposal.vehicle_code}</strong> · {proposal.warehouse_name}</p>
            <p>{proposal.product ? `${proposal.quantity} units of ${proposal.product}` : `${proposal.passengers} passenger seats`}</p>
            <p>{proposal.route_name} · {proposal.distance_km} km · {proposal.travel_minutes} min simulated</p>
            <p>{proposal.path_segments?.join(' → ')}</p><p>{approval.explanation}</p>
            <Link className="text-link" to="/ai-agents">Inspect agent execution</Link>
            {role === 'admin' && <button className="primary-button" disabled={busy} onClick={() => void perform(async () => {
              const { error: failure } = await supabase!.rpc('approve_agent_plan', { run_id: approval.id });
              if (failure) throw new Error(failure.message);
              setDetail(null);
            }, 'Plan approved and resources reserved. Dispatch is a separate action.')}>Approve and reserve resources</button>}
          </>}
          {!mission && !proposal && <p>This proposal is no longer awaiting approval. Review the current queue.</p>}
        </div>
      </RecordDrawer>}
    </>
  );
}
