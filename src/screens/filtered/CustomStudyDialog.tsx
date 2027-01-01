// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Custom Study for one Deck (upstream qt/aqt/customstudy.py and taglimit.py). */
import { Check as CheckIcon, Minus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { SettingsSection } from "@/components/settings";
import { Button, cn, Dialog, LoadError, NumberField, Radio, Spinner, TextField } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { CustomStudyDefaultsResponse } from "@/lib/anki/proto/anki/scheduler_pb";
import { errorMessage, isComposing } from "@/lib/dom";
import { localeCompare, t, tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { tf } from "@/lib/strings/filtered";

import { InlineError } from "./FilteredDeckDialog";
import {
  clampToSpinner,
  countWithChildren,
  CRAM_KINDS,
  customStudyNoteKey,
  customStudyPrimaryKey,
  customStudyRequest,
  initialTags,
  spinnerFor,
  STUDY_MODES,
  toggleTag,
  type StudyMode,
} from "./model";

const MODE_LABELS: Record<StudyMode, string> = {
  new: "custom-study-increase-todays-new-card-limit",
  review: "custom-study-increase-todays-review-card-limit",
  forgot: "custom-study-review-forgotten-cards",
  ahead: "custom-study-review-ahead",
  preview: "custom-study-preview-new-cards",
  cram: "custom-study-study-by-card-state-or-tag",
};

const CRAM_LABELS = [
  "custom-study-new-cards-only",
  "custom-study-due-cards-only",
  "custom-study-all-review-cards-in-random-order",
  "custom-study-all-cards-in-random-order-dont",
];

function TagChips({
  title,
  tags,
  selected,
  onToggle,
  tone,
}: {
  title: string;
  tags: string[];
  selected: string[];
  onToggle: (tag: string) => void;
  tone: "include" | "exclude";
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-caption font-medium text-ink-2">{title}</p>
      <div role="group" aria-label={title} className="flex max-h-[120px] flex-wrap gap-1.5 overflow-y-auto">
        {tags.map((tag) => {
          const on = selected.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(tag)}
              className={cn(
                "inline-flex h-7 max-w-[240px] items-center gap-1.5 rounded-full border px-2.5 text-caption outline-none transition-colors duration-[var(--dur-fast)] focus-visible:shadow-ring-inset",
                on
                  ? tone === "include"
                    ? "border-transparent bg-accent-soft text-accent-ink"
                    : "border-transparent bg-surface-3 text-danger line-through"
                  : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
              )}
            >
              {on && (tone === "include" ? <CheckIcon className="size-3.5 shrink-0" /> : <Minus className="size-3.5 shrink-0" />)}
              <span className="truncate">{tag}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CustomStudyDialog({ deckId, onClose }: { deckId: bigint; onClose: () => void }) {
  const go = useNav((s) => s.go);
  const [defaults, setDefaults] = useState<CustomStudyDefaultsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [modeIndex, setModeIndex] = useState(0);
  const [value, setValue] = useState(0);
  const [cramIndex, setCramIndex] = useState(0);
  const [tags, setTags] = useState<{ include: string[]; exclude: string[] }>({ include: [], exclude: [] });
  const [tagFilter, setTagFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mode = STUDY_MODES[modeIndex];

  useEffect(() => {
    let live = true;
    setLoadError(null);
    core
      .customStudyDefaults({ deckId })
      .then((out) => {
        if (!live) return;
        setDefaults(out);
        setValue(spinnerFor("new", out).initial);
        setTags(initialTags(out.tags));
      })
      .catch((e: unknown) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [deckId, attempt]);

  const allTags = useMemo(() => (defaults?.tags.map((t) => t.name) ?? []).sort(localeCompare), [defaults]);
  const shownTags = useMemo(() => {
    const needle = tagFilter.trim().toLowerCase();
    return needle ? allTags.filter((tag) => tag.toLowerCase().includes(needle)) : allTags;
  }, [allTags, tagFilter]);

  const chooseMode = (index: number) => {
    setModeIndex(index);
    setError(null);
    if (defaults) setValue(spinnerFor(STUDY_MODES[index], defaults).initial);
  };

  const spinner = defaults ? spinnerFor(mode, defaults) : null;
  const after = spinner ? tr(spinner.after, { count: value }) : "";
  const hint = !defaults
    ? ""
    : mode === "new"
      ? tr("custom-study-available-new-cards-2", {
          countString: countWithChildren(defaults.availableNew, defaults.availableNewInChildren, (count) => tr("custom-study-available-child-count", { count })),
        })
      : mode === "review"
        ? tr("custom-study-available-review-cards-2", {
            countString: countWithChildren(defaults.availableReview, defaults.availableReviewInChildren, (count) => tr("custom-study-available-child-count", { count })),
          })
        : "";

  const submit = async () => {
    if (!spinner || busy) return;
    setBusy(true);
    setError(null);
    try {
      const amount = clampToSpinner(value, spinner);
      await core.customStudy(customStudyRequest(deckId, mode, amount, { kind: CRAM_KINDS[cramIndex], ...tags }));
      // Limit changes stay on this Deck; the other modes make the Custom Study Session current.
      const current = mode === "new" || mode === "review" ? deckId : (await core.getCurrentDeck()).id;
      onClose();
      go({ name: "deck", deckId: current });
    } catch (e) {
      // Kept open on failure: the cause is most likely an empty search the person can fix.
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("actions-custom-study")}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!defaults || busy} onClick={() => void submit()}>
            {busy && <Spinner className="text-on-accent" />}
            {tf(customStudyPrimaryKey(mode))}
          </Button>
        </>
      }
    >
      {loadError ? (
        <LoadError title={tf("customLoadError")} error={loadError} onRetry={() => setAttempt((a) => a + 1)} />
      ) : !defaults || !spinner ? (
        <div className="grid h-[260px] place-items-center">
          <Spinner className="size-5" />
        </div>
      ) : (
        <div
          className="flex flex-col gap-4 pb-1"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isComposing(e.nativeEvent) && (e.ctrlKey || e.metaKey || (e.target as HTMLElement).getAttribute("role") === "spinbutton")) {
              e.preventDefault();
              setTimeout(() => void submitRef.current(), 0);
            }
          }}
        >
          <SettingsSection
            inDialog
            note={
              <span className="tabular">
                {hint ? `${hint} · ${tf(customStudyNoteKey(mode))}` : tf(customStudyNoteKey(mode))}
              </span>
            }
          >
            <div className="px-1 py-1.5">
              <Radio label={tr("actions-custom-study")} options={STUDY_MODES.map((m, value) => ({ value, label: tr(MODE_LABELS[m]) }))} value={modeIndex} onChange={chooseMode} />
            </div>
            <div className="flex min-h-[44px] flex-wrap items-center gap-2.5 px-(--row-inset) py-2.5 text-control text-ink">
              <label htmlFor="custom-study-amount">{tr(spinner.before)}</label>
              <NumberField
                key={mode}
                id="custom-study-amount"
                label={tr(spinner.before)}
                value={value}
                min={spinner.min}
                max={spinner.max}
                onChange={setValue}
                unit={mode === "cram" ? undefined : after}
              />
              {/* No unit but the rest of the sentence, in Japanese with its verb. */}
              {mode === "cram" && <span>{after}</span>}
            </div>
          </SettingsSection>

          {mode === "cram" && (
            <>
              <SettingsSection inDialog title={tf("cardState")}>
                <div className="px-1 py-1.5">
                  <Radio label={tf("cardState")} options={CRAM_LABELS.map((k, value) => ({ value, label: tr(k) }))} value={cramIndex} onChange={setCramIndex} />
                </div>
              </SettingsSection>
              <SettingsSection inDialog title={tr("custom-study-selective-study")} note={allTags.length > 0 ? tf("tagsHint") : undefined}>
                {allTags.length === 0 ? (
                  <div className="flex min-h-[44px] items-center px-(--row-inset) py-2 text-control text-ink-3">{tf("noTags")}</div>
                ) : (
                  <>
                    {allTags.length > 12 && (
                      <div className="flex min-h-[44px] items-center px-(--row-inset) py-2">
                        <TextField
                          aria-label={tf("filterTags")}
                          placeholder={tf("filterTags")}
                          value={tagFilter}
                          onChange={(e) => setTagFilter(e.target.value)}
                          onKeyDown={(e) => e.key === "Escape" && tagFilter && (e.stopPropagation(), setTagFilter(""))}
                          className="h-7 w-[220px] rounded-[7px]"
                        />
                      </div>
                    )}
                    <div className="px-(--row-inset) py-2.5">
                      <TagChips
                        title={tr("custom-study-require-one-or-more-of-these")}
                        tags={shownTags}
                        selected={tags.include}
                        tone="include"
                        onToggle={(tag) => setTags((l) => toggleTag(l, "include", tag))}
                      />
                    </div>
                    <div className="px-(--row-inset) py-2.5">
                      <TagChips
                        title={tr("custom-study-select-tags-to-exclude")}
                        tags={shownTags}
                        selected={tags.exclude}
                        tone="exclude"
                        onToggle={(tag) => setTags((l) => toggleTag(l, "exclude", tag))}
                      />
                    </div>
                  </>
                )}
              </SettingsSection>
            </>
          )}

          <InlineError text={error} />
        </div>
      )}
    </Dialog>
  );
}
