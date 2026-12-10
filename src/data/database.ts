import type { SupabaseClient } from '@supabase/supabase-js';
import type { Priority, RequestStatus, ReliefRequest, Severity } from '../features/scenario';
import type { RoadGraph } from '../../shared/routing.mjs';

type RecordId = { id: string };
type DisasterLink = { disaster_id: string };
type WarehouseLink = { warehouse_id: string };
export type Rows = {
  disasters: RecordId & { name: string; latitude: number; longitude: number; severity: Severity; affected: number; active: boolean; simulation_id?: string | null };
  relief_requests: RecordId & DisasterLink & Pick<ReliefRequest, 'kind' | 'people' | 'notes'> & { priority: Priority; status: RequestStatus; created_at: string };
  warehouses: RecordId & { name: string; area: string; latitude?: number | null; longitude?: number | null; simulation_id?: string | null };
  inventory: RecordId & WarehouseLink & { name: string; unit: string; available: number; target: number };
  vehicles: RecordId & WarehouseLink & { code: string; type: string; condition: 'Ready' | 'Maintenance'; capacity_people?: number; capacity_units?: number; latitude?: number | null; longitude?: number | null };
  routes: RecordId & DisasterLink & WarehouseLink & { name: string; distance_km: number; road_segments?: string[]; max_water_cm?: number; operational?: boolean; road_graph?: RoadGraph | null };
  deliveries: RecordId & DisasterLink & { request_id: string; route_id: string; vehicle_id: string; name: string; lead: string; status: string; agent_run_id?: number | null; planned_segments?: string[] | null; reserved_inventory_id?: string | null; reserved_quantity?: number };
  agent_logs: RecordId & DisasterLink & { name: string; status: string; detail: string; occurred_at: string; run_id?: number | null; mode?: 'gemini' | 'fallback' | null; started_at?: string };
  alerts: RecordId & DisasterLink & { title: string; severity: Severity; detail: string; occurred_at: string };
};
export type TableName = keyof Rows;
export type Snapshot = { [Name in TableName]: Rows[Name][] };
export type Fields = Record<string, string | number | boolean | string[] | null>;

const url = import.meta.env.VITE_SUPABASE_URL;
const publicKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const databaseConfigured = Boolean(url && publicKey);
export let supabase: SupabaseClient | null = null;
let loadingClient: Promise<void> | undefined;

export function initializeSupabase() {
  if (!databaseConfigured) return Promise.resolve();
  return loadingClient ??= import('@supabase/supabase-js').then(({ createClient }) => {
    supabase = createClient(url, publicKey);
  });
}

export const tables = ['disasters', 'relief_requests', 'warehouses', 'inventory', 'vehicles', 'routes', 'deliveries', 'agent_logs', 'alerts'] as const;

export async function readSnapshot(signal: AbortSignal): Promise<Snapshot> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('response_workspace_snapshot').abortSignal(signal);
  if (error) throw new Error(error.message);
  if (!data || !tables.every((table) => Array.isArray(data[table]))) throw new Error('The database returned incomplete workspace data.');
  return data as Snapshot;
}

export async function writeRecord(table: TableName, operation: 'create' | 'update' | 'delete', fields: Fields, id?: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (operation !== 'create' && !id) throw new Error('A record must be selected.');
  const query = operation === 'create' ? supabase.from(table).insert(fields)
    : operation === 'update' ? supabase.from(table).update(fields).eq('id', id!)
      : supabase.from(table).delete().eq('id', id!);
  const { data, error } = await query.select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
