"use client";

/**
 * AI intake panel: a text box where the visitor describes their workload in
 * plain English. On submit, POSTs to /api/intake and shows the extracted
 * fields for review/editing before any cost is calculated. Inferred values
 * are clearly marked. On any failure, shows a clear message and leaves the
 * manual form available — the tool works with the AI turned off.
 */

import { useState } from "react";
import { presets } from "@/lib/intake/presets";
import { MODELS } from "@/lib/pricing/models";
import type { IntakeResult } from "@/lib/intake/schema";
import { intakeToWorkloadLines } from "@/lib/intake/convert";
import type { WorkloadLineForm } from "@/lib/workload";

const TASK_TYPE_LABELS: Record<string, string> = {
  chat: "Chat / assistant",
  "classification-extraction": "Classification / extraction",
  summarisation: "Summarisation",
  "code-generation": "Code generation",
  "rag-qa": "RAG / Q&A over documents",
  "agentic-multi-step": "Agentic / multi-step",
};

const QUALITY_LABELS: Record<string, string> = {
  "must-stay-frontier": "Must stay frontier quality",
  "good-enough": "Good enough is fine",
  "cheapest-that-works": "Cheapest that works",
};

const MODEL_NAMES = new Map(MODELS.map((m) => [m.id, m.name]));

interface IntakePanelProps {
  onAccept: (lines: WorkloadLineForm[]) => void;
}

type Phase = "idle" | "loading" | "review" | "error";

export function IntakePanel({ onAccept }: IntakePanelProps) {
  const [description, setDescription] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const [sample, setSample] = useState<(typeof presets)[number] | null>(null);

  async function handleSubmit(preset: (typeof presets)[number] | null = null) {
    if (phase === "loading") return;
    setSample(preset);
    setPhase("loading");
    setErrorMessage("");
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: preset?.description ?? description }),
      });
      const data = (await res.json()) as {
        lines?: IntakeResult["lines"];
        notes?: string[];
        error?: string;
      };
      if (!res.ok || !data.lines) {
        setErrorMessage(
          data.error ??
            "AI intake failed. Please use the manual form below — it works just as well.",
        );
        setPhase("error");
        return;
      }
      setResult({ lines: data.lines, notes: data.notes ?? [] });
      setPhase("review");
    } catch {
      setErrorMessage(
        "Could not reach the AI intake service. Please use the manual form below.",
      );
      setPhase("error");
    }
  }

  function handleAccept() {
    if (!result) return;
    onAccept(intakeToWorkloadLines(result));
    setSample(null);
    setPhase("idle");
  }

  if (phase === "review" && result) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-zinc-900">
          {sample ? "Review the " + sample.label.toLowerCase() + " sample" : "Review the extracted workload"}
        </h2>
        <p className="mt-1 text-sm text-zinc-600">
          {sample && <span className="mb-2 block">{sample.description}</span>}
          Check these values before calculating. Fields marked{" "}
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
            inferred
          </span>{" "}
          were estimated. Replace the form below to edit these values before calculating.
        </p>

        {result.notes.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-zinc-600">
            {result.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}

        <div className="mt-4 space-y-4">
          {result.lines.map((line, i) => (
            <div
              key={`${line.modelId.value}-${line.taskType.value}-${line.qualityRequirement.value}-${line.requestsPerMonth.value}-${line.avgInputTokens.value}-${line.avgOutputTokens.value}`}
              className="rounded-lg border border-zinc-200 bg-zinc-50 p-4"
            >
              <p className="text-sm font-medium text-zinc-900">
                Line {i + 1}: {MODEL_NAMES.get(line.modelId.value) ?? line.modelId.value}
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <Field label="Task" value={TASK_TYPE_LABELS[line.taskType.value] ?? line.taskType.value} inferred={line.taskType.inferred} />
                <Field label="Quality" value={QUALITY_LABELS[line.qualityRequirement.value] ?? line.qualityRequirement.value} inferred={line.qualityRequirement.inferred} />
                <Field label="Requests / month" value={line.requestsPerMonth.value.toLocaleString()} inferred={line.requestsPerMonth.inferred} />
                <Field label="Avg input tokens" value={line.avgInputTokens.value.toLocaleString()} inferred={line.avgInputTokens.inferred} />
                <Field label="Avg output tokens" value={line.avgOutputTokens.value.toLocaleString()} inferred={line.avgOutputTokens.inferred} />
                <Field label="Repeated prefix" value={`${Math.round(line.repeatedPrefixShare.value * 100)}%`} inferred={line.repeatedPrefixShare.inferred} />
                <Field label="Batchable" value={`${Math.round(line.batchableShare.value * 100)}%`} inferred={line.batchableShare.inferred} />
              </dl>
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleAccept}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700"
          >
            Replace form with these values
          </button>
          <button
            type="button"
            onClick={() => {
              setPhase("idle");
              setResult(null);
              setSample(null);
            }}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            {sample ? "Back to descriptions" : "Edit description"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-zinc-900">
        Describe your workload (optional)
      </h2>
      <p className="mt-1 text-sm text-zinc-600">
        Tell us what you run in plain English — we&apos;ll extract the numbers
        for you. You can always use the manual form below instead.
      </p>
      <fieldset disabled={phase === "loading"} className="mt-4 min-w-0">
        <legend className="text-sm font-medium text-zinc-800">Try a sample with AI</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset.line.id}
              type="button"
              onClick={() => handleSubmit(preset)}
              className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
            >
              {preset.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-zinc-600">
          Select a sample to run AI extraction. Only the sample is sent.
        </p>
      </fieldset>
      <textarea
        disabled={phase === "loading"}
        value={description}
        onChange={(e) => {
          setDescription(e.target.value);
          setPhase("idle");
          setSample(null);
        }}
        rows={4}
        maxLength={4000}
        placeholder="e.g. We run a support chatbot on Claude Fable 5.2, about 500k requests a month, ~2k input tokens each (mostly the same system prompt) and ~400 output tokens. We also do overnight batch classification with GPT-6.2 Sol, ~2M requests a month."
        className="mt-3 w-full rounded-lg border border-zinc-300 p-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
        aria-label="Describe your LLM workload"
      />
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => handleSubmit()}
          disabled={phase === "loading" || description.trim().length === 0}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {phase === "loading" ? "Extracting…" : "Extract with AI"}
        </button>
        <span className="text-xs text-zinc-500">
          {description.length}/4000
        </span>
      </div>
      {phase === "loading" && sample && (
        <p role="status" className="mt-3 text-sm text-indigo-800">
          Extracting the {sample.label.toLowerCase()} sample…
        </p>
      )}
      {phase === "error" && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800"
        >
          {errorMessage}
          {sample && (
            <button
              type="button"
              className="mt-2 block text-left font-semibold underline"
              onClick={() => {
                onAccept([{ ...sample.line }]);
                setSample(null);
                setPhase("idle");
              }}
            >
              Replace form with the {sample.label.toLowerCase()} sample without AI
            </button>
          )}
        </p>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  inferred,
}: {
  label: string;
  value: string;
  inferred: boolean;
}) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="text-zinc-900">
        {value}
        {inferred && (
          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
            inferred
          </span>
        )}
      </dd>
    </div>
  );
}