import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as XLSX from 'xlsx';
import { merge, parseRecipe, propose, readFile, show, toTable, writeResult, type Cell, type Decisions } from '../src/core';

const xlsx = (rows: unknown[][], tweak?: (ws: XLSX.WorkSheet, wb: XLSX.WorkBook) => void, bookType: XLSX.BookType = 'xlsx') => {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '시트');
  tweak?.(ws, wb);
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType }));
};
const table = (name: string, rows: unknown[][], tweak?: Parameters<typeof xlsx>[1]) => toTable(readFile(name, xlsx(rows, tweak))[0]);
const text = (cells: Cell[]) => cells.map(show);
const pairs = (ts: ReturnType<typeof table>[]) => propose(ts).columns.map((c) => [c.name, c.sources.length]);

/** 한 열짜리 표에 값 하나를 섞어 어떻게 되는지 본다 */
function one(header: string, usual: unknown[], value: unknown) {
  const t = table('a.xlsx', [[header, '이름'], ...usual.map((v, i) => [v, `사람${i}`]), [value, '대상']]);
  const r = merge([t], { ...propose([t]), keyColumn: null });
  const hit = r.rows.find((x) => x.cells[1] === '대상');
  return hit ? show(hit.cells[0]) : '확인';
}
const dates = ['2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'];
const nums = [100, 200, 300, 400];
const phones = ['010-1234-5678', '010-2345-6789', '02-123-4567', '010-9999-0000'];

test.each([
  ['2026. 3. 4.', '2026-03-04'], ['2026-3-4 오후 2:05', '2026-03-04 14:05'], ['2026-03-04(수)', '2026-03-04'], ['12/25/2026', '2026-12-25'], ['25/12/2026', '2026-12-25'],
  ['3/4/2026', '확인'], ['26.3.4', '확인'], ['12월 1일', '확인'], ['2026-13-01', '확인'], ['46000', '확인'], ['2026-03-04 외', '확인'],
])('날짜 %s → %s', (v, want) => expect(one('주문일', dates, v)).toBe(want));

test.each([
  ['1,234,567원', '1234567'], ['-1,200', '-1200'], ['１２００', '1200'], ['12.50', '12.5'], [' 300 ', '300'],
  ['1,20', '확인'], ['(1,200)', '확인'], ['△500', '확인'], ['10%', '확인'], ['$30', '확인'], ['-', '확인'], ['12345678901234567', '확인'],
])('숫자 %s → %s', (v, want) => expect(one('금액', nums, v)).toBe(want));

test.each([
  [1012345678, '010-1234-5678'], ['+82-10-1234-5678', '010-1234-5678'], ['0212345678', '02-1234-5678'], ['1588-1234', '1588-1234'], ['050712345678', '0507-1234-5678'],
  ['010-123-4567', '확인'], ['010-1234-5678(집)', '확인'], ['+1 415 555 0100', '확인'],
])('전화 %s → %s', (v, want) => expect(one('연락처', phones, v)).toBe(want));

test('앞자리 0이 있는 코드는 숫자로 바꾸지 않는다', () => {
  expect(one('코드', ['00123', '00124', '10001'], '00456')).toBe('00456');
  expect(one('관리값', ['00123', '00124', '10001'], '00456')).toBe('00456');
});

test('단위가 다른 금액과 번호가 다른 전화번호는 짝짓지 않는다', () => {
  const a = table('a.xlsx', [['상품', '금액(원)', '전화번호1', '전화번호2'], ['컵', 1000, '010-1111-2222', '010-3333-4444'], ['책', 2000, '010-1111-2223', '010-3333-4445']]);
  const b = table('b.xlsx', [['상품명', '금액(천원)', '전화번호2'], ['컵', 1, '010-3333-4444'], ['책', 2, '010-3333-4446']]);
  expect(pairs([a, b])).toEqual([['상품', 2], ['금액(원)', 1], ['전화번호1', 1], ['전화번호2', 2], ['금액(천원)', 1]]);
});

test('가입일과 탈퇴일은 둘 다 날짜여도 짝짓지 않는다', () => {
  const a = table('a.xlsx', [['이름', '가입일'], ['가', '2026-01-01'], ['나', '2026-01-02']]);
  const b = table('b.xlsx', [['이름', '탈퇴일'], ['다', '2026-02-01'], ['라', '2026-02-02']]);
  expect(pairs([a, b])).toEqual([['이름', 2], ['가입일', 1], ['탈퇴일', 1]]);
});

test('두 줄짜리 열 이름은 아래 줄을 쓴다', () => {
  const t = table('a.xlsx', [['지점', '실적', null, null], [null, '수량', '금액', '비고'], ['강남', 3, 3000, ''], ['부산', 4, 4000, '']],
    (ws) => { ws['!merges'] = [XLSX.utils.decode_range('A1:A2'), XLSX.utils.decode_range('B1:D1')]; });
  expect(t.headers).toEqual(['지점', '수량', '금액', '비고']);
  expect(t.rows).toHaveLength(2);
});

test('열 이름 줄이 없으면 첫 줄을 버리지 않는다', () => {
  const t = table('a.xlsx', [['김철수', '010-1111-2222', 3000], ['이영희', '010-3333-4444', 4000]]);
  expect(t.headerRow).toBe(0);
  expect(t.rows).toHaveLength(2);
});

test('병합된 숫자는 채우지 않는다', () => {
  const t = table('a.xlsx', [['이름', '금액'], ['가', 3000], ['나', null]], (ws) => { ws['!merges'] = [XLSX.utils.decode_range('B2:B3')]; });
  expect(t.rows.map((r) => r.cells[1])).toEqual([3000, null]);
  expect(t.notes.join()).toContain('병합된 칸 1곳');
});

test('계산 결과가 없는 수식은 빈칸으로 넘기지 않는다', () => {
  const [sheet, hidden] = readFile('f.xlsx', new Uint8Array(readFileSync(new URL('fixtures/formula-no-result.xlsx', import.meta.url))));
  expect([sheet.hidden, hidden.hidden]).toEqual([false, true]);
  const t = toTable(sheet);
  const r = merge([t], propose([t]));
  expect(r.review.map((x) => x.problems[0].reason)).toEqual(['수식의 계산 결과가 파일에 없음']);
});

test('1904 날짜 체계와 옛 .xls 파일을 읽는다', () => {
  const mac = readFile('mac.xlsx', xlsx([['주문일'], [1]], (ws, wb) => { ws.A2 = { t: 'n', v: 44530, z: 'yyyy-mm-dd' }; wb.Workbook = { WBProps: { date1904: true } }; }));
  expect(text(mac[0].rows[1].cells)).toEqual(['2025-12-01']);
  const old = readFile('old.xls', xlsx([['이름', '금액'], ['가', 1200]], undefined, 'biff8'));
  expect(text(old[0].rows[1].cells)).toEqual(['가', '1200']);
});

test('결정: 고치기·그대로 넣기·빼기', () => {
  const t = table('a.xlsx', [['주문번호', '주문일', '수량'], ['A1', '2026-01-01', 1], ['A2', '2026-01-02', 2], ['A3', '2026-01-03', 3], ['A4', '미정', 4], ['A5', '26.1.5', 5], ['A6', '2026-01-06', 6], ['A7', '2026-01-07', 7], ['A7', '2026-01-07', 8]]);
  const plan = propose([t]);
  const run = (d: Record<number, Decisions[string]>) => {
    const r = merge([t], plan, Object.fromEntries(Object.entries(d).map(([row, v]) => [`${t.id}#${row}`, v])));
    return [r.rows.length, r.review.length, r.dropped.length];
  };
  expect(run({})).toEqual([4, 4, 0]);
  expect(run({ 5: { action: 'keep' }, 6: { action: 'edit', edits: { 1: '2026-01-05' } } })).toEqual([6, 2, 0]);
  expect(run({ 6: { action: 'edit', edits: { 1: '모름' } } })).toEqual([4, 4, 0]);
  expect(run({ 9: { action: 'drop' } })).toEqual([5, 2, 1]); // 하나를 빼면 남은 하나는 저절로 결과로
  expect(run({ 9: { action: 'edit', edits: { 2: '7' } } })).toEqual([5, 2, 0]); // 같게 고치면 완전 일치 → 중복 제거
});

test('결과에서 뺀 열이 다르면 같은 행으로 보지 않는다', () => {
  const t = table('a.xlsx', [['이름', '메모'], ['가', '첫째'], ['가', '둘째'], ['나', '셋째'], ['나', '셋째']]);
  const plan = propose([t]);
  plan.columns[1].use = false;
  const r = merge([t], plan);
  expect([r.rows.length, r.duplicates.length]).toEqual([3, 1]);
});

test('파일마다 새로 매긴 번호는 중복 비교에서 뺀다', () => {
  const a = table('a.xlsx', [['번호', '이름'], [1, '가'], [2, '나']]);
  const b = table('b.xlsx', [['번호', '이름'], [1, '나'], [2, '다']]);
  const r = merge([a, b], propose([a, b]));
  expect([r.rows.length, r.duplicates.length]).toEqual([3, 1]);
});

test('저장한 파일을 다시 읽어도 날짜·앞자리 0·수식처럼 생긴 글자가 그대로다', () => {
  const t = table('a.xlsx', [['코드', '주문일', '비고'], ['0012', '2026-12-01', '=1+1'], ['0013', '2026.12.2 9:30', '']]);
  const [out] = readFile('r.xlsx', writeResult(merge([t], propose([t]))));
  expect(out.rows.slice(1).map((r) => text(r.cells).slice(0, 3))).toEqual([['0012', '2026-12-01', '=1+1'], ['0013', '2026-12-02 09:30', '']]);
});

test('깨진 파일과 엉뚱한 JSON 은 이유를 알려 준다', () => {
  expect(() => readFile('x.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]))).toThrow('엑셀 파일로 읽을 수 없어요');
  expect(() => parseRecipe('{"version":1}')).toThrow('레시피 파일이 아니에요');
});

test('두 자리 연도 순서를 정해도 3/4/2026 은 그대로 확인할 행이다', () => {
  const t = table('a.xlsx', [['주문일', '이름'], ['2026-01-01', '가'], ['2026-01-02', '나'], ['26.12.01', '다'], ['3/4/2026', '라']]);
  const plan = propose([t]);
  const run = (dateOrder: object) => { plan.columns[0].dateOrder = dateOrder; const r = merge([t], plan); return [r.rows.map((x) => show(x.cells[0])), r.review.length]; };
  expect(run({ short: 'ymd' })).toEqual([['2026-01-01', '2026-01-02', '2026-12-01'], 1]);
  expect(run({ long: 'mdy' })).toEqual([['2026-01-01', '2026-01-02', '2026-03-04'], 1]);
});
