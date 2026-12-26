import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const samples = readdirSync('samples').filter((f) => /\.(xlsx|csv)$/.test(f)).map((f) => `samples/${f}`);

test('예시: 넣기 → 맞추기 → 정리 → 확인 → 받기, 밖으로 나가는 요청 없음', async ({ page }) => {
  const outside: string[] = [], errors: string[] = [];
  page.on('request', (r) => { if (!/^(http:\/\/localhost:4318|blob:|data:)/.test(r.url())) outside.push(r.url()); });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.screenshot({ path: 'out/1-start.png' });
  await page.getByRole('button', { name: '예시 파일로 해 보기' }).click();
  await expect(page.getByText('표 4개')).toBeVisible();
  await page.screenshot({ path: 'out/1-files.png' });
  await page.getByRole('button', { name: '열 맞추기' }).last().click();
  await page.screenshot({ path: 'out/2-columns.png' });
  await page.getByRole('button', { name: '합치고 정리하기' }).click();
  await expect(page.getByRole('heading', { name: '4개 표를 하나로 합쳤어요' })).toBeVisible();
  await page.screenshot({ path: 'out/3-result.png' });
  await page.getByRole('button', { name: /개 보기$/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'out/4-review.png', fullPage: true });

  const count = async () => +(await page.locator('nav .count').innerText());
  const before = await count();
  const cell = page.locator('td.ask input').first();
  await cell.fill('2026-12-01');
  await page.getByRole('button', { name: '고쳐 넣기' }).first().click();
  await expect.poll(count).toBe(before - 1);
  await page.getByRole('button', { name: '방금 한 일 되돌리기' }).click();
  await expect.poll(count).toBe(before);
  await page.getByRole('button', { name: '이 행만 남기기' }).first().click();
  await expect.poll(count).toBe(before - 2);
  await page.getByLabel('주문일: 연도가 두 자리라 순서를 알 수 없음 읽는 순서').selectOption('ymd');
  await expect.poll(count).toBeLessThan(before - 2);

  await page.getByRole('button', { name: '방금 한 일 되돌리기' }).click();
  await expect.poll(count).toBe(before - 2);
  await page.getByRole('button', { name: '받기' }).last().click();
  await page.getByLabel('레시피 이름').fill('월별 주문');
  await page.getByRole('button', { name: '이 브라우저에 저장' }).click();
  await page.screenshot({ path: 'out/5-save.png' });
  await page.reload();
  await page.getByRole('button', { name: '예시 파일로 해 보기' }).click();
  await page.getByRole('button', { name: '열 맞추기' }).last().click();
  await page.getByLabel('저장한 레시피').selectOption('월별 주문');
  await expect(page.locator('td.guess')).toHaveCount(0);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('1만 행 10개 파일을 10초 안에, 받은 파일은 openpyxl 로 읽어 정답과 같다', async ({ page }) => {
  await page.goto('/');
  const start = Date.now();
  await page.locator('input[type=file]').setInputFiles(samples);
  await expect(page.getByText('표 10개, 10,003행')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '열 맞추기' }).last().click();
  await page.getByRole('button', { name: '합치고 정리하기' }).click();
  await expect(page.getByRole('heading', { name: '10개 표를 하나로 합쳤어요' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '받기' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '엑셀 받기' }).click()]);
  await file.saveAs('out/result.xlsx');
  const ms = Date.now() - start;
  console.log(`브라우저 전체 ${ms}ms`);
  expect(ms).toBeLessThan(10_000);
  console.log(execFileSync('python', ['tools/check_result.py', 'out/result.xlsx'], { encoding: 'utf-8', env: { ...process.env, PYTHONUTF8: '1' } }));
});

test('못 읽는 파일은 이유를 알리고 나머지는 계속한다', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([
    { name: '깨짐.xlsx', mimeType: '', buffer: Buffer.from([0x50, 0x4b, 3, 4, 9, 9]) },
    { name: '정상.csv', mimeType: 'text/csv', buffer: Buffer.from('이름,금액\n가,"1,000"\n') },
    { name: '복사본.csv', mimeType: 'text/csv', buffer: Buffer.from('이름,금액\n가,"1,000"\n') },
  ]);
  await expect(page.getByText('깨짐.xlsx: 엑셀 파일로 읽을 수 없어요.')).toBeVisible();
  await expect(page.getByText('복사본.csv: 내용이 똑같은 파일이')).toBeVisible();
  await expect(page.getByText('표 1개, 1행')).toBeVisible();
});

test('좁은 화면에서도 본문이 옆으로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: '예시 파일로 해 보기' }).click();
  await page.getByRole('button', { name: '열 맞추기' }).last().click();
  await page.screenshot({ path: 'out/m-columns.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
