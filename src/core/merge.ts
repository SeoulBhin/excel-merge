import { clean, isBlank, show, trim } from './clean';
import type { Cell, Change, Decisions, MergeResult, OutRow, Plan, Progress, ReviewRow, Table } from './types';

const TOTAL = /^(합계|총계|소계|총합|총합계|누계|계|total|subtotal|sum|grandtotal)[:：]?$/i;
const isTotal = (cells: Cell[]) => cells.some((c) => typeof c === 'string' && TOTAL.test(c.replace(/\s/g, '')));

/**
 * 표들을 계획대로 합치고 정리한다.
 * 모든 입력 행은 결과·중복·확인·뺀 행 중 정확히 한 곳에 들어간다. 아니면 예외를 던진다.
 */
export function merge(tables: Table[], plan: Plan, decisions: Decisions = {}, onProgress: Progress = () => {}): MergeResult {
  const used = plan.columns.filter((c) => c.use);
  const unused = plan.columns.filter((c) => !c.use && !c.sequence);
  const inputRows = tables.reduce((n, t) => n + t.rows.length, 0);
  const review: ReviewRow[] = [], dropped: OutRow[] = [];
  const changes = new Map<string, Change[]>();
  let ready: { row: OutRow; identity: string }[] = [];
  let done = 0;

  for (const t of tables) {
    const at = (c: Plan['columns'][number]) => c.sources.find((s) => s.table === t.id)?.col ?? -1;
    const cols = used.map(at), rest = unused.map(at);
    for (const r of t.rows) {
      const key = `${t.id}#${r.row}`;
      const origin = { table: t.id, file: t.file, sheet: t.sheet, row: r.row };
      const decision = decisions[key];
      const raw = cols.map((c) => (c < 0 ? null : r.cells[c]));
      const out: OutRow = { key, origin, cells: [], changed: [] };
      const problems: ReviewRow['problems'] = [];
      const log: Change[] = [];
      raw.forEach((before, i) => {
        const edited = decision?.action === 'edit' && decision.edits && i in decision.edits;
        const res = clean(edited ? decision!.edits![i] : before, used[i].kind, used[i].dateOrder);
        const after = res.ok ? res.value : typeof before === 'string' ? trim(before) : before;
        if (!res.ok) problems.push({ col: i, reason: res.reason });
        out.cells.push(after);
        if (show(before) !== show(after)) {
          out.changed.push(i);
          log.push({ origin, column: used[i].name, before, after, rule: edited ? '직접 고침' : (res.ok && res.rule) || '앞뒤 공백' });
        }
      });
      changes.set(key, log);
      if (decision?.action === 'drop') dropped.push(out);
      else if (!decision && isTotal(r.cells)) review.push({ ...out, type: 'total', problems: [{ col: -1, reason: '합계 줄로 보임' }] });
      else if (problems.length && decision?.action !== 'keep') review.push({ ...out, type: 'value', problems });
      else ready.push({ row: out, identity: JSON.stringify([out.cells.map(show), rest.map((c) => (c < 0 ? '' : trim(show(r.cells[c]))))]) });
      if (++done % 2000 === 0) onProgress('값 정리', done, inputRows);
    }
  }
  onProgress('값 정리', inputRows, inputRows);

  const first = new Map<string, OutRow>();
  const duplicates: MergeResult['duplicates'] = [];
  ready = ready.filter(({ row, identity }) => {
    const seen = first.get(identity);
    if (seen) { duplicates.push({ row, sameAs: seen.origin }); return false; }
    first.set(identity, row);
    return true;
  });
  onProgress('중복 찾기', 1, 1);

  let rows = ready.map((r) => r.row);
  const k = used.findIndex((c) => c.id === plan.keyColumn);
  if (k >= 0) {
    const groups = new Map<string, OutRow[]>();
    for (const r of rows) {
      if (isBlank(r.cells[k])) continue;
      const v = show(r.cells[k]);
      const g = groups.get(v);
      if (g) g.push(r); else groups.set(v, [r]);
    }
    const held = new Set<string>();
    for (const [value, g] of groups) {
      if (g.length < 2) continue;
      const differ = used.map((_, i) => i).filter((i) => new Set(g.map((r) => show(r.cells[i]))).size > 1);
      for (const r of g) {
        if (decisions[r.key]?.action === 'keep') continue;
        held.add(r.key);
        const reason = `${used[k].name}가 같은데 이 칸이 다름`;
        review.push({
          ...r, type: 'conflict', group: value,
          problems: differ.length ? differ.map((col) => ({ col, reason })) : [{ col: k, reason: `${used[k].name}가 같고 뺀 열만 다름` }],
        });
      }
    }
    rows = rows.filter((r) => !held.has(r.key));
  }
  onProgress('확인할 행 모으기', 1, 1);

  const placed = [...rows, ...duplicates.map((d) => d.row), ...review, ...dropped];
  if (placed.length !== inputRows || new Set(placed.map((r) => r.key)).size !== inputRows)
    throw new Error(`행 수가 맞지 않아 멈췄어요. 입력 ${inputRows}행, 처리 ${placed.length}행`);

  return {
    columns: used.map((c) => ({ name: c.name, kind: c.kind })),
    rows, duplicates, review, dropped, inputRows,
    changes: rows.flatMap((r) => changes.get(r.key)!),
  };
}
