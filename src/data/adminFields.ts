import { requestKinds } from '../features/scenario';
import type { TableName } from './database';

export type Field = {
  name: string;
  label: string;
  type?: 'number' | 'boolean' | 'textarea' | 'segments';
  values?: readonly string[];
  reference?: TableName;
  optional?: boolean;
  step?: number | 'any';
  min?: number;
  defaultValue?: number;
};

const disaster = { name: 'disaster_id', label: 'Disaster zone', reference: 'disasters' } as const;
const warehouse = { name: 'warehouse_id', label: 'Warehouse', reference: 'warehouses' } as const;
const severity = { name: 'severity', label: 'Severity', values: ['Critical', 'Warning', 'Stable'] };
const detail = { name: 'detail', label: 'Details', type: 'textarea' } as const;
const name = { name: 'name', label: 'Name' };

export const adminFields: Record<TableName, Field[]> = {
  disasters: [name, { name: 'latitude', label: 'Latitude', type: 'number', step: 0.000001 },
    { name: 'longitude', label: 'Longitude', type: 'number', step: 0.000001 }, severity,
    { name: 'affected', label: 'Affected people', type: 'number' }, { name: 'active', label: 'Active', type: 'boolean' }],
  relief_requests: [disaster, { name: 'kind', label: 'Request type', values: requestKinds },
    { name: 'priority', label: 'Priority', values: ['Standard', 'High', 'Critical'] },
    { name: 'people', label: 'Affected people', type: 'number' },
    { name: 'status', label: 'Status', values: ['Pending', 'Assigned', 'Delivered'] },
    { name: 'notes', label: 'Notes', type: 'textarea', optional: true }],
  warehouses: [name, { name: 'area', label: 'Area' },
    { name: 'latitude', label: 'Warehouse latitude', type: 'number', step: 'any', optional: true },
    { name: 'longitude', label: 'Warehouse longitude', type: 'number', step: 'any', optional: true }],
  inventory: [warehouse, name, { name: 'unit', label: 'Unit' },
    { name: 'available', label: 'On hand', type: 'number' }, { name: 'target', label: 'Target', type: 'number' }],
  vehicles: [{ name: 'code', label: 'Vehicle code' }, { name: 'type', label: 'Vehicle type', values: ['Rescue boats', 'Ambulances', 'Supply trucks'] },
    warehouse, { name: 'condition', label: 'Condition', values: ['Ready', 'Maintenance'] },
    { name: 'capacity_people', label: 'Passenger seats', type: 'number', min: 0, defaultValue: 0 },
    { name: 'capacity_units', label: 'Cargo units', type: 'number', min: 0, defaultValue: 0 },
    { name: 'latitude', label: 'Vehicle latitude', type: 'number', step: 'any', optional: true },
    { name: 'longitude', label: 'Vehicle longitude', type: 'number', step: 'any', optional: true }],
  routes: [name, disaster, warehouse, { name: 'distance_km', label: 'Distance (km)', type: 'number', step: 0.01 },
    { name: 'road_segments', label: 'Road segments (comma-separated)', type: 'segments', optional: true },
    { name: 'max_water_cm', label: 'Maximum standing water (cm)', type: 'number', min: 0, defaultValue: 0 },
    { name: 'operational', label: 'Operational', type: 'boolean' }],
  deliveries: [name, disaster, { name: 'request_id', label: 'Request', reference: 'relief_requests' },
    { name: 'route_id', label: 'Route', reference: 'routes' }, { name: 'vehicle_id', label: 'Vehicle', reference: 'vehicles' },
    { name: 'lead', label: 'Assigned team' }, { name: 'status', label: 'Status', values: ['Planned', 'In progress', 'Completed', 'Cancelled'] }],
  agent_logs: [name, disaster, { name: 'status', label: 'Status', values: ['Review', 'Completed', 'Monitoring'] }, detail],
  alerts: [{ name: 'title', label: 'Alert title' }, disaster, severity, detail],
};
