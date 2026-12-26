import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { merge, propose, readFile, show, toRecipe, toTable, writeResult } from '../src/core';

const dir = new URL('../samples/', import.meta.url);
const expected = JSON.parse(readFileSync(new URL('expected.json', dir), 'utf-8')) as {
  fields: string[];
  rows: { file: string; row: number; want: string; cells: (string | number)[] | null }[];
};
const files = readdirSync(dir).filter((f) => /\.(xlsx|csv)$/.test(f)).sort();
const load = () => files.flatMap((f) => readFile(f, new Uint8Array(readFileSync(new URL(encodeURIComponent(f), dir))))).map((s) => toTable(s));

test('파일 10개 1만 행: 사라진 행 0, 잘못 고친 셀 0', () => {
  const start = performance.now();
  const tables = load();
  const plan = propose(tables);
  const r = merge(tables, plan);
  writeResult(r);
  const ms = performance.now() - start;

  expect(plan.columns.map((c) => c.sources.length)).toEqual(Array(9).fill(10));
  const at = (x: { origin: { file: string; row: number } }) => `${x.origin.file}#${x.origin.row}`;
  const got = new Map<string, { want: string; cells: string[] }>();
  for (const x of r.rows) got.set(at(x), { want: 'result', cells: x.cells.map(show) });
  for (const x of r.duplicates) got.set(at(x.row), { want: 'duplicate', cells: [] });
  for (const x of r.review) got.set(at(x), { want: 'review', cells: [] });

  const misplaced: unknown[] = [], wrong: unknown[] = [];
  for (const e of expected.rows) {
    const g = got.get(`${e.file}#${e.row}`);
    if (g?.want !== e.want) misplaced.push([e.file, e.row, e.want, g?.want]);
    else if (g.want === 'result') e.cells!.forEach((v, i) => { if (String(v) !== g.cells[i]) wrong.push([e.file, e.row, expected.fields[i], v, g.cells[i]]); });
  }
  console.log(`입력 ${r.inputRows} = 결과 ${r.rows.length} + 중복 ${r.duplicates.length} + 확인 ${r.review.length} | 고친 셀 ${r.changes.length} | 잘못 놓인 행 ${misplaced.length} | 잘못 고친 셀 ${wrong.length} | ${Math.round(ms)}ms`);
  expect(misplaced.slice(0, 10)).toEqual([]);
  expect(wrong.slice(0, 10)).toEqual([]);
  expect(r.inputRows).toBe(expected.rows.length);
  expect(ms).toBeLessThan(10_000);
}, 60_000);

test('저장한 레시피로 다시 돌리면 결과가 같다', () => {
  const tables = load();
  const plan = propose(tables);
  const recipe = JSON.parse(JSON.stringify(toRecipe(plan, tables)));
  const again = propose(tables, recipe);
  expect(again.columns.flatMap((c) => c.sources.map((s) => s.match)).every((m) => m === 'recipe')).toBe(true);
  expect(merge(tables, again).rows).toEqual(merge(tables, plan).rows);
}, 60_000);
