import * as XLSX from 'xlsx';
import { NO_RESULT, clean, isBlank } from './clean';
import { parseCsv } from './csv';
import type { Cell, Sheet } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr').decode(bytes); // 한국어 엑셀이 저장한 CSV
  }
}

function toCell(c: XLSX.CellObject, date1904: boolean): Cell {
  if (c.t === 'e' && c.w) return c.w;
  if (c.v === undefined || c.t === 'z') return c.f ? NO_RESULT : null;
  if (c.t === 'n' && typeof c.v === 'number' && c.z && XLSX.SSF.is_date(String(c.z))) {
    if (/\[[hms]+\]/i.test(String(c.z)) || c.v < 1) return c.w ?? c.v; // 걸린 시간·시각만 있는 셀
    const d = XLSX.SSF.parse_date_code(c.v, { date1904 });
    const day = `${d.y}-${pad(d.m)}-${pad(d.d)}`;
    if (!d.H && !d.M && !d.S) return { date: day };
    return { date: `${day} ${pad(d.H)}:${pad(d.M)}${d.S ? ':' + pad(Math.floor(d.S)) : ''}` };
  }
  // 06236 처럼 0을 채워 보여 주는 셀은 보이는 대로가 진짜 값이다
  if (c.t === 'n' && c.w && /^0[0\-\s]*0$/.test(String(c.z ?? ''))) return c.w;
  return c.v as string | number | boolean;
}

function readCsv(name: string, bytes: Uint8Array): Sheet[] {
  const { rows: all, badQuotes, longCells } = parseCsv(decodeText(bytes).replace(/^\ufeff/, ''));
  const width = all.reduce((w, r) => Math.max(w, r.length), 0);
  const rows = all
    .map((r, i) => ({ row: i + 1, cells: Array.from({ length: width }, (_, c): Cell => r[c] || null) }))
    .filter((r) => !r.cells.every(isBlank));
  const notes: string[] = [];
  if (badQuotes) notes.push(`짝이 맞지 않는 따옴표 ${badQuotes}개는 글자로 읽었어요.`);
  if (longCells) notes.push(`여러 줄이 한 칸에 든 곳이 ${longCells}개 있어요. 따옴표가 잘못됐을 수 있어요.`);
  return rows.length ? [{ id: `${name}/0`, file: name, sheet: '', hidden: false, rows, notes, mergedRows: [] }] : [];
}

/** 파일 하나를 시트별 셀 격자로 읽는다. 읽을 수 없으면 사람이 읽을 이유로 예외를 던진다. */
export function readFile(name: string, bytes: Uint8Array): Sheet[] {
  if (/\.(csv|tsv|txt)$/i.test(name)) return readCsv(name, bytes);
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: 'array', cellNF: true, sheetStubs: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : '';
    throw new Error(/password|encrypt/i.test(message) ? '암호가 걸린 파일이에요. 암호를 풀고 다시 넣어 주세요.' : '엑셀 파일로 읽을 수 없어요.');
  }
  const date1904 = !!wb.Workbook?.WBProps?.date1904;

  return wb.SheetNames.map((sheetName, index) => {
    const ws = wb.Sheets[sheetName];
    const grid = new Map<number, Cell[]>();
    for (const ref in ws) {
      if (ref[0] === '!') continue;
      const { r, c } = XLSX.utils.decode_cell(ref);
      const cell = toCell(ws[ref], date1904);
      if (isBlank(cell)) continue;
      let row = grid.get(r);
      if (!row) grid.set(r, (row = []));
      row[c] = cell;
    }
    const notes: string[] = [];
    let filled = 0, numbers = 0;
    const mergedRows: number[] = [];
    for (const m of ws['!merges'] ?? []) {
      if (m.e.c > m.s.c) mergedRows.push(m.s.r + 1);
      if (m.e.r === m.s.r) continue;
      const top = grid.get(m.s.r)?.[m.s.c] ?? null;
      if (top === null) continue;
      if (clean(top, 'number').ok) { numbers++; continue; }
      for (let r = m.s.r + 1; r <= m.e.r; r++) {
        const row = grid.get(r);
        if (row && isBlank(row[m.s.c] ?? null)) { row[m.s.c] = top; filled++; }
      }
    }
    if (filled) notes.push(`세로로 병합된 칸 ${filled}개를 같은 값으로 채웠어요.`);
    if (numbers) notes.push(`숫자가 병합된 칸 ${numbers}곳은 첫 줄에만 남겼어요. 모두 채우면 합계가 부풀 수 있어요.`);

    const width = [...grid.values()].reduce((w, row) => Math.max(w, row.length), 0);
    const rows = [...grid.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([r, cells]) => ({ row: r + 1, cells: Array.from({ length: width }, (_, c) => cells[c] ?? null) }));
    return {
      id: `${name}/${index}`,
      file: name,
      sheet: sheetName,
      hidden: !!wb.Workbook?.Sheets?.[index]?.Hidden,
      rows,
      notes,
      mergedRows,
    };
  }).filter((s) => s.rows.length > 0);
}
