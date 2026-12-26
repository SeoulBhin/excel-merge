/** 날짜 셀. 시간대 문제를 피하려고 Date 대신 글자로 들고 다닌다: "2026-12-01" 또는 "2026-12-01 14:30" */
export interface DateCell { date: string }
export type Cell = string | number | boolean | null | DateCell;

export type Kind = 'text' | 'number' | 'date' | 'phone';
/** 사람이 정해 준 날짜 읽는 순서. 26.12.01(short)과 3/4/2026(long)은 서로 다른 문제라 따로 정한다 */
export interface DateOrder { short?: 'ymd' | 'mdy' | 'dmy'; long?: 'mdy' | 'dmy' }

/** 파일에서 읽은 그대로의 시트. rows[i].row 는 엑셀에 보이는 줄 번호(1부터) */
export interface Sheet {
  id: string;
  file: string;
  sheet: string;
  hidden: boolean;
  rows: { row: number; cells: Cell[] }[];
  notes: string[];
  /** 가로로 병합된 칸이 있는 줄 번호. 두 줄짜리 열 이름을 알아보는 데 쓴다 */
  mergedRows: number[];
}

export interface TableRow { row: number; cells: Cell[] }

export interface Table {
  id: string;
  file: string;
  sheet: string;
  hidden: boolean;
  /** 열 이름이 있는 엑셀 줄 번호. 0 이면 열 이름 줄이 없는 표 */
  headerRow: number;
  headers: string[];
  rows: TableRow[];
  notes: string[];
  /** 열 이름 줄이나 단위를 잘못 짚었을 수 있어 사람이 봐야 하면 true */
  uncertain: boolean;
}

export type Match = 'recipe' | 'same' | 'synonym' | 'similar' | 'shape' | 'manual';
export interface Source { table: string; col: number; match: Match }

export interface PlanColumn {
  id: string;
  name: string;
  kind: Kind;
  /** 순서가 불분명한 날짜를 어떻게 읽을지. 정하지 않은 쪽은 확인할 목록으로 보낸다 */
  dateOrder?: DateOrder;
  /** false 면 결과에 넣지 않는다 */
  use: boolean;
  /** 1, 2, 3… 처럼 파일마다 새로 매긴 줄 번호. 중복을 비교할 때 보지 않는다 */
  sequence?: boolean;
  sources: Source[];
}

export interface Plan {
  columns: PlanColumn[];
  /** 이 열이 같은데 다른 칸이 다르면 중복 의심. null 이면 보지 않음 */
  keyColumn: string | null;
}

export interface Recipe {
  version: 1;
  columns: { name: string; kind: Kind; dateOrder?: DateOrder; use: boolean; aliases: string[] }[];
  keyColumn: string | null;
}

export interface Origin { table: string; file: string; sheet: string; row: number }

export interface Change {
  origin: Origin;
  column: string;
  before: Cell;
  after: Cell;
  rule: string;
}

export interface OutRow { key: string; origin: Origin; cells: Cell[]; changed: number[] }

export type ReviewType = 'value' | 'total' | 'conflict';
export interface ReviewRow extends OutRow {
  type: ReviewType;
  /** 문제가 있는 최종 열 번호와 이유 */
  problems: { col: number; reason: string }[];
  /** 중복 의심일 때 같은 묶음 표시 */
  group?: string;
}

export interface DuplicateRow { row: OutRow; sameAs: Origin }

/**
 * 사람이 확인할 행에 내린 결정. edits 는 최종 열 번호 → 새 값이고 다른 결정과 함께 남는다.
 * accept 는 본 문제만 통과시킨다. 날짜를 그대로 넣기로 해도 중복 의심은 따로 다시 묻는다.
 */
export interface Decision { drop?: boolean; accept?: ReviewType[]; edits?: Record<number, string> }
export type Decisions = Record<string, Decision>;

export interface MergeResult {
  columns: { name: string; kind: Kind }[];
  rows: OutRow[];
  duplicates: DuplicateRow[];
  review: ReviewRow[];
  dropped: OutRow[];
  changes: Change[];
  inputRows: number;
}

export type Progress = (step: string, done: number, total: number) => void;
