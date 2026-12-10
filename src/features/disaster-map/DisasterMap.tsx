import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, statusTone } from '../../components/Badge';
import { PageHeading } from '../../components/PageHeading';
import { Panel } from '../../components/Panel';
import { SelectFilter } from '../../components/SelectFilter';
import { navigation } from '../../config/navigation';
import { useZones } from '../../data/useScenario';
import { formatNumber } from '../scenario';
import type { Severity } from '../scenario';
import { IncidentMap } from './IncidentMap';
import { WeatherPanel } from './WeatherPanel';
import { useIntelligence } from './useIntelligence';

export default function DisasterMap() {
  const intelligence = useIntelligence();
  const zones = useZones();
  const [params] = useSearchParams();
  const location = params.get('location') ?? undefined;
  const [severity, setSeverity] = useState<Severity | ''>('');
  const visibleZones = zones.filter((zone) => !severity || zone.severity === severity);

  return (
    <>
      <PageHeading title={navigation[1].title} description="Explore affected areas, simulated fleet positions, and candidate delivery paths." eyebrow="Hyderabad flood exercise" />
      <Panel title="Hyderabad flood zones" subtitle="Select a marker or route for details." action={<SelectFilter label="Severity levels" value={severity} options={['Critical', 'Warning', 'Stable']} onChange={(value) => setSeverity(value as Severity | '')} />}>
        <IncidentMap key={location} location={location} severity={severity} expanded intelligence={intelligence} />
      </Panel>
      <div className="mt-5"><WeatherPanel intelligence={intelligence} /></div>
      <Panel title="Affected areas" className="mt-5">
        {!visibleZones.length && <p className="empty-state">No active zones match this view.</p>}
        <ul className="stack-list">
          {visibleZones.map((zone) => <li key={zone.name}><div><strong>{zone.name}</strong><p>{formatNumber(zone.affected)} people affected</p></div><Badge tone={statusTone(zone.severity)}>{zone.severity}</Badge></li>)}
        </ul>
      </Panel>
    </>
  );
}
