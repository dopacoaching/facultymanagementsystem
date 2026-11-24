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

/** PUT /api/hr/reports/allowances — HR/Admin set the TA / accommodation for a faculty on a day
 *  (replaces what was there; both amounts empty/0 removes it). Body: { facultyId, date, ta?, accommodation?, note? } */
export async function PUT(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth
    const forbidden = authorize(payload, 'HR_MANAGER', 'ADMIN')
    if (forbidden) return withToken(forbidden, refreshedToken)

    const body = await req.json().catch(() => null) as { facultyId?: unknown; date?: unknown; ta?: unknown; accommodation?: unknown; note?: unknown } | null
    if (typeof body?.facultyId !== 'string' || !Types.ObjectId.isValid(body.facultyId)) {
      return withToken(json({ error: 'Select a faculty' }, 400), refreshedToken)
    }
    const date = typeof body.date === 'string' ? parseLocalDate(body.date) : null
    if (!date) return withToken(json({ error: 'date must be a YYYY-MM-DD date' }, 400), refreshedToken)
    const ta = amountOf(body.ta)
    const accommodation = amountOf(body.accommodation)
    if (ta === null || accommodation === null) {
      return withToken(json({ error: 'Amounts must be zero or more rupees' }, 400), refreshedToken)
    }
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 120) : ''

    await connectDB()
    const faculty = await Faculty.findById(body.facultyId).select('name').lean()
    if (!faculty) return withToken(json({ error: 'Faculty not found' }, 404), refreshedToken)

    const filter = { facultyId: new Types.ObjectId(body.facultyId), date }
    const before = await FacultyAllowance.findOne(filter).lean()
    const audit = {
      actorUserId: payload.userId, actorRole: payload.role, actorUsername: payload.username,
      category: 'HR' as const, targetType: 'FacultyAllowance', targetName: faculty.name,
      facultyId: body.facultyId, facultyName: faculty.name,
    }
    const prev = before ? { ta: before.taAmount, accommodation: before.accommodationAmount, note: before.note } : null

    if (ta === 0 && accommodation === 0) {
      if (before) {
        await FacultyAllowance.deleteOne({ _id: before._id })
        writeAuditLog({
          ...audit, eventType: 'ALLOWANCE_DELETED', targetId: String(before._id),
          description: `TA/accommodation removed for ${faculty.name} on ${toLocalISODate(date)}`, metadata: { from: prev },
        }).catch(() => null)
      }
      return withToken(json({ ok: true, removed: !!before }), refreshedToken)
    }

    const doc = await FacultyAllowance.findOneAndUpdate(
      filter,
      { $set: { taAmount: ta, accommodationAmount: accommodation, note: note || undefined, updatedByUserId: new Types.ObjectId(payload.userId) } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    )
    writeAuditLog({
      ...audit, eventType: 'ALLOWANCE_UPDATED', targetId: String(doc?._id),
      description: `TA Rs ${ta} / accommodation Rs ${accommodation} set for ${faculty.name} on ${toLocalISODate(date)}`,
      metadata: { from: prev, to: { ta, accommodation, note } },
    }).catch(() => null)
    return withToken(json({ ok: true, removed: false }), refreshedToken)
  } catch (err) {
    console.error('[PUT /api/hr/reports/allowances]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
