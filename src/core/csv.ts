export interface Csv { rows: string[][]; badQuotes: number; longCells: number }

/** 줄마다 개수가 가장 고른 기호를 구분자로 고른다. 옵션 칸의 "빨강;L;면" 에 속지 않게 */
function pickDelimiter(text: string): string {
  const lines = text.slice(0, 200_000).split(/\r\n|\n|\r/).filter((l) => l.trim()).slice(0, 50).map((l) => l.replace(/"[^"]*"/g, ''));
  let best = ',', bestScore = 0;
  for (const d of [',', '\t', ';', '|']) {
    const counts = new Map<number, number>();
    for (const l of lines) { const n = l.split(d).length - 1; if (n) counts.set(n, (counts.get(n) ?? 0) + 1); }
    const score = Math.max(0, ...counts.values());
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

/** CSV 를 읽는다. 짝이 안 맞는 따옴표는 글자로 보고, 뒤의 행을 삼키지 않는다. */
export function parseCsv(text: string): Csv {
  const sep = /^sep=(.)\r?\n/i.exec(text);
  const d = sep?.[1] ?? pickDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [], at = sep ? sep[0].length : 0, badQuotes = 0, longCells = 0;
  const quoted = /"([^"]*(?:""[^"]*)*)"/y;
  const newline = /\r\n|\n|\r/y;
  const ends = (i: number) => i >= text.length || text[i] === d || text[i] === '\n' || text[i] === '\r';
  while (at < text.length) {
    let cell: string | null = null;
    if (text[at] === '"') {
      quoted.lastIndex = at;
      const m = quoted.exec(text);
      if (m && ends(quoted.lastIndex)) {
        cell = m[1].replace(/""/g, '"');
        at = quoted.lastIndex;
        if ((cell.match(/\n|\r(?!\n)/g)?.length ?? 0) > 3) longCells++;
      } else badQuotes++;
    }
    if (cell === null) {
      const from = at;
      while (!ends(at)) at++;
      cell = text.slice(from, at);
    }
    row.push(cell);
    if (text[at] === d) {
      at++;
      if (at >= text.length) row.push('');
      continue;
    }
    newline.lastIndex = at;
    if (newline.test(text)) at = newline.lastIndex;
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return { rows, badQuotes, longCells };
}
