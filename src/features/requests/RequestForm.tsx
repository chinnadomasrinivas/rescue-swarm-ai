import { CheckCircle2, Send } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { requestKinds } from '../scenario';
import { useZones } from '../../data/useScenario';
import type { Priority } from '../scenario';
import { useRequests } from './RequestsContext';

export function RequestForm() {
  const { createRequest } = useRequests();
  const zones = useZones();
  const [created, setCreated] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const kind = requestKinds.find((option) => option === data.get('kind'));
    const area = zones.find((zone) => zone.name === data.get('area'));
    const priority = String(data.get('priority')) as Priority;
    const people = Number(data.get('people'));
    if (!kind || !area || !Number.isSafeInteger(people) || people < 1) return;
    setCreated('');
    setError('');
    setBusy(true);
    try {
      setCreated(await createRequest({ kind, area: area.name, priority, people, notes: String(data.get('notes')).trim() }));
      form.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the request.');
    } finally {
      setBusy(false);
    }
  }

  if (!zones.length) return <p className="empty-state">An active disaster zone is required to submit a request.</p>;
  return (
    <form onSubmit={submit} className="form-grid">
      <label>Area<select name="area" defaultValue="" required><option value="" disabled>Select an area</option>{zones.map(({ name }) => <option key={name}>{name}</option>)}</select></label>
      <label>Request type<select name="kind" defaultValue="" required><option value="" disabled>Select a type</option>{requestKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
      <label>Priority<select name="priority" defaultValue="Standard"><option>Standard</option><option>High</option><option>Critical</option></select></label>
      <label>People affected<input name="people" type="number" min="1" max="1000000" step="1" placeholder="e.g. 25" required /></label>
      <label className="form-wide">Response notes <span className="muted">(optional)</span><textarea name="notes" rows={3} maxLength={500} placeholder="Describe what is needed and any access constraints" /></label>
      <div className="form-wide flex flex-wrap items-center gap-3">
        <button type="submit" className="primary-button" disabled={busy}><Send size={15} aria-hidden="true" /> {busy ? 'Creating request…' : 'Create simulated request'}</button>
        {created && <p className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800" role="status"><CheckCircle2 size={16} aria-hidden="true" /> {created} added to Relief Requests.</p>}
        {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
      </div>
    </form>
  );
}
