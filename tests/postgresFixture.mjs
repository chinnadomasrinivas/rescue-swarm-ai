import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export const admin = '99999999-0000-4000-8000-000000000001';
export const operator = '99999999-0000-4000-8000-000000000002';
export const amberpet = '10000000-0000-4000-8000-000000000003';
export const medical = '40000000-0000-4000-8000-000000000102';

export async function databaseFixture() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    insert into auth.users values ('${admin}'), ('${operator}');
    create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims', true)::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to authenticated;
    create schema realtime;
    create table realtime.messages (extension text, event text, topic text, payload jsonb, private boolean);
    alter table realtime.messages enable row level security;
    grant usage on schema realtime to authenticated;
    grant select on realtime.messages to authenticated;
    create function realtime.topic() returns text language sql as $$ select 'rescueswarm:workspace'::text $$;
    create function realtime.send(jsonb, text, text, boolean) returns void language sql as $$
      insert into realtime.messages values ('broadcast', $2, $3, $1, $4)
    $$;
  `);
  const directory = new URL('../supabase/migrations/', import.meta.url);
  for (const migration of (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(migration, directory), 'utf8'));
  }
  const rows = async (sql, params) => (await db.query(sql, params)).rows;
  const value = async (sql, params) => Object.values((await rows(sql, params))[0])[0];
  async function role(databaseRole, appRole, uid = admin, userMetadata) {
    if (!['anon', 'authenticated', 'service_role'].includes(databaseRole)) throw new Error('Invalid fixture role');
    await db.exec('reset role; set role ' + databaseRole);
    await value("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({
      sub: uid, app_metadata: { rescueswarm_role: appRole }, user_metadata: userMetadata,
    })]);
  }
  const client = {
    async rpc(name, args) {
      try {
        if (name === 'claim_agent_run') return { data: await rows('select * from public.claim_agent_run()') };
        if (name === 'response_planning_inputs') return { data: await value('select public.response_planning_inputs($1)', [args.request]) };
        if (name === 'complete_agent_run') return { data: await value('select public.complete_agent_run($1,$2,$3,$4,$5,$6,$7)', [
          args.run_id, args.lease, args.outcome, args.execution_mode, JSON.stringify(args.plan),
          args.summary, JSON.stringify(args.executions),
        ]) };
        throw new Error('Unsupported fixture RPC');
      } catch (error) { return { error }; }
    },
  };
  return { db, rows, value, role, client };
}
