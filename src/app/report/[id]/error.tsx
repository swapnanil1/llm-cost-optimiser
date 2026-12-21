"use client";

export default function ReportError({ reset }: { reset: () => void }) {
  return (
    <div role="alert">
      <h1 className="text-xl font-semibold">This report is temporarily unavailable</h1>
      <button type="button" onClick={reset} className="mt-4 text-indigo-700 underline">Try again</button>
    </div>
  );
}
