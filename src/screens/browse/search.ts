// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The search terms Browse offers, as nodes the core turns into text: it does
 * the joining and quoting, so results match Anki exactly.
 */
import type { MessageInitShape } from "@bufbuild/protobuf";

import { cleanLabel } from "@/lib/i18n";
import {
  SearchNode_CardState,
  SearchNode_Flag,
  SearchNode_Group_Joiner,
  SearchNode_Rating,
  type SearchNodeSchema,
} from "@/lib/anki/proto/anki/search_pb";

export type NodeInit = MessageInitShape<typeof SearchNodeSchema>;

/** Wraps a node so the core negates it. */
export function negated(node: NodeInit): NodeInit {
  return { filter: { case: "negated", value: node } };
}

export function parsable(text: string): NodeInit {
  return { filter: { case: "parsableText", value: text } };
}

export function group(nodes: NodeInit[], joiner: "and" | "or" = "and"): NodeInit {
  return {
    filter: {
      case: "group",
      value: { nodes, joiner: joiner === "and" ? SearchNode_Group_Joiner.AND : SearchNode_Group_Joiner.OR },
    },
  };
}

/** The sidebar's search terms, as in `aqt/browser/sidebar/tree.py`. */
export const nodes = {
  dueToday: (): NodeInit => ({ filter: { case: "dueOnDay", value: 0 } }),
  addedToday: (): NodeInit => ({ filter: { case: "addedInDays", value: 1 } }),
  editedToday: (): NodeInit => ({ filter: { case: "editedInDays", value: 1 } }),
  studiedToday: (): NodeInit => ({ filter: { case: "rated", value: { days: 1, rating: SearchNode_Rating.ANY } } }),
  firstReview: (): NodeInit => ({ filter: { case: "introducedInDays", value: 1 } }),
  rescheduled: (): NodeInit => ({
    filter: { case: "rated", value: { days: 1, rating: SearchNode_Rating.BY_RESCHEDULE } },
  }),
  againToday: (): NodeInit => ({ filter: { case: "rated", value: { days: 1, rating: SearchNode_Rating.AGAIN } } }),
  overdue: (): NodeInit =>
    group([
      { filter: { case: "cardState", value: SearchNode_CardState.DUE } },
      negated({ filter: { case: "dueOnDay", value: 0 } }),
    ]),
  cardState: (state: SearchNode_CardState): NodeInit => ({ filter: { case: "cardState", value: state } }),
  /** 0 is no flag, 1 to 7 are the flags. */
  flag: (index: number): NodeInit => ({
    filter: { case: "flag", value: index === 0 ? SearchNode_Flag.NONE : ((SearchNode_Flag.RED + index - 1) as SearchNode_Flag) },
  }),
  deck: (fullName: string): NodeInit => ({ filter: { case: "deck", value: fullName } }),
  notetype: (name: string): NodeInit => ({ filter: { case: "note", value: name } }),
  tag: (fullName: string): NodeInit => ({ filter: { case: "tag", value: fullName } }),
};

/** A search matching the given ids (`cid:1,2,3` or `nid:1,2,3`). */
export function idSearch(kind: "cid" | "nid", ids: readonly bigint[]): string {
  return `${kind}:${ids.join(",")}`;
}

/**
 * Whether a search failed with no rows left from an earlier one: neither a
 * count nor "no matches" would be true of it.
 */
export function foundNothingOut(error: string | null, rows: readonly bigint[] | null): boolean {
  return error !== null && rows?.length === 0;
}

/** Strips Qt accelerators, HTML and trailing ellipses or colons from an Anki label. */
export function plainLabel(text: string): string {
  return cleanLabel(text.replace(/<[^>]+>/g, ""))
    .replace(/\s*[:：]\s*$/u, "")
    .trim();
}
