import type { ReactNode } from 'react';

export type Tone = 'critical' | 'warning' | 'success' | 'neutral';

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  return <span className={`badge badge-${tone}`}><span aria-hidden="true" />{children}</span>;
}

export function statusTone(status: string): Tone {
  if (['Critical', 'Low stock'].includes(status)) return 'critical';
  if (['Warning', 'High', 'Pending', 'Review', 'Maintenance', 'Watch'].includes(status)) return 'warning';
  if (['Stable', 'Completed', 'Delivered', 'Available', 'Ready'].includes(status)) return 'success';
  return 'neutral';
}
