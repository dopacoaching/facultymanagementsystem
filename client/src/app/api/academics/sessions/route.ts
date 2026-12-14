import { NextRequest, NextResponse } from 'next/server'
import { Types } from 'mongoose'
import { connectDB } from '@/lib/db'
import { authenticate, authorize, json, withToken } from '@/lib/auth'
import { Session } from '@/lib/models/Session'
import { attachBatchNames } from '@/lib/utils/batchNames'
import { resolveExtraBatches } from '@/lib/utils/extraBatches'
import { chapterSubjectOf } from '@/lib/constants/labSubjects'
import { Batch, IBatch } from '@/lib/models/Batch'
import { Faculty } from '@/lib/models/Faculty'
import { supersedeNoClass } from '@/lib/services/noClass'
import { isStaffRole, staffEntryName } from '@/lib/utils/staffEntry'
import { BatchChapter } from '@/lib/models/BatchChapter'
import { SyllabusChapter } from '@/lib/models/SyllabusChapter'
import { writeAuditLog } from '@/lib/services/salary/audit'
import { isVideoFirstBatch } from '@/lib/utils/batchUtils'
import { dayRangeFilter } from '@/lib/utils/dateRange'
import { findPushCampusByName } from '@/lib/services/pushCampuses'
import { resolveCoordinatorCampusName } from '@/lib/utils/coordinatorCampus'
import { isEntryType, shootHours, usesFullBreak } from '@/lib/constants/entryTypes'
import { fullBreakHours } from '@/lib/utils/sessionHours'
import { normalizeComment } from '@/lib/utils/teacherEdit'
import { normalizeChapters, joinChapters, isOtherChapter } from '@/lib/utils/chapters'
import { unlistedChapters, unlistedChapterMessage } from '@/lib/services/chapterRules'

function isCoordinator(role: string): boolean {
  return role === 'CLASS_TEACHER' || role === 'IG_CLASS_TEACHER'
}

/** GET /api/academics/sessions — exclude IS batches when no explicit batchId given */
export async function GET(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth

    const { searchParams } = new URL(req.url)
    let facultyId        = searchParams.get('facultyId')   ?? undefined
    let campusName       = searchParams.get('campusName')  ?? undefined
    const batchId        = searchParams.get('batchId')     ?? undefined
    const batchType      = searchParams.get('batchType')   ?? undefined
    const from           = searchParams.get('from')        ?? undefined
    const to             = searchParams.get('to')          ?? undefined
    const limitParam     = searchParams.get('limit')       ?? undefined

    // Academics: exclude IS batches when no explicit batchId/batchType given
    const excludeBatchType = (!batchId && !batchType) ? 'IG' : undefined

    const filter: Record<string, unknown> = {}

    // FACULTY scope guard
    if (payload.role === 'FACULTY') {
      const theirFacultyId = payload.facultyId
      if (!theirFacultyId) {
        return withToken(json({ error: 'Faculty account not linked to a faculty profile' }, 403), refreshedToken)
      }
      facultyId = theirFacultyId
    }

    // CLASS_TEACHER scope guard — campus-login coordinators may only view their own campus's sessions
    await connectDB()
    if (payload.role === 'CLASS_TEACHER' || payload.role === 'IG_CLASS_TEACHER') {
      // Read from the user's current record so a campus rename doesn't lock out signed-in teachers.
      const own = payload.campusName ? await resolveCoordinatorCampusName(payload) : undefined
      if (!own) {
        return withToken(json({ error: 'Your account is not linked to a campus' }, 403), refreshedToken)
      }
      campusName = own
    }

    if (campusName) {
      // A joint class lists the campus among the campuses of someone else's entry.
      filter.$or = [{ campusName }, { jointCampuses: campusName }]
    }

    if (facultyId) {
      try { filter.facultyId = new Types.ObjectId(facultyId) } catch {
        return withToken(json({ error: 'Invalid facultyId' }, 400), refreshedToken)
      }
    }

    if (batchId) {
      try { filter.batchId = new Types.ObjectId(batchId) } catch {
        return withToken(json({ error: 'Invalid batchId' }, 400), refreshedToken)
      }
    } else if (batchType) {
      const VALID_BATCH_TYPES = ['RESIDENTIAL', 'OFFLINE', 'ONLINE', 'IG']
      if (!VALID_BATCH_TYPES.includes(batchType)) {
        return withToken(json({ error: 'Invalid batchType' }, 400), refreshedToken)
      }
      const batchIds = await Batch.find({ type: batchType as never, isActive: true }).distinct('_id')
      filter.batchId = { $in: batchIds }
    } else if (excludeBatchType) {
      const excludedIds = await Batch.find({ type: excludeBatchType as never, isActive: true }).distinct('_id')
      filter.batchId = { $nin: excludedIds }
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

    // scheduledTime (lateness tracking) is HR/Admin-only — strip it for every other role.
    const canSeeScheduledTime = payload.role === 'HR_MANAGER' || payload.role === 'ADMIN'
    const withNames = await attachBatchNames(sessions)
    const responseBody = canSeeScheduledTime
      ? withNames
      : withNames.map((obj) => {
          delete obj.scheduledTime
          delete obj.scheduledEndTime
          return obj
        })

    return withToken(json(responseBody), refreshedToken)
  } catch (err) {
    console.error('[GET /api/academics/sessions]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** POST /api/academics/sessions */
export async function POST(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth

    const forbidden = authorize(payload, 'CLASS_TEACHER', 'HR_MANAGER', 'ADMIN')
    if (forbidden) return withToken(forbidden, refreshedToken)

    const {
      facultyId, batchId: rawBatchId, batchIds, campusName, classMode, subject, chapter: rawChapter, chapters: rawChapters, syllabusChapterId,
      scheduledTime, scheduledEndTime, updatedByName, comment, durationHours, sessionDate, timeSlot, startTime, endTime,
      breakMinutes, lunchBreakMinutes, afternoonBreakMinutes, sessionCategory, entryType: rawEntryType,
    } = await req.json()
    const chapterList = normalizeChapters(rawChapters, rawChapter)
    const chapter = joinChapters(chapterList)
    if (payload.role === 'CLASS_TEACHER' && typeof subject === 'string') {
      const bad = await unlistedChapters(subject, chapterList)
      if (bad.length) return withToken(json({ error: unlistedChapterMessage(subject, bad) }, 400), refreshedToken)
    }
    // Multi-batch classes send batchIds; the first is the primary batch.
    const batchId = rawBatchId ?? (Array.isArray(batchIds) ? batchIds[0] : undefined)

    if (!facultyId || !subject || !sessionDate) {
      return withToken(json({
        error: 'All fields are required: facultyId, subject, sessionDate',
      }, 400), refreshedToken)
    }
    if (!batchId && !campusName) {
      return withToken(json({ error: 'Either batchId or campusName is required' }, 400), refreshedToken)
    }
    const VALID_CLASS_MODES = ['ONLINE', 'OFFLINE', 'ONLINE_DOUBT_CLEARANCE', 'OFFLINE_DOUBT_CLEARANCE']
    if (campusName && !VALID_CLASS_MODES.includes(classMode)) {
      return withToken(json({ error: `classMode must be one of: ${VALID_CLASS_MODES.join(', ')}` }, 400), refreshedToken)
    }
    // Campus-flow sessions are keyed by startTime for duplicate detection below —
    // require it here rather than relying on the coordinator UI's own validation.
    // A Shoot is entered as a total time only, so it has no start time.
    if (campusName && !startTime && rawEntryType !== 'SHOOT') {
      return withToken(json({ error: 'startTime is required for campus-logged sessions' }, 400), refreshedToken)
    }
    const parsedDuration = Number(durationHours)
    if (!durationHours || isNaN(parsedDuration) || parsedDuration <= 0) {
      return withToken(json({ error: 'durationHours must be greater than 0' }, 400), refreshedToken)
    }

    let facultyOid: Types.ObjectId
    let batchOid: Types.ObjectId | undefined
    try { facultyOid = new Types.ObjectId(facultyId) } catch {
      return withToken(json({ error: 'Invalid facultyId' }, 400), refreshedToken)
    }
    if (batchId) {
      try { batchOid = new Types.ObjectId(batchId) } catch {
        return withToken(json({ error: 'Invalid batchId' }, 400), refreshedToken)
      }
    }

    const date = new Date(sessionDate)
    if (isNaN(date.getTime())) {
      return withToken(json({ error: 'Invalid sessionDate' }, 400), refreshedToken)
    }
    date.setHours(0, 0, 0, 0)

    const dayStart = new Date(date)
    const dayEnd   = new Date(date); dayEnd.setHours(23, 59, 59, 999)

    await connectDB()

    // batch is set by the legacy Batch-linked flow, or by Push Board when an
    // offline-centre login picks one of its batches. Without it, Batch-dependent
    // checks are skipped.
    let batch: IBatch | null = null
    if (batchOid) {
      batch = await Batch.findById(batchOid)
      if (!batch) return withToken(json({ error: 'Batch not found' }, 404), refreshedToken)
    }

    let extraBatchOids: Types.ObjectId[] = []
    if (batch && Array.isArray(batchIds)) {
      const extra = await resolveExtraBatches(batchIds, batch)
      if (!extra.ok) return withToken(json({ error: extra.error }, extra.status), refreshedToken)
      extraBatchOids = extra.extras
    }

    // Faculty on a category-split contract (e.g. doubt-clearance staff) must have
    // sessionCategory explicitly specified — silently defaulting to CLASS would
    // misclassify their hours and pay them at the wrong rate.
    const facultyDoc = await Faculty.findById(facultyOid).select('requiresSessionCategory')
    if (facultyDoc?.requiresSessionCategory && !sessionCategory) {
      return withToken(json({ error: 'sessionCategory (Class or Doubt Clearance) is required for this faculty' }, 400), refreshedToken)
    }

    // Coordinator ownership gate — locked to their own campus (new flow) or batch (legacy).
    // On Push Board an offline-centre login may also pick one of its campus's batches.
    if (isCoordinator(payload.role)) {
      if (campusName) {
        const ownCampus = payload.campusName ? await resolveCoordinatorCampusName(payload) : undefined
        if (!ownCampus || ownCampus !== campusName) {
          return withToken(json({ error: 'You can only log sessions for your own campus.' }, 403), refreshedToken)
        }
        if (batch) {
          const allowedCampusId = (await findPushCampusByName(ownCampus))?.batchCampusId?.toString()
          if (!allowedCampusId || batch.campusId.toString() !== allowedCampusId) {
            return withToken(json({ error: 'That batch does not belong to your campus.' }, 403), refreshedToken)
          }
        }
      } else if (batchId) {
        if (!payload.batchId || payload.batchId !== batchId) {
          return withToken(json({ error: 'You can only log sessions for your assigned batch.' }, 403), refreshedToken)
        }
      }
    }

    // HR/Admin Push Board: any active campus (not an IG school); batches must be that campus's.
    // "Entered by" is set to the HR/Admin login, never taken from the form.
    let enteredBy: string | undefined = updatedByName || undefined
    if (isStaffRole(payload.role) && campusName) {
      const pc = await findPushCampusByName(campusName)
      if (!pc || pc.kind !== 'CAMPUS') {
        return withToken(json({ error: 'Select an active campus.' }, 400), refreshedToken)
      }
      if (batch && (!pc.batchCampusId || batch.campusId.toString() !== String(pc.batchCampusId))) {
        return withToken(json({ error: 'That batch does not belong to the selected campus.' }, 400), refreshedToken)
      }
      enteredBy = staffEntryName(payload)
    }

    // DUPLICATE SESSION CHECK — keyed by campus when present (Push Board, with or
    // without a batch), else by batch (legacy flow).
    // A faculty routinely teaches more than one class at the same campus on
    // the same day (different batches/timings), so the campus flow also
    // matches on startTime — same faculty + campus + day + start time is an
    // accidental resubmission of the same class; a different start time is a
    // genuinely different session and must not be blocked.
    // A Shoot has no start time to tell two shoots apart, so it is never a duplicate.
    const dup = (rawEntryType === 'SHOOT' && !startTime) ? null : await Session.findOne({
      facultyId: facultyOid,
      ...(campusName ? { campusName, startTime } : { batchId: batchOid }),
      sessionDate: { $gte: dayStart, $lte: dayEnd },
      status:    { $ne: 'CANCELLED' },
    })
    if (dup) {
      return withToken(json({
        error: campusName
          ? 'Duplicate session: a session is already logged for this faculty at this start time on this date.'
          : 'Duplicate session: a session is already logged for this faculty on this date.',
        code:  'DUPLICATE_SESSION',
      }, 409), refreshedToken)
    }

    // RESIDENTIAL/ONLINE MAX 2-CAMPUS CHECK (legacy Batch flow only)
    if (batch && isVideoFirstBatch(batch.type)) {
      const todaySessions = await Session.find({
        facultyId:   facultyOid,
        sessionDate: { $gte: dayStart, $lte: dayEnd },
        status:      { $ne: 'CANCELLED' },
      }).populate<{ batchId: IBatch }>('batchId', 'campusId')

      const campusesToday = new Set(
        todaySessions.filter((s) => s.batchId).map((s) => (s.batchId as unknown as IBatch).campusId.toString())
      )
      if (!campusesToday.has(batch.campusId.toString()) && campusesToday.size >= 2) {
        return withToken(json({
          error: 'Faculty already assigned to 2 campuses today. Maximum 2 campuses per day for residential/online faculty.',
          code:  'MAX_CAMPUS_LIMIT',
        }, 409), refreshedToken)
      }
    }

    // SPLIT-CHAPTER ORDERING GATE
    type PopulatedSyllabus = { _id: Types.ObjectId; chapterName: string; isSplitPart: boolean; splitPartNumber?: number; scheduledMonth: number; totalVideos: number; parentChapterId: { _id: Types.ObjectId; chapterName: string } | null }
    let resolvedSyllabus: PopulatedSyllabus | null = null
    let resolvedSyllabusOid: Types.ObjectId | undefined

    if (syllabusChapterId) {
      try { resolvedSyllabusOid = new Types.ObjectId(syllabusChapterId) } catch {
        return withToken(json({ error: 'Invalid syllabusChapterId' }, 400), refreshedToken)
      }
      resolvedSyllabus = (await SyllabusChapter.findById(resolvedSyllabusOid)
        .populate<{ parentChapterId: { _id: Types.ObjectId; chapterName: string } }>('parentChapterId', 'chapterName')
        .lean()) as PopulatedSyllabus | null
      if (!resolvedSyllabus) {
        return withToken(json({ error: 'syllabusChapterId not found' }, 400), refreshedToken)
      }
      if (resolvedSyllabus.isSplitPart && resolvedSyllabus.splitPartNumber === 2 && resolvedSyllabus.parentChapterId) {
        const part1Done = await BatchChapter.findOne({
          batchId:           batchOid,
          syllabusChapterId: resolvedSyllabus.parentChapterId._id,
          facultyClassDone:  true,
        })
        if (!part1Done) {
          return withToken(json({
            error: `Cannot log "${resolvedSyllabus.chapterName}" — "${resolvedSyllabus.parentChapterId.chapterName}" must be completed first for this batch.`,
            code:  'SPLIT_PART_ORDER_VIOLATION',
          }, 422), refreshedToken)
        }
      }
    }

    if (sessionCategory && !['CLASS', 'DOUBT_CLEARANCE'].includes(sessionCategory)) {
      return withToken(json({ error: 'sessionCategory must be CLASS or DOUBT_CLEARANCE' }, 400), refreshedToken)
    }

    // Campuses with Live/Shoot entries (Studio) must say which; a Shoot counts 1.75x.
    // durationHours is sent as the time actually taken and stored multiplied.
    let entryType: 'LIVE' | 'SHOOT' | undefined
    let storedHours = Number(durationHours)
    let rawDurationHours: number | undefined
    if (campusName && (await findPushCampusByName(campusName))?.hasEntryTypes) {
      if (!isEntryType(rawEntryType)) {
        return withToken(json({ error: 'entryType (Live or Shoot) is required for this campus' }, 400), refreshedToken)
      }
      entryType = rawEntryType
      if (entryType === 'SHOOT') {
        rawDurationHours = storedHours
        storedHours = shootHours(storedHours)
      } else if (usesFullBreak(entryType) && startTime && endTime) {
        // Live: recompute so the break is always deducted in full, whatever the client sent.
        const h = fullBreakHours(startTime, endTime, [Number(breakMinutes ?? 0), Number(lunchBreakMinutes ?? 0), Number(afternoonBreakMinutes ?? 0)])
        if (h === null) {
          return withToken(json({ error: 'Break time must be shorter than the class time' }, 400), refreshedToken)
        }
        storedHours = h
      }
    }

    if (campusName && !startTime && entryType !== 'SHOOT') {
      return withToken(json({ error: 'startTime is required for campus-logged sessions' }, 400), refreshedToken)
    }

    // All checks passed — create session
    const session = await Session.create({
      facultyId:     facultyOid,
      batchId:       batchOid,
      extraBatchIds: extraBatchOids.length ? extraBatchOids : undefined,
      campusName:    campusName || undefined,
      classMode:     classMode  || undefined,
      subject,
      chapter:       chapter || undefined,
      chapters:      chapterList.length > 1 ? chapterList : undefined,
      scheduledTime: scheduledTime || undefined,
      scheduledEndTime: scheduledEndTime || undefined,
      updatedByName: enteredBy,
      comment:       normalizeComment(comment) || undefined,
      startTime:     startTime  ?? undefined,
      endTime:       endTime    ?? undefined,
      breakMinutes:          breakMinutes != null ? Number(breakMinutes) : undefined,
      lunchBreakMinutes:     lunchBreakMinutes != null ? Number(lunchBreakMinutes) : undefined,
      afternoonBreakMinutes: afternoonBreakMinutes != null ? Number(afternoonBreakMinutes) : undefined,
      durationHours: storedHours,
      rawDurationHours,
      entryType,
      sessionDate:   date,
      timeSlot:      timeSlot   ?? undefined,
      // Campus-login class-teacher flow logs sessions retrospectively (real
      // start/end times, after the class happened) — COMPLETED immediately.
      // The legacy Batch flow schedules ahead of time and is marked complete
      // later via the status PATCH endpoint.
      status:        campusName ? 'COMPLETED' : 'SCHEDULED',
      loggedByUserId: new Types.ObjectId(payload.userId),
      sessionCategory: sessionCategory ?? 'CLASS',
    })

    // A real entry supersedes a "No Class" marker for the batches (or campus) it covers that day.
    if (campusName) {
      const pushCampus = await findPushCampusByName(campusName)
      await supersedeNoClass(campusName, dayStart, [...(batchOid ? [batchOid] : []), ...extraBatchOids], pushCampus?.batchCampusId ?? null).catch(() => null)
    }

    // Auto-mark chapter as facultyClassDone; attach syllabus link if provided
    // (only meaningful when a chapter was given AND a batch is known — campus-only
    // Push Board entries don't participate in the chapters/syllabus workflow)
    // "Other: ..." is not a syllabus chapter, so it marks nothing as taught.
    const syllabusChapters = chapterList.filter((n) => !isOtherChapter(n))
    if (syllabusChapters.length && batchOid) {
      const normSubject = chapterSubjectOf(subject)
      const bcSet: Record<string, unknown> = {
        facultyClassDone:   true,
        facultyClassDoneAt: date,
        sessionId:          session._id,
      }
      if (resolvedSyllabusOid)  bcSet.syllabusChapterId = resolvedSyllabusOid
      if (resolvedSyllabus)     bcSet.scheduledMonth    = resolvedSyllabus.scheduledMonth
      if (resolvedSyllabus)     bcSet.totalVideos       = resolvedSyllabus.totalVideos

      for (const chapterName of syllabusChapters) {
        await BatchChapter.findOneAndUpdate(
          { batchId: batchOid, subject: normSubject, chapterName },
          {
            // The syllabus link only makes sense for a single chapter.
            $set: syllabusChapters.length === 1 ? bcSet : { facultyClassDone: true, facultyClassDoneAt: date, sessionId: session._id },
            $setOnInsert: { chapterOrder: 0, videoComplete: false },
          },
          { upsert: true }
        )
      }
    }

    writeAuditLog({
      category: 'ACADEMICS', eventType: 'SESSION_LOGGED',
      actorUserId: payload.userId, actorRole: payload.role, actorUsername: payload.username,
      targetType: 'Session', targetId: session._id.toString(),
      targetName: chapter ? `${subject} — ${chapter}` : subject,
      description: chapter
        ? `Session logged: ${subject} "${chapter}" on ${date.toDateString()}`
        : `Session logged: ${subject} on ${date.toDateString()}`,
      metadata: { batchId, campusName, facultyId, subject, chapter, sessionDate: date, durationHours: storedHours, entryType },
    }).catch(() => null)

    return withToken(json(session, 201), refreshedToken)
  } catch (err) {
    console.error('[POST /api/academics/sessions]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
