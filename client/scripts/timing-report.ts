import { config } from 'dotenv'
config({ path: '.env.local' })

import mongoose from 'mongoose'

/**
 * Read-only: which routes used the most CPU (from src/lib/requestTiming.ts).
 * Usage (from client/): npx tsx scripts/timing-report.ts [days, default 7]
 */
async function report() {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MONGODB_URI is required')
  const days = Math.max(1, Number(process.argv[2]) || 7)
  const from = new Date(Date.now() + 5.5 * 3600e3 - (days - 1) * 864e5).toISOString().slice(0, 10)
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000 })
  const rows = await mongoose.connection.db!.collection('request_timings').aggregate<{
    _id: string; count: number; cpuMs: number; wallMs: number; maxCpuMs: number
  }>([
    { $match: { day: { $gte: from } } },
    { $group: { _id: '$route', count: { $sum: '$count' }, cpuMs: { $sum: '$cpuMs' }, wallMs: { $sum: '$wallMs' }, maxCpuMs: { $max: '$maxCpuMs' } } },
    { $sort: { cpuMs: -1 } },
  ]).toArray()
  const total = rows.reduce((a, r) => a + r.cpuMs, 0) || 1
  console.log(`CPU per route since ${from} (India dates), total ${(total / 60000).toFixed(1)} min\n`)
  console.log(['share', 'cpu min', 'requests', 'avg cpu ms', 'max cpu ms', 'avg wall ms', 'route'].join('\t'))
  for (const r of rows) {
    console.log([
      `${(100 * r.cpuMs / total).toFixed(1)}%`, (r.cpuMs / 60000).toFixed(2), r.count,
      Math.round(r.cpuMs / r.count), r.maxCpuMs, Math.round(r.wallMs / r.count), r._id,
    ].join('\t'))
  }
}

report().catch((err) => { console.error(err); process.exitCode = 1 }).finally(() => mongoose.disconnect())
