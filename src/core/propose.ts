import { YEAR_MONTH, clean, isBlank, isDate, show, trim } from './clean';
import { UNNAMED } from './table';
import type { Cell, Kind, Match, Plan, PlanColumn, Recipe, Table } from './types';

const HARMLESS_UNIT = /[([](원|개|명|건|krw|₩|필수|선택|\*)[)\]]/gi;
/** 열 이름 비교용. "금액(원)"은 "금액"과 같게, "금액(천원)"은 다르게 남긴다 */
const norm = (h: string) => h.normalize('NFKC').toLowerCase().replace(HARMLESS_UNIT, '').replace(/[\s_\-*.:]/g, '');

const SYNONYMS = [
  '이름 성명 성함 고객명 회원명 신청자 신청자명 name',
  '전화번호 연락처 전화 휴대폰 휴대폰번호 휴대전화 휴대전화번호 핸드폰 핸드폰번호 hp phone mobile tel',
  '이메일 메일 이메일주소 메일주소 email',
  '주소 배송지 배송주소 address',
  '날짜 일자 일시 date',
  '판매일 판매일자 판매날짜 매출일 매출일자 거래일 거래일자',
  '주문일 주문일자 주문날짜 주문일시',
  '금액 매출 매출액 판매금액 판매액 합계금액 amount',
  '수량 판매수량 주문수량 개수 qty quantity',
  '단가 판매단가 가격 판매가 price',
  '상품명 상품 품명 제품명 제품 품목 품목명 item product',
  '지점 지점명 매장 매장명 점포 점포명',
  '담당자 담당 담당자명 담당직원',
  '비고 메모 참고 참고사항 특이사항 note memo remark',
  '주문번호 주문no 주문id orderno orderid',
  '부서 부서명 소속',
].map((g) => new Set(g.split(' ')));
const GENERIC_DATE = new Set(['날짜', '일자', '일시', 'date']);
const SEQUENCE = new Set(['번호', '순번', '연번', 'no', '#', '순서']);
const ID_LIKE = /번호|코드|우편|아이디|사번|학번|sku|id$|no$|연도|년도|year$/;
const PHONE_LIKE = /전화|연락처|휴대|핸드폰|^hp$|phone|mobile|^tel|팩스|fax/;

interface Profile { kind: Kind; filled: number; email: boolean }

function profile(header: string, values: Cell[]): Profile {
  const filled = values.filter((v) => !isBlank(v));
  const n = filled.length;
  const h = norm(header);
  const share = (test: (c: Cell) => boolean) => (n ? filled.filter(test).length / n : 0);
  const email = share((c) => typeof c === 'string' && /^\S+@\S+\.\S+$/.test(trim(c))) >= 0.7;
  const make = (kind: Kind): Profile => ({ kind, filled: n, email });
  if (!n) return make('text');

  const phoneName = PHONE_LIKE.test(h);
  if (ID_LIKE.test(h) && !phoneName) return make('text'); // 접수번호 2026-1-5 를 날짜로 고치지 않는다
  if (share((c) => clean(c, 'phone').ok && (phoneName || /^\s*[0+]/.test(show(c)))) >= 0.7) return make('phone');
  const dateName = /일$|일자|날짜|일시|date/.test(h);
  const dateish = (c: Cell) => {
    if (isDate(c)) return true;
    const s = show(c);
    if (/^\s*\d{8}\s*$/.test(s)) return dateName && clean(c, 'date').ok;
    if (!/\d\s*[-./년월]\s*\d/.test(s)) return false;
    const r = clean(c, 'date');
    return r.ok || /연도|순서|달력/.test(r.reason);
  };
  if (share(dateish) >= 0.7) return make('date');
  const code = filled.some((c) => typeof c === 'string' && (/^\s*0\d/.test(c) || YEAR_MONTH.test(c)));
  if (!code && share((c) => clean(c, 'number').ok) >= 0.7) return make('number');
  return make('text');
}

const column = (t: Table, c: number) => t.rows.map((r) => r.cells[c]);

function similar(a: string, b: string): boolean {
  if (a.replace(/\D/g, '') !== b.replace(/\D/g, '')) return false; // 전화번호1 / 전화번호2
  if (/[([]/.test(a + b)) return false; // 단위가 다를 수 있음
  const grams = (s: string) => Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2));
  const x = grams(a), y = grams(b);
  if (!x.length || !y.length) return false;
  return (2 * x.filter((g) => y.includes(g)).length) / (x.length + y.length) >= 0.6;
}

const RANK: Record<Match, number> = { manual: 6, recipe: 5, same: 4, synonym: 3, similar: 2, shape: 1 };

/** 여러 표의 열을 비교해 최종 열과 짝을 제안한다. 레시피가 있으면 그 짝을 먼저 쓴다. */
export function propose(tables: Table[], recipe?: Recipe): Plan {
  type Draft = PlanColumn & { names: string[]; aliases: Set<string>; profile: Profile; fixed: boolean };
  const drafts: Draft[] = (recipe?.columns ?? []).map((c, i) => ({
    id: `c${i}`, name: c.name, kind: c.kind, dateOrder: c.dateOrder, use: c.use, sources: [],
    names: [c.name], aliases: new Set(c.aliases.map(norm)), profile: { kind: c.kind, filled: 1, email: false }, fixed: true,
  }));

  for (const t of tables) {
    const mine = t.headers.map((h, c) => ({ h, n: norm(h), p: profile(h, column(t, c)) }));
    const pairs: { col: number; draft: Draft; match: Match }[] = [];
    mine.forEach((m, col) => {
      for (const d of drafts) {
        const compatible = !m.p.filled || !d.profile.filled || m.p.kind === d.profile.kind;
        const names = d.names.map(norm);
        const only = (test: (p: Profile) => boolean) =>
          test(m.p) && test(d.profile) && mine.filter((x) => test(x.p)).length === 1 && drafts.filter((x) => test(x.profile)).length === 1;
        const match: Match | null =
          d.aliases.has(m.n) ? 'recipe'
          : m.h.startsWith(UNNAMED) ? (compatible && names.includes(m.n) ? 'shape' : null)
          : names.includes(m.n) ? 'same'
          : !compatible ? null
          : names.some((x) => SYNONYMS.some((g) => g.has(x) && g.has(m.n))) ? 'synonym'
          : names.some((x) => similar(x, m.n)) ? 'similar'
          : only((p) => p.kind === 'phone') || only((p) => p.email) ? 'shape'
          : only((p) => p.kind === 'date') && [m.n, ...names].some((x) => GENERIC_DATE.has(x)) ? 'shape'
          : null;
        if (match) pairs.push({ col, draft: d, match });
      }
    });
    pairs.sort((a, b) => RANK[b.match] - RANK[a.match]);
    const taken = new Set<number>(), used = new Set<Draft>();
    for (const { col, draft, match } of pairs) {
      if (taken.has(col) || used.has(draft)) continue;
      taken.add(col); used.add(draft);
      draft.sources.push({ table: t.id, col, match });
      draft.names.push(mine[col].h);
      if (!draft.profile.filled) draft.profile = mine[col].p;
    }
    mine.forEach((m, col) => {
      if (taken.has(col)) return;
      drafts.push({
        id: `c${drafts.length}`, name: m.h, kind: m.p.kind, use: true, names: [m.h], aliases: new Set(), profile: m.p, fixed: false,
        sources: [{ table: t.id, col, match: 'same' }],
      });
    });
  }

  const byId = new Map(tables.map((t) => [t.id, t]));
  const valuesOf = (d: PlanColumn) => d.sources.flatMap((s) => column(byId.get(s.table)!, s.col));
  const columns = drafts.filter((d) => d.sources.length).map((d): PlanColumn => {
    const out: PlanColumn = { id: d.id, name: d.name, kind: d.kind, dateOrder: d.dateOrder, use: d.use, sources: d.sources };
    if (!d.fixed) {
      const count = new Map<string, number>();
      for (const n of d.names.slice(1)) count.set(n, (count.get(n) ?? 0) + 1);
      count.set(d.names[0], (count.get(d.names[0]) ?? 0) + 1);
      out.name = [...count].sort((a, b) => b[1] - a[1] || d.names.indexOf(a[0]) - d.names.indexOf(b[0]))[0][0];
      out.kind = profile(d.names.join(''), valuesOf(d)).kind;
    }
    const sequence = out.sources.length > 1 && SEQUENCE.has(norm(out.name)) && d.sources.every((s) => {
      const v = column(byId.get(s.table)!, s.col).filter((c) => !isBlank(c));
      return v.length > 1 && v.every((c, i) => Number(show(c)) === i + 1);
    });
    if (sequence) { out.sequence = true; if (!d.fixed) out.use = false; }
    return out;
  });

  // 최종 열 이름은 겹치지 않게
  const seen = new Set<string>();
  for (const c of columns) {
    const base = c.name;
    for (let i = 2; seen.has(c.name); i++) c.name = `${base} (${i})`;
    seen.add(c.name);
  }
  return { columns, keyColumn: proposeKey(columns, tables, recipe) };
}

function proposeKey(columns: PlanColumn[], tables: Table[], recipe?: Recipe): string | null {
  if (recipe) return columns.find((c) => c.name === recipe.keyColumn && c.use)?.id ?? null;
  // 완전히 같은 행은 어차피 하나로 줄어드니 빼고 센다
  const used = columns.filter((c) => c.use);
  const rows = new Map<string, string[]>();
  for (const t of tables) {
    const cols = used.map((c) => c.sources.find((s) => s.table === t.id)?.col ?? -1);
    for (const r of t.rows) {
      const cells = cols.map((c, i) => {
        const raw = c < 0 ? null : r.cells[c];
        const res = clean(raw, used[i].kind);
        return show(res.ok ? res.value : raw);
      });
      rows.set(JSON.stringify(cells), cells);
    }
  }
  const good = used.filter((c, i) => {
    if (!(c.kind === 'phone' || (c.kind === 'text' && /번호|코드|id$|이메일|메일|email/.test(norm(c.name))))) return false;
    const v = [...rows.values()].map((r) => r[i]).filter(Boolean);
    return rows.size > 1 && v.length >= rows.size * 0.8 && new Set(v).size >= v.length * 0.8;
  });
  return (good.find((c) => c.kind === 'text') ?? good[0])?.id ?? null;
}

/** 지금 짝을 다음 달에도 쓸 수 있게 열 이름 기준 규칙으로 바꾼다. 데이터 값은 담지 않는다. */
export function toRecipe(plan: Plan, tables: Table[]): Recipe {
  const byId = new Map(tables.map((t) => [t.id, t]));
  return {
    version: 1,
    columns: plan.columns.map((c) => ({
      name: c.name, kind: c.kind, ...(c.dateOrder && { dateOrder: c.dateOrder }), use: c.use,
      aliases: [...new Set(c.sources.flatMap((s) => byId.get(s.table)?.headers[s.col] ?? []))],
    })),
    keyColumn: plan.columns.find((c) => c.id === plan.keyColumn)?.name ?? null,
  };
}

/** 밖에서 들어온 JSON 이 레시피가 맞는지 확인한다. */
export function parseRecipe(text: string): Recipe {
  const bad = new Error('엑셀 합치기 레시피 파일이 아니에요.');
  let r: Recipe;
  try { r = JSON.parse(text); } catch { throw bad; }
  const kinds: Kind[] = ['text', 'number', 'date', 'phone'];
  const valid = r?.version === 1 && Array.isArray(r.columns) && r.columns.every((c) =>
    typeof c?.name === 'string' && kinds.includes(c.kind) && typeof c.use === 'boolean' &&
    (c.dateOrder === undefined || (['ymd', 'mdy', 'dmy', undefined].includes(c.dateOrder?.short) && ['mdy', 'dmy', undefined].includes(c.dateOrder?.long))) &&
    Array.isArray(c.aliases) && c.aliases.every((a) => typeof a === 'string'));
  if (!valid || !(r.keyColumn === null || typeof r.keyColumn === 'string')) throw bad;
  return r;
}
