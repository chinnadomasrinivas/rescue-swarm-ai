import { useState } from 'react';
import { Bot } from 'lucide-react';
import { Badge } from '../../components/Badge';
import { Panel } from '../../components/Panel';
import { supabase } from '../../data/database';
import type { Rows } from '../../data/database';

const stages = [
  { title: 'Parallel assessment', agents: ['Weather Agent', 'Inventory Agent', 'Fleet Agent', 'Priority Agent'] },
  { title: 'After Weather Agent', agents: ['Route Agent'] },
  { title: 'After inventory, fleet, priority and route assessment', agents: ['Relief Coordination Agent'] },
];
const clock = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Kolkata' });

export function AgentNetwork({ logs = [] }: { logs?: Rows['agent_logs'][] }) {
  const [selected, setSelected] = useState('Weather Agent');
  const execution = logs.find(({ name }) => name === selected);
  return <Panel title="Agent network" subtitle="Select an agent to inspect its recorded execution." className="mb-4">
    <div className="agent-network">
      {stages.map(({ title, agents }) => <section className="agent-stage" key={title}>
        <h3>{title}</h3>
        {agents.map((name) => {
          const log = logs.find((row) => row.name === name);
          return <button type="button" key={name} aria-pressed={name === selected} onClick={() => setSelected(name)}>
            <Bot size={17} aria-hidden="true" /><span>{name}</span>
            <small>{log?.status ?? 'No execution'}</small>
          </button>;
        })}
      </section>)}
    </div>
    <div className="record-details">
      <h3>{selected}</h3>
      {execution ? <ExecutionDetails key={execution.id} log={execution} /> : <p>No execution recorded for this agent in the selected run.</p>}
    </div>
    {logs.length > 0 && <details className="mt-3 text-sm"><summary>Execution timeline</summary>
      <ol className="stack-list">{[...logs].sort((a, b) => (a.started_at ?? a.occurred_at).localeCompare(b.started_at ?? b.occurred_at)).map((log) =>
        <li key={log.id}><div><strong>{log.name}</strong><p>{clock.format(new Date(log.started_at ?? log.occurred_at))} IST · {log.detail}</p></div></li>)}</ol>
    </details>}
  </Panel>;
}

function ExecutionDetails({ log }: { log: Rows['agent_logs'] }) {
  const [result, setResult] = useState({ state: 'idle', text: '' });
  const duration = log.started_at ? Math.max(0, Date.parse(log.occurred_at) - Date.parse(log.started_at)) : null;
  async function showOutput() {
    if (!supabase) return;
    setResult({ state: 'loading', text: '' });
    try {
      const { data, error } = await supabase.from('agent_logs').select('output').eq('id', log.id).maybeSingle();
      if (error) throw error;
      setResult({ state: 'complete', text: data?.output == null ? 'No structured output recorded.' : JSON.stringify(data.output, null, 2) });
    } catch {
      setResult({ state: 'error', text: 'Could not load the recorded output. Try again.' });
    }
  }
  return <>
    <div className="flex flex-wrap items-center gap-2">
      {log.mode && <Badge tone={log.mode === 'gemini' ? 'success' : 'warning'}>{log.mode === 'gemini' ? 'Gemini' : 'Deterministic fallback'}</Badge>}
      <span className="text-xs">{clock.format(new Date(log.occurred_at))} IST{duration !== null ? ` · ${duration} ms` : ''}</span>
    </div>
    <p>{log.detail}</p>
    {result.state !== 'complete' && <button type="button" className="text-link" onClick={() => void showOutput()} disabled={result.state === 'loading'}>
      {result.state === 'loading' ? 'Loading output…' : 'Load recorded output'}
    </button>}
    {result.state === 'error' && <p role="alert">{result.text}</p>}
    {result.state === 'complete' && <pre tabIndex={0} aria-label="Recorded agent output">{result.text}</pre>}
  </>;
}
