import * as XLSX from 'xlsx';
import { isDate, show } from './clean';
import type { Cell, MergeResult, Origin } from './types';

function toExcel(c: Cell, money: boolean): XLSX.CellObject | null {
  if (c === null) return null;
  if (typeof c === 'number') return { t: 'n', v: c, z: Number.isInteger(c) ? (money ? '#,##0' : '0') : 'General' };
  if (typeof c === 'boolean') return { t: 'b', v: c };
  if (!isDate(c)) return { t: 's', v: c };
  const [day, time = ''] = c.date.split(' ');
  const serial = (Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5;
  if (serial < 61) return { t: 's', v: c.date }; // 엑셀이 1900년 2월을 잘못 세는 구간
  const [h = 0, m = 0, s = 0] = time ? time.split(':').map(Number) : [];
  return { t: 'n', v: serial + (h * 3600 + m * 60 + s) / 86400, z: time ? (s ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd hh:mm') : 'yyyy-mm-dd' };
}

const wide = (s: string) => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);

function sheet(head: string[], rows: Cell[][], numeric: number[] = []): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows.map((r) => r.map((c, i) => toExcel(c, numeric.includes(i))))]);
  ws['!cols'] = head.map((h, c) => ({
    wch: Math.min(40, Math.max(wide(h), ...rows.slice(0, 300).map((r) => wide(show(r[c] ?? null)))) + 3),
  }));
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: head.length - 1 } }) };
  return ws;
}

const place = (o: Origin): Cell[] => [o.file, o.sheet, o.row];
const where = (o: Origin) => `${o.file}${o.sheet ? ` [${o.sheet}]` : ''} ${o.row}번째 줄`;

/** 결과·확인할 목록·변경 로그 시트가 든 엑셀 파일을 만든다. */
export function writeResult(r: MergeResult): Uint8Array {
  for (const x of [...r.rows, ...r.review])
    if (x.cells.some((c) => typeof c === 'string' && c.length > 32767))
      throw new Error(`${where(x.origin)}에 엑셀 한 칸에 들어갈 수 없는 긴 글이 있어요(32,767자까지). 그 칸을 줄이거나 행을 빼 주세요.`);
  const names = r.columns.map((c) => c.name);
  const numeric = r.columns.flatMap((c, i) => (c.kind === 'number' ? [i] : []));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet([...names, '원본 파일', '원본 시트', '원본 줄'], r.rows.map((x) => [...x.cells, ...place(x.origin)]), numeric), '결과');
  XLSX.utils.book_append_sheet(wb, sheet(
    ['이유', '원본 파일', '원본 시트', '원본 줄', ...names],
    r.review.map((x) => [
      [...new Set(x.problems.map((p) => (p.col < 0 ? p.reason : `${names[p.col]}: ${p.reason}`)))].join(', '),
      ...place(x.origin), ...x.cells,
    ]),
  ), '확인할 목록');
  XLSX.utils.book_append_sheet(wb, sheet(
    ['구분', '원본 파일', '원본 시트', '원본 줄', '열', '바꾸기 전', '바꾼 뒤', '설명'],
    [
      ...r.changes.map((c) => ['고침', ...place(c.origin), c.column, show(c.before), show(c.after), c.rule]),
      ...r.duplicates.map((d) => ['중복 제거', ...place(d.row.origin), '', '', '', `${where(d.sameAs)}과 같음`]),
      ...r.dropped.map((d) => ['직접 뺌', ...place(d.origin), '', d.cells.map(show).join(' | '), '', '확인 화면에서 뺀 행']),
    ],
  ), '변경 로그');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }));
}
