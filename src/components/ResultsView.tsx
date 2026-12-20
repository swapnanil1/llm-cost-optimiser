"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import {
  compareTopOptions,
  optimizeWorkload,
  type EngineResult,
  type LineOption,
} from "@/lib/cost-engine/engine";
import { requiredTierFor, type WorkloadLineForm } from "@/lib/workload";

/** Thresholds from the assignment brief for the results page. */
const METERLINE_PROMOTION_THRESHOLD = 1_000; // $/mo savings → promote Meterline
const HONEST_BRANCH_THRESHOLD = 50; // $/mo savings → honest "nothing to find" branch

const LEVER_LABELS: Record<string, string> = {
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

/** Converts form lines into engine inputs. */
export function toEngineLines(lines: WorkloadLineForm[]) {
  return lines.map((l) => ({
    modelId: l.modelId,
    requiredTier: requiredTierFor(l.qualityRequirement),
    requestsPerMonth: l.requestsPerMonth,
    avgInputTokens: l.avgInputTokens,
    avgOutputTokens: l.avgOutputTokens,
    repeatedPrefixTokens: Math.round(
      l.avgInputTokens * l.repeatedPrefixShare,
    ),
    batchableShare: l.batchableShare,
  }));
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
  const width = max > 0 ? Math.max(2, (savings / max) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="w-52 shrink-0 text-sm text-slate-600">
        {LEVER_LABELS[lever] ?? lever}
      </span>
      <div className="h-5 flex-1 overflow-hidden rounded bg-slate-100">
        <div
          className="h-full rounded bg-indigo-500"
          style={{ width: `${width}%` }}
        />
      </div>
      <span className="w-24 shrink-0 text-right text-sm font-medium tabular-nums text-slate-800">
        {usd(savings)}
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
        duplicate?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setPhase("error");
        setMessage(data.error ?? "Something went wrong. Please try again.");
        return;
      }
      setPhase("done");
      setMessage(
        data.duplicate
          ? "You're already on the list for this one."
          : successMessage,
      );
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
  line,
  options,
}: {
  line: EngineResult["lines"][number];
  options: LineOption[];
}) {
  const recommendedId = line.recommendedModel.id;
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

export function ResultsView({ lines }: { lines: WorkloadLineForm[] }) {
  const result: EngineResult = useMemo(
    () => optimizeWorkload(toEngineLines(lines)),
    [lines],
  );

  const optionsByLine = useMemo(
    () => result.lines.map((l) => compareTopOptions(l.input)),
    [result],
  );

  const maxLeverSavings = Math.max(
    1,
    ...result.lines.flatMap((l) =>
      l.leverContributions.map((c) => c.monthlySavings),
    ),
  );

  const monthlySavings = result.totalMonthlySavings;
  const showMeterlineBanner = monthlySavings > METERLINE_PROMOTION_THRESHOLD;
  const showHonestBranch = monthlySavings < HONEST_BRANCH_THRESHOLD;

  return (
    <div className="space-y-8">
      {/* Headline totals */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-6">
        <h2 className="text-lg font-semibold text-slate-900">
          Your estimated savings
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-sm text-slate-600">Current spend / month</p>
            <p className="text-2xl font-bold tabular-nums text-slate-900">
              {usd(result.totalBaselineMonthly)}
            </p>
          </div>
          <div>
            <p className="text-sm text-slate-600">Optimized / month</p>
            <p className="text-2xl font-bold tabular-nums text-slate-900">
              {usd(result.totalOptimizedMonthly)}
            </p>
          </div>
          <div>
            <p className="text-sm text-slate-600">You save / month</p>
            <p className="text-2xl font-bold tabular-nums text-emerald-700">
              {usd(monthlySavings)}
            </p>
          </div>
          <div>
            <p className="text-sm text-slate-600">You save / year</p>
            <p className="text-2xl font-bold tabular-nums text-emerald-700">
              {usd(result.totalAnnualSavings)}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Includes Meterline&apos;s flat 20% committed-capacity discount (
          {usd(result.meterlineDiscountMonthly)}/mo). Estimates only — actual
          savings depend on your traffic patterns.
        </p>
      </div>

      {/* Assignment rule: savings over $1,000/month → surface Meterline prominently */}
      {showMeterlineBanner && (
        <div className="rounded-xl bg-indigo-600 p-6 text-white shadow-sm">
          <h2 className="text-lg font-semibold">
            Capture more of this savings with Meterline
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-indigo-100">
            This report already counts Meterline&apos;s flat 20%
            committed-capacity discount — worth{" "}
            {usd(result.meterlineDiscountMonthly)}/month at your volumes. We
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
      {showHonestBranch && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6">
          <h2 className="text-lg font-semibold text-slate-900">
            Your setup is already efficient — we&apos;re not inventing savings
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Across all your lines we found less than {usd(
              HONEST_BRANCH_THRESHOLD,
            )}{" "}
            per month of savings. That&apos;s good news: you&apos;re already
            running a tight stack. We&apos;d rather tell you that than pad the
            report with levers that don&apos;t apply to you.
          </p>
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
      {result.lines.map((line, i) => {
        const current = line.currentModel;
        const recommended = line.recommendedModel;
        return (
          <div
            key={`${current.id}-${recommended.id}-${line.input.requestsPerMonth}-${line.input.avgInputTokens}`}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Line {i + 1}: {current.name} → {recommended.name}
              </h3>
              <p className="text-sm text-slate-600">
                Saves{" "}
                <span className="font-semibold text-emerald-700">
                  {usd(line.totalMonthlySavings)}/mo
                </span>{" "}
                ({usd(line.annualSavings)}/yr)
              </p>
            </div>

            <p className="mt-2 text-sm text-slate-600">
              {usd(line.baselineMonthlyCost)}/mo today →{" "}
              {usd(line.optimizedMonthlyCost)}/mo optimized
            </p>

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
            <TopOptionsTable line={line} options={optionsByLine[i]} />
          </div>
        );
      })}
    </div>
  );
}