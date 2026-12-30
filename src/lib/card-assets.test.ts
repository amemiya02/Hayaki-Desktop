// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it } from "vitest";

const script = import.meta.glob<string>("/node_modules/mathjax/es5/tex-chtml-full.js", { query: "?raw", import: "default", eager: true });
const extensions = Object.keys(import.meta.glob("/node_modules/mathjax/es5/input/tex/extensions/*.js")).map((path) => path.match(/([\w-]+)\.js$/)![1]);

it("the MathJax script the card page loads holds every TeX extension", () => {
  const [text] = Object.values(script);
  const held = [...text.matchAll(/\bpreLoad\(([^)]*)\)/g)].flatMap(([, list]) => [...list.matchAll(/"\[tex\]\/([\w-]+)"/g)].map(([, name]) => name));
  expect(extensions).toContain("mhchem");
  expect(
    extensions.filter((name) => !held.includes(name)),
    "\\require and autoload would fetch these from the card page's own folder: copy them in scripts/card-assets.mjs.",
  ).toEqual([]);
});
