// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The scope bar's clauses. Each pop-up owns one
 * kind of top-level term in the search, such as `deck:…` or `is:…`, and
 * choosing in it replaces that term and keeps the rest. An exclusion typed
 * into the search (`-is:suspended`) is not a pop-up's choice: it stays
 * whatever the pop-up chooses. The text is read in the form the core writes
 * it (`buildSearchString`): terms joined by spaces, `OR` in capitals, groups
 * in parentheses, quoted terms whole.
 */

export type ClauseKind = "deck" | "notetype" | "state" | "flag" | "added" | "edited" | "rated" | "introduced" | "resched" | "dueToday" | "overdue";

/** The clause kinds grouped under the Today pop-up. */
export const TODAY_KINDS: readonly ClauseKind[] = ["dueToday", "edited", "rated", "introduced", "resched", "overdue"];

const STATES = new Set(["new", "learn", "review", "due", "suspended", "buried", "buried-manually", "buried-sibling"]);

/** The Overdue search as the core writes it (`nodes.overdue()`). */
export const OVERDUE = "(is:due -prop:due=0)";

/**
 * Splits a search into its top-level terms, keeping quoted text and groups
 * whole. Returns null when the top level has an OR: its terms do not stand
 * alone, so a clause can only be added to the whole.
 */
export function topLevelTerms(search: string): string[] | null {
  const terms: string[] = [];
  let term = "";
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < search.length; i++) {
    const c = search[i];
    if (c === "\\" && i + 1 < search.length) {
      term += c + search[++i];
      continue;
    }
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "(") depth++;
    else if (!quoted && c === ")") depth = Math.max(0, depth - 1);
    if (!quoted && depth === 0 && /\s/.test(c)) {
      if (term) terms.push(term);
      term = "";
      continue;
    }
    term += c;
  }
  if (term) terms.push(term);
  return terms.some((t) => t.toUpperCase() === "OR") ? null : terms;
}

/** A term without its negation and outer quotes, and whether it was negated. */
function bare(term: string): { text: string; negated: boolean } {
  let text = term;
  let negated = false;
  if (text.startsWith("-") && text.length > 1) {
    negated = true;
    text = text.slice(1);
  }
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1);
  return { text, negated };
}

/** Which pop-up a top-level term belongs to, if any. */
export function kindOf(term: string): ClauseKind | null {
  if (term === OVERDUE) return "overdue";
  const { text } = bare(term);
  const lower = text.toLowerCase();
  if (lower.startsWith("deck:") || lower.startsWith("did:")) return "deck";
  if (lower.startsWith("note:") || lower.startsWith("mid:")) return "notetype";
  if (lower.startsWith("is:") && STATES.has(lower.slice(3))) return "state";
  if (lower.startsWith("flag:")) return "flag";
  if (lower.startsWith("added:")) return "added";
  if (lower.startsWith("edited:")) return "edited";
  if (lower.startsWith("rated:")) return "rated";
  if (lower.startsWith("introduced:")) return "introduced";
  if (lower.startsWith("resched:")) return "resched";
  if (lower === "prop:due=0") return "dueToday";
  return null;
}

/**
 * Whether a term is one its pop-up could have chosen, and so one a choice
 * there replaces: a term of its kind that is not negated, and Flag's Any Flag
 * (`-flag:0`), the one negated choice a pop-up offers.
 */
function ownedBy(term: string, kind: ClauseKind): boolean {
  if (kindOf(term) !== kind) return false;
  const { text, negated } = bare(term);
  return !negated || (kind === "flag" && text.toLowerCase() === "flag:0");
}

export interface Clause {
  kind: ClauseKind;
  /** The term as written in the search. */
  term: string;
  negated: boolean;
  /** One of the pop-up's own choices, which the next choice there replaces; false for an exclusion it keeps. */
  owned: boolean;
  /** What follows the keyword, unescaped: a Deck name, `new`, `3`. */
  value: string;
}

/** Undoes the core's escapes (`\*`, `\_`, `\"`, `\\`, `\:`) for display and comparison. */
export function unescape(text: string): string {
  return text.replace(/\\(.)/g, "$1");
}

/**
 * The top-level term of a kind, read for the pop-up's label and check mark:
 * the first the pop-up could have chosen, else the first exclusion of its kind.
 */
export function clauseOf(search: string, kind: ClauseKind): Clause | null {
  const terms = topLevelTerms(search);
  if (!terms) return null;
  const term = terms.find((t) => ownedBy(t, kind)) ?? terms.find((t) => kindOf(t) === kind);
  if (term === undefined) return null;
  const { text, negated } = bare(term);
  const colon = text.indexOf(":");
  return { kind, term, negated, owned: ownedBy(term, kind), value: kind === "overdue" ? "" : unescape(text.slice(colon + 1)) };
}

/**
 * The search with its pop-up's terms of `kind` replaced by `clause`, or
 * removed when `clause` is null (Any). Exclusions of the kind stay. A new
 * clause takes the place of the first term it replaces, or goes at the end.
 * With an OR at the top level the whole search is kept and the clause added
 * to it.
 */
export function withClause(search: string, kind: ClauseKind, clause: string | null): string {
  const terms = topLevelTerms(search.trim());
  if (!terms) {
    if (!clause) return search.trim();
    return `(${search.trim()}) ${clause}`;
  }
  const out: string[] = [];
  let placed = clause === null;
  for (const term of terms) {
    if (!ownedBy(term, kind)) {
      out.push(term);
    } else if (!placed) {
      out.push(clause!);
      placed = true;
    }
  }
  if (!placed) out.push(clause!);
  return out.join(" ");
}

/** Removes every owned clause of any kind in `kinds` from the search. */
export function withoutClauses(search: string, kinds: readonly ClauseKind[]): string {
  return kinds.reduce((current, kind) => withClause(current, kind, null), search);
}

/** Formats one or more active scope values as "first" or "first +N". */
export function multiValue(values: readonly string[]): string | undefined {
  if (values.length === 0) return undefined;
  return values.length === 1 ? values[0] : `${values[0]} +${values.length - 1}`;
}
