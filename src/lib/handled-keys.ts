// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Key events whose default was cancelled, though nothing on the page used the key. */
const passedOn = new WeakSet<Event>();

/** For one that cancels a key without using it: the web view's own shortcuts, and Escape while a tooltip shows. */
export function passOn(e: Event): void {
  passedOn.add(e);
}

/**
 * Whether something on the page already used this key: Radix closing a menu, a
 * field, another handler. Key handlers test this rather than `defaultPrevented`.
 */
export function handledByPage(e: Event): boolean {
  return e.defaultPrevented && !passedOn.has(e);
}
