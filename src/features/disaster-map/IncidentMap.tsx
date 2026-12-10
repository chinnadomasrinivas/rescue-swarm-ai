import { circle, divIcon, latLngBounds, layerGroup, map, marker, polyline, tileLayer } from 'leaflet';
import type { LatLngExpression, LayerGroup } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { LocateFixed, Maximize2, Minimize2, Search, X } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { useZones } from '../../data/useScenario';
import { formatNumber, severityColors } from '../scenario';
import type { Severity } from '../scenario';
import { useDatabase } from '../../data/DatabaseProvider';
import { demoWarehouses, demoVehicles, mapLayers, renderGeoLayers } from './GeoLayers';
import type { MapDetail, MapLayer } from './GeoLayers';
import { useIntelligence } from './useIntelligence';
import type { Intelligence } from './useIntelligence';

const river: LatLngExpression[] = [
  [17.383, 78.397], [17.378, 78.417], [17.375, 78.432], [17.382, 78.446],
  [17.374, 78.461], [17.382, 78.481], [17.376, 78.500], [17.378, 78.517],
  [17.393, 78.536], [17.385, 78.553], [17.395, 78.581],
];

const roadRows = Array.from({ length: 22 }, (_, index) => {
  const lat = 17.325 + index * 0.006;
  return [[lat, 78.385], [lat + 0.009, 78.437], [lat - 0.004, 78.493], [lat + 0.004, 78.545], [lat - 0.006, 78.602]] as LatLngExpression[];
});
const roadColumns = Array.from({ length: 28 }, (_, index) => {
  const lng = 78.390 + index * 0.008;
  return [[17.322, lng - 0.009], [17.364, lng + 0.004], [17.409, lng - 0.002], [17.460, lng + 0.011]] as LatLngExpression[];
});

export function IncidentMap({ severity = '', expanded = false, compact = false, intelligence, location }: {
  severity?: Severity | ''; expanded?: boolean; compact?: boolean; intelligence?: Intelligence; location?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<ReturnType<typeof map> | null>(null);
  const resetMap = useRef<() => void>(() => {});
  const overlays = useRef<ReturnType<typeof layerGroup> | null>(null);
  const zones = useZones();
  const { snapshot } = useDatabase();
  const localIntelligence = useIntelligence(expanded && !intelligence);
  const { conditions, error } = intelligence ?? localIntelligence;
  const [enabled, setEnabled] = useState<MapLayer[]>(() => mapLayers.map(([key]) => key));
  const [tileState, setTileState] = useState<'loading' | 'available' | 'unavailable'>('loading');
  const [detail, setDetail] = useState<MapDetail | null>(null);
  const [query, setQuery] = useState(location ?? '');
  const [fullScreen, setFullScreen] = useState(false);
  const [controlError, setControlError] = useState('');
  const showZones = enabled.includes('zones');
  const filteredZones = zones.filter((zone) => !severity || zone.severity === severity);
  const locations = [
    ...filteredZones.map((zone) => ({ title: zone.name, description: `${zone.severity} · ${formatNumber(zone.affected)} affected (simulated)`, position: [...zone.coords] as [number, number] })),
    ...(snapshot?.warehouses.flatMap((item) => item.latitude == null || item.longitude == null ? [] :
      [{ title: item.name, description: 'Exercise warehouse', position: [item.latitude, item.longitude] as [number, number] }]) ?? demoWarehouses.map(({ label, detail, position }) => ({ title: label, description: detail, position }))),
    ...(snapshot?.vehicles.flatMap((item) => item.latitude == null || item.longitude == null ? [] :
      [{ title: item.code, description: `${item.type} · Simulated position`, position: [item.latitude, item.longitude] as [number, number] }]) ?? demoVehicles.map(({ label, detail, position }) => ({ title: label, description: detail, position }))),
  ];
  const matches = query.trim() ? locations.filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6) : [];

  useEffect(() => {
    const onFullscreen = () => setFullScreen(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, []);

  async function toggleFullscreen() {
    setControlError('');
    try {
      if (document.fullscreenElement === frame.current) await document.exitFullscreen();
      else if (frame.current?.requestFullscreen) await frame.current.requestFullscreen();
      else setControlError('Fullscreen is unavailable in this browser.');
    } catch {
      setControlError('Fullscreen is unavailable in this browser.');
    }
  }

  useEffect(() => {
    if (!container.current) return;
    const instance = map(container.current, { scrollWheelZoom: false, attributionControl: expanded, zoomSnap: 0.25, minZoom: 9, maxZoom: 17 });
    instanceRef.current = instance;

    instance.createPane('schematic').style.zIndex = '195';
    for (const [index, road] of [...roadRows, ...roadColumns].entries()) {
      polyline(road, { pane: 'schematic', color: index % 5 === 0 ? '#d6dfe6' : '#fff', weight: index % 5 === 0 ? 3 : 1.5, interactive: false }).addTo(instance);
    }
    polyline(river, { pane: 'schematic', color: '#98c6e4', weight: 9, opacity: 0.9, interactive: false }).addTo(instance);
    marker([17.372, 78.461], { pane: 'schematic', interactive: false, keyboard: false, icon: divIcon({ className: 'river-label', html: 'Musi River', iconSize: [64, 16] }) }).addTo(instance);
    if (expanded) {
      let loaded = false;
      const base = tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        referrerPolicy: 'strict-origin-when-cross-origin',
      });
      base.on('tileload', () => {
        if (loaded) return;
        loaded = true;
        const schematic = instance.getPane('schematic');
        if (schematic) schematic.hidden = true;
        setTileState('available');
      });
      base.on('tileerror', () => { if (!loaded) setTileState('unavailable'); });
      base.addTo(instance);
    }
    overlays.current = layerGroup().addTo(instance);
    // The plugin supports Leaflet 1.9 at runtime but ships declarations for Leaflet 2.
    const incidentMarkers = new MarkerClusterGroup({ disableClusteringAtZoom: 11, showCoverageOnHover: false, animate: false }) as unknown as LayerGroup;
    incidentMarkers.addTo(instance);

    for (const zone of zones.filter((item) => showZones && (!severity || item.severity === severity))) {
      const coords: LatLngExpression = [...zone.coords];
      const color = severityColors[zone.severity];
      circle(coords, { radius: 680, weight: 1.5, dashArray: '4 5', color, fillOpacity: 0.10, opacity: 0.7, interactive: false }).addTo(instance);
      const popup = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = zone.name;
      popup.append(title, document.createElement('br'), `${zone.severity} · ${formatNumber(zone.affected)} affected (simulated)`);
      marker(coords, {
        title: zone.name, alt: zone.name,
        icon: divIcon({ className: 'incident-marker', html: `<span style="background:${color}"></span>`, iconSize: [16, 16] }),
      }).bindPopup(popup).on('click', () => setDetail({ title: zone.name,
        description: 'Approximate exercise boundary and simulated impact.',
        metrics: [{ label: 'Severity', value: zone.severity }, { label: 'Affected people', value: formatNumber(zone.affected) }] })).addTo(incidentMarkers);
    }
    resetMap.current = () => {
      if (zones.length) instance.fitBounds(latLngBounds(zones.map((zone) => [...zone.coords])), { padding: [32, 32], maxZoom: 12.5, animate: false });
      else instance.setView([17.385, 78.495], 12);
    };
    resetMap.current();
    const observer = new ResizeObserver(() => {
      instance.invalidateSize({ pan: false });
    });
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      instance.remove();
      instanceRef.current = null;
      overlays.current = null;
    };
  }, [severity, zones, expanded, showZones]);

  useEffect(() => {
    if (!expanded || !overlays.current) return;
    overlays.current.clearLayers();
    renderGeoLayers(overlays.current, enabled, snapshot, conditions,
      zones.filter((zone) => !severity || zone.severity === severity).map(({ name }) => name), setDetail);
  }, [expanded, enabled, snapshot, conditions, zones, severity, showZones]);

  const linkedPosition = locations.find(({ title }) => title.toLowerCase() === location?.toLowerCase())?.position;
  const linkedLatitude = linkedPosition?.[0];
  const linkedLongitude = linkedPosition?.[1];
  useEffect(() => {
    if (linkedLatitude != null && linkedLongitude != null) instanceRef.current?.setView([linkedLatitude, linkedLongitude], 14);
  }, [linkedLatitude, linkedLongitude, severity, showZones, zones, expanded]);

  const visibleIds = new Set(snapshot?.disasters.filter((area) => filteredZones.some((zone) => zone.name === area.name)).map(({ id }) => id));
  const closures = [...new Set(conditions.filter(({ disaster_id }) => visibleIds.has(disaster_id)).flatMap(({ blocked_segments }) => blocked_segments))];

  return (
    <div ref={frame} className="map-content map-workspace">
      {expanded && <div className="map-tools">
        <div className="map-search"><label className="search-input"><Search size={15} aria-hidden="true" /><span className="sr-only">Search map locations</span>
          <input type="search" placeholder="Find a zone, depot or vehicle" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          {query.trim() && <div className="map-search-results">
            {matches.length ? matches.map((item) => <button key={item.title} type="button" onClick={() => {
              instanceRef.current?.setView(item.position, 14, { animate: false });
              setDetail(item); setQuery('');
            }}>{item.title}</button>) : <p>No matching locations.</p>}
          </div>}
        </div>
        <button className="icon-button" type="button" title="Reset map view" aria-label="Reset map view" onClick={() => { resetMap.current(); setDetail(null); }}><LocateFixed size={17} /></button>
        <button className="icon-button" type="button" title={fullScreen ? 'Exit fullscreen' : 'Fullscreen'} aria-label={fullScreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => void toggleFullscreen()}>
          {fullScreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      </div>}
      {expanded && !compact && <fieldset className="map-layers">
        <legend className="sr-only">Map layers</legend>
        {mapLayers.map(([key, title]) => <label key={key} className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={enabled.includes(key)} onChange={(event) => {
            const checked = event.target.checked;
            setEnabled((layers) => checked ? [...layers, key] : layers.filter((item) => item !== key));
          }} />{title}</label>)}
      </fieldset>}
      <div ref={container} role="region" aria-label="Simulated Hyderabad flood map" className={`incident-map ${expanded && !compact ? 'map-expanded' : ''} ${compact ? 'map-compact' : ''}`} />
      {detail && expanded && <aside className="map-inspector" aria-label="Selected map location">
        <div className="flex items-start justify-between gap-3"><strong>{detail.title}</strong>
          <button type="button" className="text-link" aria-label="Close map details" onClick={() => setDetail(null)}><X size={16} /></button></div>
        <p>{detail.description}</p>
        {detail.metrics && <dl className="map-detail-metrics">{detail.metrics.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      </aside>}
      <div className="map-footer">
        <div className="map-legend">
          {Object.entries(severityColors).map(([label, color]) => <span key={label}><i style={{ background: color }} />{label}</span>)}
        </div>
        <span>{filteredZones.length} zones · {expanded && tileState === 'available' ? 'OpenStreetMap basemap' : expanded && tileState === 'loading' ? 'Loading basemap' : 'Schematic basemap'}</span>
      </div>
      {expanded && <div className="border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
        <p>Road conditions, vehicle positions and travel times are simulated. OpenStreetMap provides geographic context.</p>
        {error && <p role="status">{error}</p>}
        {controlError && <p role="status">{controlError}</p>}
        {enabled.includes('closures') && closures.length > 0 && <p>Reported simulated closures: {closures.join(', ')}</p>}
      </div>}
    </div>
  );
}
