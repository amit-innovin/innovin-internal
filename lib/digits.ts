// Cells for a rolling number. Keys count from the right so a column keeps its identity when the
// number gains digits (9 -> 10 leaves the units column where it was).
const fmt = new Intl.NumberFormat("en-IN");

export function digitCells(value: number): { key: string; char: string; digit: number | null }[] {
  const chars = [...fmt.format(value)];
  let d = 0, s = 0;
  return chars.reverse().map((char) => {
    const digit = /\d/.test(char) ? Number(char) : null;
    return { key: digit === null ? `s${s++}` : `d${d++}`, char, digit };
  }).reverse();
}
