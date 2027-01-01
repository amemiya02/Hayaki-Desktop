// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The plugin manager: what is installed, each plugin's permissions, turning
 * plugins on and off, uninstalling, and installing from a folder or a .zip
 * after the person reviews what the plugin asks for.
 */
import { open } from "@tauri-apps/plugin-dialog";
import { FileArchive, FolderOpen, MoreHorizontal, Puzzle, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { confirm } from "@/components/confirm";
import { EmptyState } from "@/components/empty-state";
import { groupBox } from "@/components/settings";
import { PopUpButton } from "@/components/toolbar";
import { Button, cn, Dialog, IconButton, LoadError, Menu, MenuContent, MenuItem, MenuTrigger, Spinner, Switch } from "@/components/ui";
import { errorMessage } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { cancelPlugin, commitPlugin, stagePlugin } from "@/lib/plugins/api";
import { FROZE, refreshPlugins, setEnabled, uninstall, usePlugins } from "@/lib/plugins/host";
import type { InstalledPlugin, StagedPlugin } from "@/lib/plugins/types";
import { tp } from "@/lib/strings/plugins";
import { ToolbarItems } from "@/shell/toolbar-slot";

import { PermissionChips, PermissionList } from "./meta";

function PluginRow({ plugin }: { plugin: InstalledPlugin }) {
  const [busy, setBusy] = useState(false);
  const m = plugin.manifest;
  const name = m?.name ?? plugin.id;
  const problem = plugin.error ?? plugin.failed;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: tp("uninstallTitle", { name }),
      message: tp("uninstallMessage"),
      confirm: tp("uninstall"),
      danger: true,
    });
    if (ok) await run(() => uninstall(plugin.id));
  };

  return (
    <li className="flex min-h-[44px] items-start gap-3 px-(--row-inset) py-2.5">
      <Puzzle aria-hidden className="mt-[3px] size-4 shrink-0 text-ink-2" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-control font-medium text-ink">{name}</span>
          {m && <span className="tabular shrink-0 text-caption text-ink-3">{m.version}</span>}
          {m?.author && <span className="truncate text-caption text-ink-3">{tp("byAuthor", { author: m.author })}</span>}
        </div>
        {m?.description && <p className="mt-0.5 text-caption text-ink-2">{m.description}</p>}
        {problem && (
          <div role="status" className="mt-2 flex items-start gap-1.5 text-caption text-danger">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="selectable min-w-0">
              {plugin.failed === FROZE && !plugin.error ? (
                <span className="font-medium">{tp("frozeLabel")}</span>
              ) : (
                <>
                  <span className="font-medium">{plugin.error ? tp("invalid") : tp("failed")}</span>
                  {": "}
                  {problem}
                </>
              )}
              {!plugin.error && <span className="block text-caption text-ink-3">{tp("failedHint")}</span>}
            </span>
          </div>
        )}
        {m && (
          <div className="mt-2">
            <PermissionChips manifest={m} />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {m && (
          <Switch
            label={tp("enable", { name })}
            checked={plugin.enabled && !plugin.failed}
            disabled={busy}
            onChange={(on) => void run(() => setEnabled(plugin.id, on))}
          />
        )}
        <Menu>
          <MenuTrigger asChild>
            <IconButton label={tp("actions", { name })} size="sm" disabled={busy}>
              <MoreHorizontal />
            </IconButton>
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem danger onSelect={() => void remove()}>
              <Trash2 />
              {tp("uninstall")}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </li>
  );
}

function InstallDialog({ staged, onDone }: { staged: StagedPlugin | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const m = staged?.manifest;

  const close = (install: boolean) => {
    if (!staged || busy) return;
    if (!install) {
      void cancelPlugin(staged.token).catch(() => undefined);
      onDone();
      return;
    }
    setBusy(true);
    commitPlugin(staged.token)
      .then(async (manifest) => {
        await refreshPlugins();
        toast.success(tp("installed", { name: manifest.name }));
        onDone();
      })
      .catch((error) => toast.error(tp("installFailed"), { description: errorMessage(error) }))
      .finally(() => setBusy(false));
  };

  const meta = m ? [tp("version", { version: m.version }), m.author && tp("byAuthor", { author: m.author })].filter(Boolean).join(" · ") : "";

  return (
    <Dialog
      open={!!staged}
      onOpenChange={(o) => !o && close(false)}
      title={m ? tp(staged.replaces ? "updateTitle" : "installTitle", { name: m.name }) : ""}
      description={meta}
      width={480}
      footer={
        <>
          <Button onClick={() => close(false)} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => close(true)} disabled={busy}>
            {busy && <Spinner className="size-3.5" />}
            {staged?.replaces ? tp("update") : tp("install")}
          </Button>
        </>
      }
    >
      {m && (
        <div className="space-y-3 pb-1">
          {m.description && <p className="text-control text-ink">{m.description}</p>}
          {staged.replaces && <p className="text-caption text-ink-3">{tp("updateFrom", { version: staged.replaces.version })}</p>}
          {staged.replaces && staged.replaces.author !== m.author && (
            <p role="alert" className="flex items-start gap-1.5 text-control text-danger">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {tp("authorChanged", { from: staged.replaces.author || tp("noAuthor"), to: m.author || tp("noAuthor") })}
              </span>
            </p>
          )}
          <div>
            <div className="mb-1.5 text-caption font-semibold text-ink-2">{tp("asksTo")}</div>
            <PermissionList manifest={m} previous={staged.replaces} />
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function PluginsScreen() {
  const { installed, paused, status, error } = usePlugins();
  const [staged, setStaged] = useState<StagedPlugin | null>(null);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    void refreshPlugins();
  }, []);

  const choose = async (kind: "folder" | "zip") => {
    if (choosing) return;
    setChoosing(true);
    try {
      const picked = await open(
        kind === "folder" ? { directory: true, multiple: false } : { multiple: false, filters: [{ name: tp("zipFilter"), extensions: ["zip"] }] },
      );
      if (typeof picked === "string") setStaged(await stagePlugin(picked));
    } catch (err) {
      toast.error(tp("installFailed"), { description: errorMessage(err) });
    } finally {
      setChoosing(false);
    }
  };

  const toolbar = (
    <ToolbarItems>
      <Menu>
        <MenuTrigger asChild>
          <PopUpButton value={tp("install")} disabled={choosing} aria-label={tp("install")} />
        </MenuTrigger>
        <MenuContent align="end" sideOffset={8}>
          <MenuItem onSelect={() => void choose("folder")}>
            <FolderOpen />
            {tp("installFolder")}
          </MenuItem>
          <MenuItem onSelect={() => void choose("zip")}>
            <FileArchive />
            {tp("installZip")}
          </MenuItem>
        </MenuContent>
      </Menu>
    </ToolbarItems>
  );

  const installButtons = (
    <>
      <Button onClick={() => void choose("folder")} disabled={choosing}>
        <FolderOpen />
        {tp("installFolder")}
      </Button>
      <Button onClick={() => void choose("zip")} disabled={choosing}>
        <FileArchive />
        {tp("installZip")}
      </Button>
    </>
  );

  const dialog = <InstallDialog staged={staged} onDone={() => setStaged(null)} />;

  if (status === "ready" && installed.length === 0) {
    return (
      <div className="h-full overflow-y-auto">
        {toolbar}
        <EmptyState icon={Puzzle} title={tp("emptyTitle")} text={tp("emptyLead")} actions={installButtons} />
        {dialog}
      </div>
    );
  }

  let body;
  if (status === "idle" || status === "loading") {
    body = (
      <div className="grid h-40 place-items-center" aria-label={tp("loading")}>
        <Spinner className="size-5" />
      </div>
    );
  } else if (status === "error") {
    body = (
      <LoadError className="rounded-[12px] border border-line bg-group" title={tp("loadError")} error={error} onRetry={() => void refreshPlugins()} />
    );
  } else {
    body = (
      <ul className={cn(groupBox, "divide-y divide-line")}>
        {installed.map((p) => (
          <PluginRow key={p.id} plugin={p} />
        ))}
      </ul>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      {toolbar}
      <div className="max-w-[768px] px-6 pb-16 pt-6">
        {paused && (
          <p role="status" className="mb-4 rounded-[12px] border border-line bg-group px-4 py-3 text-control text-ink-2">
            {tp("paused")}
          </p>
        )}
        {body}
      </div>
      {dialog}
    </div>
  );
}
