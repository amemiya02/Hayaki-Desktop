// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Each Rating's word, key and signal colour, in answer-button order (Again, Hard, Good, Easy). */
import { tr } from "@/lib/i18n";
import { Rating } from "@/lib/study/session";

export const RATINGS = [
  { rating: Rating.AGAIN, key: "1", label: () => tr("studying-again"), text: "text-again", tone: "var(--answer-again)" },
  { rating: Rating.HARD, key: "2", label: () => tr("studying-hard"), text: "text-hard", tone: "var(--answer-hard)" },
  { rating: Rating.GOOD, key: "3", label: () => tr("studying-good"), text: "text-good", tone: "var(--answer-good)" },
  { rating: Rating.EASY, key: "4", label: () => tr("studying-easy"), text: "text-easy", tone: "var(--answer-easy)" },
] as const;
