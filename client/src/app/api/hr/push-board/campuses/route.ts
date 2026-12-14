import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/db'
import { authenticate, authorize, json, withToken } from '@/lib/auth'
import { activeTeacherNames, listActivePushCampuses } from '@/lib/services/pushCampuses'

/** GET /api/hr/push-board/campuses — HR/Admin: every active campus and IG school, shaped like
 *  /api/academics/my-campus, so the HR/Admin Push Board can enter for any of them. */
export async function GET(req: NextRequest) {
  try {
    const auth = authenticate(req)
    if (auth instanceof NextResponse) return auth
    const { payload, refreshedToken } = auth
    const forbidden = authorize(payload, 'HR_MANAGER', 'ADMIN')
    if (forbidden) return withToken(forbidden, refreshedToken)

    await connectDB()
    const campuses = await listActivePushCampuses()
    return withToken(json(campuses
      // An IG school without its batch campus cannot take entries.
      .filter((c) => c.kind !== 'IG' || c.batchCampusId)
      .map((c) => ({
        name: c.name,
        kind: c.kind,
        teachers: activeTeacherNames(c),
        batchCampusId: c.batchCampusId ? String(c.batchCampusId) : null,
        hasEntryTypes: c.hasEntryTypes === true,
      }))), refreshedToken)
  } catch (err) {
    console.error('[GET /api/hr/push-board/campuses]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
