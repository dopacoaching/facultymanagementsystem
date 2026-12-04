import { NextRequest, NextResponse } from 'next/server'
import { Types } from 'mongoose'
import { connectDB } from '@/lib/db'
import { authenticate, authorize, json, withToken } from '@/lib/auth'
import { FacultyAllowance } from '@/lib/models/FacultyAllowance'
import { Faculty } from '@/lib/models/Faculty'
import { writeAuditLog } from '@/lib/services/salary/audit'
import { dayRangeFilter, parseLocalDate, toLocalISODate } from '@/lib/utils/dateRange'

const MAX_AMOUNT = 10_000_000

/** A rupee amount: absent/blank = 0; otherwise a non-negative number, rounded to whole rupees. */
function amountOf(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return 0
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) return null
  return Math.round(n)
}

/** GET /api/hr/reports/allowances?from=&to= — HR/Admin: the TA/accommodation amounts in a date range. */
export async function GET(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth
    const forbidden = authorize(payload, 'HR_MANAGER', 'ADMIN')
    if (forbidden) return withToken(forbidden, refreshedToken)

    const { searchParams } = new URL(req.url)
    const range = dayRangeFilter(searchParams.get('from') ?? '', searchParams.get('to') ?? '')
    if (!range) return withToken(json({ error: 'from and to must be YYYY-MM-DD dates' }, 400), refreshedToken)

    await connectDB()
    const rows = await FacultyAllowance.find({ date: range }).populate('facultyId', 'name type').sort({ date: 1 }).lean()
    return withToken(json(rows.filter((r) => r.facultyId && typeof r.facultyId === 'object').map((r) => {
      const f = r.facultyId as unknown as { _id: Types.ObjectId; name: string; type?: string }
      return {
        _id: String(r._id), facultyId: String(f._id), facultyName: f.name, facultyType: f.type ?? '',
        date: toLocalISODate(new Date(r.date)), ta: r.taAmount ?? 0, accommodation: r.accommodationAmount ?? 0, note: r.note ?? '',
      }
    })), refreshedToken)
  } catch (err) {
    console.error('[GET /api/hr/reports/allowances]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

const MAX_DATES = 62

/** PUT /api/hr/reports/allowances — HR/Admin set the TA / accommodation for a faculty on one or more days.
 *  The same amounts are saved on every day given (replacing what was there); both amounts empty/0 removes them.
 *  Body: { facultyId, dates: ['YYYY-MM-DD', ...] (or date), ta?, accommodation?, note? } */
export async function PUT(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth
    const forbidden = authorize(payload, 'HR_MANAGER', 'ADMIN')
    if (forbidden) return withToken(forbidden, refreshedToken)

    const body = await req.json().catch(() => null) as { facultyId?: unknown; date?: unknown; dates?: unknown; ta?: unknown; accommodation?: unknown; note?: unknown } | null
    if (typeof body?.facultyId !== 'string' || !Types.ObjectId.isValid(body.facultyId)) {
      return withToken(json({ error: 'Select a faculty' }, 400), refreshedToken)
    }
    const rawDates = Array.isArray(body.dates) ? body.dates : body.date !== undefined ? [body.date] : []
    const isoDates = Array.from(new Set(rawDates))
    if (isoDates.length === 0) return withToken(json({ error: 'Select at least one date' }, 400), refreshedToken)
    if (isoDates.length > MAX_DATES) return withToken(json({ error: `Select at most ${MAX_DATES} dates at a time` }, 400), refreshedToken)
    const today = toLocalISODate(new Date())
    const dates: Date[] = []
    for (const iso of isoDates) {
      const d = typeof iso === 'string' ? parseLocalDate(iso) : null
      if (!d) return withToken(json({ error: 'Dates must be YYYY-MM-DD' }, 400), refreshedToken)
      if ((iso as string) > today) return withToken(json({ error: 'Dates cannot be in the future' }, 400), refreshedToken)
      dates.push(d)
    }
    const ta = amountOf(body.ta)
    const accommodation = amountOf(body.accommodation)
    if (ta === null || accommodation === null) {
      return withToken(json({ error: 'Amounts must be zero or more rupees' }, 400), refreshedToken)
    }
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 120) : ''

    await connectDB()
    const faculty = await Faculty.findById(body.facultyId).select('name').lean()
    if (!faculty) return withToken(json({ error: 'Faculty not found' }, 404), refreshedToken)

    const facultyOid = new Types.ObjectId(body.facultyId)
    const audit = {
      actorUserId: payload.userId, actorRole: payload.role, actorUsername: payload.username,
      category: 'HR' as const, targetType: 'FacultyAllowance', targetName: faculty.name,
      facultyId: body.facultyId, facultyName: faculty.name,
    }
    let saved = 0
    let removed = 0
    for (const date of dates) {
      const filter = { facultyId: facultyOid, date }
      const before = await FacultyAllowance.findOne(filter).lean()
      const prev = before ? { ta: before.taAmount, accommodation: before.accommodationAmount, note: before.note } : null
      if (ta === 0 && accommodation === 0) {
        if (!before) continue
        await FacultyAllowance.deleteOne({ _id: before._id })
        removed++
        writeAuditLog({
          ...audit, eventType: 'ALLOWANCE_DELETED', targetId: String(before._id),
          description: `TA/accommodation removed for ${faculty.name} on ${toLocalISODate(date)}`, metadata: { from: prev },
        }).catch(() => null)
        continue
      }
      const doc = await FacultyAllowance.findOneAndUpdate(
        filter,
        {
          $set: {
            taAmount: ta, accommodationAmount: accommodation, updatedByUserId: new Types.ObjectId(payload.userId),
            ...(note ? { note } : {}),
          },
          ...(note ? {} : { $unset: { note: 1 } }),
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      )
      saved++
      writeAuditLog({
        ...audit, eventType: 'ALLOWANCE_UPDATED', targetId: String(doc?._id),
        description: `TA Rs ${ta} / accommodation Rs ${accommodation} set for ${faculty.name} on ${toLocalISODate(date)}`,
        metadata: { from: prev, to: { ta, accommodation, note } },
      }).catch(() => null)
    }
    return withToken(json({ ok: true, saved, removed }), refreshedToken)
  } catch (err) {
    console.error('[PUT /api/hr/reports/allowances]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
