import type { WorkloadLineForm } from "@/lib/workload";

type Preset = {
  label: string;
  description: string;
  line: WorkloadLineForm;
};

// The text exercises real AI intake. The structured sample is only offered
// when extraction fails, so visitors can still try the calculator offline.
export const presets: readonly Preset[] = [
  {
    label: "Support chatbot",
    description: "Our support chatbot handles 80,000 chats a month on Claude Fable 5.2. Each request averages 2,000 input tokens and 400 output tokens. Half the input is a repeated prompt. We need live replies and good-enough quality.",
    line: {
      id: "sample-chat", modelId: "claude-fable-5.2", taskType: "chat",
      qualityRequirement: "good-enough", requestsPerMonth: 80000,
      avgInputTokens: 2000, avgOutputTokens: 400, repeatedPrefixShare: 0.5, batchableShare: 0,
    },
  },
  {
    label: "Ticket tagging",
    description: "We classify 250,000 support tickets a month using GPT-6.2 Sol. Each ticket needs 600 input tokens and 30 output tokens. The instructions repeat across 25% of the input. Everything can run overnight. We want the cheapest model that works.",
    line: {
      id: "sample-tickets", modelId: "gpt-6.2-sol", taskType: "classification-extraction",
      qualityRequirement: "cheapest-that-works", requestsPerMonth: 250000,
      avgInputTokens: 600, avgOutputTokens: 30, repeatedPrefixShare: 0.25, batchableShare: 1,
    },
  },
  {
    label: "Coding agent",
    description: "Our multi-step coding agent makes 12,000 requests a month on GPT-6.3 Astra. Each call averages 8,000 input tokens and 1,200 output tokens. A shared prefix accounts for 40% of input. Every call is interactive and must stay on a frontier model.",
    line: {
      id: "sample-agent", modelId: "gpt-6.3-astra", taskType: "agentic-multi-step",
      qualityRequirement: "must-stay-frontier", requestsPerMonth: 12000,
      avgInputTokens: 8000, avgOutputTokens: 1200, repeatedPrefixShare: 0.4, batchableShare: 0,
    },
  },
];
