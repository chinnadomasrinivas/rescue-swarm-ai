import { useEffect, useState } from 'react';
import { supabase } from '../../data/database';
import { useDatabase } from '../../data/DatabaseProvider';
import type { RoadConditions } from '../../../shared/routing.mjs';

export type Observation = {
  disaster_id: string; temperature_c: number; rainfall_mm: number | null; wind_mps: number; description: string;
  observed_at: string; fetched_at: string; risk: 'low' | 'elevated' | 'severe';
  alerts: { event: string; sender: string; start: string | null; end: string }[] | null;
};
type Condition = RoadConditions & { disaster_id: string; rainfall_mm: number; observed_at: string };
export type Intelligence = ReturnType<typeof useIntelligence>;

const empty: { observations: Observation[]; conditions: Condition[] } = { observations: [], conditions: [] };

export function useIntelligence(enabled = true) {
  const { snapshot } = useDatabase();
  const [data, setData] = useState(empty);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!enabled || !snapshot || !supabase) return;
    const load = new AbortController();
    void Promise.all([
      supabase.from('weather_observations').select('*').abortSignal(load.signal),
      supabase.from('response_conditions').select('disaster_id,rainfall_mm,water_cm,blocked_segments,observed_at').abortSignal(load.signal),
    ]).then(([observations, conditions]) => {
      if (load.signal.aborted) return;
      setData((last) => ({ observations: observations.data ?? last.observations, conditions: conditions.data ?? last.conditions }));
      setError(observations.error || conditions.error ? 'Could not refresh all weather and road observations.' : '');
      setLoaded(true);
    }).catch(() => {
      if (!load.signal.aborted) { setLoaded(true); setError('Weather and road observations are temporarily unavailable.'); }
    });
    return () => load.abort();
  }, [snapshot, enabled]);
  return { ...data, error, loading: Boolean(snapshot) && !loaded };
}
