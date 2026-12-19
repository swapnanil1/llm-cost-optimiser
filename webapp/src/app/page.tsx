export default function HomePage() {
  return (
    <div className="flex flex-col items-center gap-6 pt-16 text-center">
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
        Is your LLM bill leaving money on the table?
      </h1>
      <p className="max-w-xl text-lg text-slate-600">
        Describe your workload and get an instant breakdown of what you spend
        today versus what cheaper models, caching, and batch pricing could save
        you.
      </p>
      <a
        href="/analyze"
        className="rounded-lg bg-slate-900 px-6 py-3 text-white font-medium hover:bg-slate-700 transition-colors"
      >
        Estimate my savings
      </a>
    </div>
  );
}