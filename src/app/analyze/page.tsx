"use client";

import { useState } from "react";
import { WorkloadForm } from "@/components/WorkloadForm";
import { ResultsView } from "@/components/ResultsView";
import { IntakePanel } from "@/components/IntakePanel";
import type { WorkloadLineForm } from "@/lib/workload";

export default function AnalyzePage() {
  const [lines, setLines] = useState<WorkloadLineForm[] | null>(null);

  return (
    <div className="pt-8">
      <h1 className="text-2xl font-semibold text-slate-900">
        Workload input
      </h1>
      <p className="mt-2 text-slate-600">
        Describe each workload line you run today. We&apos;ll estimate what
        you&apos;d save with cheaper models, prompt caching, batch pricing, and
        routing — plus Meterline&apos;s flat 20% committed-capacity discount.
      </p>

      <div className="mt-6">
        <IntakePanel onAccept={setLines} />
      </div>

      <div className="mt-6">
        <WorkloadForm onAnalyze={setLines} />
      </div>

      {lines && (
        <div className="mt-10">
          <ResultsView lines={lines} />
        </div>
      )}
    </div>
  );
}