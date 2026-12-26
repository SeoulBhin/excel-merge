import { show, type Kind, type Match, type Plan, type PlanColumn, type Table } from '../core';
import { assign } from './plan-edit';

export const KINDS: Record<Kind, string> = { text: '글자', number: '숫자', date: '날짜', phone: '전화번호' };
export const ORDERS = { ymd: '연/월/일', mdy: '월/일/연', dmy: '일/월/연' };
const WHY: Partial<Record<Match, string>> = { synonym: '뜻이 같은 이름', similar: '비슷한 이름', shape: '값 모양이 같음' };

interface Props {
  tables: Table[]; plan: Plan; busy: boolean; recipes: string[]; recipe: string;
  onRecipe(name: string): void; onChange(plan: Plan): void; onRun(): void;
}

export function Columns({ tables, plan, busy, recipes, recipe, onRecipe, onChange, onRun }: Props) {
  const patch = (id: string, p: Partial<PlanColumn>) => onChange({ ...plan, columns: plan.columns.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const used = plan.columns.filter((c) => c.use);
  const names = used.map((c) => c.name.trim());
  const problem = !used.length ? '결과에 넣을 열을 하나 이상 고르세요.' : names.some((n) => !n) ? '이름이 빈 열이 있어요.' : new Set(names).size < names.length ? '이름이 같은 열이 있어요.' : '';

  return (
    <>
      <header>
        <h2>열을 이렇게 짝지었어요</h2>
        <p>한 줄이 결과의 열 하나입니다. <mark>칠한 칸</mark>은 추정한 짝이니 한 번 봐 주세요.</p>
      </header>
      {recipes.length > 0 && (
        <label className="field">저장한 레시피
          <select value={recipe} onChange={(e) => onRecipe(e.target.value)}>
            <option value="">쓰지 않음</option>
            {recipes.map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
      )}
      <div className="scroll">
        <table className="match">
          <thead>
            <tr><th>넣기</th><th className="stick">결과 열</th><th>종류</th>{tables.map((t) => <th key={t.id}>{t.file}{t.sheet && <small>{t.sheet}</small>}</th>)}</tr>
          </thead>
          <tbody>
            {plan.columns.map((c) => (
              <tr key={c.id} className={c.use ? '' : 'off'}>
                <td><input type="checkbox" checked={c.use} aria-label={`${c.name} 결과에 넣기`} onChange={(e) => patch(c.id, { use: e.target.checked })} /></td>
                <td className="stick"><input value={c.name} aria-label="결과 열 이름" onChange={(e) => patch(c.id, { name: e.target.value })} />{c.sequence && <small>파일마다 매긴 줄 번호로 보여요</small>}</td>
                <td>
                  <select value={c.kind} aria-label={`${c.name} 종류`} onChange={(e) => patch(c.id, { kind: e.target.value as Kind })}>
                    {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  {c.kind === 'date' && c.dateOrder && (
                    <small>
                      {c.dateOrder.short && <>26.12.01은 {ORDERS[c.dateOrder.short]}로<br /></>}
                      {c.dateOrder.long && <>3/4/2026은 {ORDERS[c.dateOrder.long]}로<br /></>}
                      읽어요 <button className="plain" onClick={() => patch(c.id, { dateOrder: undefined })}>해제</button>
                    </small>
                  )}
                </td>
                {tables.map((t) => {
                  const s = c.sources.find((x) => x.table === t.id);
                  const why = s && WHY[s.match];
                  const sample = s && t.rows.find((r) => show(r.cells[s.col]).trim())?.cells[s.col];
                  return (
                    <td key={t.id} className={why ? 'guess' : s ? '' : 'none'}>
                      <select value={s?.col ?? ''} aria-label={`${c.name}에 넣을 ${t.file} 열`}
                        onChange={(e) => onChange(assign(plan, c.id, t.id, e.target.value === '' ? null : +e.target.value, (i) => t.headers[i]))}>
                        <option value="">없음</option>
                        {t.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                      </select>
                      <small>{sample !== undefined ? show(sample) : ''}{why && <em>{why}</em>}</small>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="field">같으면 중복을 의심할 열
        <select value={plan.keyColumn ?? ''} onChange={(e) => onChange({ ...plan, keyColumn: e.target.value || null })}>
          <option value="">보지 않음</option>
          {used.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <small>이 열은 같은데 다른 칸이 다르면 지우지 않고 확인할 행으로 모아요.</small>
      </label>
      <footer>
        <span className="warn">{problem}</span>
        <button className="main" disabled={busy || !!problem} onClick={onRun}>합치고 정리하기</button>
      </footer>
    </>
  );
}
