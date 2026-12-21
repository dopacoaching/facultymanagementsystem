// TEMPORARY (Dec 2026): which routes use the Vercel Active CPU (Hobby plan, no per-route usage view).
// Every request the server handles (API routes and page renders) logs one line and adds to a
// per-day, per-route total in the `request_timings` collection (Vercel Hobby keeps logs only
// 1 hour). Totals expire by themselves after 35 days. Read them with
// `npx tsx scripts/timing-report.ts` (from client/). Installed from src/instrumentation.ts;
// remove both files and the script when done.
//
// No route file is touched: this times requests where Node's HTTP server hands them to Next.js.
// CPU is process.cpuUsage() around the request: while two requests overlap on one instance
// (Fluid compute), each counts the other's CPU too, so totals run a little high. "(cold start)"
// is the CPU an instance used starting up before its first request.
import http from 'node:http'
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

/** /hr/faculty/6650...?_rsc=x -> /hr/faculty/:id, so one route is one row. */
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

function timeRequest(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = req.url ?? '/'
  if (url.startsWith('/_next/static') || url.startsWith('/_next/webpack-hmr') || url === '/favicon.ico') return
  if (!started) {
    started = true
    const cold = ms(process.cpuUsage())
    console.log(`[timing] (cold start) cpu=${cold}ms`)
    add('(cold start)', cold, 0)
  }
  const cpu0 = process.cpuUsage()
  const t0 = process.hrtime.bigint()
  res.once('finish', () => {
    const route = `${req.method} ${routeOf(url)}`
    const cpuMs = ms(process.cpuUsage(cpu0))
    const wallMs = Math.round(Number(process.hrtime.bigint() - t0) / 1e6)
    console.log(`[timing] ${route} ${res.statusCode} cpu=${cpuMs}ms wall=${wallMs}ms`)
    add(route, cpuMs, wallMs)
  })
  flush()
}

/** Time every request any Node HTTP server in this process receives. Never throws into a request. */
export function installRequestTiming() {
  const proto = http.Server.prototype as unknown as { emit: (...a: unknown[]) => boolean; __timed?: boolean }
  if (proto.__timed) return
  proto.__timed = true
  const emit = proto.emit
  proto.emit = function (this: unknown, ...args: unknown[]) {
    if (args[0] === 'request') {
      try { timeRequest(args[1] as http.IncomingMessage, args[2] as http.ServerResponse) } catch { /* never break a request */ }
    }
    return emit.apply(this, args)
  }
}
