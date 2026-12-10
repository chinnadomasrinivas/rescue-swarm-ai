import { Activity, ArrowUpRight, BellRing, Bot, Clock3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, statusTone } from '../../components/Badge';
import { Panel } from '../../components/Panel';
import { useFleetTotals, useScenario } from '../../data/useScenario';
import { formatNumber } from '../scenario';

export function PanelLink({ to, children }: { to: string; children: string }) {
  return <Link to={to} className="text-link">{children}<ArrowUpRight size={14} aria-hidden="true" /></Link>;
}

export function AlertList({ detailed = false }: { detailed?: boolean }) {
  const { alerts } = useScenario();
  if (!alerts.length) return <p className="empty-state">No emergency alerts recorded.</p>;
  return (
    <ul className="stack-list">
      {alerts.map(({ title, area, time, severity, detail }) => (
        <li key={`${title}-${area}-${time}-${detail}`} className="alert-row">
          <span className={`icon-tile tone-${statusTone(severity)}`}><BellRing size={16} aria-hidden="true" /></span>
          <div className="flex-1 min-w-0"><strong>{title}</strong><p>{area} · {time} IST</p>{detailed && <p className="mt-2">{detail}</p>}</div>
          <Badge tone={statusTone(severity)}>{severity}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function AgentList({ status = '' }: { status?: string }) {
  const { agentActivity } = useScenario();
  const entries = agentActivity.filter((agent) => !status || agent.status === status);
  if (!entries.length) return <p className="empty-state">No agent activity matches this view.</p>;
  return (
    <ul className="stack-list">
      {entries.map(({ id, name, status: state, detail, time, mode }) => (
        <li key={id}>
          <span className="icon-tile tone-neutral"><Bot size={17} aria-hidden="true" /></span>
          <div className="flex-1 min-w-0"><strong>{name}</strong><p>{detail}</p><p className="mt-1 flex items-center gap-1"><Clock3 size={12} aria-hidden="true" /> {time} IST</p></div>
          <Badge tone={statusTone(state)}>{mode === 'gemini' ? 'Gemini' : 'Deterministic fallback'}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function FleetOverview({ linkToFleet = true }: { linkToFleet?: boolean }) {
  const { available, deployed, maintenance } = useFleetTotals();
  const total = available + deployed + maintenance;
  const segments = [
    { label: 'Available', value: available, color: '#13835f' },
    { label: 'Deployed', value: deployed, color: '#345a9e' },
    { label: 'Maintenance', value: maintenance, color: '#d97706' },
  ];
  return (
    <Panel title="Vehicle status" subtitle={`${formatNumber(total)} vehicles in the exercise fleet`} action={linkToFleet && <PanelLink to="/fleet">View fleet</PanelLink>}>
      {total ? <div className="fleet-bar" aria-hidden="true">{segments.map(({ label, value, color }) => <span key={label} style={{ flexGrow: value, backgroundColor: color }} />)}</div> : <p className="empty-state">No vehicles recorded.</p>}
      <ul className="stack-list">{segments.map(({ label, value, color }) => <li key={label}><i className="color-dot" style={{ backgroundColor: color }} /><strong className="flex-1">{label}</strong><b>{value}</b></li>)}</ul>
      <p className="panel-note"><Activity size={15} aria-hidden="true" /> Available vehicles can be assigned to relief missions.</p>
    </Panel>
  );
}
