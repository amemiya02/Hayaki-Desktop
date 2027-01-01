// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { Children, type ReactElement, type ReactNode, type Ref } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

import { Dialog, fadeQuick, ProgressDialog } from "./ui";

/** The refs that the box and the scrim of a dialog end up with. */
const given: Record<string, unknown> = {};

// No tests have a page, so Radix's parts are stood in for, but for how its portal hands on a ref.
vi.mock("radix-ui", async (original) => {
  const real = await original<typeof import("radix-ui")>();
  const part = (name: string) => (props: { ref?: Ref<HTMLElement>; children?: ReactNode }) => {
    given[name] = props.ref;
    return <div data-part={name}>{props.children}</div>;
  };
  const text = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const Portal = ({ children }: { children: ReactNode }) => Children.map(children, (child) => <real.Slot.Root ref={() => undefined}>{child as ReactElement}</real.Slot.Root>);
  return { ...real, Dialog: { ...real.Dialog, Root: text, Portal, Title: text, Description: text, Close: () => null, Content: part("box"), Overlay: part("scrim") } };
});

vi.mock("./dialog-focus", async (original) => ({ ...(await original<typeof import("./dialog-focus")>()), focusOwner: () => null }));

beforeEach(() => {
  delete given.box;
  delete given.scrim;
});

it.each<[string, ReactElement]>([
  ["a dialog", <Dialog open title="Export" onOpenChange={() => undefined} />],
  ["a progress dialog", <ProgressDialog open title="Syncing" />],
])("%s leaves with a picture of its box and of its scrim", (_, dialog) => {
  renderToStaticMarkup(dialog);
  expect(given.box, "the box").toBe(fadeQuick);
  expect(given.scrim, "the scrim").toBe(fadeQuick);
});
