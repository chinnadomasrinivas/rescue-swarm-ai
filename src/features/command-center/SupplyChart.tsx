import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useScenario } from '../../data/useScenario';

export default function SupplyChart() {
  const { supplies } = useScenario();
  const grouped = new Map<string, { name: string; available: number; target: number }>();
  for (const item of supplies) {
    const key = item.name + ' (' + item.unit + ')';
    const previous = grouped.get(key);
    grouped.set(key, { name: item.name, available: item.available + (previous?.available ?? 0), target: item.target + (previous?.target ?? 0) });
  }
  const coverageData = Array.from(grouped, ([key, row]) => ({ key, name: row.name, coverage: Math.round(row.available / row.target * 100) }));
  if (!coverageData.length) return <p className="empty-state">No inventory recorded.</p>;
  return (
    <div className="supply-chart" role="region" aria-label="Stock as a percentage of target">
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 220 }}>
        <BarChart data={coverageData} layout="vertical" margin={{ left: 0, right: 10, top: 4 }}>
          <XAxis type="number" domain={[0, (maximum: number) => Math.max(100, maximum)]} tickFormatter={(value) => `${value}%`} tick={{ fill: '#52627a', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={93} tick={{ fill: '#34445e', fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip formatter={(value) => [`${value}%`, 'Of target']} />
          <Bar dataKey="coverage" barSize={12} background={{ fill: '#eef2f7', radius: 6 }} radius={6} isAnimationActive={false}>
            {coverageData.map(({ key, coverage }) => <Cell key={key} fill={coverage < 40 ? '#dc3649' : coverage < 70 ? '#d97706' : '#13835f'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <ul className="sr-only">{coverageData.map(({ key, name, coverage }) => <li key={key}>{name}: {coverage}% of target</li>)}</ul>
    </div>
  );
}
