/**
 * Converts validated intake output into form workload lines.
 * Kept separate from the schema so it can be unit-tested without React.
 */

import { emptyLine, type WorkloadLineForm } from "@/lib/workload";
import type { IntakeResult } from "@/lib/intake/schema";

/** Maps validated intake lines to editable form lines. */
export function intakeToWorkloadLines(result: IntakeResult): WorkloadLineForm[] {
  return result.lines.map((line, i) => ({
    ...emptyLine(`intake-${i}-${Date.now()}`),
    modelId: line.modelId.value,
    taskType: line.taskType.value,
    qualityRequirement: line.qualityRequirement.value,
    requestsPerMonth: line.requestsPerMonth.value,
    avgInputTokens: line.avgInputTokens.value,
    avgOutputTokens: line.avgOutputTokens.value,
    repeatedPrefixShare: line.repeatedPrefixShare.value,
    batchableShare: line.batchableShare.value,
  }));
}