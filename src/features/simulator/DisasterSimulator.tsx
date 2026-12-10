import { FlaskConical } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { PageHeading } from '../../components/PageHeading';
import { Panel } from '../../components/Panel';
import { useZones } from '../../data/useScenario';
import { formatNumber } from '../scenario';
import { SimulationEngine } from './SimulationEngine';

const rainfall = [
  { label: 'Heavy', factor: 1.1 },
  { label: 'Very heavy', factor: 1.25 },
  { label: 'Extreme', factor: 1.5 },
];

export default function DisasterSimulator() {
  const zones = useZones();
  const [result, setResult] = useState<{ area: string; rainfall: string; impacted: number; extra: number }>();

  function runScenario(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const zone = zones.find(({ name }) => name === data.get('area'));
    const level = rainfall.find(({ label }) => label === data.get('rainfall'));
    if (!zone || !level) return;
    const impacted = Math.round(zone.affected * level.factor);
    setResult({ area: zone.name, rainfall: level.label, impacted, extra: impacted - zone.affected });
  }

  return (
    <>
      <PageHeading title="Disaster Simulator" description="Compare how predefined rainfall assumptions affect the fictional flood scenario." eyebrow="Hyderabad flood exercise" />
      <SimulationEngine />
      <div className="dashboard-grid">
        <Panel title="Scenario settings" subtitle="Choose an area and a rainfall assumption to run a tabletop exercise.">
          {!zones.length ? <p className="empty-state">An active disaster zone is required to run a scenario.</p> :
          <form className="form-grid" onSubmit={runScenario}>
            <label>Affected area<select name="area">{zones.map(({ name }) => <option key={name}>{name}</option>)}</select></label>
            <label>Rainfall assumption<select name="rainfall">{rainfall.map(({ label }) => <option key={label}>{label}</option>)}</select></label>
            <p className="form-wide text-sm text-slate-600">Heavy, very heavy, and extreme scenarios increase the fictional affected population by 10%, 25%, and 50%, respectively.</p>
            <div className="form-wide"><button className="primary-button" type="submit"><FlaskConical size={17} aria-hidden="true" /> Run scenario</button></div>
          </form>}
        </Panel>
        <Panel title="Scenario results" subtitle="Tabletop exercise estimates">
          <div aria-live="polite">
            {result ? (
              <dl className="result-list">
                <div><dt>Area</dt><dd>{result.area}</dd></div>
                <div><dt>Rainfall assumption</dt><dd>{result.rainfall}</dd></div>
                <div><dt>Estimated affected people</dt><dd>{formatNumber(result.impacted)}</dd></div>
                <div><dt>Increase from baseline</dt><dd>+{formatNumber(result.extra)}</dd></div>
              </dl>
            ) : <p className="empty-state">Run a scenario to see its estimated impact.</p>}
          </div>
        </Panel>
      </div>
    </>
  );
}
