import type { ReactNode } from 'react';

export function DataTable<Row>({ label, rows, columns, rowKey }: {
  label: string;
  rows: readonly Row[];
  columns: { title: string; render: (row: Row) => ReactNode }[];
  rowKey: (row: Row) => string;
}) {
  if (!rows.length) return <p className="empty-state" role="status">No results match the current filters.</p>;

  return (
    <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead><tr>{columns.map(({ title }) => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={rowKey(row)}>{columns.map(({ title, render }) => <td key={title}>{render(row)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
