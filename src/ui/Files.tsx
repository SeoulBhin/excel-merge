import { useRef, useState } from 'react';
import { toTable } from '../core';
import type { Source } from './App';

interface Props { sources: Source[]; busy: boolean; onAdd(files: File[]): void; onDemo(): void; onChange(next: Source[]): void; onNext(): void }

export function Files({ sources, busy, onAdd, onDemo, onChange, onNext }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const change = (id: string, patch: Partial<Source>) => onChange(sources.map((s) => (s.sheet.id === id ? { ...s, ...patch } : s)));
  const used = sources.filter((s) => s.use);
  const rows = used.reduce((n, s) => n + s.table.rows.length, 0);

  return (
    <>
      <div
        className={`drop${over ? ' over' : ''}${sources.length ? ' small' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) onAdd([...e.dataTransfer.files]); }}
      >
        <h2>{sources.length ? '파일을 더 놓을 수 있어요' : '합칠 엑셀 파일을 여기에 놓으세요'}</h2>
        {!sources.length && <p>열 이름이나 순서가 서로 달라도 됩니다. xlsx, xls, csv를 읽어요.</p>}
        <div className="row">
          <button className={sources.length ? '' : 'main'} disabled={busy} onClick={() => input.current!.click()}>파일 고르기</button>
          {!sources.length && <button disabled={busy} onClick={onDemo}>예시 파일로 해 보기</button>}
        </div>
        <input ref={input} type="file" multiple hidden accept=".xlsx,.xlsm,.xls,.csv,.json" onChange={(e) => { onAdd([...e.target.files!]); e.target.value = ''; }} />
      </div>
      {sources.length > 0 && (
        <>
          <div className="scroll">
            <table className="list">
              <thead><tr><th>합치기</th><th>파일</th><th>열 이름 줄</th><th className="num">행</th><th>찾은 열</th><th /></tr></thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.sheet.id} className={s.use ? '' : 'off'}>
                    <td><input type="checkbox" checked={s.use} aria-label={`${s.sheet.file} ${s.sheet.sheet} 합치기`} onChange={(e) => change(s.sheet.id, { use: e.target.checked })} /></td>
                    <td><b>{s.sheet.file}</b>{s.sheet.sheet && <small>{s.sheet.sheet}{s.sheet.hidden && ', 숨긴 시트'}</small>}</td>
                    <td>
                      <input className="tiny" type="number" min={0} max={s.sheet.rows.at(-1)!.row} value={s.table.headerRow} aria-label={`${s.sheet.file} 열 이름 줄 번호`}
                        onChange={(e) => change(s.sheet.id, { table: toTable(s.sheet, Math.max(0, Math.floor(+e.target.value))) })} />
                    </td>
                    <td className="num">{s.table.rows.length.toLocaleString()}</td>
                    <td className={`found${s.table.uncertain ? ' guess' : ''}`}>{s.table.headers.join(', ')}{s.table.notes.map((n) => <small key={n}>{n}</small>)}</td>
                    <td><button className="plain" aria-label={`${s.sheet.file} ${s.sheet.sheet} 목록에서 빼기`} onClick={() => onChange(sources.filter((x) => x !== s))}>빼기</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <footer>
            <span>표 {used.length}개, {rows.toLocaleString()}행</span>
            <button className="main" disabled={busy || !rows} onClick={onNext}>열 맞추기</button>
          </footer>
        </>
      )}
    </>
  );
}
