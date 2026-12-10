import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { createModel } from './model.mjs';
import { orchestrate } from './orchestrate.mjs';
import { loadInputs, unwrap } from './repository.mjs';

export async function processNextRun(db, model) {
  const [run] = await unwrap(db.rpc('claim_agent_run'));
  if (!run) return false;
  let result;
  try {
    result = await orchestrate(await loadInputs(db, run.request_id), model);
  } catch {
    result = { outcome: 'failed', execution_mode: null, plan: null, executions: [],
      summary: 'The worker could not load or validate operational records. Review the database and rerun this request.' };
  }
  const saved = await unwrap(db.rpc('complete_agent_run', {
    run_id: run.id, lease: run.claim_token, ...result,
  }));
  if (!saved) console.warn(`Run ${run.id} expired before completion.`);
  else console.info(`Run ${run.id}: ${result.outcome} (${result.execution_mode ?? 'no agent output'}).`);
  return true;
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY, GEMINI_API_KEY, GEMINI_MODEL } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY?.startsWith('sb_secret_')) {
    throw new Error('Set SUPABASE_URL and the server-only SUPABASE_SECRET_KEY.');
  }
  const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(20000) }) },
  });
  const model = createModel({ apiKey: GEMINI_API_KEY?.trim(), model: GEMINI_MODEL?.trim() || undefined });
  const once = process.argv.includes('--once');
  let stopped = false;
  process.once('SIGINT', () => { stopped = true; });
  process.once('SIGTERM', () => { stopped = true; });
  console.info(`Response worker started in ${model ? 'Gemini with deterministic fallback' : 'deterministic fallback'} mode.`);
  while (!stopped) {
    try {
      const processed = await processNextRun(db, model);
      if (!processed && once) break;
      if (!processed) await sleep(2500);
    } catch {
      if (once) throw new Error('Could not read or write the orchestration queue.');
      console.error('Could not reach the orchestration queue. Retrying in 10 seconds.');
      await sleep(10000);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
