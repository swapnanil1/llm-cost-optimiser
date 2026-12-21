import Link from "next/link";

export default function MissingReport() {
  return (
    <section className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6">
      <h1 className="text-2xl font-semibold">Report not found</h1>
      <p className="my-4 text-slate-600">
        Check that you copied the full link, or ask the sender for a new one.
      </p>
      <Link className="font-medium text-indigo-700 underline" href="/analyze">
        Analyze your own workload
      </Link>
    </section>
  );
}
