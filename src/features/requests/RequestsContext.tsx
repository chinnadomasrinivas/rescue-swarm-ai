import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useDatabase } from '../../data/DatabaseProvider';
import { writeRecord } from '../../data/database';
import { initialRequests, requestKinds } from '../scenario';
import type { ReliefRequest } from '../scenario';

type RequestDraft = Omit<ReliefRequest, 'id' | 'recordId' | 'status'>;
const storageKey = 'rescueswarm.hyderabad.requests.v1';
const RequestsContext = createContext<{
  requests: ReliefRequest[];
  createRequest: (draft: RequestDraft) => Promise<string>;
} | null>(null);

function isSavedRequest(value: unknown): value is ReliefRequest {
  if (!value || typeof value !== 'object') return false;
  const request = value as Partial<ReliefRequest>;
  return typeof request.id === 'string' && request.id.startsWith('RS-')
    && typeof request.area === 'string' && Boolean(request.area.trim())
    && typeof request.notes === 'string' && request.notes.length <= 500
    && request.kind !== undefined && requestKinds.includes(request.kind)
    && ['Critical', 'High', 'Standard'].includes(request.priority ?? '')
    && ['Pending', 'Assigned', 'Delivered'].includes(request.status ?? '')
    && typeof request.people === 'number' && Number.isInteger(request.people) && request.people >= 1 && request.people <= 1000000;
}

const displayId = (id: string) => 'RS-' + (id.startsWith('40000000-0000-4000-8000-000000000') ? id.slice(-3) : id.slice(0, 8).toUpperCase());

export function RequestsProvider({ children }: { children: ReactNode }) {
  const { snapshot, refresh } = useDatabase();
  const [createdRequests, setCreatedRequests] = useState<ReliefRequest[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      if (Array.isArray(stored)) return stored.filter(isSavedRequest);
    } catch {
      // The demo is usable in a session with storage disabled.
    }
    return [];
  });
  const requests = useMemo(() => {
    if (!snapshot) return [...createdRequests, ...initialRequests];
    const areas = new Map(snapshot.disasters.map(({ id, name }) => [id, name]));
    return [...snapshot.relief_requests].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((row) => ({
      id: displayId(row.id), recordId: row.id, area: areas.get(row.disaster_id) ?? 'Unlisted zone',
      kind: row.kind, priority: row.priority, people: row.people, notes: row.notes, status: row.status,
    }));
  }, [snapshot, createdRequests]);

  async function createRequest(draft: RequestDraft) {
    if (snapshot) {
      const disaster = snapshot.disasters.find((row) => row.name === draft.area && row.active);
      if (!disaster) throw new Error('Select an active disaster zone.');
      const id = await writeRecord('relief_requests', 'create', {
        disaster_id: disaster.id, kind: draft.kind, priority: draft.priority, people: draft.people, notes: draft.notes,
      });
      refresh();
      return displayId(id);
    }
    const id = 'RS-' + crypto.randomUUID().slice(0, 8).toUpperCase();
    const created: ReliefRequest = { ...draft, id, status: 'Pending' };
    const next = [created, ...createdRequests];
    setCreatedRequests(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Keep the request available for the current session.
    }
    return id;
  }

  return <RequestsContext.Provider value={{ requests, createRequest }}>{children}</RequestsContext.Provider>;
}

export function useRequests() {
  const context = useContext(RequestsContext);
  if (!context) throw new Error('RequestsProvider is missing');
  return context;
}
