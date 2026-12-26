import { clean, isBlank, show, trim } from './clean';
import type { Cell, Sheet, Table } from './types';

export const UNNAMED = '이름 없는 열';
const YEAR = /^(19|20)\d\d$/;
const looksLikeValue = (c: Cell) =>
  !YEAR.test(show(c)) && // 2024, 2025 같은 연도는 열 이름으로도 쓴다
  (typeof c !== 'string' || clean(c, 'number').ok || clean(c, 'date').ok || clean(c, 'phone').ok || /@/.test(c));

const headerText = (c: Cell) => trim(show(c)).replace(/\s*[\r\n]+\s*/g, ' ');
const count = (cells: Cell[]) => cells.filter((c) => !isBlank(c)).length;

/**
 * 열 이름 줄은 처음 나오는 "넓은 줄"이어야 한다. 그 줄이 열 이름처럼 안 보이면 더 아래에서 찾지 않는다.
 * 아래에서 찾으면 그 위의 데이터가 제목으로 버려지기 때문이다.
 */
function findHeader(sheet: Sheet): number {
  const top = sheet.rows.slice(0, 30);
  const width = Math.max(...top.map((r) => count(r.cells)));
  const named = (cells: Cell[]) => {
    const filled = cells.filter((c) => !isBlank(c));
    return !filled.some(looksLikeValue) && filled.some((c) => !YEAR.test(show(c)));
  };
  const at = top.findIndex((r) => count(r.cells) >= Math.max(width > 1 ? 2 : 1, Math.ceil(width * 0.6)));
  if (at < 0 || !named(top[at].cells)) return 0;
  // 가로로 병합된 두 줄짜리 열 이름이면 더 잘게 나뉜 아래 줄을 쓴다
  const next = top[at + 1];
  if (next && sheet.mergedRows.includes(top[at].row) && named(next.cells) && count(next.cells) > count(top[at].cells)) return next.row;
  return top[at].row;
}

const MONEY = /금액|매출|단가|가격|원가|비용|이익|수익|예산|잔액|액$|가$/;

/** 시트에서 표를 꺼낸다. headerRow 를 주면 그 줄을 열 이름으로 쓴다(0 = 열 이름 줄 없음). */
export function toTable(sheet: Sheet, headerRow = findHeader(sheet)): Table {
  const notes = [...sheet.notes];
  const header = sheet.rows.find((r) => r.row === headerRow);
  let body = sheet.rows.filter((r) => r.row > headerRow);
  let uncertain = headerRow === 0;
  if (uncertain) notes.push('열 이름 줄을 찾지 못해 첫 줄부터 데이터로 봤어요. 줄 번호를 확인해 주세요.');
  const above = sheet.rows.length - body.length - (header ? 1 : 0);
  const skipped = sheet.rows.filter((r) => r.row < headerRow);
  if (above > 0) {
    // 열이 두 개뿐이면 칸 하나짜리 제목과 이름이 빠진 열 이름 줄을 구별할 수 없다
    const doubt = sheet.rows[0].cells.length <= 2 || skipped.some((r) => count(r.cells) > 1 && !sheet.mergedRows.includes(r.row));
    uncertain ||= doubt;
    notes.push(`열 이름 위의 ${above}줄은 제목으로 보고 건너뛰었어요.${doubt ? ' 데이터가 섞였는지 줄 번호를 확인해 주세요.' : ''}`);
  }
  const unit = /단위\s*[:：]?\s*((?:천|만|십만|백만|천만|억|십억)\s*원)/.exec(skipped.flatMap((r) => r.cells.map(show)).join(' '))?.[1].replace(/\s/g, '');
  if (unit) {
    uncertain = true;
    notes.push(`단위가 ${unit}이라 금액 열 이름에 붙였어요. 원 단위 열과 짝짓지 마세요.`);
  }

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
    const own = header && headerText(header.cells[c]);
    const name = own ? (unit && MONEY.test(own) && !/[([]/.test(own) ? `${own}(${unit})` : own) : `${UNNAMED} ${i + 1}`;
    const n = (seen.get(name) ?? 0) + 1; // 같은 이름이 두 번 나오면 번호를 붙인다
    seen.set(name, n);
    return n === 1 ? name : `${name} (${n})`;
  });
  return {
    id: sheet.id, file: sheet.file, sheet: sheet.sheet, hidden: sheet.hidden, headerRow, headers, notes, uncertain,
    rows: body.map((r) => ({ row: r.row, cells: keep.map((c) => r.cells[c]) })),
  };
}
