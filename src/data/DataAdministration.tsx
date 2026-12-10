import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { DataTable } from '../components/DataTable';
import { PageHeading } from '../components/PageHeading';
import { Panel } from '../components/Panel';
import { adminFields } from './adminFields';
import { tables, writeRecord } from './database';
import type { Fields, Rows, Snapshot, TableName } from './database';
import { useDatabase } from './DatabaseProvider';

type Row = Rows[TableName];
const friendly = (value: string) => value.replaceAll('_', ' ');
const label = (row: Row) => 'title' in row ? row.title : 'name' in row ? row.name : 'code' in row ? row.code : `${row.kind} · ${row.id.slice(-8)}`;

export default function DataAdministration() {
  const { role, snapshot, simulationId, selectSimulation } = useDatabase();
  const [table, setTable] = useState<TableName>('disasters');
  if (role !== 'admin' || !snapshot) return <>
    <PageHeading title="Data administration" description="This workspace requires an administrator role." />
    <Link className="text-link" to="/">Return to Command Center</Link>
  </>;
  if (simulationId) return <>
    <PageHeading title="Data administration" description="Exercise changes are managed through the simulator and Agent Control Center." />
    <button className="primary-button" type="button" onClick={() => selectSimulation(null)}>Switch to operational administration</button>
  </>;

  return (
    <>
      <PageHeading title="Data administration" description="Manage the shared records for the Hyderabad flood exercise." />
      <Panel title="Database records" action={<label className="select-filter"><span className="sr-only">Database table</span>
        <select value={table} onChange={(event) => setTable(event.target.value as TableName)}>{tables.map((name) => <option key={name} value={name}>{friendly(name)}</option>)}</select>
      </label>}>
        <TableEditor key={table} table={table} snapshot={snapshot} />
      </Panel>
    </>
  );
}

function TableEditor({ table, snapshot }: { table: TableName; snapshot: Snapshot }) {
  const { refresh } = useDatabase();
  const [editor, setEditor] = useState<Row | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const existing = editor && editor !== 'new' ? editor : null;
  const fields = adminFields[table];

  function open(next: Row | 'new' | null) {
    setEditor(next);
    setConfirmDelete(false);
    setError('');
    setFeedback('');
  }

  async function save(operation: 'create' | 'update' | 'delete', values: Fields) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await writeRecord(table, operation, values, existing?.id);
      open(null);
      setFeedback(operation === 'delete' ? 'Record deleted.' : 'Record saved.');
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save the record.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields.map((field) => {
      const raw = String(form.get(field.name) ?? '').trim();
      if (field.type === 'segments') return [field.name, raw.split(',').map((segment) => segment.trim().toLowerCase()).filter(Boolean)];
      if (field.type === 'number') return [field.name, field.optional && !raw ? null : Number(raw)];
      return [field.name, field.type === 'boolean' ? raw === 'true' : raw];
    }));
    void save(existing ? 'update' : 'create', values);
  }

  return (
    <>
      <div className="mb-3"><button type="button" className="primary-button" disabled={busy} onClick={() => open('new')}>Add record</button></div>
      <DataTable<Row> label={friendly(table)} rows={snapshot[table]} rowKey={(row) => row.id} columns={[
        { title: 'Record', render: (row) => <><strong>{label(row)}</strong><small>{row.id}</small></> },
        { title: 'Details', render: (row) => fields.filter((field) => field.reference || field.name === 'status' || field.name === 'available')
          .map((field) => {
            const value = row[field.name as keyof typeof row];
            const related = field.reference && snapshot[field.reference].find(({ id }) => id === value);
            return `${field.label}: ${related ? label(related) : String(value)}`;
          }).join(' · ') || '—' },
        { title: 'Action', render: (row) => <button type="button" className="text-link" disabled={busy} onClick={() => open(row)} aria-label={`Edit ${label(row)}`}>Edit</button> },
      ]} />
      {editor && <form key={existing?.id ?? 'new'} className="form-grid mt-5" onSubmit={submit}>
        <h3 className="form-wide font-semibold">{existing ? `Edit ${label(existing)}` : 'Add record'}</h3>
        {fields.map((field) => {
          const value = existing?.[field.name as keyof Row];
          const options = field.reference
            ? snapshot[field.reference].map((row) => ({ value: row.id, label: label(row) }))
            : field.values?.map((option) => ({ value: option, label: option }));
          return <label key={field.name}>{field.label}{
            options ? <select name={field.name} defaultValue={value === undefined ? '' : String(value)} required>
              <option value="" disabled>Select {field.label.toLowerCase()}</option>
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select> : field.type === 'boolean' ? <select name={field.name} defaultValue={String(value ?? true)}><option value="true">Yes</option><option value="false">No</option></select>
              : field.type === 'textarea' ? <textarea name={field.name} defaultValue={String(value ?? '')} required={!field.optional} rows={3} />
                : <input name={field.name} type={field.type === 'segments' ? 'text' : field.type ?? 'text'} step={field.step} min={field.min}
                  defaultValue={String(value ?? field.defaultValue ?? '')} required={!field.optional} />
          }</label>;
        })}
        <div className="form-wide flex flex-wrap gap-4">
          <button className="primary-button" disabled={busy}>{busy ? 'Working…' : 'Save record'}</button>
          <button type="button" className="text-link" disabled={busy} onClick={() => open(null)}>Cancel</button>
          {existing && !confirmDelete && <button type="button" className="text-link text-red-800" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete record</button>}
          {existing && confirmDelete && <button type="button" className="text-link text-red-800" disabled={busy} onClick={() => void save('delete', {})}>Confirm deletion</button>}
        </div>
      </form>}
      {error && <p className="mt-3 text-sm text-red-800" role="alert">{error}</p>}
      {feedback && <p className="mt-3 text-sm text-emerald-800" role="status">{feedback}</p>}
    </>
  );
}
