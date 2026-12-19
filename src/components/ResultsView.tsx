"use client";

import { useMemo } from "react";
import { optimizeWorkload, type EngineResult } from "@/lib/cost-engine/engine";
import { requiredTierFor, type WorkloadLineForm } from "@/lib/workload";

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

export function ResultsView({ lines }: { lines: WorkloadLineForm[] }) {
  const result: EngineResult = useMemo(
    () => optimizeWorkload(toEngineLines(lines)),
    [lines],
  );

  const maxLeverSavings = Math.max(
    1,
    ...result.lines.flatMap((l) => l.leverContributions.map((c) => c.monthlySavings)),
  );

  return (
    <div className="space-y-8">
      {/* Headline totals */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-6">
        <h2 className="text-lg font-semibold text-slate-900">
          Your estimated savings
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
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

            {/* Model comparison note */}
            <p className="mt-3 text-xs text-slate-500">
              Current: {current.name} ({current.provider}, {current.tier} tier)
              {" · "}
              Recommended: {recommended.name} ({recommended.provider},{" "}
              {recommended.tier} tier)
            </p>
          </div>
        );
      })}
    </div>
  );
}