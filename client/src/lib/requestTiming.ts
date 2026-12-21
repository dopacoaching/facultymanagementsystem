// TEMPORARY (Dec 2026): which routes use the Vercel Active CPU (Hobby plan, no per-route usage view).
// Every request the server handles (API routes and page renders) logs one line and adds to a
// per-day, per-route total in the `request_timings` collection (Vercel Hobby keeps logs only
// 1 hour). Totals expire by themselves after 35 days. Read them with
// `npx tsx scripts/timing-report.ts` (from client/). Installed from src/instrumentation.ts;
// remove both files, the script and the three @opentelemetry packages when done.
//
// No route file is touched: Next.js reports every request it handles as an OpenTelemetry
// "span" (named "GET /api/x/[id]" once the route is known). This registers a minimal tracer
// that keeps only those request spans, and times them.
// CPU is process.cpuUsage() around the request: while two requests overlap on one instance
// (Fluid compute), each counts the other's CPU too, so totals run a little high. "(cold start)"
// is the CPU an instance used starting up before its first request.
import { context, trace, type Context, type Attributes } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import {
  BasicTracerProvider, SamplingDecision,
  type ReadableSpan, type Sampler, type SamplingResult, type Span, type SpanProcessor,
} from '@opentelemetry/sdk-trace-base'
import mongoose from 'mongoose'

export const COLLECTION = 'request_timings'
const KEEP_DAYS = 35
const FLUSH_EVERY_MS = 30_000

type Totals = { count: number; cpuMs: number; wallMs: number; maxCpuMs: number }
let pending = new Map<string, Totals>()
let lastFlush = Date.now()
let flushing: Promise<void> | null = null
let indexed = false
let started = false

/** Fallback when Next.js didn't name the route: /hr/faculty/6650...?_rsc=x -> /hr/faculty/:id */
export const routeOf = (url: string) => (url.split('?')[0]
  .replace(/\/[0-9a-f]{24}(?=\/|$)/gi, '/:id')
  .replace(/\/\d+(?=\/|$)/g, '/:n')) || '/'

const ms = (u: NodeJS.CpuUsage) => Math.round((u.user + u.system) / 1000)

function add(route: string, cpuMs: number, wallMs: number) {
  const s = pending.get(route) ?? { count: 0, cpuMs: 0, wallMs: 0, maxCpuMs: 0 }
  s.count += 1; s.cpuMs += cpuMs; s.wallMs += wallMs; s.maxCpuMs = Math.max(s.maxCpuMs, cpuMs)
  pending.set(route, s)
}

/** Write the totals collected so far: at most every 30 s, once the app has connected to MongoDB. */
function flush() {
  if (!pending.size || flushing || Date.now() - lastFlush < FLUSH_EVERY_MS) return
  if (mongoose.connection.readyState !== 1) return
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) // India date
  const expiresAt = new Date(Date.now() + KEEP_DAYS * 864e5)
  const ops = [...pending].map(([route, s]) => ({
    updateOne: {
      filter: { _id: `${day} ${route}` },
      update: {
        $setOnInsert: { day, route, expiresAt },
        $inc: { count: s.count, cpuMs: s.cpuMs, wallMs: s.wallMs },
        $max: { maxCpuMs: s.maxCpuMs },
      },
      upsert: true,
    },
  }))
  pending = new Map()
  lastFlush = Date.now()
  flushing = (async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const coll = mongoose.connection.collection<any>(COLLECTION)
    if (!indexed) { await coll.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }); indexed = true }
    await coll.bulkWrite(ops, { ordered: false })
  })().catch((err) => console.warn(`[timing] could not save totals: ${err.message}`))
    .finally(() => { flushing = null })
  // Keep the instance awake until written (Vercel's request context, as @vercel/functions uses it)
  try {
    const ctx = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } }>)[Symbol.for('@vercel/request-context')]
    ctx?.get?.()?.waitUntil?.(flushing)
  } catch { /* no request context */ }
}

/** Record only the outermost span of each request; Next.js's inner spans stay no-ops (no cost). */
const requestsOnly: Sampler = {
  shouldSample: (ctx: Context): SamplingResult => ({
    decision: trace.getSpan(ctx) ? SamplingDecision.NOT_RECORD : SamplingDecision.RECORD,
  }),
  toString: () => 'requestsOnly',
}

const cpuAtStart = new WeakMap<object, NodeJS.CpuUsage>()

const timer: SpanProcessor = {
  onStart(span: Span) {
    if (!started) {
      started = true
      const cold = ms(process.cpuUsage())
      console.log(`[timing] (cold start) cpu=${cold}ms`)
      add('(cold start)', cold, 0)
    }
    cpuAtStart.set(span, process.cpuUsage())
    flush()
  },
  onEnd(span: ReadableSpan) {
    const cpu0 = cpuAtStart.get(span)
    if (!cpu0) return
    const a: Attributes = span.attributes
    const method = String(a['http.method'] ?? '')
    // Named "GET /api/x/[id]" (or "RSC GET /hr/..." for page navigations) once the route is known
    // (API routes are named after their file: "\api\x\route" on Windows, "/api/x/route" on Linux)
    const route = a['next.route']
      ? span.name.replace(/\\/g, '/').replace(/\/(route|page)$/, '')
      : `${method} ${routeOf(String(a['http.target'] ?? span.name))}`
    const cpuMs = ms(process.cpuUsage(cpu0))
    const wallMs = Math.round(span.duration[0] * 1e3 + span.duration[1] / 1e6)
    console.log(`[timing] ${route} ${a['http.status_code'] ?? ''} cpu=${cpuMs}ms wall=${wallMs}ms`)
    add(route, cpuMs, wallMs)
  },
  forceFlush: async () => {},
  shutdown: async () => {},
}

/** Register the tracer once per server instance. Never throws into the app. */
export function installRequestTiming() {
  try {
    const provider = new BasicTracerProvider({ sampler: requestsOnly, spanProcessors: [timer] })
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
    trace.setGlobalTracerProvider(provider)
  } catch (err) {
    console.warn(`[timing] not installed: ${(err as Error).message}`)
  }
}
