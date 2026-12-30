// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Where the focus goes as a dialog opens, and as it closes again. */

/**
 * A dialog opens with focus on its first real control, never on the close
 * button: an explicit `autoFocus` or `data-autofocus` wins, then the first
 * field, then the primary action. The text of that field is selected, so typing
 * replaces it; an `autoFocus` field sees to that itself.
 */
export function focusFirstControl(event: Event): void {
  const content = event.currentTarget as HTMLElement | null;
  if (!content) return;
  const pick =
    content.querySelector<HTMLElement>("[data-autofocus], [autofocus]") ??
    content.querySelector<HTMLElement>(
      "input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), [role=radio][aria-checked=true], [contenteditable=true]",
    ) ??
    content.querySelector<HTMLElement>("[data-dialog-footer] button:last-of-type:not([disabled])");
  // Content that is still loading has no control yet: hold focus on the dialog
  // itself rather than the close button.
  event.preventDefault();
  (pick ?? content).focus();
  if (pick instanceof HTMLInputElement) pick.select();
}

/** What has the focus; for an item of a menu, which closes, the button the menu hangs from. */
export function focusOwner(): Element | null {
  let owner = document.activeElement;
  for (let menu = owner?.closest("[role=menu]"); menu; menu = owner?.closest("[role=menu]")) {
    owner = document.getElementById(menu.getAttribute("aria-labelledby") ?? "");
  }
  return owner;
}

/**
 * Gives the focus back to `before`, which had it when the dialog that has now
 * closed opened. While another dialog is still open the focus stays in that
 * one: the page behind it must not hear the keys. Nothing scrolls for it, as
 * what gets the focus may be taller than the view: Decks' outline is.
 */
export function returnFocus(before: Element | null): void {
  // Another dialog may have opened and taken it.
  if (document.activeElement !== document.body) return;
  // The last one lies on top.
  const open = [...document.querySelectorAll<HTMLElement>("[role=dialog]")].at(-1);
  const home = document.querySelector<HTMLElement>("[data-focus-home]");
  const back = open ? open.contains(before) : !(home && before instanceof HTMLButtonElement);
  if (back && before instanceof HTMLElement) before.focus({ preventScroll: true });
  if (document.activeElement === document.body) (open ?? home)?.focus({ preventScroll: true });
}
