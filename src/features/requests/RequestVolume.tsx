import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Panel } from '../../components/Panel';
import { useDatabase } from '../../data/DatabaseProvider';

const requestVolume = [
  { day: 'Mon', count: 4 },
  { day: 'Tue', count: 7 },
  { day: 'Wed', count: 6 },
  { day: 'Thu', count: 9 },
  { day: 'Fri', count: 12 },
];
const submissionDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' });

export function RequestVolume() {
  const { snapshot } = useDatabase();
  const counts = new Map<string, number>();
  for (const request of snapshot?.relief_requests ?? []) {
    const day = submissionDate.format(new Date(request.created_at));
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const data = snapshot ? [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-7)
    .map(([day, count]) => ({ day: day.slice(5), count })) : requestVolume;
  return (
    <Panel title="Relief request volume" subtitle={snapshot ? 'Request counts by submission date (IST)' : 'Fictional weekday intake from the previous exercise week'} className="mt-5">
      {!data.length ? <p className="empty-state">No request history recorded.</p> :
      <div className="supply-chart" role="region" aria-label="Simulated weekday request volume">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 220 }}>
          <BarChart data={data} margin={{ left: -16, right: 4 }}>
            <CartesianGrid vertical={false} stroke="#e1e8f0" />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: '#52627a', fontSize: 12 }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#52627a', fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="count" name="Requests" fill="#345a9e" radius={[5, 5, 0, 0]} maxBarSize={46} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
        <ul className="sr-only">{data.map(({ day, count }) => <li key={day}>{day}: {count} requests</li>)}</ul>
      </div>}
    </Panel>
  );
}
