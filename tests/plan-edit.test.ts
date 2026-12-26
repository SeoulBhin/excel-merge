import { expect, test } from 'vitest';
import type { Plan } from '../src/core';
import { assign } from '../src/ui/plan-edit';

const plan: Plan = {
  keyColumn: 'c0',
  columns: [
    { id: 'c0', name: '이름', kind: 'text', use: true, sources: [{ table: 'a', col: 0, match: 'same' }, { table: 'b', col: 0, match: 'synonym' }] },
    { id: 'c1', name: '담당', kind: 'text', use: true, sources: [{ table: 'b', col: 1, match: 'same' }] },
  ],
};
const map = (p: Plan) => p.columns.map((c) => [c.name, c.sources.map((s) => s.table + s.col).join()]);

test('짝을 바꾸면 밀려난 원본 열은 새 열로 남는다', () => {
  expect(map(assign(plan, 'c0', 'b', 1, () => '성함'))).toEqual([['이름', 'a0,b1'], ['성함', 'b0']]);
});
test('짝을 없음으로 바꿔도 데이터는 새 열로 남는다', () => {
  expect(map(assign(plan, 'c0', 'b', null, () => '이름'))).toEqual([['이름', 'a0'], ['담당', 'b1'], ['이름 (2)', 'b0']]);
});
