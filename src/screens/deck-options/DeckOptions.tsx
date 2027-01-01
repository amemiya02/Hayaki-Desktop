// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Deck options, rebuilt natively from Anki's Svelte page
 * (ts/routes/deck-options): Deck, preset and Save in the toolbar, every option
 * grouped as Anki groups them, with a section rail and live filter.
 */
import { ChevronDown, Copy, FolderTree, MoreHorizontal, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";

import { confirmDiscard } from "@/components/confirm";
import { EmptyState } from "@/components/empty-state";
import { Keys } from "@/components/keys";
import { PopUpButton, ToolbarButton } from "@/components/toolbar";
import { Button, cn, Dialog, LateSpinner, LoadError, Menu, MenuCheckItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger, TextField } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { ComputeParamsProgress } from "@/lib/anki/proto/anki/collection_pb";
import { errorMessage, isComposing } from "@/lib/dom";
import { tr, t } from "@/lib/i18n";
import { setLeaveGuard, useNav } from "@/lib/nav";
import { td } from "@/lib/strings/deck-options";
import { ToolbarItems, usePageTitle } from "@/shell/toolbar-slot";

import { HelpText, OptionFilter } from "./controls";
import { FsrsSection } from "./FsrsSection";
import { arrived, follow, jumpTo, NEAR, type Jump } from "./jump";
import {
  addPreset,
  buildRequest,
  clonePreset,
  currentPreset,
  fromServer,
  isDefaultPresetSelected,
  presetList,
  removalForcesFullSync,
  removePreset,
  renamePreset,
  selectPreset,
  snapshot,
  UpdateDeckConfigsMode,
  type OptionsState,
} from "./model";
import { isInterrupted, progressText, withProgress } from "./progress";
import {
  AdvancedSection,
  AudioSection,
  AutoAdvanceSection,
  BurySection,
  DailyLimitsSection,
  DisplayOrderSection,
  EasyDaysSection,
  LapsesSection,
  NewCardsSection,
  sectionTitles,
  TimerSection,
} from "./sections";

interface Loaded {
  state: OptionsState;
  original: string;
}

type NamePrompt = { kind: "add" | "clone" | "rename"; value: string };

interface Confirm {
  title: string;
  description: ReactNode;
  action: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function DeckOptionsScreen({ deckId }: { deckId: bigint }) {
  const back = useNav((s) => s.back);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef<OptionsState | null>(null);
  const [state, setState] = useState<OptionsState | null>(null);
  const [saving, setSaving] = useState<"save" | "optimize-all" | null>(null);
  const [namePrompt, setNamePrompt] = useState<NamePrompt | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [allProgress, setAllProgress] = useState<ComputeParamsProgress | undefined>();
  const filterField = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await core.getDeckConfigsForUpdate({ did: deckId });
      const initial = fromServer(deckId, data);
      stateRef.current = initial;
      setState(initial);
      setLoaded({ state: initial, original: snapshot(initial) });
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [deckId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Applies a change at once, so a save straight after a blur sees it. */
  const update = useCallback((fn: (s: OptionsState) => OptionsState) => {
    if (!stateRef.current) return;
    stateRef.current = fn(stateRef.current);
    setState(stateRef.current);
  }, []);

  const dirty = useMemo(() => !!state && !!loaded && snapshot(state) !== loaded.original, [state, loaded]);

  // While there are unsaved changes, leaving by any route (sidebar, shortcuts) asks first.
  const removeGuard = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const remove = setLeaveGuard(() => confirmDiscard(td("discardLead")));
    removeGuard.current = remove;
    return () => {
      remove();
      if (removeGuard.current === remove) removeGuard.current = null;
    };
  }, [dirty]);

  /** Goes back without asking, for after a save or a confirmed discard. */
  const leaveNow = useCallback(() => {
    removeGuard.current?.();
    removeGuard.current = null;
    back();
  }, [back]);

  // A field gives its text to the options when it is left, so until then Save has to count it by itself.
  const [typing, setTyping] = useState(false);

  /** Lets the focused field commit its text before reading the state. */
  const commitEditing = async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  const save = async (mode: UpdateDeckConfigsMode) => {
    if (saving) return;
    await commitEditing();
    const current = stateRef.current;
    if (!current) return;
    setSaving(mode === UpdateDeckConfigsMode.COMPUTE_ALL_PARAMS ? "optimize-all" : "save");
    try {
      const request = buildRequest(current, mode);
      if (mode === UpdateDeckConfigsMode.COMPUTE_ALL_PARAMS) {
        setAllProgress(undefined);
        await withProgress(() => core.updateDeckConfigs(request), setAllProgress);
        toast.success(td("saved"));
        await load();
      } else {
        await core.updateDeckConfigs(request);
        toast.success(td("saved"));
        leaveNow();
      }
    } catch (e) {
      if (!isInterrupted(e)) toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  const leave = async () => {
    await commitEditing();
    const current = stateRef.current;
    if (current && loaded && snapshot(current) !== loaded.original) {
      if (await confirmDiscard(td("discardLead"))) leaveNow();
    } else {
      leaveNow();
    }
  };

  // Ctrl+Enter saves, as in Anki; Ctrl/Cmd+F focuses the options filter.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (document.querySelector("[role=dialog]")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === "Enter") {
        e.preventDefault();
        void saveRef.current(UpdateDeckConfigsMode.NORMAL);
      } else if (mod && !e.shiftKey && !e.altKey && !(e.ctrlKey && e.metaKey) && e.key.toLowerCase() === "f") {
        if (!filterField.current) return;
        e.preventDefault();
        filterField.current.focus();
        filterField.current.select();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const parts = state ? state.deckName.split("::") : null;
  const pageTitle = parts ? parts[parts.length - 1] : undefined;
  const defaultSubtitle = parts ? (parts.length > 1 ? parts.slice(0, -1).join("\u2009::\u2009") : tr("deck-config-title")) : null;
  const savingText =
    saving === "optimize-all"
      ? [td("optimizingAll"), progressText(allProgress)].filter(Boolean).join(" ")
      : saving === "save"
        ? td("saving")
        : null;

  usePageTitle({
    title: pageTitle,
    subtitle: savingText ?? defaultSubtitle,
    edited: !!state && !saving && dirty,
  });

  const askRemove = () => {
    if (!state) return;
    const prefix = removalForcesFullSync(state) ? tr("deck-config-will-require-full-sync") + " " : "";
    setConfirm({
      title: tr("deck-config-remove-group"),
      description: (prefix + tr("deck-config-confirm-remove-name", { name: currentPreset(state).name })).replace(/\s+/g, " "),
      action: tr("deck-config-remove-group"),
      danger: true,
      onConfirm: () => update(removePreset),
    });
  };

  const submitName = () => {
    if (!namePrompt) return;
    const name = namePrompt.value.trim();
    if (namePrompt.kind === "rename") update((s) => renamePreset(s, namePrompt.value));
    else if (name) update((s) => (namePrompt.kind === "add" ? addPreset(s, name) : clonePreset(s, name)));
    setNamePrompt(null);
  };

  const optimizeAll = async () => {
    await commitEditing();
    setConfirm({
      title: tr("deck-config-save-and-optimize"),
      description: tr("deck-config-fsrs-confirm-save-and-optimize"),
      action: tr("deck-config-save-and-optimize"),
      onConfirm: () => void save(UpdateDeckConfigsMode.COMPUTE_ALL_PARAMS),
    });
  };

  const presets = state ? presetList(state) : null;
  const current = presets && state ? presets[state.selected] : null;
  const ready = !!state && !!loaded && !error;

  const toolbar = (
    <ToolbarItems>
      {state && presets && current && (
        <>
          <Menu>
            <MenuTrigger asChild>
              <PopUpButton
                label={td("preset")}
                value={current.name}
                disabled={!!saving}
                aria-label={`${td("preset")}: ${current.name}`}
                title={`${current.name} · ${tr("deck-config-used-by-decks", { decks: current.useCount })}`}
                className="max-w-[220px] max-[1000px]:max-w-[120px] max-[1000px]:[&>span:first-child]:hidden"
              />
            </MenuTrigger>
            <MenuContent sideOffset={8} className="max-h-[min(420px,var(--radix-popper-available-height))] min-w-[280px]">
              {presets.map((entry) => (
                <MenuCheckItem key={`${entry.index}-${entry.name}`} choice checked={entry.index === state.selected} onSelect={() => update((s) => selectPreset(s, entry.index))}>
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  <span className="tabular shrink-0 ps-4 text-caption text-ink-3">{tr("deck-config-used-by-decks", { decks: entry.useCount })}</span>
                </MenuCheckItem>
              ))}
            </MenuContent>
          </Menu>
          <Menu>
            <MenuTrigger asChild>
              <ToolbarButton iconOnly label={td("presetActions")} disabled={!!saving}>
                <MoreHorizontal />
              </ToolbarButton>
            </MenuTrigger>
            <MenuContent sideOffset={8}>
              <MenuItem onSelect={() => setNamePrompt({ kind: "add", value: "" })}>
                <Plus />
                {tr("deck-config-add-group")}
              </MenuItem>
              <MenuItem onSelect={() => setNamePrompt({ kind: "clone", value: currentPreset(state).name })}>
                <Copy />
                {tr("deck-config-clone-group")}
              </MenuItem>
              <MenuItem onSelect={() => setNamePrompt({ kind: "rename", value: currentPreset(state).name })}>
                <Pencil />
                {tr("deck-config-rename-group")}
              </MenuItem>
              <MenuItem onSelect={askRemove} danger disabled={isDefaultPresetSelected(state)}>
                <Trash2 />
                {tr("deck-config-remove-group")}
              </MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={() => void save(UpdateDeckConfigsMode.APPLY_TO_CHILDREN)}>
                <FolderTree />
                {tr("deck-config-save-to-all-subdecks")}
              </MenuItem>
              {state.fsrs && (
                <MenuItem onSelect={() => void optimizeAll()}>
                  <RefreshCw />
                  {tr("deck-config-save-and-optimize")}
                </MenuItem>
              )}
            </MenuContent>
          </Menu>
        </>
      )}
      {saving === "optimize-all" ? (
        <ToolbarButton onClick={() => void core.setWantsAbort()}>{tr("actions-cancel")}</ToolbarButton>
      ) : (
        dirty && (
          <ToolbarButton disabled={!!saving} onClick={() => void leave()}>
            {tr("actions-discard")}
          </ToolbarButton>
        )
      )}
      <ToolbarButton
        prominent
        label={tr("deck-config-save-button")}
        keys="Ctrl+Enter"
        busy={!!saving}
        disabled={!ready || !(dirty || typing) || !!saving}
        onClick={() => void save(UpdateDeckConfigsMode.NORMAL)}
      >
        {tr("deck-config-save-button")}
      </ToolbarButton>
    </ToolbarItems>
  );

  if (error) {
    return (
      <>
        {toolbar}
        <LoadError title={td("loadFailed")} error={error} onRetry={() => void load()} onClose={back} />
      </>
    );
  }

  if (!state || !loaded) {
    return (
      <>
        {toolbar}
        <div role="status" aria-label={t("common.loading")} className="grid h-full place-items-center">
          <LateSpinner className="size-5" />
        </div>
      </>
    );
  }

  const notify = (text: string) => setNotice(text);
  const sectionProps = { state, saved: loaded.state, update };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {toolbar}
      {/* The toolbar's subtitle is no live region. */}
      <span role="status" className="sr-only">
        {savingText}
      </span>

      <Body onTyping={setTyping} filterField={filterField}>
        <DailyLimitsSection {...sectionProps} />
        <NewCardsSection {...sectionProps} />
        <LapsesSection {...sectionProps} />
        <DisplayOrderSection {...sectionProps} />
        <FsrsSection
          {...sectionProps}
          notify={notify}
          onOptimizeAll={() => void optimizeAll()}
          optimizingAll={saving === "optimize-all"}
          allProgress={allProgress}
        />
        <BurySection {...sectionProps} />
        <AudioSection {...sectionProps} />
        <TimerSection {...sectionProps} />
        <AutoAdvanceSection {...sectionProps} />
        <EasyDaysSection {...sectionProps} />
        <AdvancedSection {...sectionProps} />
      </Body>

      <Dialog
        open={namePrompt !== null}
        onOpenChange={(open) => !open && setNamePrompt(null)}
        title={
          namePrompt?.kind === "add"
            ? tr("deck-config-add-group")
            : namePrompt?.kind === "clone"
              ? tr("deck-config-clone-group")
              : tr("deck-config-rename-group")
        }
        description={tr("deck-config-name-prompt")}
        footer={
          <>
            <Button onClick={() => setNamePrompt(null)}>{tr("actions-cancel")}</Button>
            <Button variant="primary" disabled={!namePrompt?.value.trim()} onClick={submitName}>
              {tr("actions-save")}
            </Button>
          </>
        }
      >
        <TextField
          autoFocus
          aria-label={tr("deck-config-name-prompt")}
          value={namePrompt?.value ?? ""}
          onChange={(e) => namePrompt && setNamePrompt({ ...namePrompt, value: e.target.value })}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === "Enter" && !isComposing(e.nativeEvent) && namePrompt?.value.trim() && submitName()}
        />
      </Dialog>

      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm?.title ?? ""}
        description={confirm?.description}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>{tr("actions-cancel")}</Button>
            <Button
              variant={confirm?.danger ? "danger" : "primary"}
              onClick={() => {
                const action = confirm?.onConfirm;
                setConfirm(null);
                action?.();
              }}
            >
              {confirm?.action}
            </Button>
          </>
        }
      />

      <Dialog
        open={notice !== null}
        onOpenChange={(open) => !open && setNotice(null)}
        title={tr("deck-config-title")}
        description={
          <div className="selectable">
            <HelpText text={notice ?? ""} />
          </div>
        }
        footer={
          <Button variant="primary" onClick={() => setNotice(null)}>
            {tr("actions-close")}
          </Button>
        }
      />
    </div>
  );
}

/* ------------------------------ Body and contents ------------------------------ */

/** While a jump scrolls, its scroll events come closer together than this. */
const JUMP_GAP_MS = 150;

/** How far the page is from where a jump to the section puts it. */
const distanceTo = (section: HTMLElement, page: HTMLElement) =>
  section.getBoundingClientRect().top - parseFloat(getComputedStyle(section).scrollMarginTop) - page.getBoundingClientRect().top;

function Body({ onTyping, filterField, children }: { onTyping: (typing: boolean) => void; filterField: RefObject<HTMLInputElement | null>; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState("");
  const [shown, setShown] = useState(sectionTitles);
  const [reached, setReached] = useState("");
  const jumping = useRef<Jump | null>(null);
  const activeIndex = Math.max(0, shown.findIndex(({ id }) => id === reached));
  const active = shown[activeIndex];

  // Each row decides whether the filter leaves it, so the page tells which sections have one.
  useLayoutEffect(() => {
    const left = sectionTitles().filter(({ id }) => scroller.current?.querySelector(`#${id} [data-option]:not([hidden])`));
    setShown((before) => (before.map(({ id }) => id).join() === left.map(({ id }) => id).join() ? before : left));
  });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let frame = 0;
    let pause = 0;
    const mark = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (jumping.current) return;
        // The active section is the last one whose top has come near where a jump puts it.
        const sections = [...el.querySelectorAll<HTMLElement>("section[id]")].filter((section) => section.offsetHeight > 0);
        let current = sections.findLast((section) => distanceTo(section, el) <= NEAR);
        // Scrolled right to the end, the last section is the one being read,
        // even when it is too short to reach the top.
        const scrollable = el.scrollHeight > el.clientHeight + 4;
        if (scrollable && el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) current = sections.at(-1);
        setReached(current?.id ?? "");
      });
    };
    const onScroll = () => {
      // A jump keeps the section chosen, even one too near the end to reach the
      // top, until the page is scrolled elsewhere or stops on the way.
      jumping.current &&= follow(jumping.current, el.scrollTop);
      clearTimeout(pause);
      const jump = jumping.current;
      if (!jump) mark();
      else if (!arrived(jump)) {
        pause = window.setTimeout(() => {
          if (jumping.current !== jump) return;
          jumping.current = null;
          mark();
        }, JUMP_GAP_MS);
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(pause);
      el.removeEventListener("scroll", onScroll);
    };
  }, []);

  const jump = (id: string) => {
    const page = scroller.current;
    const el = page?.querySelector<HTMLElement>(`#${id}`);
    if (!page || !el) return;
    jumping.current = jumpTo(Math.min(page.scrollTop + distanceTo(el, page), page.scrollHeight - page.clientHeight));
    setReached(id);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  };

  const search = (text: string) => {
    setFilter(text);
    scroller.current?.scrollTo({ top: 0 });
  };

  return (
    <div ref={scroller} className="@container min-h-0 flex-1 basis-0 overflow-y-auto">
      <div className="flex max-w-[1048px] flex-col gap-6 px-6 pb-16 pt-6 @min-[960px]:grid @min-[960px]:grid-cols-[176px_minmax(0,1fr)] @min-[960px]:gap-10">
        {/* A bar over a narrow page, a column beside a wide one. */}
        <nav
          aria-label={td("onThisPage")}
          className="sticky top-0 z-10 -mx-6 -mt-6 flex items-center gap-2 border-b border-line bg-bg px-6 py-2 @min-[960px]:top-6 @min-[960px]:m-0 @min-[960px]:block @min-[960px]:self-start @min-[960px]:border-0 @min-[960px]:p-0"
        >
          {active && (
            // A menu: a pop-up field says nothing when the section it already shows is chosen, to go back to its top.
            <Menu>
              <MenuTrigger asChild>
                <Button ref={list} aria-label={`${td("onThisPage")}: ${active.title}`} className="min-w-[160px] justify-between px-2.5 font-normal @min-[960px]:hidden">
                  <span className="truncate">{active.title}</span>
                  <ChevronDown className="text-ink-3" />
                </Button>
              </MenuTrigger>
              <MenuContent
                align="start"
                // Without scrolling for it, which would stop the jump.
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  list.current?.focus({ preventScroll: true });
                }}
              >
                {shown.map(({ id, title }) => (
                  <MenuCheckItem key={id} choice checked={id === active.id} onSelect={() => jump(id)}>
                    {title}
                  </MenuCheckItem>
                ))}
              </MenuContent>
            </Menu>
          )}
          <div role="search" className="relative ms-auto w-[240px] @min-[960px]:mb-3 @min-[960px]:w-auto">
            <Search aria-hidden className="pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
            <TextField
              ref={filterField}
              value={filter}
              placeholder={td("filter")}
              aria-label={td("filter")}
              spellCheck={false}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && !isComposing(e.nativeEvent) && search("")}
              className={filter ? "ps-8 pe-7" : "ps-8 pe-11"}
            />
            {filter ? (
              <button
                type="button"
                aria-label={tr("browsing-empty-clear-search")}
                onClick={() => {
                  search("");
                  filterField.current?.focus();
                }}
                className="absolute end-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-[6px] text-ink-3 transition-colors duration-[var(--dur-fast)] hover:bg-hover hover:text-ink"
              >
                <X className="size-3" />
              </button>
            ) : (
              <Keys keys="Ctrl+F" className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2" />
            )}
          </div>
          <ul className="relative hidden flex-col gap-px @min-[960px]:flex">
            {active && (
              <li
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-[30px] rounded-[7px] bg-selected transition-transform duration-[var(--dur-quick)] ease-standard"
                style={{ transform: `translateY(${activeIndex * 31}px)` }}
              />
            )}
            {shown.map(({ id, title }) => {
              const current = active?.id === id;
              return (
                <li key={id} className="relative">
                  <button
                    type="button"
                    aria-current={current ? "location" : undefined}
                    onClick={() => jump(id)}
                    className={cn(
                      "flex h-[30px] w-full items-center truncate rounded-[7px] px-2.5 text-start text-control transition-colors duration-[var(--dur-fast)]",
                      current ? "font-medium text-ink" : "font-normal text-ink-2 hover:bg-hover hover:text-ink active:bg-press active:duration-0",
                    )}
                  >
                    <span className="truncate">{title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <div
          className="flex min-w-0 max-w-[784px] flex-col gap-8 [&_h2]:outline-none"
          // React hands on the events of the simulator's fields too, but those are in a dialog, not in the page, and are no options.
          onInput={(e) => e.currentTarget.contains(e.target as Node) && onTyping(true)}
          onBlur={() => onTyping(false)}
        >
          <OptionFilter.Provider value={filter}>{children}</OptionFilter.Provider>
          {!active && (
            <div role="status" className="min-h-[260px]">
              <EmptyState
                icon={Search}
                title={td("filterNone", { filter })}
                actions={
                  <Button
                    size="sm"
                    onClick={() => {
                      search("");
                      filterField.current?.focus();
                    }}
                  >
                    {tr("browsing-empty-clear-search")}
                  </Button>
                }
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
