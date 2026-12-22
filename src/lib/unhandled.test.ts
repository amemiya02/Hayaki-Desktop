// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { BackendError_Kind, BackendErrorSchema } from "./anki/proto/anki/backend_pb";
import { CoreError } from "./anki/transport";
import { reportUnhandled } from "./unhandled";

it("tells about a failed change nobody waited for, and not about an interrupted one", () => {
  const target = new EventTarget();
  const stop = reportUnhandled(target);
  const fails = (reason: unknown) => target.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
  const error = (kind: BackendError_Kind) => new CoreError(create(BackendErrorSchema, { kind, message: "disk full" }));
  fails(error(BackendError_Kind.INTERRUPTED));
  fails(new Error("a plugin's own"));
  expect(toast.error).not.toHaveBeenCalled();
  fails(error(BackendError_Kind.DB_ERROR));
  expect(toast.error).toHaveBeenCalledWith("disk full", expect.anything());
  stop();
  fails(error(BackendError_Kind.DB_ERROR));
  expect(toast.error).toHaveBeenCalledTimes(1);
});
