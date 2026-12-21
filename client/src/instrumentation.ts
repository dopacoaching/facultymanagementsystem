// Runs once when a server instance starts (Next.js instrumentation hook).
// TEMPORARY (Dec 2026): CPU per route, see src/lib/requestTiming.ts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { installRequestTiming } = await import('./lib/requestTiming')
  installRequestTiming()
}
