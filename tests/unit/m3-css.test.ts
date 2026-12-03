import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsxFiles(path));
    else if (entry.name.endsWith(".tsx")) out.push(path);
  }
  return out;
}

describe("m3.css class integrity", () => {
  const css = readFileSync(join(ROOT, "app/m3.css"), "utf8");

  it("defines the visually-hidden .vh helper used by admin views", () => {
    expect(css).toMatch(/\.m3\s+\.vh\b[\s\S]*?position:\s*absolute/);
    expect(css).toMatch(/\.m3\s+\.vh\b[\s\S]*?clip-path:\s*inset\(50%\)/);
  });

  it("hides scrollbars cleanly across the shell and modals while defining .td-hscroll", () => {
    expect(css).toContain("scrollbar-width: none;");
    expect(css).toContain("@supports not (scrollbar-width: none)");
    expect(css).toContain(".m3 .td-hscroll");
  });

  it("defines every static m3a-*, td-*, and vh class referenced in TSX", () => {
    const defined = new Set([...css.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g)].map((m) => m[1]));
    const missing: string[] = [];
    for (const file of [...tsxFiles(join(ROOT, "app")), ...tsxFiles(join(ROOT, "components"))]) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/className="([^"]+)"/g)) {
        for (const cls of m[1].split(/\s+/)) {
          if (/^(m3a-|td-|vh$)/.test(cls) && !defined.has(cls)) {
            missing.push(`${cls} in ${file.slice(ROOT.length + 1)}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
