import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/ResultsView";
import { getReportById } from "@/lib/db/server";
import { annualHeadline } from "./headline";

type Props = { params: Promise<{ id: string }> };
const load = cache(async (id: string) => {
  const report = await getReportById(id);
  if (!report) notFound();
  return report;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const report = await load(id);
  const title = annualHeadline(report.totals.annualSavings);
  const description = "Compare monthly LLM costs, model choices and estimated savings.";
  const base = new URL(process.env.APP_URL || "http://localhost:3000");
  const url = new URL('/report/' + id, base);
  const images = [url.href + "/opengraph-image"];
  return {
    metadataBase: base, title, description, robots: { index: false },
    openGraph: { title, description, url, images },
    twitter: { title, description, card: "summary_large_image", images },
  };
}

export default async function SavedReport({ params }: Props) {
  const { id } = await params;
  const snapshot = await load(id);
  return (
    <>
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">LLM cost report</h1>
          <p className="mt-2 text-sm text-slate-600">
            Saved {snapshot.computedAt.slice(0, 10)} · Pricing as of {snapshot.pricingVersion}
          </p>
        </div>
        <Link href="/analyze" className="font-medium text-indigo-700 underline">Analyze your own workload</Link>
      </header>
      <ReportView snapshot={snapshot} />
    </>
  );
}
