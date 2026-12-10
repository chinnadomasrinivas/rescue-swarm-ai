export type Severity = 'Critical' | 'Warning' | 'Stable';
export type RequestStatus = 'Pending' | 'Assigned' | 'Delivered';

export const zones = [
  { name: 'Malakpet', coords: [17.378, 78.496], severity: 'Critical', affected: 4850 },
  { name: 'Chaderghat', coords: [17.385, 78.486], severity: 'Critical', affected: 3620 },
  { name: 'Amberpet', coords: [17.397, 78.516], severity: 'Warning', affected: 3210 },
  { name: 'Uppal', coords: [17.404, 78.555], severity: 'Warning', affected: 2540 },
  { name: 'Attapur', coords: [17.369, 78.425], severity: 'Stable', affected: 2020 },
  { name: 'Moosarambagh', coords: [17.371, 78.515], severity: 'Critical', affected: 2180 },
] as const;

export const severityColors: Record<Severity, string> = {
  Critical: '#dc2626', Warning: '#d97706', Stable: '#13835f',
};

export const requestKinds = ['Drinking water', 'Food kits', 'Medical supplies', 'Evacuation', 'Temporary shelter'] as const;
export type Priority = 'Critical' | 'High' | 'Standard';

export interface ReliefRequest {
  id: string;
  recordId?: string;
  area: string;
  kind: typeof requestKinds[number];
  priority: Priority;
  people: number;
  notes: string;
  status: RequestStatus;
}

export const initialRequests: ReliefRequest[] = [
  { id: 'RS-104', area: 'Malakpet', kind: 'Evacuation', priority: 'Critical', people: 42, notes: 'Residents stranded on upper floors near the river crossing.', status: 'Pending' },
  { id: 'RS-103', area: 'Chaderghat', kind: 'Drinking water', priority: 'High', people: 180, notes: 'Community shelter water reserve is running low.', status: 'Pending' },
  { id: 'RS-102', area: 'Amberpet', kind: 'Medical supplies', priority: 'High', people: 65, notes: 'First-aid kits and oral rehydration supplies requested.', status: 'Assigned' },
  { id: 'RS-101', area: 'Uppal', kind: 'Food kits', priority: 'Standard', people: 240, notes: 'Meal packs delivered to the temporary shelter.', status: 'Delivered' },
];

export const supplies = [
  { name: 'Drinking water', unit: 'bottles', available: 8400, target: 10000, hub: 'Uppal staging hub' },
  { name: 'Food kits', unit: 'kits', available: 3200, target: 5000, hub: 'Uppal staging hub' },
  { name: 'Medical kits', unit: 'kits', available: 360, target: 1200, hub: 'Malakpet medical depot' },
  { name: 'Shelter kits', unit: 'kits', available: 1850, target: 3000, hub: 'Attapur relief hub' },
].map((item) => ({ ...item, coverage: Math.round(item.available / item.target * 100) }));

export const fleet = [
  { type: 'Rescue boats', available: 8, deployed: 4, maintenance: 1 },
  { type: 'Ambulances', available: 6, deployed: 3, maintenance: 1 },
  { type: 'Supply trucks', available: 10, deployed: 5, maintenance: 2 },
];

export const alerts = [
  { title: 'Riverbank evacuation requested', area: 'Malakpet', time: '09:42', severity: 'Critical', detail: 'Water has reached the lower access road. A boat crew has been requested for the east bank.' },
  { title: 'Road access restricted', area: 'Amberpet', time: '09:28', severity: 'Warning', detail: 'Use the northern approach to the relief shelter while the underpass is flooded.' },
  { title: 'Shelter resupply completed', area: 'Uppal', time: '09:14', severity: 'Stable', detail: 'Food kits have arrived at the temporary shelter.' },
] satisfies { title: string; area: string; time: string; severity: Severity; detail: string }[];

export const operations = [
  { id: 'OP-31', name: 'East bank evacuation', area: 'Malakpet', lead: 'Water rescue crew', status: 'In progress' },
  { id: 'OP-30', name: 'Shelter drinking water delivery', area: 'Chaderghat', lead: 'Ground logistics crew', status: 'Planned' },
  { id: 'OP-29', name: 'Temporary shelter resupply', area: 'Uppal', lead: 'Uppal depot team', status: 'Completed' },
];

export const formatNumber = new Intl.NumberFormat('en-IN').format;
