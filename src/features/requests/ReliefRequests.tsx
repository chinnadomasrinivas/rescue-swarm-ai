import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, statusTone } from '../../components/Badge';
import { DataTable } from '../../components/DataTable';
import { PageHeading } from '../../components/PageHeading';
import { Panel } from '../../components/Panel';
import { SelectFilter } from '../../components/SelectFilter';
import { RecordDrawer } from '../../components/RecordDrawer';
import { useDatabase } from '../../data/DatabaseProvider';
import { formatNumber } from '../scenario';
import { RequestForm } from './RequestForm';
import { RequestVolume } from './RequestVolume';
import { useRequests } from './RequestsContext';

export default function ReliefRequests() {
  const { snapshot } = useDatabase();
  const { requests } = useRequests();
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [query, setQuery] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const selected = requests.find((row) => (row.recordId ?? row.id) === requestId);
  const search = query.trim().toLowerCase();
  const filtered = requests.filter((request) =>
    (!status || request.status === status) && (!priority || request.priority === priority)
    && `${request.id} ${request.area} ${request.kind} ${request.notes}`.toLowerCase().includes(search),
  );

  return (
    <>
      <PageHeading title="Relief Requests" description="Review and prioritize requests from affected communities." eyebrow="Hyderabad flood exercise" action={<a className="primary-button" href="#new-request"><Plus size={17} aria-hidden="true" /> New emergency request</a>} />
      <Panel title="Request queue" subtitle={`${filtered.length} of ${requests.length} simulated requests`}>
        <div className="filter-row">
          <label className="search-input"><Search size={16} aria-hidden="true" /><span className="sr-only">Search requests</span><input type="search" placeholder="Search requests" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <SelectFilter label="Statuses" value={status} options={['Pending', 'Assigned', 'Delivered']} onChange={setStatus} />
          <SelectFilter label="Priorities" value={priority} options={['Critical', 'High', 'Standard']} onChange={setPriority} />
        </div>
        <DataTable label="Relief request queue" rows={filtered} rowKey={(row) => row.recordId ?? row.id} columns={[
          { title: 'Request', render: (row) => <><strong>{row.kind}</strong><small>{row.id} · {row.area}</small></> },
          { title: 'Priority', render: (row) => <Badge tone={statusTone(row.priority)}>{row.priority}</Badge> },
          { title: 'Affected', render: (row) => formatNumber(row.people) },
          { title: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge> },
          { title: 'Notes', render: (row) => row.notes || '—' },
          { title: 'Details', render: (row) => <button className="text-link" type="button" aria-label={`View request ${row.id}`} onClick={() => setRequestId(row.recordId ?? row.id)}>View request</button> },
        ]} />
      </Panel>
      <Panel title="Create an emergency request" subtitle={snapshot ? 'New requests are saved in the shared exercise database.' : 'New simulated requests are saved in this browser.'} id="new-request" className="mt-5"><RequestForm /></Panel>
      <RequestVolume />
      {selected && <RecordDrawer title={selected.kind} onClose={() => setRequestId(null)}>
        <div className="record-details"><p>{selected.id} · {selected.area}</p>
          <div className="flex flex-wrap gap-2"><Badge tone={statusTone(selected.priority)}>{selected.priority}</Badge><Badge tone={statusTone(selected.status)}>{selected.status}</Badge></div>
          <p><strong>{formatNumber(selected.people)}</strong> affected people</p>
          <p>{selected.notes || 'No field notes were recorded.'}</p>
          <div className="flex flex-wrap gap-3"><Link className="text-link" to={`/disaster-map?location=${encodeURIComponent(selected.area)}`}>Locate zone on map</Link>
            {snapshot && <Link className="text-link" to="/relief-operations">View relief operations</Link>}</div>
        </div>
      </RecordDrawer>}
    </>
  );
}
