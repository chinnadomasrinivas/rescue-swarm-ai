import { ArrowUpRight, ClipboardList, MapPin, Plus, ShieldCheck, Truck, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeading } from '../../components/PageHeading';
import { Panel } from '../../components/Panel';
import { Badge } from '../../components/Badge';
import { IncidentMap } from '../disaster-map/IncidentMap';
import { WeatherPanel } from '../disaster-map/WeatherPanel';
import { RequestForm } from '../requests/RequestForm';
import { useRequests } from '../requests/RequestsContext';
import { useFleetTotals, useZones } from '../../data/useScenario';
import { useDatabase } from '../../data/DatabaseProvider';
import { useWorkspaceRuns } from '../../data/useWorkspaceRuns';
import { formatNumber } from '../scenario';
import { AgentList, FleetOverview, PanelLink } from './ResponsePanels';
import SupplyChart from './SupplyChart';

export default function CommandCenter() {
  const { requests } = useRequests();
  const { snapshot } = useDatabase();
  const { approvals, error: approvalError, loading: approvalsLoading } = useWorkspaceRuns();
  const zones = useZones();
  const fleetTotals = useFleetTotals();
  const criticalZones = zones.filter((zone) => zone.severity === 'Critical');
  const critical = criticalZones.length;
  const pending = requests.filter(({ status }) => status === 'Pending');
  const metrics = [
    { label: 'Total affected people', value: zones.reduce((sum, zone) => sum + zone.affected, 0), context: 'Across Hyderabad flood zones', icon: UsersRound, tone: 'neutral', path: '/disaster-map' },
    { label: 'Active disaster zones', value: zones.length, context: `${critical} critical severity`, icon: MapPin, tone: 'critical', path: '/disaster-map' },
    { label: 'Available emergency vehicles', value: fleetTotals.available, context: 'Ready for dispatch', icon: Truck, tone: 'success', path: '/fleet' },
    { label: 'Pending relief requests', value: pending.length, context: `${pending.filter((request) => request.priority === 'Critical').length} critical priority`, icon: ClipboardList, tone: 'warning', path: '/relief-requests' },
  ];

  return (
    <>
      <PageHeading title="Command Center" description="Hyderabad flood exercise · Incident monitoring and relief coordination" action={<a className="primary-button" href="#new-request"><Plus size={17} aria-hidden="true" /> Create emergency request</a>} />
      <div className="metrics-grid">
        {metrics.map(({ label, value, context, icon: Icon, tone, path }) => (
          <Link key={label} to={path} className="metric-card">
            <div className="metric-top"><span className={`icon-tile tone-${tone}`}><Icon size={19} aria-hidden="true" /></span><strong>{label}</strong><ArrowUpRight size={14} aria-hidden="true" /></div>
            <div className="metric-bottom"><span className="metric-value">{formatNumber(value)}</span><span className="metric-context">{context}</span></div>
          </Link>
        ))}
      </div>
      <div className="command-grid">
        <Panel title="Response map" subtitle="Simulated flood zones and response assets" className="command-map-panel" action={<PanelLink to="/disaster-map">Map workspace</PanelLink>}>
          <IncidentMap expanded compact />
        </Panel>
        <div className="command-rail">
          <Panel title="Critical incident queue" subtitle={`${critical} critical zones in this workspace`} action={<PanelLink to="/relief-requests">Requests</PanelLink>}>
            {critical ? <ul className="stack-list">{criticalZones.slice(0, 5).map((zone) => <li key={zone.name}>
              <div><Link className="text-link" to={`/disaster-map?location=${encodeURIComponent(zone.name)}`}>{zone.name}</Link>
                <p>{formatNumber(zone.affected)} affected · {pending.filter(({ area }) => area === zone.name).length} pending requests</p></div>
              <Badge tone="critical">Critical</Badge>
            </li>)}</ul> : <p className="empty-state">No active zones at critical severity.</p>}
          </Panel>
          <Panel title="Pending approvals" action={<PanelLink to="/relief-operations">Review</PanelLink>}>
            {!snapshot ? <p className="panel-note">Connect Supabase to review proposed plans.</p> : approvalError
              ? <p className="panel-note" role="status">Approval queue unavailable.</p> : approvalsLoading
                ? <p className="panel-note" role="status">Loading proposals…</p> : !approvals.length
                  ? <p className="panel-note"><ShieldCheck size={16} /> No plans awaiting approval.</p>
                  : <ul className="stack-list">{approvals.slice(0, 4).map(({ id, proposal }) => <li key={id}><div><strong>{proposal?.route_name}</strong><p>{proposal?.vehicle_code} · {proposal?.travel_minutes} min</p></div></li>)}</ul>}
          </Panel>
        </div>
      </div>
      <div className="dashboard-grid command-secondary">
        <Panel title="Emergency supply availability" subtitle="Stock on hand as a share of the response target" action={<PanelLink to="/inventory">View inventory</PanelLink>}>
          <SupplyChart />
        </Panel>
        <FleetOverview />
        <Panel title="Create an emergency request" subtitle="Log a simulated request for the response team." id="new-request">
          <RequestForm />
        </Panel>
        <Panel title="AI agent activity" subtitle={snapshot ? 'Recorded worker executions' : 'Supabase connection required'} action={<PanelLink to="/ai-agents">View activity</PanelLink>}>
          <AgentList />
        </Panel>
      </div>
      <div className="mt-5"><WeatherPanel /></div>
    </>
  );
}
