"use client";

import { MODELS } from "@/lib/pricing/models";
import { usePersistentWorkload } from "@/lib/use-persistent-workload";
import {
  MAX_WORKLOAD_LINES,
  QUALITY_REQUIREMENTS,
  REQUESTS_PER_MONTH_MAX,
  TASK_TYPES,
  TOKENS_MAX,
  emptyLine,
  type QualityRequirement,
  type TaskType,
  type WorkloadLineForm,
} from "@/lib/workload";

const TASK_TYPE_LABELS: Record<TaskType, string> = {
  chat: "Chat",
  "classification-extraction": "Classification / extraction",
  summarisation: "Summarisation",
  "code-generation": "Code generation",
  "rag-qa": "RAG / Q&A",
  "agentic-multi-step": "Agentic / multi-step",
};

const QUALITY_LABELS: Record<QualityRequirement, string> = {
  "must-stay-frontier": "Must stay frontier",
  "good-enough": "Good enough is fine",
  "cheapest-that-works": "Cheapest that works",
};

/** Groups models by tier for the picker, frontier first. */
const TIER_ORDER = ["frontier", "mid", "budget", "open-weight"] as const;
const TIER_LABELS: Record<(typeof TIER_ORDER)[number], string> = {
  frontier: "Frontier",
  mid: "Mid-tier",
  budget: "Budget",
  "open-weight": "Open-weight (hosted)",
};

function modelsByTier() {
  return TIER_ORDER.map((tier) => ({
    tier,
    label: TIER_LABELS[tier],
    models: MODELS.filter((m) => m.tier === tier),
  }));
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  step?: number;
  suffix?: string;
  onChange: (n: number) => void;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="mt-1 flex items-center gap-2">
        <input
          type="number"
          required
          value={Number.isNaN(value) ? "" : value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(e.target.valueAsNumber)}
          className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
        {suffix && <span className="text-sm text-slate-500">{suffix}</span>}
      </div>
    </label>
  );
}

function ShareField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const pct = Math.round((Number.isNaN(value) ? 0 : value) * 100);
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
      <div className="mt-1 flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={pct}
          onChange={(e) => onChange(e.target.valueAsNumber / 100)}
          className="w-full accent-indigo-600"
        />
        <span className="w-12 text-right text-sm tabular-nums text-slate-700">
          {pct}%
        </span>
      </div>
    </label>
  );
}

function LineCard({
  line,
  index,
  onChange,
  onRemove,
  removable,
}: {
  line: WorkloadLineForm;
  index: number;
  onChange: (line: WorkloadLineForm) => void;
  onRemove: () => void;
  removable: boolean;
}) {
  const set = <K extends keyof WorkloadLineForm>(
    key: K,
    value: WorkloadLineForm[K],
  ) => onChange({ ...line, [key]: value });

  // Review follow-up 4: a persisted line may reference a model that is no
  // longer in the price list. getModel() throws on unknown ids, so look the
  // model up defensively and surface the saved id explicitly instead.
  const savedModel = MODELS.find((m) => m.id === line.modelId);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">
          Workload line {index + 1}
        </h3>
        {removable && (
          <button
            type="button"
            onClick={onRemove}
            className="text-sm text-slate-500 hover:text-red-600"
          >
            Remove
          </button>
        )}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-medium text-slate-700">
            Current model
          </span>
          <select
            value={line.modelId}
            onChange={(e) => set("modelId", e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            {!savedModel && (
              <option value={line.modelId}>
                Unknown model — not in our price list
              </option>
            )}
            {modelsByTier().map((group) => (
              <optgroup key={group.tier} label={group.label}>
                {group.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.provider})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-sm font-medium text-slate-700">Task type</span>
          <select
            value={line.taskType}
            onChange={(e) => set("taskType", e.target.value as TaskType)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            {TASK_TYPES.map((t) => (
              <option key={t} value={t}>
                {TASK_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-sm font-medium text-slate-700">
            Quality requirement
          </span>
          <select
            value={line.qualityRequirement}
            onChange={(e) =>
              set("qualityRequirement", e.target.value as QualityRequirement)
            }
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            {QUALITY_REQUIREMENTS.map((q) => (
              <option key={q} value={q}>
                {QUALITY_LABELS[q]}
              </option>
            ))}
          </select>
        </label>

        {/* Caps come from the shared constants (review issue 3) — same bounds
            the intake and report validators enforce. */}
        <NumberField
          label="Requests per month"
          value={line.requestsPerMonth}
          min={0}
          max={REQUESTS_PER_MONTH_MAX}
          step={1}
          onChange={(n) => set("requestsPerMonth", n)}
        />

        <NumberField
          label="Avg input tokens / request"
          value={line.avgInputTokens}
          min={0}
          max={TOKENS_MAX}
          step={1}
          onChange={(n) => set("avgInputTokens", n)}
        />

        <NumberField
          label="Avg output tokens / request"
          value={line.avgOutputTokens}
          min={0}
          max={TOKENS_MAX}
          step={1}
          onChange={(n) => set("avgOutputTokens", n)}
        />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <ShareField
          label="Repeated prefix share"
          hint="System prompt / shared context that repeats across requests (for caching math)"
          value={line.repeatedPrefixShare}
          onChange={(n) => set("repeatedPrefixShare", n)}
        />
        <ShareField
          label="Can wait up to 24h"
          hint="Share of requests that tolerate batch latency (for batch pricing)"
          value={line.batchableShare}
          onChange={(n) => set("batchableShare", n)}
        />
      </div>

      {line.repeatedPrefixShare > 0 && line.avgInputTokens > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          ≈{" "}
          {Math.round(line.avgInputTokens * line.repeatedPrefixShare).toLocaleString()}{" "}
          repeated input tokens per request
          {savedModel
            ? ` on ${savedModel.name}.`
            : " — the saved model isn't recognised, so pick the model you use today."}
        </p>
      )}
    </div>
  );
}

export function WorkloadForm({
  onAnalyze,
}: {
  onAnalyze: (lines: WorkloadLineForm[]) => void;
}) {
  // Persisted across reloads via localStorage (assignment requirement).
  // The third element is a repair notice (review follow-up 4): the hook
  // sanitizes malformed persisted entries and reports what it dropped, so we
  // tell the user instead of silently discarding data.
  const [lines, setLines, notice] = usePersistentWorkload();

  const updateLine = (index: number, line: WorkloadLineForm) =>
    setLines((prev) => prev.map((l, i) => (i === index ? line : l)));

  const removeLine = (index: number) =>
    setLines((prev) => prev.filter((_, i) => i !== index));

  // Review issue 3: one shared cap (MAX_WORKLOAD_LINES) enforced in the form,
  // the AI intake and the report validator — no more drifting literals.
  const atLineCap = lines.length >= MAX_WORKLOAD_LINES;

  const addLine = () =>
    setLines((prev) =>
      prev.length >= MAX_WORKLOAD_LINES
        ? prev
        : [...prev, emptyLine(`line-${Date.now()}-${prev.length}`)],
    );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAnalyze(lines);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {notice?.kind === "repaired" && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {notice.droppedCount === 1
            ? "1 saved entry was unreadable and removed."
            : `${notice.droppedCount} saved entries were unreadable and removed.`}{" "}
          The rest of your workload is intact — nothing else was changed.
        </div>
      )}
      {notice?.kind === "unreadable" && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          We could not read the workload saved in this browser, so we started
          you with a fresh line. The previous content could not be recovered.
        </div>
      )}
      {lines.map((line, i) => (
        <LineCard
          key={line.id}
          line={line}
          index={i}
          onChange={(next) => updateLine(i, next)}
          onRemove={() => removeLine(i)}
          removable={lines.length > 1}
        />
      ))}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={addLine}
          disabled={atLineCap}
          title={
            atLineCap
              ? `Maximum ${MAX_WORKLOAD_LINES} lines — the same limit the AI intake and report use`
              : undefined
          }
          className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          + Add workload line
        </button>
        {atLineCap && (
          <span className="text-xs text-slate-500">
            Line limit reached ({MAX_WORKLOAD_LINES} lines max).
          </span>
        )}
        <button
          type="submit"
          className="rounded-md bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Analyze my workload
        </button>
      </div>
    </form>
  );
}