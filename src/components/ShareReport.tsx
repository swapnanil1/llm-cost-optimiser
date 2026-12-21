"use client";

import { useRef, useState } from "react";
import type { WorkloadLineForm } from "@/lib/workload";

export function ShareReport({ lines }: { lines: WorkloadLineForm[] }) {
  const requestId = useRef<string | null>(null);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      requestId.current ??= crypto.randomUUID();
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: requestId.current, lines }),
      });
      if (!response.ok) throw new Error();
      const { reportUrl } = await response.json();
      if (!reportUrl) throw new Error();
      setUrl(reportUrl);
    } catch {
      setMessage("Couldn't save this report. Your results are still here. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied.");
    } catch {
      setMessage("Select the link above and copy it manually.");
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold">Share this report</h2>
      <p className="mt-1 text-sm text-slate-600">
        Anyone with the link can see your models, usage and costs. Your email,
        company and original prompt stay private.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {url && <a className="min-w-0 break-all text-indigo-700 underline" href={url}>{url}</a>}
        <button type="button" disabled={saving} onClick={url ? copy : save}
          className="rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white disabled:opacity-60">
          {url ? "Copy link" : saving ? "Saving…" : "Create public link"}
        </button>
      </div>
      <p role="status" className="mt-2 text-sm">{message}</p>
    </section>
  );
}
