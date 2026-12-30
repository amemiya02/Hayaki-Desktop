// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Deck options, rebuilt natively from Anki's Svelte page
 * (ts/routes/deck-options): a preset switcher, every option grouped as Anki
 * groups them, and one save bar.
 */
import { Check, ChevronDown, Copy, FolderTree, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { confirmDiscard } from "@/components/confirm";
import { Button, cn, Dialog, IconButton, Kbd, LoadError, Menu, MenuCheckItem, MenuContent, MenuItem, MenuSeparator, menuSurface, MenuTrigger, onAccentKbd, Spinner, TextField } from "@/components/ui";
import { displayChord, withChord } from "@/lib/chord";
import * as core from "@/lib/anki/generated/core";
import type { ComputeParamsProgress } from "@/lib/anki/proto/anki/collection_pb";
import { isComposing } from "@/lib/dom";
import { tr, t } from "@/lib/i18n";
import { setLeaveGuard, useNav } from "@/lib/nav";
import { td } from "@/lib/strings/deck-options";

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

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await core.getDeckConfigsForUpdate({ did: deckId });
      const initial = fromServer(deckId, data);
      stateRef.current = initial;
      setState(initial);
      setLoaded({ state: initial, original: snapshot(initial) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
      if (!isInterrupted(e)) toast.error(e instanceof Error ? e.message : String(e));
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

  // Ctrl+Enter saves, as in Anki.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !document.querySelector("[role=dialog]")) {
        e.preventDefault();
        void saveRef.current(UpdateDeckConfigsMode.NORMAL);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  if (error) return <LoadError title={td("loadFailed")} error={error} onRetry={() => void load()} onClose={back} />;

  if (!state || !loaded) {
    return (
      <div className="grid h-full place-items-center" aria-busy="true">
        <div className="flex items-center gap-2 text-control text-ink-3">
          <Spinner />
          {t("common.loading")}
        </div>
      </div>
    );
  }

  const notify = (text: string) => setNotice(text);
  const sectionProps = { state, saved: loaded.state, update };

  const askRemove = () => {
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

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <Header
        state={state}
        onSelect={(index) => update((s) => selectPreset(s, index))}
        onAdd={() => setNamePrompt({ kind: "add", value: "" })}
        onClone={() => setNamePrompt({ kind: "clone", value: currentPreset(state).name })}
        onRename={() => setNamePrompt({ kind: "rename", value: currentPreset(state).name })}
        onRemove={askRemove}
        onSaveToSubdecks={() => void save(UpdateDeckConfigsMode.APPLY_TO_CHILDREN)}
      />

      <Body onTyping={setTyping}>
        <DailyLimitsSection {...sectionProps} />
        <NewCardsSection {...sectionProps} />
        <LapsesSection {...sectionProps} />
        <DisplayOrderSection {...sectionProps} />
        <FsrsSection {...sectionProps} notify={notify} onOptimizeAll={() => void optimizeAll()} />
        <BurySection {...sectionProps} />
        <AudioSection {...sectionProps} />
        <TimerSection {...sectionProps} />
        <AutoAdvanceSection {...sectionProps} />
        <EasyDaysSection {...sectionProps} />
        <AdvancedSection {...sectionProps} />
      </Body>

      <footer className="flex h-[56px] shrink-0 items-center gap-3 border-t border-line bg-bg px-5">
        <div className="me-auto flex items-center gap-2 text-caption text-ink-2" aria-live="polite">
          {saving ? (
            <>
              <Spinner />
              {saving === "optimize-all" ? (
                <span className="tabular">
                  {td("optimizingAll")} {progressText(allProgress)}
                </span>
              ) : (
                td("saving")
              )}
            </>
          ) : (
            dirty && (
              <>
                <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
                {td("unsaved")}
              </>
            )
          )}
        </div>
        {saving === "optimize-all" && <Button onClick={() => void core.setWantsAbort()}>{tr("actions-cancel")}</Button>}
        <Button onClick={() => void leave()} disabled={!!saving}>
          {dirty ? tr("actions-discard") : tr("actions-close")}
        </Button>
        <Button
          variant="primary"
          disabled={!(dirty || typing) || !!saving}
          onClick={() => void save(UpdateDeckConfigsMode.NORMAL)}
          title={withChord(tr("deck-config-save-button"), "Ctrl+Enter")}
        >
          {tr("deck-config-save-button")}
          <Kbd className={onAccentKbd}>{displayChord("Ctrl+Enter")}</Kbd>
        </Button>
      </footer>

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

/* ------------------------------ Header ------------------------------ */

function Header({
  state,
  onSelect,
  onAdd,
  onClone,
  onRename,
  onRemove,
  onSaveToSubdecks,
}: {
  state: OptionsState;
  onSelect: (index: number) => void;
  onAdd: () => void;
  onClone: () => void;
  onRename: () => void;
  onRemove: () => void;
  onSaveToSubdecks: () => void;
}) {
  const list = presetList(state);
  const current = list[state.selected];
  const parts = state.deckName.split("::");
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-5 py-3">
      <div className="min-w-0 flex-1">
        {parts.length > 1 && <p className="truncate text-caption text-ink-3">{parts.slice(0, -1).join(" › ")}</p>}
        <h2 className="truncate text-title font-semibold text-ink" title={state.deckName}>
          {parts[parts.length - 1]}
        </h2>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-caption text-ink-3">{td("preset")}</span>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button className="max-w-[360px] justify-between" aria-label={`${td("preset")}: ${current.name}`}>
              <span className="truncate">{current.name}</span>
              <span className="tabular shrink-0 text-caption font-normal text-ink-3">
                {tr("deck-config-used-by-decks", { decks: current.useCount })}
              </span>
              <ChevronDown className="text-ink-3" />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={6}
              className="z-50 max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] min-w-[280px] overflow-y-auto rounded-[10px] border border-line bg-raised p-1 shadow-pop data-[state=open]:animate-[pop-in_120ms_var(--ease-out)]"
            >
              <DropdownMenu.RadioGroup value={String(state.selected)} onValueChange={(v) => onSelect(Number(v))}>
                {list.map((entry) => (
                  <DropdownMenu.RadioItem
                    key={`${entry.index}-${entry.name}`}
                    value={String(entry.index)}
                    className="relative flex h-8 cursor-default select-none items-center gap-4 rounded-[6px] ps-8 pe-2.5 text-control text-ink outline-none data-[highlighted]:bg-accent-soft"
                  >
                    <DropdownMenu.ItemIndicator className="absolute start-2.5 inline-flex">
                      <Check className="size-4 text-accent-ink" />
                    </DropdownMenu.ItemIndicator>
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    <span className="tabular shrink-0 text-caption text-ink-3">{tr("deck-config-used-by-decks", { decks: entry.useCount })}</span>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <Menu>
          <MenuTrigger asChild>
            <IconButton label={td("presetActions")} variant="secondary">
              <MoreHorizontal />
            </IconButton>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={onAdd}>
              <Plus />
              {tr("deck-config-add-group")}
            </MenuItem>
            <MenuItem onSelect={onClone}>
              <Copy />
              {tr("deck-config-clone-group")}
            </MenuItem>
            <MenuItem onSelect={onRename}>
              <Pencil />
              {tr("deck-config-rename-group")}
            </MenuItem>
            <MenuItem onSelect={onRemove} danger disabled={isDefaultPresetSelected(state)}>
              <Trash2 />
              {tr("deck-config-remove-group")}
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={onSaveToSubdecks}>
              <FolderTree />
              {tr("deck-config-save-to-all-subdecks")}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );
}

/* ------------------------------ Body and contents ------------------------------ */

/** While a jump scrolls, its scroll events come closer together than this. */
const JUMP_GAP_MS = 150;

/** How far the page is from where a jump to the section puts it. */
const distanceTo = (section: HTMLElement, page: HTMLElement) =>
  section.getBoundingClientRect().top - parseFloat(getComputedStyle(section).scrollMarginTop) - page.getBoundingClientRect().top;

function Body({ onTyping, children }: { onTyping: (typing: boolean) => void; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const filterField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState("");
  const [shown, setShown] = useState(sectionTitles);
  const [reached, setReached] = useState("");
  const jumping = useRef<Jump | null>(null);
  const active = shown.find(({ id }) => id === reached) ?? shown[0];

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
      <div className="mx-auto flex max-w-[1000px] flex-col gap-6 px-6 pb-16 @min-[960px]:grid @min-[960px]:grid-cols-[176px_minmax(0,1fr)] @min-[960px]:gap-10 @min-[960px]:px-8 @min-[960px]:pt-8">
        {/* A bar over a narrow page, a column beside a wide one. */}
        <nav
          aria-label={td("onThisPage")}
          className="sticky top-0 z-10 -mx-6 flex items-center gap-2 border-b border-line bg-bg px-6 py-2 @min-[960px]:top-8 @min-[960px]:mx-0 @min-[960px]:block @min-[960px]:self-start @min-[960px]:border-0 @min-[960px]:p-0"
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
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={6}
                  collisionPadding={8}
                  // Without scrolling for it, which would stop the jump.
                  onCloseAutoFocus={(e) => {
                    e.preventDefault();
                    list.current?.focus({ preventScroll: true });
                  }}
                  className={menuSurface}
                >
                  {shown.map(({ id, title }) => (
                    <MenuCheckItem key={id} checked={id === active.id} onSelect={() => jump(id)}>
                      {title}
                    </MenuCheckItem>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </Menu>
          )}
          <div role="search" className="relative ms-auto w-[240px] @min-[960px]:mb-3 @min-[960px]:w-auto">
            <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <TextField
              ref={filterField}
              value={filter}
              placeholder={td("filter")}
              aria-label={td("filter")}
              spellCheck={false}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && !isComposing(e.nativeEvent) && search("")}
              className="ps-8"
            />
          </div>
          <ul className="hidden space-y-px @min-[960px]:block">
            {shown.map(({ id, title }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={active?.id === id ? "location" : undefined}
                  onClick={() => jump(id)}
                  className={cn(
                    "w-full truncate rounded-[7px] px-2.5 py-1.5 text-start text-control transition-colors duration-[var(--dur-fast)]",
                    active?.id === id ? "bg-accent-soft font-medium text-accent-ink" : "text-ink-2 hover:bg-sidebar-hover hover:text-ink",
                  )}
                >
                  {title}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div
          className="flex min-w-0 max-w-[720px] flex-col gap-8 [&_h2]:outline-none"
          // React hands on the events of the simulator's fields too, but those are in a dialog, not in the page, and are no options.
          onInput={(e) => e.currentTarget.contains(e.target as Node) && onTyping(true)}
          onBlur={() => onTyping(false)}
        >
          <OptionFilter.Provider value={filter}>{children}</OptionFilter.Provider>
          {!active && (
            <div role="status" className="grid justify-items-center gap-3 py-16 text-control text-ink-2">
              <p className="max-w-full text-center break-words">{td("filterNone", { filter })}</p>
              <Button
                size="sm"
                onClick={() => {
                  search("");
                  filterField.current?.focus();
                }}
              >
                {tr("browsing-empty-clear-search")}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
