import { useMemo, useState } from 'react';
import { show, type Cell, type Change, type Kind, type MergeResult, type Table } from '../core';

const PAGE = 100;
export const pretty = (v: Cell, kind: Kind) => (kind === 'number' && typeof v === 'number' ? v.toLocaleString('ko-KR', { maximumFractionDigits: 12 }) : show(v));

export function Balance({ r }: { r: MergeResult }) {
  const parts: [string, number, string][] = [['결과', r.rows.length, 'ok'], ['중복 제거', r.duplicates.length, ''], ['확인할 행', r.review.length, 'look'], ['직접 뺀 행', r.dropped.length, '']];
  return (
    <div className="balance" aria-label="행 수 맞춤">
      <div><p><b>{r.inputRows.toLocaleString()}</b><span>넣은 행</span></p></div>
      {parts.map(([label, n, cls], i) => (
        <div key={label} className={cls}><i>{i ? '+' : '='}</i><p><b>{n.toLocaleString()}</b><span>{label}</span></p></div>
      ))}
    </div>
  );
}

export function Result({ result: r, tables, onNext }: { result: MergeResult; tables: Table[]; onNext(): void }) {
  const [only, setOnly] = useState(true);
  const [page, setPage] = useState(0);
  const before = useMemo(() => {
    const m = new Map<string, Change>();
    for (const c of r.changes) m.set(`${c.origin.table}#${c.origin.row}|${c.column}`, c);
    return m;
  }, [r]);
  const rows = useMemo(() => (only ? r.rows.filter((x) => x.changed.length) : r.rows), [r, only]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);

  return (
    <>
      <header>
        <h2>{tables.length}개 표를 하나로 합쳤어요</h2>
        <Balance r={r} />
      </header>
      <div className="row between">
        <label><input type="checkbox" checked={only} onChange={(e) => { setOnly(e.target.checked); setPage(0); }} /> 고친 행만 보기 ({r.rows.filter((x) => x.changed.length).length.toLocaleString()}행)</label>
        <div className="row pager">
          <button disabled={!at} onClick={() => setPage(at - 1)}>이전</button>
          <span>{at + 1} / {pages}</span>
          <button disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>다음</button>
        </div>
      </div>
      <div className="scroll tall">
        <table className="data">
          <thead><tr>{r.columns.map((c) => <th key={c.name} className={c.kind === 'number' ? 'num' : ''}>{c.name}</th>)}<th>원본</th></tr></thead>
          <tbody>
            {rows.slice(at * PAGE, (at + 1) * PAGE).map((x) => (
              <tr key={x.key}>
                {x.cells.map((v, i) => {
                  const c = x.changed.includes(i) ? before.get(`${x.key}|${r.columns[i].name}`) : undefined;
                  return (
                    <td key={i} className={`${r.columns[i].kind === 'number' ? 'num' : ''}${c ? ' fixed' : ''}`}>
                      {c && <del>{show(c.before)}</del>}{pretty(v, r.columns[i].kind)}
                    </td>
                  );
                })}
                <td className="from">{x.origin.file} {x.origin.row}줄</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="empty">{only ? '고친 행이 없어요.' : '결과에 들어간 행이 없어요.'}</p>}
      </div>
      <footer><span /><button className="main" onClick={onNext}>{r.review.length ? `확인할 행 ${r.review.length.toLocaleString()}개 보기` : '받기'}</button></footer>
    </>
  );
}
