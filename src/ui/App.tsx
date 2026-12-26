import { useEffect, useRef, useState } from 'react';
import { parseRecipe, propose, toRecipe, toTable, type Decisions, type MergeResult, type Plan, type Recipe, type Sheet, type Table } from '../core';
import { ask } from './engine';
import { Columns } from './Columns';
import { Files } from './Files';
import { Result } from './Result';
import { Review } from './Review';
import { Save } from './Save';

export interface Source { sheet: Sheet; table: Table; use: boolean }
const STEPS = ['파일 넣기', '열 맞추기', '합치고 정리', '확인할 행', '받기'] as const;
const DEMO = ['01_강남.xlsx', '02_부산.xlsx', '03_대구.csv', '07_울산.xlsx'];
const STORE = 'excel-merge/recipes';

function loadRecipes(): Record<string, Recipe> {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, parseRecipe(JSON.stringify(v))]));
  } catch { return {}; }
}

export function App() {
  const [step, setStep] = useState(0);
  const [sources, setSources] = useState<Source[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [recipes, setRecipes] = useState(loadRecipes);
  const [recipeName, setRecipeName] = useState('');
  const [decisions, setDecisions] = useState<Decisions>({});
  const [result, setResult] = useState<MergeResult | null>(null);
  const [log, setLog] = useState<{ text: string; bad?: boolean }[]>([]);
  const [progress, setProgress] = useState<{ label: string; ratio: number } | null>(null);
  const run = useRef(0);
  const held = useRef<{ name: string; bytes: Uint8Array }[]>([]);
  const logBox = useRef<HTMLOListElement>(null);

  const say = (text: string, bad = false) => setLog((l) => [...l, { text, bad }]);
  useEffect(() => { logBox.current?.scrollTo({ top: 1e6 }); }, [log]);

  const tables = sources.filter((s) => s.use).map((s) => s.table);

  /** 파일이나 짝이 바뀌면 이전 결과와 결정은 더 이상 맞지 않는다 */
  function reset(nextPlan: Plan | null) {
    run.current++;
    setPlan(nextPlan); setResult(null); setDecisions({}); setProgress(null);
  }
  function changeSources(next: Source[]) { setSources(next); reset(null); }

  async function addFiles(files: File[]) {
    let next = sources;
    for (const [i, f] of files.entries()) {
      setProgress({ label: `${f.name} 읽는 중`, ratio: i / files.length });
      try {
        if (/\.json$/i.test(f.name)) {
          const name = f.name.replace(/\.json$/i, '');
          storeRecipe(name, parseRecipe(await f.text()));
          setRecipeName(name);
          say(`레시피 "${name}" 불러옴`);
          continue;
        }
        if (!/\.(xlsx|xlsm|xls|csv)$/i.test(f.name)) throw new Error('엑셀(.xlsx .xls)이나 CSV 파일만 넣을 수 있어요.');
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (held.current.some((h) => h.bytes.length === bytes.length && h.bytes.every((b, k) => b === bytes[k]))) throw new Error('내용이 똑같은 파일이 이미 있어서 넣지 않았어요.');
        let name = f.name;
        for (let n = 2; held.current.some((h) => h.name === name); n++) name = f.name.replace(/(\.\w+)$/, ` (${n})$1`);
        const sheets = await ask({ type: 'read', name, bytes });
        if (!sheets.length) throw new Error('내용이 없는 파일이에요.');
        held.current.push({ name, bytes });
        const added = sheets.map((sheet) => ({ sheet, table: toTable(sheet), use: !sheet.hidden }));
        next = [...next, ...added];
        say(`${name} 읽음, ${added.reduce((n, s) => n + s.table.rows.length, 0).toLocaleString()}행`);
      } catch (e) {
        say(`${f.name}: ${(e as Error).message}`, true);
      }
    }
    setProgress(null);
    if (next !== sources) changeSources(next);
  }

  async function demo() {
    const files = await Promise.all(DEMO.map(async (n) => new File([await (await fetch(`demo/${encodeURIComponent(n)}`)).blob()], n)));
    await addFiles(files);
  }

  function storeRecipe(name: string, recipe: Recipe) {
    setRecipes((all) => {
      const next = { ...all, [name]: recipe };
      try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* 저장 공간이 막힌 브라우저에서는 이번에만 쓴다 */ }
      return next;
    });
  }

  function match(name = recipeName) {
    const p = propose(tables, recipes[name]);
    reset(p);
    setStep(1);
    const guessed = p.columns.flatMap((c) => c.sources).filter((s) => ['synonym', 'similar', 'shape'].includes(s.match)).length;
    say(`열 ${tables.reduce((n, t) => n + t.headers.length, 0)}개를 ${p.columns.length}개로 짝지음${guessed ? `, 추정한 짝 ${guessed}개` : ''}`);
  }

  async function mergeNow(p: Plan, d: Decisions, first: boolean) {
    const id = ++run.current;
    const start = performance.now();
    if (first) setProgress({ label: '값 정리', ratio: 0 });
    try {
      const r = await ask({ type: 'merge', tables, plan: p, decisions: d }, (label, done, total) => {
        if (first && id === run.current) setProgress({ label, ratio: done / total });
      });
      if (id !== run.current) return;
      setResult(r);
      if (first) {
        const sec = ((performance.now() - start) / 1000).toFixed(2);
        say(`값 ${r.changes.length.toLocaleString()}개 고침`);
        say(`완전히 같은 행 ${r.duplicates.length.toLocaleString()}개 제거`);
        say(`확인할 행 ${r.review.length.toLocaleString()}개 따로 모음`);
        say(`${r.inputRows.toLocaleString()}행 처리, ${sec}초`);
        setStep(2);
      }
    } catch (e) {
      if (id === run.current) { setResult(null); say((e as Error).message, true); }
    } finally {
      if (id === run.current) setProgress(null);
    }
  }

  function decide(next: Decisions) { setDecisions(next); void mergeNow(plan!, next, false); }

  const ready = [true, tables.length > 0, !!result, !!result, !!result];
  const go = (i: number) => (i === 1 && !plan ? match() : setStep(i));

  return (
    <div className="app">
      <aside>
        <h1>엑셀 합치기</h1>
        <nav aria-label="진행 단계">
          <ol>
            {STEPS.map((name, i) => (
              <li key={name} className={i === step ? 'now' : ready[i] && (i < step || !!result) ? 'done' : ''}>
                <button disabled={!ready[i]} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>
                  <span className="mark">{i + 1}</span>{name}
                  {i === 3 && !!result?.review.length && <span className="count">{result.review.length}</span>}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        {log.length > 0 && (
          <section className="log" aria-label="실행 기록">
            <h2>실행 기록</h2>
            <ol ref={logBox} aria-live="polite">{log.map((l, i) => <li key={i} className={l.bad ? 'bad' : ''}>{l.text}</li>)}</ol>
          </section>
        )}
        <p className="private">파일은 이 브라우저 안에서만 처리하고 어디로도 보내지 않아요.</p>
      </aside>
      <main>
        {progress && (
          <div className="progress" role="progressbar" aria-valuenow={Math.round(progress.ratio * 100)} aria-label={progress.label}>
            <i style={{ width: `${progress.ratio * 100}%` }} /><span>{progress.label}</span>
          </div>
        )}
        {step === 0 && (
          <Files sources={sources} busy={!!progress} onAdd={addFiles} onDemo={demo} onChange={(next) => {
            held.current = held.current.filter((h) => next.some((s) => s.sheet.file === h.name));
            changeSources(next);
          }} onNext={() => match()} />
        )}
        {step === 1 && plan && (
          <Columns tables={tables} plan={plan} busy={!!progress} recipes={Object.keys(recipes)} recipe={recipeName}
            onRecipe={(n) => { setRecipeName(n); match(n); }} onChange={reset} onRun={() => mergeNow(plan, decisions, true)} />
        )}
        {step === 2 && result && <Result result={result} tables={tables} onNext={() => setStep(result.review.length ? 3 : 4)} />}
        {step === 3 && result && plan && (
          <Review result={result} plan={plan} decisions={decisions} onDecide={decide} onNext={() => setStep(4)}
            onDateOrder={(name, dateOrder) => {
              const p = { ...plan, columns: plan.columns.map((c) => (c.name === name ? { ...c, dateOrder: { ...c.dateOrder, ...dateOrder } } : c)) };
              setPlan(p); void mergeNow(p, decisions, false);
            }} />
        )}
        {step === 4 && result && plan && (
          <Save result={result} recipeName={recipeName} onReview={() => setStep(3)} onError={(m) => say(m, true)}
            onSaveRecipe={(name) => {
              const r = toRecipe(plan, tables);
              storeRecipe(name, r); setRecipeName(name); say(`레시피 "${name}" 저장`);
              return r;
            }} />
        )}
      </main>
    </div>
  );
}
