import { clean, isBlank, show, trim } from './clean';
import type { Cell, Change, Decisions, MergeResult, OutRow, Plan, Progress, ReviewRow, Table } from './types';

const TOTAL = /^(계|sum|.{0,15}(합계|총계|소계|총합|누계|요약|total))$/i;
const isTotal = (cells: Cell[]) =>
  cells.some((c) => typeof c === 'string' && c.length < 40 && TOTAL.test(c.replace(/\([^)]*\)|[\s:：]/g, '')));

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
  const sequence = plan.columns.filter((c) => c.sequence);
  let ready: { row: OutRow; identity: string; number: string; drop: boolean }[] = [];
  let done = 0;

  for (const t of tables) {
    const at = (c: Plan['columns'][number]) => c.sources.find((s) => s.table === t.id)?.col ?? -1;
    const cols = used.map(at), rest = unused.map(at), numbered = sequence.map(at);
    for (const r of t.rows) {
      const key = `${t.id}#${r.row}`;
      const origin = { table: t.id, file: t.file, sheet: t.sheet, row: r.row };
      const { drop = false, accept = [], edits = {} } = decisions[key] ?? {};
      const raw = cols.map((c) => (c < 0 ? null : r.cells[c]));
      const out: OutRow = { key, origin, cells: [], changed: [] };
      const problems: ReviewRow['problems'] = [];
      const log: Change[] = [];
      raw.forEach((before, i) => {
        const edited = i in edits;
        const res = clean(edited ? edits[i] : before, used[i].kind, used[i].dateOrder);
        const after = res.ok ? res.value : typeof before === 'string' ? trim(before) : before;
        if (!res.ok) problems.push({ col: i, reason: res.reason });
        out.cells.push(after);
        if (show(before) !== show(after)) {
          out.changed.push(i);
          log.push({ origin, column: used[i].name, before, after, rule: edited ? '직접 고침' : (res.ok && res.rule) || '앞뒤 공백' });
        }
      });
      changes.set(key, log);
      const text = (c: number) => (c < 0 ? '' : trim(show(r.cells[c])));
      if (!drop && !accept.includes('total') && isTotal(r.cells)) review.push({ ...out, type: 'total', problems: [{ col: -1, reason: '합계 줄로 보임' }] });
      else if (!drop && !accept.includes('value') && problems.length) review.push({ ...out, type: 'value', problems });
      else ready.push({ row: out, drop, identity: JSON.stringify([out.cells.map(show), rest.map(text)]), number: numbered.map(text).join() });
      if (++done % 2000 === 0) onProgress('값 정리', done, inputRows);
    }
  }
  onProgress('값 정리', inputRows, inputRows);

  const first = new Map<string, typeof ready>();
  const duplicates: MergeResult['duplicates'] = [];
  ready = ready.filter((x) => {
    const seen = first.get(x.identity) ?? [];
    first.set(x.identity, [...seen, x]);
    if (x.drop) { dropped.push(x.row); return false; }
    const same = seen.find((y) =>
      // 한 파일 안에서 줄 번호가 다르면 서로 다른 행이다
      (y.row.origin.table !== x.row.origin.table || y.number === x.number) &&
      // 사람이 하나를 빼고 다른 하나를 넣기로 했으면 그대로 따른다
      !(y.drop && decisions[x.row.key]?.accept));
    if (!same) return true;
    first.set(x.identity, seen);
    duplicates.push({ row: x.row, sameAs: same.row.origin });
    return false;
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
      // 한 행이라도 새로 끼면 묶음 전체를 다시 보여 준다
      if (g.length < 2 || g.every((r) => decisions[r.key]?.accept?.includes('conflict'))) continue;
      const differ = used.map((_, i) => i).filter((i) => new Set(g.map((r) => show(r.cells[i]))).size > 1);
      for (const r of g) {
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
