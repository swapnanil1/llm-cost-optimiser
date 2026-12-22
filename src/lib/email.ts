import { getClient } from "@/lib/db/server";

export async function sendReport(leadId: string, reportId: string, email: string) {
  const { APP_URL, RESEND_API_KEY, EMAIL_FROM } = process.env;
  if (!APP_URL || !RESEND_API_KEY || !EMAIL_FROM) throw new Error("Missing email configuration");
  const link = new URL("/report/" + reportId, APP_URL);
  if (!["https:", "http:"].includes(link.protocol)) throw new Error("Invalid report URL");
  const db = getClient();
  const { data, error } = await db.rpc("begin_delivery", { p_lead: leadId, p_report: reportId });
  if (error) throw error;
  if (data === "accepted") return;
  if (data !== "send") throw new Error("Delivery unavailable");

  let providerId: string | null = null;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + RESEND_API_KEY,
        "Idempotency-Key": "report/" + leadId + "/" + reportId,
      },
      body: JSON.stringify({
        from: EMAIL_FROM, to: [email], subject: "Your LLM cost report",
        text: "View your saved report and model comparisons here\n\n" + link.href +
          "\n\nAnyone with this link can see the models, usage and estimated costs.\n\nMeterline",
      }),
    });
    if (!response.ok) throw new Error("Provider rejected request");
    const result = await response.json();
    if (typeof result.id !== "string" || !result.id) throw new Error("Missing receipt");
    providerId = result.id;
  } catch {
    providerId = null;
  }
  // A late failure must never overwrite a successful concurrent send.
  const update = providerId
    ? { status: "accepted", provider_id: providerId, accepted_at: new Date().toISOString() }
    : { status: "failed" };
  const saved = await db.from("report_deliveries").update(update)
    .eq("lead_id", leadId).eq("report_id", reportId).neq("status", "accepted")
    .select("status");
  if (!providerId || saved.error || !saved.data?.length) throw new Error("Status update failed");
}
