// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The FSRS section: the switch, desired retention, parameters and the optimiser. */
import { useEffect, useRef, useState } from "react";

import { SettingsOpenRow } from "@/components/settings";
import { Button, TextField } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { ComputeParamsProgress } from "@/lib/anki/proto/anki/collection_pb";
import type { GetRetentionWorkloadResponse } from "@/lib/anki/proto/anki/deck_config_pb";
import { errorMessage } from "@/lib/dom";
import { tr } from "@/lib/i18n";
import { td } from "@/lib/strings/deck-options";

import { Option, Row, Section, Switch } from "./controls";
import { SimulatorDialog } from "./Simulator";
import { configChanged, currentConfig, defaultParamSearch, fsrsParams, setFlag, tabbedValue, updateConfig, type OptionsState } from "./model";
import { isInterrupted, progressText, withProgress } from "./progress";
import { TabbedNumberRow, type SectionProps } from "./sections";
import * as w from "./warnings";

export interface FsrsSectionProps extends SectionProps {
  /** Shows a message the way Anki's page uses `alert`. */
  notify: (text: string) => void;
  /** Saves every change and optimises all presets (Anki's "Optimize All Presets"). */
  onOptimizeAll: () => void;
  /** True while "Optimize All Presets" is running. */
  optimizingAll?: boolean;
  allProgress?: ComputeParamsProgress;
}

function ignoreBeforeMs(date: string): bigint {
  return BigInt(date ? new Date(date).getTime() : 0);
}

/** Anki's workload estimate for a change of desired retention. */
function useWorkloadInfo(state: OptionsState, retention: number, show: boolean): string {
  const params = fsrsParams(currentConfig(state));
  const paramsKey = params.join(",");
  const search = defaultParamSearch(state);
  const starting = useRef<string | null>(null);
  if (starting.current === null) starting.current = retention.toFixed(2);
  const cache = useRef<{ key: string; promise: Promise<GetRetentionWorkloadResponse> } | null>(null);
  const [info, setInfo] = useState("");
  const rounded = Number(retention.toFixed(2));

  useEffect(() => {
    if (!show) return;
    if (+starting.current! === rounded) {
      setInfo(tr("deck-config-workload-factor-unchanged"));
      return;
    }
    const key = `${paramsKey}|${search}`;
    if (!cache.current || cache.current.key !== key) {
      cache.current = { key, promise: core.getRetentionWorkload({ w: paramsKey ? paramsKey.split(",").map(Number) : [], search }) };
    }
    let cancelled = false;
    const previous = Math.round(+starting.current! * 100);
    const after = Math.round(rounded * 100);
    cache.current.promise
      .then((resp) => {
        if (cancelled) return;
        const factor = resp.costs[after] / resp.costs[previous];
        setInfo(
          Number.isFinite(factor)
            ? tr("deck-config-workload-factor-change", { factor: factor.toFixed(2), previousDR: previous.toString() })
            : "",
        );
      })
      .catch(() => !cancelled && setInfo(""));
    return () => {
      cancelled = true;
    };
  }, [show, rounded, paramsKey, search]);

  return show ? info : "";
}

/** A 3px bar flush with a row's lower edge, so running work never changes the row's height. */
function RowProgress({ progress }: { progress?: ComputeParamsProgress }) {
  const pct = progress && progress.total ? (progress.current / progress.total) * 100 : 0;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-surface-3"
    >
      <div className="h-full bg-accent transition-[width] duration-[var(--dur)] ease-linear" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** One FSRS action row: 28px secondary button, result/progress as hint, 3px bar at the bottom while running. */
function ActionRow({
  title,
  buttonLabel,
  hint,
  running,
  disabled,
  progress,
  messages,
  onClick,
}: {
  title: string;
  buttonLabel: string;
  hint?: string;
  running: boolean;
  disabled?: boolean;
  progress?: ComputeParamsProgress;
  messages?: (w.Warning | null | undefined)[];
  onClick: () => void;
}) {
  return (
    <div className="relative">
      <Row
        label={title}
        name={title}
        hint={
          hint ? (
            <span className="selectable tabular" aria-live="polite">
              {hint}
            </span>
          ) : undefined
        }
        messages={messages}
      >
        <Button size="sm" disabled={disabled} onClick={onClick}>
          {running ? tr("actions-cancel") : buttonLabel}
        </Button>
      </Row>
      {running && <RowProgress progress={progress} />}
    </div>
  );
}

function ParamsRows({ state, saved, update, notify }: FsrsSectionProps) {
  const config = currentConfig(state);
  const params = config.fsrsParams6;
  const [unlocked, setUnlocked] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const label = tr("deck-config-weights");
  const text = w.formatParams(params);
  const searchLabel = td("optimizeSearch");

  const commit = () => {
    if (draft === null) return;
    const parsed = w.parseParams(draft);
    setDraft(null);
    if (parsed) update((s) => updateConfig(s, { fsrsParams6: parsed }));
    else notify(tr("deck-config-invalid-parameters"));
  };

  return (
    <>
      <Row
        label={label}
        name={label}
        help={tr("deck-config-weights-tooltip2") + "\n\n" + tr("deck-config-compute-optimal-weights-tooltip2")}
        onRestore={params.length ? () => update((s) => updateConfig(s, { fsrsParams6: [] })) : undefined}
        changed={configChanged(state, saved, "fsrsParams6")}
        messages={[unlocked ? { key: "deck-config-manual-parameter-edit-warning", level: "danger" } : null]}
        hint={
          !unlocked ? (
            params.length ? (
              <span className="selectable tabular block truncate font-mono text-caption text-ink-2" title={text}>
                {text}
              </span>
            ) : (
              td("defaultParams")
            )
          ) : undefined
        }
        below={
          unlocked && (
            <textarea
              ref={area}
              aria-label={label}
              spellCheck={false}
              value={draft ?? text}
              placeholder={tr("deck-config-placeholder-parameters")}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              className="selectable tabular block h-[72px] w-full resize-none overflow-y-auto rounded-[8px] border border-line bg-surface px-2.5 py-2 font-mono text-caption leading-relaxed text-ink outline-none focus:border-accent focus:shadow-ring"
            />
          )
        }
      >
        {unlocked ? (
          <Button
            size="sm"
            onClick={() => {
              commit();
              setUnlocked(false);
            }}
          >
            {tr("actions-close")}
          </Button>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              setUnlocked(true);
              requestAnimationFrame(() => area.current?.focus());
            }}
          >
            {td("editParams")}
          </Button>
        )}
      </Row>
      <Row
        label={searchLabel}
        name={searchLabel}
        id="fsrs-param-search"
        changed={configChanged(state, saved, "paramSearch")}
        onRestore={config.paramSearch ? () => update((s) => updateConfig(s, { paramSearch: "" })) : undefined}
      >
        <TextField
          id="fsrs-param-search"
          aria-label={searchLabel}
          value={config.paramSearch}
          placeholder={defaultParamSearch(state)}
          spellCheck={false}
          onChange={(e) => update((s) => updateConfig(s, { paramSearch: e.target.value }))}
          className="w-[260px]"
        />
      </Row>
    </>
  );
}

function OptimizerRows({ state, update, notify, onOptimized, optimizingAll, allProgress, onOptimizeAll }: FsrsSectionProps & { onOptimized: () => void }) {
  const [running, setRunning] = useState<"optimize" | "evaluate" | null>(null);
  const [progress, setProgress] = useState<ComputeParamsProgress | undefined>();
  const [optimizeHint, setOptimizeHint] = useState<string>("");
  const [evaluateHint, setEvaluateHint] = useState<string>("");
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);

  const config = currentConfig(state);
  const search = config.paramSearch || defaultParamSearch(state);
  const lastOptimization = w.timeToOptimize(state.daysSinceLastOptimization);

  const start = async (kind: "optimize" | "evaluate") => {
    if (running) {
      await core.setWantsAbort();
      return;
    }
    if (state.assignmentsChanged) {
      notify(tr("deck-config-please-save-your-changes-first"));
      return;
    }
    setRunning(kind);
    setProgress(undefined);
    let last: ComputeParamsProgress | undefined;
    const track = (p: ComputeParamsProgress) => {
      last = p;
      if (mounted.current) setProgress(p);
    };
    try {
      if (kind === "optimize") {
        const params = fsrsParams(config);
        const resp = await withProgress(
          () =>
            core.computeFsrsParams({
              search,
              ignoreRevlogsBeforeMs: ignoreBeforeMs(config.ignoreRevlogsBeforeDate),
              currentParams: params,
              numOfRelearningSteps: w.relearningStepsInDay(config.relearnSteps),
              healthCheck: state.fsrsHealthCheck,
            }),
          track,
        );
        const alreadyOptimal = w.paramsAlreadyOptimal(params, resp.params);
        const health =
          resp.healthCheckPassed === undefined
            ? ""
            : resp.healthCheckPassed
              ? tr("deck-config-fsrs-good-fit")
              : tr("deck-config-fsrs-bad-fit-warning");
        const optimal = alreadyOptimal
          ? resp.fsrsItems
            ? tr("deck-config-fsrs-params-optimal")
            : tr("deck-config-fsrs-params-no-reviews")
          : "";
        const message = [optimal, health].filter((m) => m).join("\n\n");
        if (!alreadyOptimal) {
          update((s) => updateConfig(s, { fsrsParams6: resp.params }));
          onOptimized();
        }
        const summary = last ? tr("statistics-reviews", { reviews: last.reviews }) : "";
        setOptimizeHint([summary, optimal].filter(Boolean).join(" · "));
        if (message) notify(message);
      } else {
        const resp = await withProgress(
          () =>
            core.evaluateParamsLegacy({
              search,
              ignoreRevlogsBeforeMs: ignoreBeforeMs(config.ignoreRevlogsBeforeDate),
              params: fsrsParams(config),
            }),
          track,
        );
        const text = `Log loss: ${resp.logLoss.toFixed(4)}, RMSE(bins): ${(resp.rmseBins * 100).toFixed(2)}%. ${tr("deck-config-smaller-is-better")}`;
        setEvaluateHint(text);
        notify(text);
      }
    } catch (error) {
      if (!isInterrupted(error)) notify(errorMessage(error));
    } finally {
      if (mounted.current) setRunning(null);
    }
  };

  return (
    <>
      <ActionRow
        title={tr("deck-config-optimize-button")}
        buttonLabel={td("optimize")}
        hint={running === "optimize" ? progressText(progress) || tr("actions-processing") : optimizeHint || undefined}
        running={running === "optimize"}
        disabled={running === "evaluate" || !!optimizingAll}
        progress={progress}
        onClick={() => void start("optimize")}
      />
      {state.legacyEvaluate && (
        <ActionRow
          title={tr("deck-config-evaluate-button")}
          buttonLabel={tr("deck-config-evaluate-button")}
          hint={running === "evaluate" ? progressText(progress) || tr("actions-processing") : evaluateHint || undefined}
          running={running === "evaluate"}
          disabled={running === "optimize" || !!optimizingAll}
          progress={progress}
          onClick={() => void start("evaluate")}
        />
      )}
      <ActionRow
        title={tr("deck-config-save-and-optimize")}
        buttonLabel={td("optimize")}
        hint={optimizingAll ? progressText(allProgress) || td("optimizingAll") : undefined}
        running={!!optimizingAll}
        disabled={running !== null}
        progress={allProgress}
        messages={[lastOptimization]}
        onClick={() => (optimizingAll ? void core.setWantsAbort() : onOptimizeAll())}
      />
    </>
  );
}

export function FsrsSection(props: FsrsSectionProps) {
  const { state, update } = props;
  const config = currentConfig(state);
  const fsrsLabel = "FSRS";
  const helpMeDecide = tr("deck-config-fsrs-desired-retention-help-me-decide-experimental");
  const simulatorLabel = tr("deck-config-fsrs-simulator-experimental");
  // Anki shows the workload estimate once FSRS is newly enabled, retention focused, or parameters optimised.
  const [newlyEnabled, setNewlyEnabled] = useState(() => !state.fsrs);
  useEffect(() => {
    if (!state.fsrs) setNewlyEnabled(true);
  }, [state.fsrs]);
  const [focused, setFocused] = useState(false);
  const [optimized, setOptimized] = useState(false);
  const retention = state.fsrs ? tabbedValue(state, "retention") : config.desiredRetention;
  const workload = useWorkloadInfo(state, retention, state.fsrs && (newlyEnabled || focused || optimized));
  const retentionWarning = w.desiredRetentionWarning(retention);

  // The simulators use saved parameters: after optimising, the preset has to be saved first.
  const [simulator, setSimulator] = useState<"review" | "workload" | null>(null);
  const initialParams = useRef(new Map<bigint, string>());
  const presetId = state.presets[state.selected].config.id;
  if (!initialParams.current.has(presetId)) initialParams.current.set(presetId, fsrsParams(config).join(","));
  const openSimulator = (kind: "review" | "workload") => {
    if (fsrsParams(config).join(",") === initialParams.current.get(presetId)) setSimulator(kind);
    else props.notify(tr("deck-config-fsrs-simulate-save-preset"));
  };

  return (
    <Section id="fsrs" title="FSRS">
      <Row label={fsrsLabel} name={fsrsLabel} help={tr("deck-config-fsrs-tooltip")} global changed={state.fsrs !== props.saved.fsrs}>
        <Switch label={fsrsLabel} checked={state.fsrs} onChange={(v) => update((s) => setFlag(s, "fsrs", v))} />
      </Row>
      {state.fsrs && (
        <>
          <TabbedNumberRow
            {...props}
            kind="retention"
            label={tr("deck-config-desired-retention")}
            hint={workload || undefined}
            help={tr("deck-config-desired-retention-tooltip") + "\n\n" + tr("deck-config-desired-retention-tooltip2")}
            defaultValue={state.defaults.desiredRetention}
            field={{ min: 0.7, max: 0.99, step: 0.01, percentage: true }}
            onFocus={() => setFocused(true)}
            messages={[retentionWarning]}
          />
          <Option words={[helpMeDecide]}>
            <SettingsOpenRow label={helpMeDecide} onClick={() => openSimulator("workload")} />
          </Option>
          <ParamsRows {...props} />
          <Row
            label={tr("deck-config-reschedule-cards-on-change")}
            name={tr("deck-config-reschedule-cards-on-change")}
            help={tr("deck-config-reschedule-cards-on-change-tooltip")}
            global
            changed={state.fsrsReschedule !== props.saved.fsrsReschedule}
            messages={[state.fsrsReschedule ? { key: "deck-config-reschedule-cards-warning", level: "warning" } : null]}
          >
            <Switch
              label={tr("deck-config-reschedule-cards-on-change")}
              checked={state.fsrsReschedule}
              onChange={(v) => update((s) => setFlag(s, "fsrsReschedule", v))}
            />
          </Row>
          <Row
            label={tr("deck-config-slow-suffix", { text: tr("deck-config-health-check") })}
            name={tr("deck-config-health-check")}
            help={[
              tr("deck-config-affects-entire-collection"),
              tr("deck-config-health-check-tooltip1"),
              tr("deck-config-health-check-tooltip2"),
            ].join("\n\n")}
            global
            changed={state.fsrsHealthCheck !== props.saved.fsrsHealthCheck}
          >
            <Switch
              label={tr("deck-config-health-check")}
              checked={state.fsrsHealthCheck}
              onChange={(v) => update((s) => setFlag(s, "fsrsHealthCheck", v))}
            />
          </Row>
          <OptimizerRows {...props} onOptimized={() => setOptimized(true)} />
          <Option words={[simulatorLabel]}>
            <SettingsOpenRow label={simulatorLabel} onClick={() => openSimulator("review")} />
          </Option>
          <SimulatorDialog
            open={simulator === "review"}
            onOpenChange={(open) => setSimulator(open ? "review" : null)}
            state={state}
            update={update}
          />
          <SimulatorDialog
            open={simulator === "workload"}
            onOpenChange={(open) => setSimulator(open ? "workload" : null)}
            workload
            state={state}
            update={update}
          />
        </>
      )}
    </Section>
  );
}
