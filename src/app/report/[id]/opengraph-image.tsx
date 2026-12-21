import { ImageResponse } from "next/og";
import { getReportById } from "@/lib/db/server";
import { annualHeadline } from "./headline";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "LLM Cost Optimizer annual estimate";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const report = await getReportById((await params).id);
  if (!report) return new Response(null, { status: 404 });
  const savings = report.totals.annualSavings;
  const [amount, ...label] = annualHeadline(savings).split(" ");
  return new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between",
      background: "#17164a", color: "white", padding: 78, width: "100%", height: "100%" }}>
      <div style={{ fontSize: 36 }}>Meterline  /  LLM Cost Optimizer</div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: Math.min(132, 1570 / amount.length), color: savings < 0 ? "#fecdd3" : "#6ee7b7" }}>{amount}</div>
        <div style={{ fontSize: 58 }}>{label.join(" ")}</div>
      </div>
      <div style={{ fontSize: 28, color: "#c7d2fe" }}>{"Report saved " + report.computedAt.slice(0, 10)}</div>
    </div>, size,
  );
}
