// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { cn } from "@/components/ui";

/**
 * The mark of the app icon without its tile: the kana は in the text colour,
 * so that it follows Light and Dark, and its vermilion seal. The outlines are
 * those of `docs/assets/app-icon/master.svg` in Hayaki-iOS.
 */
export function HayakiMark({ className }: { className?: string }) {
  return (
    <svg viewBox="167 174 706 706" aria-hidden className={cn("text-ink", className)}>
      <path fill="#E9643E" d="M534 564H666V696A132 132 0 1 1 534 564Z" />
      <path
        fill="currentColor"
        d="M184 226A48 48 0 0 1 280 226V812A48 48 0 0 1 184 812ZM232 344H810A46 46 0 0 1 810 436H232ZM618 226A48 48 0 0 1 714 226V696H618ZM714 696A180 180 0 1 1 534 516V612A84 84 0 1 0 618 696ZM534 516A360 360 0 0 1 845.77 696A48 48 0 0 1 762.63 744A264 264 0 0 0 534 612ZM534 564H666V696H618A84 84 0 0 0 534 612Z"
      />
    </svg>
  );
}
