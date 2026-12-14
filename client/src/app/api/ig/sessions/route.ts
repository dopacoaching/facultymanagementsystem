import { NextRequest, NextResponse } from 'next/server'
import { Types } from 'mongoose'
import { connectDB } from '@/lib/db'
import { authenticate, authorize, json, withToken } from '@/lib/auth'
import { Session } from '@/lib/models/Session'
import { resolveExtraBatches } from '@/lib/utils/extraBatches'
import { supersedeNoClass } from '@/lib/services/noClass'
import { findIgPushCampus } from '@/lib/services/pushCampuses'
import { isStaffRole, staffEntryName } from '@/lib/utils/staffEntry'
import { Campus } from '@/lib/models/Campus'
import { Batch, IBatch } from '@/lib/models/Batch'
import { attachBatchNames } from '@/lib/utils/batchNames'
import { chapterSubjectOf } from '@/lib/constants/labSubjects'
import { BatchChapter } from '@/lib/models/BatchChapter'
import { writeAuditLog } from '@/lib/services/salary/audit'
import { isVideoFirstBatch } from '@/lib/utils/batchUtils'
import { dayRangeFilter } from '@/lib/utils/dateRange'
import { normalizeComment } from '@/lib/utils/teacherEdit'
import { normalizeChapters, joinChapters, isOtherChapter } from '@/lib/utils/chapters'
import { unlistedChapters, unlistedChapterMessage } from '@/lib/services/chapterRules'

function isCoordinator(role: string): boolean {
  return role === 'CLASS_TEACHER' || role === 'IG_CLASS_TEACHER'
}

/** GET /api/ig/sessions — scoped to IS batches only */
export async function GET(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth

    const { searchParams } = new URL(req.url)
    let facultyId    = searchParams.get('facultyId') ?? undefined
    const batchId    = searchParams.get('batchId')   ?? undefined
    const from       = searchParams.get('from')      ?? undefined
    const to         = searchParams.get('to')        ?? undefined
    const limitParam = searchParams.get('limit')     ?? undefined

    const filter: Record<string, unknown> = {}

    // FACULTY scope guard
    if (payload.role === 'FACULTY') {
      const theirFacultyId = payload.facultyId
      if (!theirFacultyId) {
        return withToken(json({ error: 'Faculty account not linked to a faculty profile' }, 403), refreshedToken)
      }
      facultyId = theirFacultyId
    }

    await connectDB()

    if (facultyId) {
      try { filter.facultyId = new Types.ObjectId(facultyId) } catch {
        return withToken(json({ error: 'Invalid facultyId' }, 400), refreshedToken)
      }
    }

    // Coordinator scope guard — campus-login/batch-scoped teachers can only ever
    // see their own campus's (or assigned batch's) sessions, regardless of any
    // batchId query param they pass. HR/Admin/managers are unrestricted below.
    if (isCoordinator(payload.role)) {
      let allowedBatchIds: Types.ObjectId[] = []
      if (payload.campusId) {
        try {
          allowedBatchIds = await Batch.find({ type: 'IG', isActive: true, campusId: new Types.ObjectId(payload.campusId) }).distinct('_id')
        } catch { allowedBatchIds = [] }
      } else if (payload.batchId) {
        try { allowedBatchIds = [new Types.ObjectId(payload.batchId)] } catch { allowedBatchIds = [] }
      }
      // A joint class lists the school's batch as an extra batch of someone else's entry.
      filter.$or = [{ batchId: { $in: allowedBatchIds } }, { extraBatchIds: { $in: allowedBatchIds } }]
    } else if (batchId) {
      try { filter.batchId = new Types.ObjectId(batchId) } catch {
        return withToken(json({ error: 'Invalid batchId' }, 400), refreshedToken)
      }
    } else {
      // Scope to IS batches only
      const isIds = await Batch.find({ type: 'IG', isActive: true }).distinct('_id')
      filter.batchId = { $in: isIds }
    }

    if (from && to) {
      const range = dayRangeFilter(from, to)
      if (!range) {
        return withToken(json({ error: 'from and to must be YYYY-MM-DD dates' }, 400), refreshedToken)
      }
      filter.sessionDate = range
    }

    const maxLimit = 500
    const requestedLimit = limitParam ? Math.min(Number(limitParam), maxLimit) : maxLimit

    const sessions = await Session.find(filter)
      .populate('facultyId', 'name subject')
      .sort({ sessionDate: -1 })
      .limit(requestedLimit)

    return withToken(json(await attachBatchNames(sessions)), refreshedToken)
  } catch (err) {
    console.error('[GET /api/ig/sessions]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** POST /api/ig/sessions */
export async function POST(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth

    const forbidden = authorize(payload, 'IG_CLASS_TEACHER', 'CLASS_TEACHER', 'HR_MANAGER', 'ADMIN')
    if (forbidden) return withToken(forbidden, refreshedToken)

    const {
      facultyId, batchId: rawBatchId, batchIds, subject, chapter: rawChapter, chapters: rawChapters, durationHours, sessionDate, timeSlot, classMode,
      scheduledTime, scheduledEndTime, startTime, endTime, breakMinutes, lunchBreakMinutes, afternoonBreakMinutes, updatedByName, comment,
    } = await req.json()
    const chapterList = normalizeChapters(rawChapters, rawChapter)
    const chapter = joinChapters(chapterList)
    if (payload.role === 'IG_CLASS_TEACHER' && typeof subject === 'string') {
      const bad = await unlistedChapters(subject, chapterList)
      if (bad.length) return withToken(json({ error: unlistedChapterMessage(subject, bad) }, 400), refreshedToken)
    }
    const batchId = rawBatchId ?? (Array.isArray(batchIds) ? batchIds[0] : undefined)

    if (!facultyId || !batchId || !subject || !chapter || !sessionDate) {
      return withToken(json({
        error: 'All fields are required: facultyId, batchId, subject, chapter, sessionDate',
      }, 400), refreshedToken)
    }
    // timeSlot is optional — Push Board logs by start time instead of a Session 1/2/3 slot.
    const VALID_TIME_SLOTS = ['SESSION_1', 'SESSION_2', 'SESSION_3']
    if (timeSlot && !VALID_TIME_SLOTS.includes(timeSlot)) {
      return withToken(json({ error: 'timeSlot must be SESSION_1, SESSION_2, or SESSION_3' }, 400), refreshedToken)
    }
    if (!timeSlot && !startTime) {
      return withToken(json({ error: 'startTime is required' }, 400), refreshedToken)
    }
    const VALID_CLASS_MODES = ['ONLINE', 'OFFLINE', 'ONLINE_DOUBT_CLEARANCE', 'OFFLINE_DOUBT_CLEARANCE']
    if (classMode && !VALID_CLASS_MODES.includes(classMode)) {
      return withToken(json({ error: `classMode must be one of: ${VALID_CLASS_MODES.join(', ')}` }, 400), refreshedToken)
    }
    const parsedDuration = Number(durationHours)
    if (!durationHours || isNaN(parsedDuration) || parsedDuration <= 0) {
      return withToken(json({ error: 'durationHours must be greater than 0' }, 400), refreshedToken)
    }

    let facultyOid: Types.ObjectId, batchOid: Types.ObjectId
    try { facultyOid = new Types.ObjectId(facultyId) } catch {
      return withToken(json({ error: 'Invalid facultyId' }, 400), refreshedToken)
    }
    try { batchOid = new Types.ObjectId(batchId) } catch {
      return withToken(json({ error: 'Invalid batchId' }, 400), refreshedToken)
    }

    const date = new Date(sessionDate)
    if (isNaN(date.getTime())) {
      return withToken(json({ error: 'Invalid sessionDate' }, 400), refreshedToken)
    }
    date.setHours(0, 0, 0, 0)

    const dayStart = new Date(date)
    const dayEnd   = new Date(date); dayEnd.setHours(23, 59, 59, 999)

    await connectDB()

    const batch = await Batch.findById(batchOid)
    if (!batch) return withToken(json({ error: 'Batch not found' }, 404), refreshedToken)
    if (batch.type !== 'IG') {
      return withToken(json({ error: 'Sessions can only be logged against IG batches on this endpoint' }, 400), refreshedToken)
    }

    const extra = await resolveExtraBatches(batchIds, batch, { igOnly: true })
    if (!extra.ok) return withToken(json({ error: extra.error }, extra.status), refreshedToken)
    const extraBatchOids = extra.extras

    // Coordinator ownership gate — campus-scoped (IG_CLASS_TEACHER) or single-batch-scoped (legacy)
    if (isCoordinator(payload.role)) {
      const ownsByCampus = payload.campusId && payload.campusId === batch.campusId.toString()
      const ownsByBatch  = payload.batchId  && payload.batchId  === batchId
      if (!ownsByCampus && !ownsByBatch) {
        return withToken(json({ error: 'You can only log sessions for your assigned campus or batch.' }, 403), refreshedToken)
      }
    }

    // HR/Admin Push Board: the batch must belong to an active IG school; "Entered by" is the HR/Admin login.
    let enteredBy: string | undefined = updatedByName ?? undefined
    if (isStaffRole(payload.role)) {
      if (!(await findIgPushCampus(batch.campusId.toString()))) {
        return withToken(json({ error: 'That batch does not belong to an active IG school.' }, 400), refreshedToken)
      }
      enteredBy = staffEntryName(payload)
    }

    // DUPLICATE SESSION CHECK — keyed by session slot when given, else by start
    // time (Push Board), so several sessions per day in one batch are allowed.
    const dup = await Session.findOne({
      facultyId: facultyOid,
      batchId:   batchOid,
      ...(timeSlot ? { timeSlot } : { startTime }),
      sessionDate: { $gte: dayStart, $lte: dayEnd },
      status:    { $ne: 'CANCELLED' },
    })
    if (dup) {
      return withToken(json({
        error: timeSlot
          ? `Duplicate session: a session is already logged for this faculty in this batch for ${timeSlot} on this date.`
          : 'Duplicate session: a session is already logged for this faculty in this batch at this start time on this date.',
        code:  'DUPLICATE_SESSION',
      }, 409), refreshedToken)
    }

    // RESIDENTIAL/ONLINE MAX 2-CAMPUS CHECK
    if (isVideoFirstBatch(batch.type)) {
      const todaySessions = await Session.find({
        facultyId:   facultyOid,
        sessionDate: { $gte: dayStart, $lte: dayEnd },
        status:      { $ne: 'CANCELLED' },
      }).populate<{ batchId: IBatch }>('batchId', 'campusId')

      const campusesToday = new Set(
        todaySessions.map((s) => (s.batchId as unknown as IBatch).campusId.toString())
      )
      if (!campusesToday.has(batch.campusId.toString()) && campusesToday.size >= 2) {
        return withToken(json({
          error: 'Faculty already assigned to 2 campuses today.',
          code:  'MAX_CAMPUS_LIMIT',
        }, 409), refreshedToken)
      }
    }

    const session = await Session.create({
      facultyId:     facultyOid,
      batchId:       batchOid,
      extraBatchIds: extraBatchOids.length ? extraBatchOids : undefined,
      subject,
      chapter,
      chapters:      chapterList.length > 1 ? chapterList : undefined,
      classMode:     classMode     || undefined,
      scheduledTime: scheduledTime || undefined,
      scheduledEndTime: scheduledEndTime || undefined,
      startTime:     startTime     ?? undefined,
      endTime:       endTime       ?? undefined,
      breakMinutes:          breakMinutes          ?? undefined,
      lunchBreakMinutes:     lunchBreakMinutes     ?? undefined,
      afternoonBreakMinutes: afternoonBreakMinutes ?? undefined,
      updatedByName: enteredBy,
      comment:       normalizeComment(comment) || undefined,
      durationHours: Number(durationHours),
      sessionDate:   date,
      timeSlot:      timeSlot || undefined,
      status:        'COMPLETED',
      loggedByUserId: new Types.ObjectId(payload.userId),
    })

    // A real entry supersedes a "No Class" marker for the same school day.
    const igCampus = await Campus.findById(batch.campusId).select('name').lean()
    if (igCampus) await supersedeNoClass(igCampus.name, dayStart, [batchOid, ...extraBatchOids], batch.campusId).catch(() => null)

    // Auto-mark chapter as facultyClassDone - for every batch that sat the class
    for (const bOid of [batchOid, ...extraBatchOids]) {
      for (const chapterName of chapterList.filter((n) => !isOtherChapter(n))) {
        await BatchChapter.findOneAndUpdate(
          { batchId: bOid, subject: chapterSubjectOf(subject), chapterName },
          {
            $set: {
              facultyClassDone:   true,
              facultyClassDoneAt: date,
              sessionId:          session._id,
            },
            $setOnInsert: { chapterOrder: 0, videoComplete: false },
          },
          { upsert: true }
        )
      }
    }

    writeAuditLog({
      category: 'IG', eventType: 'IG_SESSION_LOGGED',
      actorUserId: payload.userId, actorRole: payload.role, actorUsername: payload.username,
      targetType: 'Session', targetId: session._id.toString(),
      targetName: `${subject} — ${chapter}`,
      description: `IG session logged: ${subject} "${chapter}" on ${date.toDateString()}`,
      metadata: { batchId, facultyId, subject, chapter, sessionDate: date, durationHours: Number(durationHours) },
    }).catch(() => null)

    return withToken(json(session, 201), refreshedToken)
  } catch (err) {
    console.error('[POST /api/ig/sessions]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
