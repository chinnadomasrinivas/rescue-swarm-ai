import { useEffect, useState } from 'react';
import { supabase } from './database';
import { useDatabase } from './DatabaseProvider';

export type Proposal = {
  warehouse_name: string; vehicle_code: string; route_name: string; path_segments: string[];
  distance_km: number; travel_minutes: number; quantity: number; product: string | null; passengers: number;
};
export type WorkspaceRun = {
  id: number; request_id: string; status: string; mode: string | null;
  explanation: string | null; updated_at?: string; proposal: Proposal | null;
};

export function useWorkspaceRuns() {
  const { snapshot } = useDatabase();
  const [runs, setRuns] = useState<WorkspaceRun[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!supabase || !snapshot?.relief_requests.length) return;
    const controller = new AbortController();
    const requestIds = snapshot.relief_requests.map(({ id }) => id);
    void supabase.from('agent_runs').select('id,request_id,status,mode,explanation,proposal')
      .in('request_id', requestIds).order('id', { ascending: false }).limit(150).abortSignal(controller.signal)
      .then(({ data, error: loadError }) => {
        if (controller.signal.aborted) return;
        if (loadError) setError(loadError.message);
        else { setError(''); setRuns(data as WorkspaceRun[]); }
      });
    return () => controller.abort();
  }, [snapshot]);
  const visible = new Set(snapshot?.relief_requests.map(({ id }) => id));
  const visibleRuns = (runs ?? []).filter(({ request_id }) => visible.has(request_id));
  const latest = new Map<string, WorkspaceRun>();
  for (const run of visibleRuns) if (!latest.has(run.request_id)) latest.set(run.request_id, run);
  const approvals = [...latest.values()].filter(({ status, proposal, request_id }) =>
    status === 'proposed' && proposal && snapshot?.relief_requests.some(({ id, status: requestStatus }) => id === request_id && requestStatus === 'Pending'));
  return { runs: visibleRuns, approvals, error, loading: Boolean(snapshot?.relief_requests.length) && !runs && !error };
}
