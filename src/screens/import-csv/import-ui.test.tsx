// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ImportResponse_LogSchema, ImportResponse_NoteSchema, ImportResponseSchema } from "@/lib/anki/proto/anki/import_export_pb";

import { ImportLog } from "./ImportLog";

const note = (nid: bigint, fields: string[]) => create(ImportResponse_NoteSchema, { id: { nid }, fields });

describe("ImportLog", () => {
  it("uses the report status line and SettingsSection group with secondary Show buttons", () => {
    const clean = create(ImportResponseSchema, {
      log: create(ImportResponse_LogSchema, {
        foundNotes: 2,
        new: [note(1n, ["Front", "Back"]), note(2n, ["A", "B"])],
      }),
    });
    const html = renderToStaticMarkup(<ImportLog response={clean} onBrowse={() => undefined} />);
    expect(html).toContain("lucide-circle-check");
    expect(html).toContain("bg-group");
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain("border-line bg-surface");
    expect(html).toContain("h-7");
    expect(html).not.toContain("gap-6");

    const withFailed = create(ImportResponseSchema, {
      log: create(ImportResponse_LogSchema, {
        foundNotes: 2,
        new: [note(1n, ["Front", "Back"])],
        emptyFirstField: [note(2n, ["", "Back"])],
      }),
    });
    const failedHtml = renderToStaticMarkup(<ImportLog response={withFailed} onBrowse={() => undefined} inDialog />);
    expect(failedHtml).toContain("lucide-circle-alert");
    expect(failedHtml).toContain("rounded-[10px]");
    expect(failedHtml).toContain("flex flex-col gap-4");
  });
});
