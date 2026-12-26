import { clean, isBlank, isDate, show, trim } from './clean';
import type { Cell, Sheet, Table } from './types';

const looksLikeValue = (c: Cell) =>
  typeof c !== 'string' || isDate(c) || clean(c, 'number').ok || clean(c, 'date').ok || clean(c, 'phone').ok || /@/.test(c);

const headerText = (c: Cell) => trim(show(c)).replace(/\s*[\r\n]+\s*/g, ' ');

function findHeader(sheet: Sheet): number {
  const top = sheet.rows.slice(0, 30);
  const count = (cells: Cell[]) => cells.filter((c) => !isBlank(c)).length;
  const width = Math.max(...top.map((r) => count(r.cells)));
  const candidate = (cells: Cell[]) => {
    const filled = cells.filter((c) => !isBlank(c));
    return (
      filled.length >= Math.max(width > 1 ? 2 : 1, Math.ceil(width * 0.6)) &&
      !filled.some(looksLikeValue) &&
      new Set(filled.map(headerText)).size === filled.length
    );
  };
  let at = top.findIndex((r) => candidate(r.cells));
  if (at < 0) return 0;
  // 두 줄짜리 열 이름이면 더 잘게 나뉜 아래 줄을 쓴다
  while (top[at + 1] && candidate(top[at + 1].cells) && count(top[at + 1].cells) > count(top[at].cells)) at++;
  return top[at].row;
}

/** 시트에서 표를 꺼낸다. headerRow 를 주면 그 줄을 열 이름으로 쓴다(0 = 열 이름 줄 없음). */
export function toTable(sheet: Sheet, headerRow = findHeader(sheet)): Table {
  const notes = [...sheet.notes];
  const header = sheet.rows.find((r) => r.row === headerRow);
  let body = sheet.rows.filter((r) => r.row > headerRow);
  if (headerRow === 0) notes.push('열 이름 줄을 찾지 못해 첫 줄부터 데이터로 봤어요.');
  const above = sheet.rows.length - body.length - (header ? 1 : 0);
  if (above > 0) notes.push(`열 이름 위의 ${above}줄은 제목으로 보고 건너뛰었어요.`);

  if (header) {
    const same = (cells: Cell[]) => cells.every((c, i) => headerText(c) === headerText(header.cells[i]));
    const before = body.length;
    body = body.filter((r) => !same(r.cells));
    if (body.length < before) notes.push(`중간에 반복된 열 이름 ${before - body.length}줄을 건너뛰었어요.`);
  }

  const width = sheet.rows[0]?.cells.length ?? 0;
  const keep = Array.from({ length: width }, (_, c) => c).filter(
    (c) => (header && !isBlank(header.cells[c])) || body.some((r) => !isBlank(r.cells[c])),
  );
  const seen = new Map<string, number>();
  const headers = keep.map((c, i) => {
    const name = (header && headerText(header.cells[c])) || `이름 없는 열 ${i + 1}`;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n === 1 ? name : `${name} (${n})`;
  });
  return {
    id: sheet.id, file: sheet.file, sheet: sheet.sheet, hidden: sheet.hidden, headerRow, headers, notes,
    rows: body.map((r) => ({ row: r.row, cells: keep.map((c) => r.cells[c]) })),
  };
}
