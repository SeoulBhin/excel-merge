import type { Cell, DateCell, DateOrder, Kind } from './types';

export type Cleaned = { ok: true; value: Cell; rule?: string } | { ok: false; reason: string };

const EDGE = /^[\s\u00a0\u200b\ufeff]+|[\s\u00a0\u200b\ufeff]+$/g;
export const trim = (s: string) => s.replace(EDGE, '');
/** 전각 글자만 반각으로. NFKC 는 500① 을 5001 로 바꿔 버려서 쓰지 않는다 */
const halfWidth = (s: string) =>
  trim(s.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\uffe6/g, '₩').replace(/\u3000/g, ' '));
export const YEAR_MONTH = /^\s*(19|20)\d\d\.(0[1-9]|1[0-2])\s*$/;
export const isDate = (c: Cell): c is DateCell => typeof c === 'object' && c !== null;
export const isBlank = (c: Cell) => c === null || (typeof c === 'string' && trim(c) === '');
export const show = (c: Cell): string =>
  c === null ? '' : isDate(c) ? c.date : typeof c === 'boolean' ? (c ? 'TRUE' : 'FALSE') : String(c);

const ERROR = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!|SPILL!|CALC!)$/;
export const NO_RESULT = '#계산 결과 없음';

const fail = (reason: string): Cleaned => ({ ok: false, reason });
const pad = (n: number) => String(n).padStart(2, '0');

function realDate(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2199 || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function cleanTime(s: string): string | null {
  const m = /^(오전|오후|am|pm)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(s);
  if (!m) return null;
  let h = +m[2];
  const half = (m[1] ?? m[5] ?? '').toLowerCase();
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half === '오후' || half === 'pm' ? 12 : 0);
  }
  if (h > 23 || +m[3] > 59 || +(m[4] ?? 0) > 59) return null;
  return `${pad(h)}:${m[3]}${m[4] ? ':' + m[4] : ''}`;
}

function cleanDate(cell: Cell, order?: DateOrder): Cleaned {
  if (isDate(cell)) return { ok: true, value: cell };
  const s = halfWidth(show(cell));
  const bad = '날짜로 읽을 수 없음';
  const done = (date: string | null, time = ''): Cleaned => {
    if (!date) return fail('달력에 없는 날짜');
    if (!trim(time)) return { ok: true, value: { date }, rule: '날짜 형식' };
    const t = cleanTime(trim(time));
    return t ? { ok: true, value: { date: `${date} ${t}` }, rule: '날짜 형식' } : fail(bad);
  };
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (compact) return done(realDate(+compact[1], +compact[2], +compact[3]));
  if (/^\d{5}(\.\d+)?$/.test(s)) return fail('엑셀 날짜 번호로 보임');

  const weekday = '(?:\\s*\\(?[월화수목금토일](?:요일)?\\)?)?';
  const ymd =
    new RegExp(`^(\\d{4})\\s*년\\s*(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일${weekday}(\\s.*)?$`).exec(s) ??
    new RegExp(`^(\\d{4})\\s*([-./])\\s*(\\d{1,2})\\s*\\2\\s*(\\d{1,2})\\.?${weekday}(?:([\\sT].*))?$`).exec(s);
  if (ymd) {
    const [y, m, d, time] = ymd.length === 5 ? [ymd[1], ymd[2], ymd[3], ymd[4]] : [ymd[1], ymd[3], ymd[4], ymd[5]];
    return done(realDate(+y, +m, +d), time?.replace(/^T/, ''));
  }
  const short = /^(')?(\d{1,2})\s*([-./])\s*(\d{1,2})\s*\3\s*(\d{4}|\d{2})\.?$/.exec(s);
  if (short) {
    const [a, b, c] = [+short[2], +short[4], +short[5]];
    const yearLast = short[5].length === 4;
    const full = (y: number) => (y < 100 ? 2000 + y : y);
    if (short[1] && !yearLast) return done(realDate(full(a), b, c));
    if (yearLast) {
      if (order?.long === 'mdy') return done(realDate(c, a, b));
      if (order?.long === 'dmy') return done(realDate(c, b, a));
      if (a === b) return done(realDate(c, a, b));
      const mdy = realDate(c, a, b), dmy = realDate(c, b, a);
      if (mdy && dmy) return fail('월과 일의 순서를 알 수 없음');
      return done(mdy ?? dmy);
    }
    if (order?.short === 'ymd') return done(realDate(full(a), b, c));
    if (order?.short === 'mdy') return done(realDate(full(c), a, b));
    if (order?.short === 'dmy') return done(realDate(full(c), b, a));
    return fail('연도가 두 자리라 순서를 알 수 없음');
  }
  if (/^\d{1,2}\s*([-./]|월)\s*\d{1,2}\s*일?$/.test(s)) return fail('연도가 없음');
  return fail(bad);
}

function cleanNumber(cell: Cell): Cleaned {
  if (typeof cell === 'number') return { ok: true, value: cell };
  const s = halfWidth(show(cell));
  if (/^[-+]?0\d/.test(s)) return fail('앞자리 0이 있어 번호로 보임');
  if (YEAR_MONTH.test(s)) return fail('연.월로 보임');
  const m = /^([-+]?)\s*(?:₩|\\|krw)?\s*([-+]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(?:원|krw|개|명|건|회)?$/i.exec(s);
  if (!m || (m[1] && m[2])) return fail('숫자로 읽을 수 없음');
  const digits = m[3].replace(/,/g, '');
  if (digits.replace('.', '').length > 15) return fail('숫자가 너무 길어 끝자리가 바뀔 수 있음');
  const n = Number(digits) * (m[1] === '-' || m[2] === '-' ? -1 : 1);
  return { ok: true, value: n === 0 ? 0 : n, rule: '숫자 형식' };
}

function cleanPhone(cell: Cell): Cleaned {
  const s = halfWidth(show(cell));
  const bad = '전화번호 자릿수가 맞지 않음';
  if (!/^\+?[\d\s\-.()]+$/.test(s)) return fail('전화번호로 읽을 수 없음');
  let d = s.replace(/\D/g, '');
  if (s.startsWith('+')) {
    if (!d.startsWith('82')) return fail('해외 번호');
    d = '0' + d.slice(2).replace(/^0/, '');
  }
  if (/^10\d{8}$/.test(d)) d = '0' + d; // 엑셀이 숫자로 바꾸면서 떼어 낸 앞자리 0
  const ok = (...cut: number[]): Cleaned => {
    const parts: string[] = [];
    let at = 0;
    for (const n of cut) { parts.push(d.slice(at, at + n)); at += n; }
    return { ok: true, value: parts.join('-'), rule: '전화번호 형식' };
  };
  const n = d.length;
  if (/^010/.test(d)) return n === 11 ? ok(3, 4, 4) : fail(bad);
  if (/^02/.test(d)) return n === 9 ? ok(2, 3, 4) : n === 10 ? ok(2, 4, 4) : fail(bad);
  if (/^050\d/.test(d)) return n === 12 ? ok(4, 4, 4) : n === 11 ? ok(4, 3, 4) : fail(bad);
  if (/^0(1[16-9]|[3-6]\d|70|80)/.test(d)) return n === 10 ? ok(3, 3, 4) : n === 11 ? ok(3, 4, 4) : fail(bad);
  if (/^1[568]\d\d/.test(d)) return n === 8 ? ok(4, 4) : fail(bad);
  return fail(bad);
}

/** 셀 하나를 종류에 맞게 정리한다. 확실하지 않으면 고치지 않고 이유를 돌려준다. */
export function clean(cell: Cell, kind: Kind, order?: DateOrder): Cleaned {
  if (isBlank(cell)) return { ok: true, value: null };
  if (cell === NO_RESULT) return fail('수식의 계산 결과가 파일에 없음');
  if (typeof cell === 'string' && ERROR.test(trim(cell))) return fail('엑셀 오류값');
  if (kind === 'date') return cleanDate(cell, order);
  if (kind === 'number') return cleanNumber(cell);
  if (kind === 'phone') return cleanPhone(cell);
  return typeof cell === 'string' ? { ok: true, value: trim(cell), rule: '앞뒤 공백' } : { ok: true, value: cell };
}
