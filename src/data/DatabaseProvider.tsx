import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { databaseConfigured, initializeSupabase, readSnapshot, supabase } from './database';
import type { Snapshot } from './database';
import { filterWorkspace } from './simulationScope';

let channelCleanup: Promise<unknown> = Promise.resolve();

const DatabaseContext = createContext<{
  snapshot: Snapshot | null;
  role: 'admin' | 'operator' | null;
  refresh: () => void;
  simulationId: string | null;
  selectSimulation: (scope: string | null) => void;
}>({ snapshot: null, role: null, refresh: () => {}, simulationId: null, selectSimulation: () => {} });

export function useDatabase() {
  return useContext(DatabaseContext);
}

export function DatabaseProvider({ children }: { children: ReactNode }) {
  if (!databaseConfigured) return children;
  return <LoadDatabaseClient>{children}</LoadDatabaseClient>;
}

function LoadDatabaseClient({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    let disposed = false;
    void initializeSupabase().then(() => {
      if (!disposed) setStatus('ready');
    }).catch(() => {
      if (!disposed) setStatus('failed');
    });
    return () => { disposed = true; };
  }, []);

  if (status === 'ready') return <AuthenticatedDatabase>{children}</AuthenticatedDatabase>;
  return <ConnectionScreen>{status === 'failed' ? <>
    <p role="alert">The database client could not load. Reload to try again.</p>
    <button type="button" className="primary-button" onClick={() => window.location.reload()}>Reload page</button>
  </> : <p role="status">Loading database client…</p>}</ConnectionScreen>;
}

function AuthenticatedDatabase({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>();
  const [sessionError, setSessionError] = useState('');

  useEffect(() => {
    const { data: { subscription } } = supabase!.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    void supabase!.auth.getSession().then(({ error }) => {
      if (error) { setSession(null); setSessionError(error.message); }
    });
    return () => subscription.unsubscribe();
  }, []);

  if (session === undefined) return <ConnectionScreen><p role="status">Checking your session…</p></ConnectionScreen>;
  if (!session) return <SignIn initialError={sessionError} />;
  const role = session.user.app_metadata.rescueswarm_role;
  if (role !== 'admin' && role !== 'operator') {
    return <ConnectionScreen><p role="alert">This account has no RescueSwarm workspace role.</p><SignOut /></ConnectionScreen>;
  }
  return <WorkspaceData key={session.user.id + role} role={role}>{children}</WorkspaceData>;
}

function WorkspaceData({ role, children }: { role: 'admin' | 'operator'; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [realtimeError, setRealtimeError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [simulationId, selectSimulation] = useState<string | null>(null);
  const refresh = () => setRevision((current) => current + 1);
  const disasters = useMemo(() => snapshot?.disasters.filter((row) => (row.simulation_id ?? null) === simulationId) ?? [],
    [snapshot?.disasters, simulationId]);
  const scopedSnapshot = useMemo(() => snapshot ? filterWorkspace(snapshot, simulationId, disasters) : null, [snapshot, simulationId, disasters]);

  useEffect(() => {
    const client = supabase!;
    let disposed = false;
    let channel: RealtimeChannel | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timeout);
      timeout = setTimeout(refresh, 120);
    };
    void channelCleanup.then(async () => {
      await client.realtime.setAuth();
      if (disposed) return;
      channel = client.channel('rescueswarm:workspace', { config: { private: true } })
        .on('broadcast', { event: 'records_changed' }, schedule)
        .subscribe((status) => {
          if (disposed) return;
          if (status === 'SUBSCRIBED') { setRealtimeError(false); schedule(); }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setRealtimeError(true);
        });
    }).catch(() => {
      if (!disposed) setRealtimeError(true);
    });
    window.addEventListener('focus', schedule);
    return () => {
      disposed = true;
      clearTimeout(timeout);
      window.removeEventListener('focus', schedule);
      if (channel) channelCleanup = client.removeChannel(channel).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const load = new AbortController();
    void readSnapshot(load.signal).then((next) => {
      if (!load.signal.aborted) {
        setSnapshot((previous) => previous && JSON.stringify(previous.disasters) === JSON.stringify(next.disasters)
          ? { ...next, disasters: previous.disasters } : next);
        setError('');
      }
    }).catch((cause: unknown) => {
      if (!load.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load workspace data.');
    });
    return () => load.abort();
  }, [revision]);

  useEffect(() => {
    if (!realtimeError) return;
    const timer = setInterval(() => setRevision((current) => current + 1), 15000);
    return () => clearInterval(timer);
  }, [realtimeError]);

  if (!snapshot) {
    return <ConnectionScreen>{error ? <><p role="alert">{error}</p><button className="primary-button" onClick={refresh}>Retry connection</button><SignOut /></> : <p role="status">Loading response data…</p>}</ConnectionScreen>;
  }
  return (
    <DatabaseContext.Provider value={{ snapshot: scopedSnapshot, role, refresh, simulationId, selectSimulation }}>
      {(error || realtimeError) && <div className="px-4 py-2 text-sm bg-amber-100 text-amber-950" role="status">
        {error ? 'Could not refresh database records. Showing the last loaded data.' : 'Live updates are disrupted.'}{' '}
        <button className="underline" onClick={refresh}>Refresh data</button>
      </div>}
      {children}
    </DatabaseContext.Provider>
  );
}

function ConnectionScreen({ children }: { children: ReactNode }) {
  return <main className="mx-auto mt-16 max-w-md px-4"><div className="panel flex flex-col gap-4">
    <h1 className="text-2xl font-bold">RescueSwarm AI</h1>
    {children}
  </div></main>;
}

function SignIn({ initialError }: { initialError: string }) {
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      const result = await supabase!.auth.signInWithPassword({ email: String(data.get('email')), password: String(data.get('password')) });
      if (result.error) setError(result.error.message);
    } catch {
      setError('Unable to reach Supabase Auth. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <ConnectionScreen><p>Sign in to the Hyderabad flood exercise.</p>
    <form className="form-grid" onSubmit={submit}>
      <label className="form-wide">Email<input name="email" type="email" autoComplete="username" required /></label>
      <label className="form-wide">Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <div className="form-wide"><button className="primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></div>
      {error && <p className="form-wide text-sm text-red-800" role="alert">{error}</p>}
    </form>
  </ConnectionScreen>;
}

export function SignOut() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    setError('');
    try {
      const result = await supabase!.auth.signOut({ scope: 'local' });
      if (result.error) setError(result.error.message);
    } catch {
      setError('Unable to sign out. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return <div><button type="button" className="text-link" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button>{error && <p className="text-xs text-red-800" role="alert">{error}</p>}</div>;
}
