import type { Plan } from '../core';

/**
 * 최종 열의 짝을 바꾼다. 짝을 잃은 원본 열은 따로 떼어 새 열로 남긴다.
 * 그래서 실수로 데이터가 사라지지 않고, 버리려면 직접 체크를 꺼야 한다.
 */
export function assign(plan: Plan, columnId: string, table: string, col: number | null, headerOf: (col: number) => string): Plan {
  const target = plan.columns.find((c) => c.id === columnId)!;
  const old = target.sources.find((s) => s.table === table);
  if ((old?.col ?? null) === col) return plan;
  let columns = plan.columns.map((c) => ({
    ...c,
    sources: c.id === columnId
      ? [...c.sources.filter((s) => s.table !== table), ...(col === null ? [] : [{ table, col, match: 'manual' as const }])]
      : c.sources.filter((s) => !(s.table === table && s.col === col)),
  }));
  if (old) {
    const names = new Set(columns.map((c) => c.name));
    const base = headerOf(old.col);
    let name = base;
    for (let i = 2; names.has(name); i++) name = `${base} (${i})`;
    const id = `c${Math.max(...columns.map((c) => +c.id.slice(1))) + 1}`;
    columns.push({ id, name, kind: target.kind, use: true, sources: [{ table, col: old.col, match: 'manual' }] });
  }
  columns = columns.filter((c) => c.sources.length > 0);
  return { columns, keyColumn: columns.some((c) => c.id === plan.keyColumn) ? plan.keyColumn : null };
}
