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
  expect(run({ 5: { accept: ['value'] }, 6: { edits: { 1: '2026-01-05' } } })).toEqual([6, 2, 0]);
  expect(run({ 6: { edits: { 1: '모름' } } })).toEqual([4, 4, 0]);
  expect(run({ 9: { drop: true } })).toEqual([5, 2, 1]); // 하나를 빼면 남은 하나는 저절로 결과로
  expect(run({ 9: { edits: { 2: '7' } } })).toEqual([5, 2, 0]); // 같게 고치면 완전 일치 → 중복 제거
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

// ── 독립 리뷰에서 나온 실제 사고들 ──
const csv = (name: string, body: string) => toTable(readFile(name, new TextEncoder().encode(body))[0]);
const sizes = (r: ReturnType<typeof merge>) => [r.rows.length, r.duplicates.length, r.review.length];

test.each([
  ['빈 열 이름', [['이름', '부서', null], ['김철수', '영업', '팀장'], ['이영희', '총무', '사원']], 1, 2],
  ['겹친 열 이름', [['상품', '금액', '금액'], ['컵', 1, 2], ['책', 3, 4], ['펜', 5, 6], ['자', '품절', '미정']], 1, 4],
  ['연도 열 이름', [['지점', 2024, 2025], ['강남', 1, 2], ['부산', 3, 4], ['대구', '폐점', '폐점']], 1, 3],
  ['날짜 열 이름', [['지점', '2026-01-01', '2026-01-02'], ['강남', 1, 2], ['대구', '휴무', '휴무']], 0, 3],
])('열 이름을 찾다가 데이터 행을 버리지 않는다: %s', (_, rows, header, n) => {
  const t = table('a.xlsx', rows);
  expect([t.headerRow, t.rows.length]).toEqual([header, n]);
});

test('고친 값은 뒤이은 "이 행만 남기기"에서도 남는다', () => {
  const t = table('a.xlsx', [['주문번호', '주문일', '수량'], ['A1', '2026-01-01', 1], ['A2', '2026-01-02', 2], ['A3', '2026-01-03', 3], ['A4', '2026-01-04', 4], ['A5', '2026-01-05', 5], ['A5', '미정', 9]]);
  const k = (n: number) => `${t.id}#${n}`;
  const r = merge([t], propose([t]), { [k(7)]: { edits: { 1: '2026-01-08' }, accept: ['conflict'] }, [k(6)]: { drop: true } });
  expect(text(r.rows.at(-1)!.cells)).toEqual(['A5', '2026-01-08', '9']);
});

test('날짜를 그대로 넣기로 해도 중복 의심은 다시 묻는다', () => {
  const t = table('a.xlsx', [['주문번호', '주문일', '수량'], ...[1, 2, 3, 4, 5, 6, 7].map((n) => [`A${n}`, `2026-01-0${n}`, n]), ['A8', '미정', 9], ['A8', '미정', 5]]);
  const plan = propose([t]), both = (accept: Decisions[string]['accept']) => ({ [`${t.id}#9`]: { accept }, [`${t.id}#10`]: { accept } });
  expect(merge([t], plan, both(['value'])).review.map((x) => x.type)).toEqual(['conflict', 'conflict']);
  expect(sizes(merge([t], plan, both(['value', 'conflict'])))).toEqual([9, 0, 0]);
});

test('합계로 보인 행을 넣어도 다른 문제는 다시 묻는다', () => {
  const t = table('a.xlsx', [['주문일', '비고'], ['2026-01-01', ''], ['2026-01-02', ''], ['2026-01-03', ''], ['3/4/2026', '합계']]);
  expect(merge([t], propose([t]), { [`${t.id}#5`]: { accept: ['total'] } }).review.map((x) => x.type)).toEqual(['value']);
});

test('접수번호가 다르면 다른 행이다', () => {
  const a = table('a.xlsx', [['번호', '이름', '상품'], [1001, '김', '컵'], [1002, '김', '컵']]);
  const b = table('b.xlsx', [['번호', '이름', '상품'], [1003, '김', '컵'], [1004, '이', '책']]);
  expect(sizes(merge([a], propose([a])))).toEqual([2, 0, 0]);
  expect(sizes(merge([a, b], propose([a, b])))).toEqual([4, 0, 0]);
  const one = table('c.xlsx', [['번호', '이름'], [1, '김'], [2, '김']]), two = table('d.xlsx', [['번호', '이름'], [1, '이'], [2, '박']]);
  expect(sizes(merge([one, two], propose([one, two])))).toEqual([4, 0, 0]);
});

test.each([['500①', '확인'], ['300²', '확인'], ['0012', '확인'], ['2026.10', '확인']])('숫자 열의 %s 는 고치지 않는다', (v, want) => {
  const t = table('a.xlsx', [['금액', '이름'], [1, 'a'], [2, 'b'], [3, 'c'], [v, '대상']]);
  const plan = propose([t]);
  plan.columns[0].kind = 'number'; plan.keyColumn = null;
  expect(merge([t], plan).review.length ? '확인' : '고침').toBe(want);
});
test('각주가 붙은 날짜도 고치지 않는다', () => expect(one('주문일', dates, '2026-12-1①')).toBe('확인'));

test('번호·코드·연.월 열은 있는 그대로 둔다', () => {
  const t = table('a.xlsx', [['접수번호', '상품코드', '정산월'], ['2026-1-5', '0311234567', '2026.10'], ['2026-2-30', '0311234568', '2026.1']]);
  expect(merge([t], propose([t])).rows.map((r) => text(r.cells))).toEqual([['2026-1-5', '0311234567', '2026.10'], ['2026-2-30', '0311234568', '2026.1']]);
});

test.each(['강남 요약', '강남 소계', '합계(원)', '12월 합계', 'Grand Total', '총 합계 :'])('%s 줄은 확인할 행으로', (v) => {
  const t = table('a.xlsx', [['지점', '금액'], ['강남', 1], ['부산', 2], [v, 3]]);
  expect(sizes(merge([t], propose([t])))).toEqual([2, 0, 1]);
});

test('글자로 적힌 금액이 병합돼 있어도 채우지 않는다', () => {
  const t = table('a.xlsx', [['이름', '금액'], ['가', '30,000원'], ['나', null]], (ws) => { ws['!merges'] = [XLSX.utils.decode_range('B2:B3')]; });
  expect(t.rows[1].cells[1]).toBe(null);
});

test('CSV: 칸 안의 다른 기호와 안 닫힌 따옴표가 행을 망가뜨리지 않는다', () => {
  const a = csv('a.csv', '이름,옵션,금액\n가,빨강;L;면;긴팔,1\n나,파랑;M;면;반팔,2\n');
  expect([a.headers, a.rows.length]).toEqual([['이름', '옵션', '금액'], 2]);
  const b = csv('b.csv', '이름,상품,금액\r\n가,"27인치 모니터,100\r\n나,"책, 두 권",200\r\n다,"그는 ""네""라고\n했다",300\r\n');
  expect(b.rows.map((r) => r.cells)).toEqual([['가', '"27인치 모니터', '100'], ['나', '책, 두 권', '200'], ['다', '그는 "네"라고\n했다', '300']]);
  expect(b.notes.join()).toContain('따옴표 1개');
  expect(csv('c.csv', '이름\t금액\n가\t1,000\n나\t2,000\n').headers).toEqual(['이름', '금액']);
});

test('0을 채워 보여 주는 우편번호는 보이는 대로 읽는다', () => {
  const t = table('a.xlsx', [['우편번호', '이름'], [6236, '가']], (ws) => { ws.A2.z = '00000'; });
  expect(t.rows[0].cells[0]).toBe('06236');
});

test('제목에 적힌 천원 단위를 원 단위와 섞지 않는다', () => {
  const a = table('a.xlsx', [['매출 현황 (단위: 천원)'], ['지점', '금액'], ['강남', 100], ['부산', 200]]);
  const b = table('b.xlsx', [['지점', '금액'], ['대구', 100000], ['인천', 200000]]);
  expect(a.uncertain).toBe(true);
  expect(pairs([a, b])).toEqual([['지점', 2], ['금액(천원)', 1], ['금액', 1]]);
});

test('완전 중복이 많아도 주문번호 충돌을 찾는다', () => {
  const rows = (from: number, tweak?: unknown[]) => [['주문번호', '수량'], ...[0, 1, 2, 3, 4].map((i) => [`A${from + i}`, from + i]), ...(tweak ? [tweak] : [])];
  const a = table('a.xlsx', rows(1)), b = table('b.xlsx', rows(1, ['A5', 999]));
  expect(sizes(merge([a, b], propose([a, b])))).toEqual([4, 5, 2]);
});

test('충돌한 행을 모두 빼도 이미 지운 중복이 되살아나지 않는다', () => {
  const t = table('a.xlsx', [['주문번호', '수량'], ['A1', 1], ['A2', 2], ['A3', 3], ['A4', 4], ['A5', 5], ['A5', 6], ['A5', 5]]);
  const r = merge([t], propose([t]), { [`${t.id}#6`]: { drop: true }, [`${t.id}#7`]: { drop: true } });
  expect([...sizes(r), r.dropped.length]).toEqual([4, 1, 0, 2]);
});

test('이름 없는 열끼리는 추정한 짝으로 표시한다', () => {
  const a = table('a.xlsx', [['이름', '나이', null], ['가', 1, '서울'], ['나', 2, '부산']]), b = table('b.xlsx', [['이름', '나이', null], ['다', 3, '대구'], ['라', 4, '인천']]);
  expect(propose([a, b]).columns[2].sources[1].match).toBe('shape');
});

test('두 열짜리 표에서 윗줄을 건너뛰면 확인을 부탁한다', () => {
  expect(table('a.xlsx', [['이름', null], ['가', '서울'], ['나', '부산']]).uncertain).toBe(true);
});
