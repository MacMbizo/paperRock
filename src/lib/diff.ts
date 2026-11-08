export interface DiffLine {
  type: "same" | "add" | "del";
  text: string;
}

/** Line diff (longest common subsequence). Notes are small, so the O(n*m) table is fine; capped to stay responsive. */
export function lineDiff(a: string, b: string, maxLines = 3000): DiffLine[] {
  const x = a.split("\n");
  const y = b.split("\n");
  if (x.length > maxLines || y.length > maxLines) {
    return [...x.map((text) => ({ type: "del" as const, text })), ...y.map((text) => ({ type: "add" as const, text }))];
  }
  const n = x.length;
  const m = y.length;
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ type: "same", text: x[i] });
      i++;
      j++;
    } else if (t[i + 1][j] >= t[i][j + 1]) out.push({ type: "del", text: x[i++] });
    else out.push({ type: "add", text: y[j++] });
  }
  while (i < n) out.push({ type: "del", text: x[i++] });
  while (j < m) out.push({ type: "add", text: y[j++] });
  return out;
}

export const changed = (d: DiffLine[]) => d.some((l) => l.type !== "same");
