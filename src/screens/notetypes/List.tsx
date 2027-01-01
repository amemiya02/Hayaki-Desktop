// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Manage Note Types (qt/aqt/models.py): every Note Type with its Note count,
 * and Add, Rename, Delete, Fields, Cards and Options.
 */
import { useQuery } from "@tanstack/react-query";
import { Layers, ListTree, MoreHorizontal, Pencil, Plus, Search, Settings2, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";

import { confirm } from "@/components/confirm";
import { EmptyState } from "@/components/empty-state";
import { ToolbarButton } from "@/components/toolbar";
import { Button, Checkbox, cn, Dialog, IconButton, LateSpinner, LoadError, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Spinner, TextField } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { StockNotetype_Kind, type NotetypeNameIdUseCount } from "@/lib/anki/proto/anki/notetypes_pb";
import { errorMessage, isComposing, popupOpen } from "@/lib/dom";
import { localeCompare, t, tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { plainLabel, tn } from "@/lib/strings/notetypes";
import { ToolbarItems } from "@/shell/toolbar-slot";

import { NameDialog, TextArea } from "./dialogs";
import { confirmSchemaChange } from "./schema";

const STOCK_KINDS = [
  StockNotetype_Kind.BASIC,
  StockNotetype_Kind.BASIC_AND_REVERSED,
  StockNotetype_Kind.BASIC_OPTIONAL_REVERSED,
  StockNotetype_Kind.BASIC_TYPING,
  StockNotetype_Kind.CLOZE,
  StockNotetype_Kind.IMAGE_OCCLUSION,
];

const FILTER_THRESHOLD = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function NotetypeList() {
  const go = useNav((s) => s.go);
  const query = useQuery({ queryKey: ["notetypes", "counts"], queryFn: () => core.getNotetypeNamesAndCounts() });
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<NotetypeNameIdUseCount | null>(null);
  const [options, setOptions] = useState<NotetypeNameIdUseCount | null>(null);
  const [selectedId, setSelectedId] = useState<bigint | null>(null);
  const [menuId, setMenuId] = useState<bigint | null>(null);
  const [filter, setFilter] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);

  const entries = query.data?.entries ?? [];
  const showFilter = entries.length >= FILTER_THRESHOLD;
  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? entries.filter((entry) => entry.name.toLowerCase().includes(needle)) : entries;
  }, [entries, filter]);

  useEffect(() => {
    if (!showFilter) return;
    const listener = (e: globalThis.KeyboardEvent) => {
      if (popupOpen()) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && !e.altKey && !(e.ctrlKey && e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        filterInput.current?.focus();
        filterInput.current?.select();
      }
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [showFilter]);

  const open = (id: bigint, tab?: "fields" | "templates") => go({ name: "notetype", notetypeId: id, tab });

  const remove = async (entry: NotetypeNameIdUseCount) => {
    if (entries.length < 2) {
      toast.error(tr("notetypes-please-add-another-note-type-first"));
      return;
    }
    const ok = await confirm({
      title: `${tr("actions-delete")}: ${entry.name}`,
      message: entry.useCount ? tr("notetypes-delete-this-note-type-and-all") : tr("notetypes-delete-this-unused-note-type"),
      confirm: tr("actions-delete"),
      danger: true,
    });
    if (!ok) return;
    if (!(await confirmSchemaChange(tr("actions-delete"), tr("actions-delete")))) return;
    try {
      await core.removeNotetype({ ntid: entry.id });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const rename = async (entry: NotetypeNameIdUseCount, name: string) => {
    setRenaming(null);
    try {
      const nt = await core.getNotetype({ ntid: entry.id });
      nt.name = name;
      await core.updateNotetype(nt);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  // Up and Down move between rows, as in Anki's list.
  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []);
    const index = rows.findIndex((row) => row.closest("li")?.contains(document.activeElement));
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, index + (e.key === "ArrowDown" ? 1 : -1)));
    e.preventDefault();
    const target = rows[next];
    if (target) {
      const id = shown[next]?.id ?? null;
      setSelectedId(id);
      target.focus();
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <ToolbarItems>
        <ToolbarButton onClick={() => setAdding(true)}>
          <Plus />
          {tr("actions-add-notetype")}
        </ToolbarButton>
        {showFilter && (
          <div role="search" className="relative w-[200px] min-w-[140px] shrink">
            <Search aria-hidden className="pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
            <TextField
              ref={filterInput}
              value={filter}
              placeholder={tn("filter")}
              aria-label={tn("filter")}
              spellCheck={false}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && !isComposing(e.nativeEvent) && setFilter("")}
              className="h-7 rounded-[7px] ps-8 pe-7"
            />
            {filter && (
              <button
                type="button"
                aria-label={tr("browsing-empty-clear-search")}
                onClick={() => {
                  setFilter("");
                  filterInput.current?.focus();
                }}
                className="absolute end-1 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-[5px] text-ink-3 hover:bg-hover hover:text-ink"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        )}
      </ToolbarItems>

      {query.isError ? (
        <LoadError title={tn("loadFailed")} error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div role="status" aria-label={t("common.loading")} className="grid h-full place-items-center">
          <LateSpinner className="size-5" />
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={filter ? Search : Layers}
          title={filter ? tn("filterNone", { filter }) : tn("empty")}
          actions={
            filter ? (
              <Button
                size="sm"
                onClick={() => {
                  setFilter("");
                  filterInput.current?.focus();
                }}
              >
                {tr("browsing-empty-clear-search")}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setAdding(true)}>
                <Plus />
                {tr("actions-add-notetype")}
              </Button>
            )
          }
        />
      ) : (
        <div className="max-w-[768px] px-6 pb-16 pt-6">
          <ul ref={list} aria-label={tr("notetypes-note-types")} onKeyDown={onListKey} className="space-y-px">
            {shown.map((entry) => {
              const selected = selectedId === entry.id;
              const menuOpen = menuId === entry.id;
              return (
                <li
                  key={String(entry.id)}
                  className={cn(
                    "group/row flex h-10 items-center gap-1 rounded-[8px] pe-1.5 transition-colors duration-[var(--dur-fast)]",
                    selected ? "bg-selected" : "hover:bg-hover",
                  )}
                >
                  <button
                    type="button"
                    data-row
                    onFocus={() => setSelectedId(entry.id)}
                    onClick={() => open(entry.id)}
                    onKeyDown={(e) => {
                      if (e.key === "F2") {
                        e.preventDefault();
                        setRenaming(entry);
                      } else if (e.key === "Delete") {
                        e.preventDefault();
                        void remove(entry);
                      }
                    }}
                    className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-[8px] px-3 text-start outline-none focus-visible:shadow-ring-inset"
                  >
                    <span className="min-w-0 flex-1 truncate text-control font-medium text-ink">{entry.name}</span>
                    <span className="tabular shrink-0 text-end text-caption text-ink-3">{tr("browsing-note-count", { count: entry.useCount })}</span>
                  </button>
                  <div
                    className={cn(
                      "flex shrink-0 items-center gap-0.5 transition-opacity duration-[var(--dur-fast)]",
                      selected || menuOpen ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100",
                    )}
                  >
                    <IconButton label={tr("notetypes-fields")} size="sm" onClick={() => open(entry.id, "fields")}>
                      <ListTree />
                    </IconButton>
                    <IconButton label={tr("notetypes-cards")} size="sm" onClick={() => open(entry.id, "templates")}>
                      <Layers />
                    </IconButton>
                    <Menu open={menuOpen} onOpenChange={(o) => setMenuId(o ? entry.id : null)}>
                      <MenuTrigger asChild>
                        <IconButton label={tn("actionsFor", { name: entry.name })} size="sm">
                          <MoreHorizontal />
                        </IconButton>
                      </MenuTrigger>
                      <MenuContent>
                        <MenuItem onSelect={() => setRenaming(entry)} shortcut="F2">
                          <Pencil />
                          {tr("actions-rename")}
                        </MenuItem>
                        <MenuItem onSelect={() => setOptions(entry)}>
                          <Settings2 />
                          {tr("notetypes-options")}
                        </MenuItem>
                        <MenuItem onSelect={() => go({ name: "browse", search: `"note:${entry.name.replace(/["\\*_]/g, (c) => `\\${c}`)}"` })}>
                          <Search />
                          {tn("showNotes")}
                        </MenuItem>
                        <MenuSeparator />
                        <MenuItem danger onSelect={() => void remove(entry)} shortcut="Del">
                          <Trash2 />
                          {tr("actions-delete")}
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <AddDialog open={adding} notetypes={entries} onClose={() => setAdding(false)} />
      <NameDialog
        open={renaming !== null}
        title={tr("actions-rename")}
        label={tr("actions-new-name")}
        initial={renaming?.name ?? ""}
        onClose={() => setRenaming(null)}
        onSubmit={(name) => renaming && void rename(renaming, name)}
      />
      {options && <OptionsDialog entry={options} onClose={() => setOptions(null)} />}
    </div>
  );
}

/* ------------------------------ Add ------------------------------ */

interface Choice {
  key: string;
  label: string;
  defaultName: string;
  load: () => Promise<Record<string, unknown>>;
}

/** Upstream's AddModel chooser: "Add: Basic" for each stock kind, then "Clone: X" for each Note Type. */
function AddDialog({ open, notetypes, onClose }: { open: boolean; notetypes: NotetypeNameIdUseCount[]; onClose: () => void }) {
  const stock = useQuery({
    queryKey: ["notetypes", "stock"],
    enabled: open,
    queryFn: async () =>
      Promise.all(
        STOCK_KINDS.map(async (kind) => {
          const json = JSON.parse(decoder.decode((await core.getStockNotetypeLegacy({ kind })).json)) as Record<string, unknown>;
          return { kind, json };
        }),
      ),
  });
  const [selected, setSelected] = useState(0);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const choices = useMemo<Choice[]>(() => {
    const out: Choice[] = (stock.data ?? []).map(({ kind, json }) => {
      const stockName = String(json.name ?? "");
      return {
        key: `stock-${kind}`,
        label: tr("notetypes-add", { val: stockName }),
        defaultName: stockName,
        load: async () => structuredClone(json),
      };
    });
    for (const entry of [...notetypes].sort((a, b) => localeCompare(a.name, b.name))) {
      out.push({
        key: `clone-${entry.id}`,
        label: tr("notetypes-clone", { val: entry.name }),
        defaultName: tr("notetypes-copy", { val: entry.name }),
        load: async () => {
          const json = JSON.parse(decoder.decode((await core.getNotetypeLegacy({ ntid: entry.id })).json)) as Record<string, unknown>;
          json.id = 0;
          json.originalId = null;
          return json;
        },
      });
    }
    return out;
  }, [stock.data, notetypes]);

  const close = () => {
    setSelected(0);
    setName(null);
    onClose();
  };

  const current = choices[selected];
  const shownName = name ?? current?.defaultName ?? "";

  const submit = async () => {
    if (!current || !shownName.trim() || busy) return;
    setBusy(true);
    try {
      const json = await current.load();
      json.name = shownName.trim();
      await core.addNotetypeLegacy({ json: encoder.encode(JSON.stringify(json)) });
      toast.success(tr("card-templates-changes-saved"));
      close();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.max(0, Math.min(choices.length - 1, selected + (e.key === "ArrowDown" ? 1 : -1)));
      setSelected(next);
      setName(null);
      listRef.current?.querySelectorAll<HTMLElement>("[role=option]")[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={tr("notetypes-add-note-type")}
      description={tn("chooseLead")}
      width={480}
      footer={
        <>
          <Button onClick={close}>{tr("actions-cancel")}</Button>
          <Button variant="primary" disabled={!current || !shownName.trim() || busy} onClick={() => void submit()}>
            {busy && <Spinner className="text-on-accent" />}
            {tr("actions-add")}
          </Button>
        </>
      }
    >
      {stock.isError ? (
        <p className="selectable py-6 text-center text-control text-danger">{errorMessage(stock.error)}</p>
      ) : !stock.data ? (
        <div className="flex items-center justify-center gap-2 py-10 text-control text-ink-3">
          <Spinner />
          {t("common.loading")}
        </div>
      ) : (
        <>
          <div
            ref={listRef}
            role="listbox"
            tabIndex={0}
            autoFocus
            aria-label={tr("notetypes-add-note-type")}
            aria-activedescendant={current ? `add-choice-${current.key}` : undefined}
            onKeyDown={onKey}
            className="max-h-[300px] overflow-y-auto rounded-[10px] border border-line bg-surface p-1 outline-none focus-visible:border-accent focus-visible:shadow-ring"
          >
            {choices.map((choice, index) => (
              <div
                key={choice.key}
                id={`add-choice-${choice.key}`}
                role="option"
                aria-selected={index === selected}
                onClick={() => {
                  setSelected(index);
                  setName(null);
                }}
                onDoubleClick={() => void submit()}
                className={cn(
                  "flex h-8 cursor-default items-center truncate rounded-[6px] px-2.5 text-control text-ink",
                  index === selected ? "bg-highlight" : "hover:bg-hover",
                  index === STOCK_KINDS.length && "mt-1",
                )}
              >
                {choice.label}
              </div>
            ))}
          </div>
          <label className="mt-4 block">
            <span className="mb-1.5 block text-caption text-ink-2">{plainLabel(tr("actions-name"))}</span>
            <TextField
              value={shownName}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !isComposing(e.nativeEvent)) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
          </label>
        </>
      )}
    </Dialog>
  );
}

/* ------------------------------ Options ------------------------------ */

/** Upstream's Options dialog: the LaTeX header, footer and SVG setting. */
function OptionsDialog({ entry, onClose }: { entry: NotetypeNameIdUseCount; onClose: () => void }) {
  const query = useQuery({ queryKey: ["notetype", String(entry.id), "options"], queryFn: () => core.getNotetype({ ntid: entry.id }), staleTime: 0 });
  const [draft, setDraft] = useState<{ pre: string; post: string; svg: boolean } | null>(null);
  const config = query.data?.config;
  const value = draft ?? (config ? { pre: config.latexPre, post: config.latexPost, svg: config.latexSvg } : null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!query.data || !value) return;
    setBusy(true);
    try {
      const nt = query.data;
      if (nt.config) {
        nt.config.latexPre = value.pre;
        nt.config.latexPost = value.post;
        nt.config.latexSvg = value.svg;
      }
      await core.updateNotetype(nt);
      toast.success(tr("card-templates-changes-saved"));
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("actions-options-for", { val: entry.name })}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>{tr("actions-cancel")}</Button>
          <Button variant="primary" disabled={!value || busy || !draft} onClick={() => void save()}>
            {tr("actions-save")}
          </Button>
        </>
      }
    >
      {!value ? (
        <div className="flex items-center justify-center gap-2 py-10 text-control text-ink-3">
          <Spinner />
          {t("common.loading")}
        </div>
      ) : (
        <div className="space-y-4 pb-1">
          <p className="text-caption font-semibold text-ink-2">{tn("latex")}</p>
          <TextArea label={tr("notetypes-header")} value={value.pre} mono rows={7} onChange={(pre) => setDraft({ ...value, pre })} />
          <TextArea label={tr("notetypes-footer")} value={value.post} mono rows={3} onChange={(post) => setDraft({ ...value, post })} />
          <Checkbox checked={value.svg} onChange={(svg) => setDraft({ ...value, svg })}>
            {tr("notetypes-create-scalable-images-with-dvisvgm")}
          </Checkbox>
        </div>
      )}
    </Dialog>
  );
}
