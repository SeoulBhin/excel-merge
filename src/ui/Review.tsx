import { useMemo, useState } from 'react';
import { show, type DateOrder, type Decision, type Decisions, type MergeResult, type Plan, type ReviewRow } from '../core';

import { ORDERS } from './Columns';
import { pretty } from './Result';

const SHOW = 20;
interface Props { result: MergeResult; plan: Plan; decisions: Decisions; onDecide(d: Decisions): void; onDateOrder(column: string, o?: DateOrder): void; onNext(): void }

export function Review({ result: r, plan, decisions, onDecide, onDateOrder, onNext }: Props) {
  const [past, setPast] = useState<({ decisions: Decisions } | { column: string; order?: DateOrder })[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Record<number, string>>>({});
  const [open, setOpen] = useState<Record<string, number>>({});
  const decide = (next: Decisions) => { setPast((p) => [...p, { decisions }]); onDecide(next); };
  /** 새 결정을 얹되, 이미 고친 값과 지금 입력해 둔 값은 잃지 않는다 */
  const plus = (x: ReviewRow, to: 'accept' | 'drop' | 'edit'): [string, Decision] => {
    const old = decisions[x.key] ?? {};
    return [x.key, {
      ...old,
      edits: { ...old.edits, ...drafts[x.key] },
      ...(to === 'accept' && { accept: [...(old.accept ?? []), x.type] }),
      ...(to === 'drop' && { drop: true }),
    }];
  };
  const all = (rows: ReviewRow[], to: 'accept' | 'drop' | 'edit') => decide({ ...decisions, ...Object.fromEntries(rows.map((x) => plus(x, to))) });
  function setOrder(column: string, part: DateOrder) {
    const order = plan.columns.find((c) => c.name === column)?.dateOrder;
    setPast((p) => [...p, { column, order }]);
    onDateOrder(column, { ...order, ...part });
  }
  function undo() {
    const last = past.at(-1)!;
    setPast(past.slice(0, -1));
    if ('decisions' in last) onDecide(last.decisions); else onDateOrder(last.column, last.order);
  }

  const groups = useMemo(() => {
    const m = new Map<string, { title: string; rows: ReviewRow[]; order?: { column: string; of: keyof DateOrder } }>();
    for (const x of r.review) {
      const p = x.problems[0];
      const title = x.type === 'conflict' ? `${plan.columns.find((c) => c.id === plan.keyColumn)?.name}가 같은데 내용이 달라요`
        : x.type === 'total' ? '합계 줄로 보여요. 넣으면 합계가 두 번 더해져요' : `${r.columns[p.col].name}: ${p.reason}`;
      const g = m.get(title) ?? { title, rows: [], order: x.type === 'value' && /순서/.test(p.reason) ? { column: r.columns[p.col].name, of: /두 자리/.test(p.reason) ? 'short' : 'long' } : undefined };
      g.rows.push(x);
      m.set(title, g);
    }
    return [...m.values()];
  }, [r, plan]);

  const pick = (x: ReviewRow) => decide({
    ...decisions,
    ...Object.fromEntries(r.review.filter((y) => y.type === 'conflict' && y.group === x.group).map((y) => plus(y, y.key === x.key ? 'accept' : 'drop'))),
  });

  return (
    <>
      <header>
        <h2>{r.review.length ? `규칙만으로 정할 수 없는 행이 ${r.review.length.toLocaleString()}개 있어요` : '확인할 행을 모두 정리했어요'}</h2>
        {!!r.review.length && <p>칠한 칸을 고쳐 넣거나, 그대로 넣거나, 빼 주세요. 남겨 두면 결과 파일의 '확인할 목록' 시트에 들어갑니다.</p>}
      </header>
      {groups.map((g) => {
        const limit = open[g.title] ?? SHOW;
        const conflict = g.rows[0].type === 'conflict', total = g.rows[0].type === 'total';
        return (
          <section key={g.title} className="group">
            <div className="row between">
              <h3>{g.title} <span className="count">{g.rows.length}</span></h3>
              <div className="row">
                {g.order && (
                  <select value="" aria-label={`${g.title} 읽는 순서`} onChange={(e) => setOrder(g.order!.column, { [g.order!.of]: e.target.value })}>
                    <option value="" disabled>모든 파일에서 이렇게 읽기</option>
                    {(['ymd', 'mdy', 'dmy'] as const).filter((o) => g.order!.of === 'short' || o !== 'ymd').map((o) => <option key={o} value={o}>{ORDERS[o]}</option>)}
                  </select>
                )}
                {!total && <button onClick={() => all(g.rows, 'accept')}>모두 그대로 넣기</button>}
                {!conflict && <button onClick={() => all(g.rows, 'drop')}>모두 빼기</button>}
              </div>
            </div>
            <div className="scroll">
              <table className="data">
                <thead><tr><th>처리</th><th>원본</th>{r.columns.map((c) => <th key={c.name}>{c.name}</th>)}</tr></thead>
                <tbody>
                  {g.rows.slice(0, limit).map((x, n) => (
                    <tr key={x.key} className={conflict && n && g.rows[n - 1].group !== x.group ? 'split' : ''}>
                      <td className="acts">
                        {!total && <button disabled={!drafts[x.key]} onClick={() => all([x], 'edit')}>고쳐 넣기</button>}
                        {conflict ? <button onClick={() => pick(x)}>이 행만 남기기</button> : <button onClick={() => all([x], 'accept')}>그대로 넣기</button>}
                        <button onClick={() => all([x], 'drop')}>빼기</button>
                      </td>
                      <td className="from">{x.origin.file} {x.origin.row}줄</td>
                      {x.cells.map((v, i) => {
                        const p = x.problems.find((y) => y.col === i);
                        return (
                          <td key={i} className={p ? 'ask' : ''}>
                            {p ? (
                              <input value={drafts[x.key]?.[i] ?? decisions[x.key]?.edits?.[i] ?? show(v)} title={p.reason} aria-label={`${x.origin.file} ${x.origin.row}줄 ${r.columns[i].name}`}
                                onChange={(e) => setDrafts((d) => ({ ...d, [x.key]: { ...d[x.key], [i]: e.target.value } }))}
                                onKeyDown={(e) => { if (e.key === 'Enter' && drafts[x.key]) all([x], 'edit'); }} />
                            ) : pretty(v, r.columns[i].kind)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {g.rows.length > limit && <button className="plain" onClick={() => setOpen({ ...open, [g.title]: limit + 100 })}>{(g.rows.length - limit).toLocaleString()}개 더 보기</button>}
          </section>
        );
      })}
      <footer>
        <button disabled={!past.length} onClick={undo}>방금 한 일 되돌리기</button>
        <button className="main" onClick={onNext}>받기</button>
      </footer>
    </>
  );
}
