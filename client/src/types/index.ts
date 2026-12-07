export type UserRole =
  | 'ADMIN'
  | 'HR_MANAGER'
  | 'ACADEMICS'
  | 'CLASS_TEACHER'
  | 'FACULTY'
  | 'IG_CLASS_TEACHER'
  | 'IG_JOINT_TEACHER'
  | 'REPEATERS_JOINT_TEACHER'

export interface Faculty {
  _id: string
  name: string
  subject: string
  type: string
  salaryModel: string
  isActive: boolean
  /** HR/Admin only. */
  phone?: string
  hourlyRate?: number
  /** Dated rate timeline, oldest first. The initial rate starts at the epoch. */
  hourlyRateHistory?: { rate: number; effectiveFrom: string; changedAt?: string; changedBy?: string }[]
  /** Write-only: day a changed hourlyRate takes effect (YYYY-MM-DD). */
  hourlyRateEffectiveFrom?: string
  fixedMonthlySalary?: number
  monthlyHourQuota?: number
  monthlyDayQuota?: number
  overtimeThreshold?: number
  overtimeRate?: number
  fixedComponent?: number
  variableComponent?: number
  monthlyLeaveAllowance?: number
  aprilLeaveAllowance?: number
  configurablePayJson?: Record<string, unknown>
  requiresSessionCategory?: boolean
}

export interface Session {
  _id: string
  facultyId: { _id: string; name: string; subject: string } | string
  batchId?: string
  /** Other batches that sat the same class (primary is batchId). */
  extraBatchIds?: string[]
  /** One class taught to several IG schools at once; only HR/Admin can change it. */
  jointIG?: boolean
  /** One class taught to several campuses at once; only HR/Admin can change it. */
  jointCampuses?: string[]
  /** Names of the batch(es) the class was for — set by the session list APIs. */
  batchNames?: string[]
  campusName?: string
  classMode?: 'ONLINE' | 'OFFLINE' | 'ONLINE_DOUBT_CLEARANCE' | 'OFFLINE_DOUBT_CLEARANCE'
  subject: string
  chapter: string
  chapters?: string[]
  scheduledTime?: string
  scheduledEndTime?: string
  updatedByName?: string
  comment?: string
  startTime?: string
  endTime?: string
  breakMinutes?: number
  lunchBreakMinutes?: number
  afternoonBreakMinutes?: number
  durationHours: number
  sessionDate: string
  timeSlot?: 'MORNING' | 'AFTERNOON' | 'SESSION_1' | 'SESSION_2' | 'SESSION_3'
  status: string
  cancellationInitiator?: string
  sessionCategory?: 'CLASS' | 'DOUBT_CLEARANCE'
  entryType?: 'LIVE' | 'SHOOT'
  rawDurationHours?: number
  createdAt?: string
}

// ── Salary result types ────────────────────────────────────────────────────

export interface SalaryAlert {
  level: 'INFO' | 'WARNING' | 'BLOCK'
  code: string
  message: string
}

export interface SalaryBreakdown {
  label: string
  amount: number
  isDeduction?: boolean
}

export interface SalaryCarryForward {
  previousMonthBalance: number
  currentMonthBalance: number
  combinedTotal: number
}

export interface SalaryResult {
  status: 'OK' | 'BLOCKED' | 'PENDING_CONFIG' | 'HR_REVIEW'
  reason?: string
  needsPayableDays?: boolean
  hoursLogged?: number
  daysWorked?: number
  leavesTaken?: number
  baseSalary?: number
  overtimePay?: number
  overtimeHours?: number
  penalties?: number
  monthBalance?: number
  finalPayable?: number
  tds?: number
  netPayable?: number
  alerts: SalaryAlert[]
  breakdown: SalaryBreakdown[]
  carryForward?: SalaryCarryForward
}

export interface AuditLog {
  _id: string
  referenceNumber: string
  eventType: string
  facultyName: string
  amount: number
  reason: string
  timestamp: string
}
