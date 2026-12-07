export type Subject =
  | 'PHYSICS' | 'CHEMISTRY' | 'BIOLOGY'
  | 'BOTANY'  | 'ZOOLOGY'
  | 'MATHS'
  | 'ENGLISH' | 'MALAYALAM' | 'ARABIC'

export const SUBJECTS: Subject[] = [
  'PHYSICS', 'CHEMISTRY', 'BIOLOGY', 'BOTANY', 'ZOOLOGY',
  'MATHS', 'ENGLISH', 'MALAYALAM', 'ARABIC',
]

export type UserRole =
  | 'ADMIN'
  | 'HR_MANAGER'
  | 'ACADEMICS'
  | 'CLASS_TEACHER'
  | 'FACULTY'
  | 'IG_CLASS_TEACHER'
  | 'IG_JOINT_TEACHER'
  | 'REPEATERS_JOINT_TEACHER'

export type FacultyType = 'PERMANENT' | 'TEMPORARY' | 'REGULAR' | 'VISITING' | 'CONTRACTUAL'

export type SalaryModel =
  | 'FIXED_MONTHLY'
  | 'HOURLY'
  | 'FIXED_WITH_QUOTA'
  | 'SPLIT_FIXED_VARIABLE'
  | 'CONFIGURABLE'

export type ContractType =
  | 'HOURLY'
  | 'FIXED_MONTHLY_MIN_DAYS'
  | 'FIXED_MONTHLY_LEAVE'
  | 'HOURLY_MIN_DAYS'
  | 'FIXED_QUOTA_CARRYFORWARD'
  | 'FIXED_QUOTA_NOCARRY'
  | 'BASE_OVERTIME'
  | 'SPLIT_FIXED_VARIABLE'
  | 'BASE_OVERTIME_SHORTFALL'
  | 'DOUBT_CLEARANCE_SPLIT_RATE'
  | 'BASE_OVERTIME_PENALTY'
  | 'OFFICE_STAFF_LEAVE_BASED'
  | 'CONFIGURABLE'

export type BatchType = 'RESIDENTIAL' | 'OFFLINE' | 'ONLINE' | 'IG'

export type SessionStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NOT_COMPLETED'

export type CancellationInitiator = 'FACULTY' | 'MANAGEMENT' | 'STUDENT'

export type PayrollStatus = 'PENDING' | 'APPROVED' | 'BLOCKED'

export type AuditCategory = 'HR' | 'ACADEMICS' | 'IG' | 'ADMIN' | 'AUTH'

export type AuditEventType =
  // ── HR / Salary ───────────────────────────────────────────────────────────
  | 'FACULTY_CREATED'
  | 'FACULTY_UPDATED'
  | 'PAY_CONFIG_UPDATED'
  | 'SALARY_APPROVED'
  | 'SALARY_FIELD_CHANGED'
  | 'PENALTY_APPLIED'
  | 'OVERTIME_ADDED'
  | 'BALANCE_CARRY_FORWARD'
  | 'WEEKLY_REPORT_SENT'
  // ── Academics (Repeaters) ─────────────────────────────────────────────────
  | 'SESSION_LOGGED'
  | 'SESSION_UPDATED'
  | 'SESSION_STATUS_CHANGED'
  | 'SESSION_CANCELLED'
  | 'SESSION_DELETED'
  | 'NO_CLASS_UPDATED'
  | 'NO_CLASS_DELETED'
  | 'CHAPTER_UPDATED'
  | 'SCHEDULE_CREATED'
  | 'SCHEDULE_UPDATED'
  | 'SCHEDULE_PUBLISHED'
  | 'SCHEDULE_REVISED'
  | 'SCHEDULE_DELETED'
  // ── Integrated School ─────────────────────────────────────────────────────
  | 'IG_SESSION_LOGGED'
  | 'IG_SESSION_STATUS_CHANGED'
  | 'IG_SESSION_CANCELLED'
  | 'IG_CHAPTER_UPDATED'
  | 'IG_TIMETABLE_ASSIGNED'
  | 'IG_TIMETABLE_UPDATED'
  | 'IG_TIMETABLE_DELETED'
  | 'SPECIAL_DAY_ADDED'
  | 'SPECIAL_DAY_DELETED'
  // ── Admin ─────────────────────────────────────────────────────────────────
  | 'USER_ACCOUNT_CREATED'
  | 'USER_ACCOUNT_UPDATED'
  // ── Auth ──────────────────────────────────────────────────────────────────
  | 'USER_LOGGED_IN'
  | 'USER_LOGGED_OUT'
  | 'PASSWORD_CHANGED'

export interface JWTPayload {
  userId: string
  role: UserRole
  username?: string
  facultyId?: string
  batchId?: string
  /** Legacy — only set on accounts from the removed Academics Manager role; nothing reads it for scoping. */
  batchType?: string
  /** Shared campus login (CLASS_TEACHER): which of the fixed campus list this account logs sessions for. */
  campusName?: string
  /** IG_CLASS_TEACHER: which Campus this account manages IG batches/sessions for. */
  campusId?: string
  /** Unix timestamp (ms) of the last verified request — used for inactivity timeout */
  lastActive?: number
}

// ── Salary result sub-types ────────────────────────────────────────────────

export interface SalaryAlert {
  /** INFO = informational only, WARNING = needs HR attention, BLOCK = payroll blocked */
  level: 'INFO' | 'WARNING' | 'BLOCK'
  code: string
  message: string
}

export interface SalaryBreakdown {
  label: string
  /** Raw number — callers format as currency or hours depending on context */
  amount: number
  /** true → this line reduces the total (displayed in red) */
  isDeduction?: boolean
}

export interface SalaryCarryForward {
  /** Balance carried in from the previous month */
  previousMonthBalance: number
  /** Deficit accumulated in the current month */
  currentMonthBalance: number
  /** Combined total (previous + current) */
  combinedTotal: number
}

export interface SalaryResult {
  /**
   * OK             — calculation succeeded, finalPayable is ready
   * BLOCKED        — payroll cannot proceed (e.g. missing cancellation initiator)
   * PENDING_CONFIG — faculty has a CONFIGURABLE contract that has not been set up yet
   * HR_REVIEW      — calculation succeeded but one or more WARNING/BLOCK alerts require HR review
   */
  status: 'OK' | 'BLOCKED' | 'PENDING_CONFIG' | 'HR_REVIEW'
  reason?: string
  /** true → OFFICE_STAFF_LEAVE_BASED contract with no PayableDays entered yet for this month */
  needsPayableDays?: boolean

  // Core metrics
  hoursLogged?: number
  daysWorked?: number
  leavesTaken?: number   // FIXED_MONTHLY_LEAVE contracts only

  // Salary components
  baseSalary?: number
  overtimeHours?: number
  overtimePay?: number
  penalties?: number
  monthBalance?: number
  finalPayable?: number

  // TDS (Tax Deducted at Source) — 10% of finalPayable. HR/Admin view only;
  // stripped from the faculty-facing response by redactForFacultyView().
  tds?: number
  netPayable?: number

  // Rich output
  alerts: SalaryAlert[]
  breakdown: SalaryBreakdown[]

  // Ashraf AC — carry-forward display (three separate numbers)
  carryForward?: SalaryCarryForward
}
