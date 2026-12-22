// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

/**
 * The compiler reports what a file declares and never uses, but not what it
 * exports and nobody imports, nor words nobody shows. A redesign left more
 * than six hundred such lines behind; these tests name the next ones.
 */
const files = import.meta.glob<string>(["/src/**/*.{ts,tsx}", "!/src/lib/anki/generated/**", "!/src/lib/anki/proto/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const isTest = (path: string) => /\.test\.tsx?$/.test(path);

/** The file an import names, or null for a package. */
function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = `/src/${spec.slice(2)}`;
  else if (spec.startsWith(".")) base = new URL(spec, `file://${from}`).pathname;
  else return null;
  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base].find((path) => path in files) ?? null;
}

/** For each file, the names other files import from it, tests aside; "*" when a file is imported whole. */
function importedNames(): Map<string, Set<string>> {
  const imported = new Map<string, Set<string>>();
  const add = (from: string, spec: string, name: string) => {
    const file = resolve(from, spec);
    if (file) imported.set(file, (imported.get(file) ?? new Set()).add(name));
  };
  for (const [path, text] of Object.entries(files)) {
    if (isTest(path)) continue;
    for (const [, clause, spec] of text.matchAll(/(?:import|export)\s+(?:type\s+)?([^;"']*?)\s*from\s*["']([^"']+)["']/g)) {
      if (clause.includes("*")) add(path, spec, "*");
      for (const part of clause.match(/\{([\s\S]*)\}/)?.[1].split(",") ?? []) {
        const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (name) add(path, spec, name);
      }
    }
    for (const [, spec] of text.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) add(path, spec, "*");
  }
  return imported;
}

describe("nothing is left behind", () => {
  it("every export is used by the app, not only by its tests", () => {
    const imported = importedNames();
    const unused: string[] = [];
    for (const [path, text] of Object.entries(files)) {
      const names = imported.get(path);
      if (isTest(path) || names?.has("*")) continue;
      for (const [, name] of text.matchAll(/^export (?:async )?(?:const|let|function\*?|class|interface|type|enum) ([\w$]+)/gm)) {
        // Used in its own file: exported for a test or a reader, and alive.
        const alive = names?.has(name) || (text.match(new RegExp(`(?<![\\w$])${name.replace("$", "\\$")}(?![\\w$])`, "g")) ?? []).length > 1;
        if (!alive) unused.push(`${path}: ${name}`);
      }
    }
    expect(unused, "Delete these, with their tests, or use them.").toEqual([]);
  });

  it("every string Hayaki adds is shown somewhere", () => {
    // Every word the app's code quotes, read once; the tables' own keys are not uses.
    const quoted = new Set<string>();
    /** Families looked up by a computed name, such as `settings.${appearance}`. */
    const families = new Set<string>();
    const tables: [string, string][] = [];
    for (const [path, raw] of Object.entries(files)) {
      if (isTest(path)) continue;
      const table = /^\/src\/lib\/strings(\.ts$|\/)/.test(path);
      if (table) tables.push([path, raw]);
      const text = table ? raw.replace(/^ {2,4}"?[\w.]+"?:.*$/gm, "") : raw;
      for (const [, , word] of text.matchAll(/(["'`])([\w.]+)(?=\1)/g)) quoted.add(word);
      for (const [, family] of text.matchAll(/`([\w.]+)\.\$\{/g)) families.add(family);
    }
    const unused: string[] = [];
    for (const [path, text] of tables) {
      const english = text.match(/\ben(?::| =)\s*\{([\s\S]*?)\n {0,2}\}/)?.[1] ?? "";
      const keys = [...english.matchAll(/^ {2,4}"?([\w.]+)"?:/gm)].map(([, key]) => key);
      expect(keys.length, `no strings found in ${path}`).toBeGreaterThan(0);
      for (const key of keys) {
        if (!quoted.has(key) && !families.has(key.slice(0, Math.max(0, key.lastIndexOf("."))))) unused.push(`${path}: ${key}`);
      }
    }
    expect(unused, "Delete these from every language, or show them.").toEqual([]);
  });
});
