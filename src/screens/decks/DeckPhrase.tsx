// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactNode } from "react";

import { plainText } from "@/lib/i18n";

/**
 * A button's words around a Deck's name, on one line. `text` still holds its
 * `{deck}`. A long name is cut; the words stay whole, for in Japanese the verb
 * comes last. `children` follow them. Hayaki's own strings all read left to right.
 */
export function DeckPhrase({ text, deck, children }: { text: string; deck: string; children?: ReactNode }) {
  const [before, after] = plainText(text).split("{deck}");
  return (
    <span dir="ltr" className="flex min-w-0 whitespace-pre">
      <span className="shrink-0">{before}</span>
      <span className="truncate">{deck}</span>
      <span className="shrink-0">
        {after}
        {children}
      </span>
    </span>
  );
}
