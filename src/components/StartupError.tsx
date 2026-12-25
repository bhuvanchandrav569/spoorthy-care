export function StartupError({ message }: { message: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-ivory px-6 text-navy">
      <section role="alert" className="max-w-xl rounded-xl border border-rose-200 bg-white p-8 shadow-card">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sage-600">Spoorthy Care</p>
        <h1 className="mt-2 text-2xl font-semibold">Saved data needs attention</h1>
        <p className="mt-3 text-sm text-slate-700">{message}</p>
        <p className="mt-3 text-xs text-slate-500">
          Nothing was overwritten. Inspect the saved data in the browser before resetting it.
        </p>
      </section>
    </main>
  );
}
