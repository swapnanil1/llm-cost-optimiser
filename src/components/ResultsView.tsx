"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import {
  buildLineKeys,
  buildReportSnapshot,
  validateWorkloadForPreview,
  type ReportSnapshot,
  type SnapshotLineOption,
  type WorkloadPreviewValidation,
} from "@/lib/report";
import { ShareReport } from "./ShareReport";
import type { WorkloadLineForm } from "@/lib/workload";

/** Thresholds from the assignment brief for the results page. */
const METERLINE_PROMOTION_THRESHOLD = 1_000; // $/mo savings → promote Meterline
const HONEST_BRANCH_THRESHOLD = 50; // $/mo savings → honest "nothing to find" branch

const LEVER_LABELS: Record<string, string> = {
  upgrade: "Quality upgrade",
  downgrade: "Model downgrade",
  caching: "Prompt caching",
  batch: "Batch pricing",
  routing: "Routing to cheaper models",
  "committed-capacity": "Meterline committed capacity (20%)",
};

function usd(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

function LeverBar({
  lever,
  savings,
  max,
}: {
  lever: string;
  savings: number;
  max: number;
}) {
  // Positive savings draw an indigo bar scaled to the largest lever; a
  // negative contribution (e.g. an honest quality upgrade that costs more)
  // draws a rose bar and is never hidden or netted into the total (review
  // issues 1 & 2 — the engine may recommend a cost-increasing fix).
  const negative = savings < 0;
  const width =
    max > 0 ? Math.min(100, Math.max(2, (Math.abs(savings) / max) * 100)) : 0;
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[13rem_1fr_7rem]">
      <span className="text-sm text-slate-600">
        {LEVER_LABELS[lever] ?? lever}
      </span>
      <div className="col-span-2 row-start-2 h-2 overflow-hidden rounded bg-slate-100 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:h-5">
        <div
          className={`h-full rounded ${negative ? "bg-rose-500" : "bg-indigo-500"}`}
          style={{ width: `${width}%` }}
        />
      </div>
      <span
        className={`col-start-2 row-start-1 text-right sm:col-start-3 text-sm font-medium tabular-nums ${
          negative ? "text-rose-700" : "text-slate-800"
        }`}
      >
        {negative ? `−${usd(-savings)}` : usd(savings)}
      </span>
    </div>
  );
}

type SignupPhase = "idle" | "saving" | "done" | "error";

/**
 * Email capture for the two results-page CTAs. Posts to /api/leads, which
 * validates the address and rate-limits per IP. On success the form is
 * replaced by a confirmation, so the state is impossible to miss.
 */
function SignupForm({
  kind,
  variant,
  placeholder,
  buttonLabel,
  successMessage,
}: {
  kind: "meterline" | "price-drop";
  variant: "dark" | "light";
  placeholder: string;
  buttonLabel: string;
  successMessage: string;
}) {
  const inputId = useId();
  const [email, setEmail] = useState("");
  const [phase, setPhase] = useState<SignupPhase>("idle");
  const [message, setMessage] = useState("");
  const dark = variant === "dark";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase === "saving") return;
    setPhase("saving");
    setMessage("");
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, kind }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setPhase("error");
        setMessage(data.error ?? "Something went wrong. Please try again.");
        return;
      }
      // The API answers duplicates identically (privacy: never reveal whether
      // an email was already on file), so there is no duplicate branch here.
      setPhase("done");
      setMessage(successMessage);
    } catch {
      setPhase("error");
      setMessage("Network error — please check your connection and try again.");
    }
  }

  if (phase === "done") {
    return (
      <p
        role="status"
        className={`text-sm font-medium ${
          dark ? "text-emerald-200" : "text-emerald-700"
        }`}
      >
        ✓ {message}
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-start gap-2">
      <div className="min-w-56 flex-1">
        <label htmlFor={inputId} className="sr-only">
          Email address
        </label>
        <input
          id={inputId}
          type="email"
          required
          autoComplete="email"
          placeholder={placeholder}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={phase === "saving"}
          className={`w-full rounded-md px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
            dark
              ? "border border-indigo-400 bg-white focus:ring-white"
              : "border border-slate-300 bg-white focus:ring-indigo-500"
          }`}
        />
      </div>
      <button
        type="submit"
        disabled={phase === "saving"}
        className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-60 ${
          dark
            ? "bg-white text-indigo-700 hover:bg-indigo-50"
            : "bg-indigo-600 text-white hover:bg-indigo-500"
        }`}
      >
        {phase === "saving" ? "Saving…" : buttonLabel}
      </button>
      {phase === "error" && (
        <p
          role="alert"
          className={`w-full text-sm ${
            dark ? "text-amber-200" : "text-rose-600"
          }`}
        >
          {message}
        </p>
      )}
    </form>
  );
}

/**
 * The brief's "comparison of the top three model options for each line":
 * price, quality tier and the trade-off, priced by the engine on the same
 * basis as the recommendation so the table and report never disagree.
 */
function TopOptionsTable({
  recommendedId,
  options,
}: {
  recommendedId: string;
  options: SnapshotLineOption[];
}) {
  return (
    <div className="mt-5">
      <p className="text-sm font-medium text-slate-700">
        Top {options.length} options for this line
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
              <th scope="col" className="py-2 pr-4 font-medium">
                Model
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Price / month
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                vs. your current model
              </th>
              <th scope="col" className="py-2 font-medium">
                Trade-off
              </th>
            </tr>
          </thead>
          <tbody>
            {options.map((option) => {
              const delta = option.monthlySavingsVsCurrent;
              return (
                <tr
                  key={option.model.id}
                  className="border-b border-slate-100 align-top last:border-0"
                >
                  <td className="py-3 pr-4">
                    <span className="font-medium text-slate-900">
                      {option.model.name}
                    </span>
                    {option.model.id === recommendedId && (
                      <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700">
                        recommended
                      </span>
                    )}
                    <span className="block text-xs text-slate-500">
                      {option.model.provider} · {option.model.tier} tier
                    </span>
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap tabular-nums text-slate-800">
                    {usd(option.monthlyCost)}
                  </td>
                  <td
                    className={`py-3 pr-4 whitespace-nowrap tabular-nums ${
                      delta >= 0 ? "text-emerald-700" : "text-rose-600"
                    }`}
                  >
                    {delta >= 0
                      ? `saves ${usd(delta)}`
                      : `costs ${usd(-delta)} more`}
                  </td>
                  <td className="py-3 text-slate-600">{option.tradeOff}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        List prices at your volume. Caching, batch and committed-capacity
        discounts apply on top of whichever model you pick.
      </p>
    </div>
  );
}

/**
 * Honest fallback when a persisted workload can't be previewed (review
 * follow-up 3). Oversized and invalid get distinct messages; in both cases
 * the panel states that nothing was deleted — the user's saved lines stay in
 * localStorage untouched until they edit them in the form above.
 */
function WorkloadProblemPanel({
  validation,
}: {
  validation: WorkloadPreviewValidation;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-amber-300 bg-amber-50 p-6"
    >
      <h2 className="text-lg font-semibold text-amber-900">
        {validation.status === "oversized"
          ? "Your saved workload has too many lines to analyze"
          : "We couldn't verify your workload before calculating"}
      </h2>
      {validation.status === "oversized" ? (
        <p className="mt-2 max-w-2xl text-sm text-amber-800">
          It contains {validation.lineCount} lines, and the analyzer supports
          at most {validation.maxLines}. Nothing has been deleted — your lines
          are still saved. Remove a few in the form above (or split the
          workload into separate analyses), then press Analyze again.
        </p>
      ) : validation.status === "invalid" ? (
        <div className="mt-2">
          <p className="max-w-2xl text-sm text-amber-800">
            Some saved values are no longer valid, so we stopped before
            calculating instead of guessing. Nothing has been deleted — your
            lines are still saved. Fix them in the form above and analyze
            again:
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-800">
            {validation.errors.slice(0, 6).map((err) => (
              <li key={err}>{err}</li>
            ))}
            {validation.errors.length > 6 && (
              <li>…and {validation.errors.length - 6} more</li>
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function ResultsView({ lines }: { lines: WorkloadLineForm[] }) {
  // Review follow-up 3: validate the workload BEFORE any cost math. Persisted
  // (localStorage) lines may be oversized, tampered with, or written by an
  // older app version — feeding those straight into buildReportSnapshot would
  // throw mid-render on unknown model ids or non-finite numbers. The gate uses
  // the same shared rules as the server request validation. Hooks stay
  // unconditional; the gate result decides what renders below.
  const validation = useMemo(() => validateWorkloadForPreview(lines), [lines]);

  // The same snapshot the server builds in Phase 2 — preview and stored
  // report can never disagree because they share one code path. Computed
  // only from validated lines.
  const snapshot = useMemo(
    () =>
      validation.status === "ok" ? buildReportSnapshot(validation.lines) : null,
    [validation],
  );

  if (!snapshot || validation.status !== "ok") {
    return <WorkloadProblemPanel validation={validation} />;
  }
  return <ReportView snapshot={snapshot} editableLines={validation.lines} />;
}

// Shared links render the original snapshot, even after prices change.
export function ReportView({ snapshot, editableLines }: {
  snapshot: ReportSnapshot;
  editableLines?: WorkloadLineForm[];
}) {
  const lineKeys = buildLineKeys(snapshot.lines);
  const maxLeverSavings = Math.max(
    1,
    ...snapshot.lines.flatMap((l) =>
      l.leverContributions.map((c) => Math.abs(c.monthlySavings)),
    ),
  );

  const monthlySavings = snapshot.totals.monthlySavings;
  const showMeterlineBanner = monthlySavings > METERLINE_PROMOTION_THRESHOLD;
  const showHonestBranch = monthlySavings < HONEST_BRANCH_THRESHOLD;
  // Review issue 1: when the honest total is negative (e.g. a quality upgrade
  // that costs more), say so — never present it as a saving.
  const savingsAreNegative = monthlySavings < 0;

  return (
    <div className="space-y-8 [overflow-wrap:anywhere]">
      {/* Headline totals */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-6">
        <h2 className="text-lg font-semibold text-slate-900">
          Your estimated savings
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-sm text-slate-600">Current spend / month</p>
            <p className="text-2xl font-bold tabular-nums text-slate-900">
              {usd(snapshot.totals.baselineMonthly)}
            </p>
          </div>
          <div>
            <p className="text-sm text-slate-600">Optimized / month</p>
            <p className="text-2xl font-bold tabular-nums text-slate-900">
              {usd(snapshot.totals.optimizedMonthly)}
            </p>
          </div>
          <div>
            <p className="text-sm text-slate-600">
              {savingsAreNegative ? "Extra cost / month" : "You save / month"}
            </p>
            <p
              className={`text-2xl font-bold tabular-nums ${
                savingsAreNegative ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {/* Review follow-up 2: the label carries the direction ("Extra
                  cost"), so the number is always positive. The engine keeps
                  signed values — this is display-only. */}
              {usd(Math.abs(monthlySavings))}
            </p>
          </div>
          <div>
            <p className="text-sm text-slate-600">
              {savingsAreNegative ? "Extra cost / year" : "You save / year"}
            </p>
            <p
              className={`text-2xl font-bold tabular-nums ${
                savingsAreNegative ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {/* Absolute value — the "Extra cost" label already says it. */}
              {usd(Math.abs(snapshot.totals.annualSavings))}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Includes Meterline&apos;s flat 20% committed-capacity discount (
          {usd(snapshot.totals.meterlineDiscountMonthly)}/mo). Estimates only
          — actual savings depend on your traffic patterns.
        </p>
      </div>

      {editableLines && (
        <ShareReport key={JSON.stringify(editableLines)} lines={editableLines} />
      )}

      {/* Assignment rule: savings over $1,000/month → surface Meterline prominently */}
      {editableLines && showMeterlineBanner && (
        <div className="rounded-xl bg-indigo-600 p-6 text-white shadow-sm">
          <h2 className="text-lg font-semibold">
            Capture more of this savings with Meterline
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-indigo-100">
            This report already counts Meterline&apos;s flat 20%
            committed-capacity discount — worth{" "}
            {usd(snapshot.totals.meterlineDiscountMonthly)}/month at your
            volumes. We
            pass provider volume discounts straight through: no negotiation, no
            seat licenses, no lock-in beyond the commitment itself. Leave your
            email and we&apos;ll send a capture plan built from your report.
          </p>
          <div className="mt-4 max-w-xl">
            <SignupForm
              kind="meterline"
              variant="dark"
              placeholder="you@company.com"
              buttonLabel="Get my capture plan"
              successMessage="Thanks — your capture plan is on its way. Check your inbox."
            />
          </div>
        </div>
      )}

      {/* Assignment rule: savings under $50/month → say so honestly, offer the price-drop signup */}
      {editableLines && showHonestBranch && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6">
          <h2 className="text-lg font-semibold text-slate-900">
            {savingsAreNegative
              ? "Staying compliant costs more than your current stack"
              : "Your setup is already efficient — we're not inventing savings"}
          </h2>
          {savingsAreNegative ? (
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              One or more of your lines runs below the quality tier it
              requires (agentic work and must-stay-frontier lines need
              frontier models). Upgrading is the honest fix, and it costs{" "}
              {usd(-monthlySavings)} per month more. We&apos;d rather show you
              that than pretend the upgrade is free or hide it.
            </p>
          ) : (
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Across all your lines we found less than {usd(
                HONEST_BRANCH_THRESHOLD,
              )}{" "}
              per month of savings. That&apos;s good news: you&apos;re already
              running a tight stack. We&apos;d rather tell you that than pad
              the report with levers that don&apos;t apply to you.
            </p>
          )}
          <p className="mt-4 text-sm font-medium text-slate-700">
            Want to know when prices drop for your stack?
          </p>
          <div className="mt-2 max-w-xl">
            <SignupForm
              kind="price-drop"
              variant="light"
              placeholder="you@company.com"
              buttonLabel="Tell me when prices drop"
              successMessage="You're on the list — we'll email you when pricing moves for the models in your stack."
            />
          </div>
        </div>
      )}

      {/* Per-line detail */}
      {snapshot.lines.map((line, i) => {
        const current = line.currentModel;
        const recommended = line.recommendedModel;
        const lineSavingsNegative = line.totalMonthlySavings < 0;
        return (
          <div
            key={lineKeys[i]}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Line {i + 1}: {current.name} → {recommended.name}
              </h3>
              <p className="text-sm text-slate-600">
                {lineSavingsNegative ? "Costs more" : "Saves"}{" "}
                <span
                  className={`font-semibold ${
                    lineSavingsNegative ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {usd(Math.abs(line.totalMonthlySavings))}/mo
                </span>{" "}
                ({usd(Math.abs(line.annualSavings))}/yr)
              </p>
            </div>

            <p className="mt-2 text-sm text-slate-600">
              {usd(line.baselineMonthlyCost)}/mo today →{" "}
              {usd(line.optimizedMonthlyCost)}/mo optimized
            </p>

            <p className="mt-1 text-sm text-slate-600">
              {line.requestsPerMonth.toLocaleString("en-US")} requests/month ·{" "}
              {line.avgInputTokens.toLocaleString("en-US")} input and{" "}
              {line.avgOutputTokens.toLocaleString("en-US")} output tokens per request
            </p>

            {/* MODEL_TIERS.md decision #1: the task-type floor is never silent */}
            {line.taskType === "agentic-multi-step" && (
              <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Agentic / multi-step work is held to frontier-tier models:
                public agentic benchmarks (Terminal-Bench, FrontierCode) place
                only frontier models in the top band, so this line is never
                downgraded below frontier tier (see MODEL_TIERS.md).
              </p>
            )}

            {/* Lever contribution chart */}
            <div className="mt-4 space-y-2">
              <p className="text-sm font-medium text-slate-700">
                Where the savings come from
              </p>
              {line.leverContributions.map((c) => (
                <LeverBar
                  key={c.lever}
                  lever={c.lever}
                  savings={c.monthlySavings}
                  max={maxLeverSavings}
                />
              ))}
            </div>

            {/* Lever details */}
            <ul className="mt-4 space-y-1 text-sm text-slate-600">
              {line.leverContributions.map((c) => (
                <li key={c.lever}>
                  <span className="font-medium text-slate-700">
                    {LEVER_LABELS[c.lever] ?? c.lever}:
                  </span>{" "}
                  {c.detail}
                </li>
              ))}
            </ul>

            {/* Top-3 comparison for this line */}
            <TopOptionsTable
              recommendedId={line.recommendedModel.id}
              options={line.topOptions}
            />
          </div>
        );
      })}
    </div>
  );
}
