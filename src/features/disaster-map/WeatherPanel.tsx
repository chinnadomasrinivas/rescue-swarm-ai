import { useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { Panel } from '../../components/Panel';
import { supabase } from '../../data/database';
import { useDatabase } from '../../data/DatabaseProvider';
import { useIntelligence } from './useIntelligence';
import type { Intelligence } from './useIntelligence';

const localDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export function WeatherPanel({ intelligence }: { intelligence?: Intelligence }) {
  const { snapshot, refresh, simulationId } = useDatabase();
  const localIntelligence = useIntelligence(!intelligence);
  const { observations, conditions, error, loading } = intelligence ?? localIntelligence;
  const [zone, setZone] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const availableZones = snapshot?.disasters.filter(({ active }) => active) ?? [];
  const zoneId = availableZones.find(({ id }) => id === zone)?.id ?? availableZones[0]?.id;
  const reading = observations.find(({ disaster_id }) => disaster_id === zoneId);
  const exercise = conditions.find(({ disaster_id }) => disaster_id === zoneId);
  const age = reading ? now - Date.parse(reading.observed_at) : Infinity;
  const stale = age > 3600000 || age < -300000;
  const activeAlerts = reading?.alerts?.filter(({ end, start }) => Date.parse(end) > now && (!start || Date.parse(start) <= now));

  async function refreshWeather() {
    setBusy(true);
    setStatus('');
    try {
      const { data } = await supabase!.auth.getSession();
      if (!data.session) throw new Error('Sign in again to refresh weather.');
      const result = await fetch('/api/weather', { method: 'POST', headers: { Authorization: 'Bearer ' + data.session.access_token }, signal: AbortSignal.timeout(30000) });
      if (result.status === 503) throw new Error('Live weather service is unavailable.');
      if (!result.ok || !result.headers.get('content-type')?.includes('application/json')) throw new Error('Could not reach the live weather service.');
      const details = await result.json();
      setStatus(details.skipped ? 'A recent refresh was already attempted. Showing available observations.'
        : `Refreshed ${details.refreshed} zone(s).${details.unavailable ? ` Weather unavailable for ${details.unavailable} zone(s).` : ''}`);
      setNow(Date.now());
      refresh();
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : 'Could not refresh weather.');
    } finally { setBusy(false); }
  }

  return <Panel title="Weather intelligence" subtitle="OpenWeather observations · roads and fleet positions remain simulated"
    action={snapshot && !simulationId && <button className="text-link" disabled={busy} onClick={() => void refreshWeather()}>{busy ? 'Refreshing…' : 'Refresh weather'}</button>}>
    {availableZones.length > 0 && <label className="select-filter mb-3 block"><span className="sr-only">Weather zone</span><select value={zoneId} onChange={(event) => setZone(event.target.value)}>
      {availableZones.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>}
    {(error || status) && <p className="panel-note" role="status">{status || error}</p>}
    {loading && <p className="panel-note" role="status">Loading weather observations…</p>}
    {!loading && !reading && <p className="empty-state">{simulationId ? 'This exercise uses simulated conditions. Live weather is separate.' : 'Live weather is unavailable for this view.'}</p>}
    {reading && <>
      <div className="my-3"><Badge tone={stale ? 'warning' : 'success'}>{stale ? 'Stale OpenWeather observation' : 'Live · OpenWeather'}</Badge></div>
      <dl className="result-list">
        <div><dt>Conditions</dt><dd>{reading.description}</dd></div>
        <div><dt>Temperature</dt><dd>{reading.temperature_c} °C</dd></div>
        <div><dt>Rainfall, last hour</dt><dd>{reading.rainfall_mm == null ? 'Unavailable' : `${reading.rainfall_mm} mm`}</dd></div>
        <div><dt>Wind speed</dt><dd>{reading.wind_mps} m/s</dd></div>
        <div><dt>Observed / fetched</dt><dd>{localDate.format(new Date(reading.observed_at))} / {localDate.format(new Date(reading.fetched_at))} IST</dd></div>
      </dl>
      <div className="mt-3 text-sm">
        {activeAlerts == null ? <p>Weather alert feed unavailable.</p> : activeAlerts.length === 0 ? <p>No active alerts reported in this observation.</p>
          : <ul>{activeAlerts.map((alert) => <li key={alert.event + alert.sender + alert.end}>
            <strong>{alert.event}</strong> · {alert.sender || 'Reporting agency unavailable'} · until {localDate.format(new Date(alert.end))} IST
          </li>)}</ul>}
      </div>
    </>}
    {exercise && <p className="panel-note">Simulated standing water: {exercise.water_cm} cm · Exercise rainfall: {exercise.rainfall_mm} mm</p>}
  </Panel>;
}
