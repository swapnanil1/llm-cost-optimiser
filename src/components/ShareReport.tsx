"use client";

import { useRef, useState, type FormEvent } from "react";
import type { WorkloadLineForm } from "@/lib/workload";

type SavedReport = { reportId: string; reportUrl: string };

export function ShareReport({ lines }: { lines: WorkloadLineForm[] }) {
  const requestId = useRef<string | null>(null);
  const [saved, setSaved] = useState<SavedReport>();
  const [busy, setBusy] = useState<"save" | "email" | null>(null);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);

  async function save() {
    if (saved) return saved;
    requestId.current ??= crypto.randomUUID();
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: requestId.current, lines }),
    });
    if (!response.ok) throw new Error();
    const report: SavedReport = await response.json();
    if (!report.reportUrl || !report.reportId) throw new Error();
    setSaved(report);
    return report;
  }

  async function share() {
    if (saved) {
      try {
        await navigator.clipboard.writeText(saved.reportUrl);
        setMessage("Link copied.");
      } catch {
        setMessage("Select the link above and copy it manually.");
      }
      return;
    }
    setBusy("save");
    setMessage("");
    try {
      await save();
    } catch {
      setMessage("Couldn't save this report. Your results are still here. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function emailReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || sent) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy("email");
    setMessage("");
    try {
      const { reportId } = await save();
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, reportId, kind: "report-request" }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setMessage(result.error || "Email could not be confirmed. Copy the link or retry.");
        return;
      }
      setSent(true);
    } catch {
      setMessage("Email could not be confirmed. Please retry or copy the report link.");
    } finally {
      setBusy(null);
    }
  }

  const mode = process.env.REPORT_EMAIL_MODE;
  const field = "mt-1 block w-full rounded-md border border-slate-400 bg-white p-2 text-slate-900";
  const button = "rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white disabled:opacity-60";
  const emailForm = sent ? (
    <p role="status" className="mt-4 text-emerald-800">Report email accepted for delivery.</p>
  ) : (
    <form onSubmit={emailReport} className="mt-5 border-t border-slate-200 pt-4 text-sm">
      <label className="block font-medium">Report email address
        <input name="email" type="email" autoComplete="email" required maxLength={254}
          placeholder="you@company.com" className={field} />
      </label>
      <details className="my-4">
        <summary className="cursor-pointer text-indigo-800">Company details (optional)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label>Company<input name="company" autoComplete="organization" maxLength={200} className={field} /></label>
          <label>Role<input name="role" autoComplete="organization-title" maxLength={120} className={field} /></label>
          <label>Monthly LLM spend
            <select name="spendBand" className={field}>
              <option value="">Prefer not to say</option>
              <option value="under-1k">Under $1,000</option>
              <option value="1k-10k">$1,000–$9,999</option>
              <option value="10k+">$10,000 or more</option>
            </select>
          </label>
        </div>
      </details>
      <button type="submit" disabled={!!busy} className={button}>
        {busy === "email" ? "Sending…" : "Email my report"}
      </button>
    </form>
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold">Save or share this report</h2>
      <p className="mt-1 text-sm text-slate-600">
        Anyone with the public link can see your models,
        usage and costs. Your contact details and original prompt stay private.
      </p>
      {(mode === "test" || mode === "off") && (
        <p className="mt-3 text-sm text-slate-700">
          {mode === "test"
            ? "Automatic email delivery is limited to the site owner in this demo."
            : "Automatic email delivery is unavailable."}{" "}
          {saved ? "Copy the link or send it from your email app." : "Create a link to share it from your own email app."}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {saved && <a className="min-w-0 break-all text-indigo-700 underline" href={saved.reportUrl}>{saved.reportUrl}</a>}
        <button type="button" disabled={!!busy} onClick={share}
          className="rounded-lg border border-indigo-600 px-4 py-2 font-medium text-indigo-800">
          {saved ? "Copy link" : busy === "save" ? "Saving…" : "Create public link"}
        </button>
        {saved && (
          <a className="font-medium text-indigo-800 underline"
            href={`mailto:?subject=LLM%20cost%20report&body=${encodeURIComponent(saved.reportUrl)}`}>
            Open in email app
          </a>
        )}
      </div>
      {mode === "test" ? (
        <details className="mt-4 text-sm text-slate-600">
          <summary className="cursor-pointer">Test delivery for the site owner</summary>
          {emailForm}
        </details>
      ) : mode === "off" ? null : emailForm}
      <p role="status" className="mt-2 text-sm">{message}</p>
    </section>
  );
}
