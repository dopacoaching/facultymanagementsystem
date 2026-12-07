import type { UserRole } from '@/types'

/** Client-side mirror of the server's validatePasswordComplexity rule. */
export function validatePasswordComplexity(pw: string): string | null {
  if (!pw || pw.length < 8)  return 'Password must be at least 8 characters'
  if (pw.length > 64)         return 'Password must be at most 64 characters'
  if (!/[A-Z]/.test(pw))     return 'Password must contain at least one uppercase letter'
  if (!/[a-z]/.test(pw))     return 'Password must contain at least one lowercase letter'
  if (!/[0-9]/.test(pw))     return 'Password must contain at least one digit'
  if (!/[!@#$%^&*()\-_=+\[\]{};':"\\|,.<>/?`~]/.test(pw))
    return 'Password must contain at least one special character (!@#$%^&* etc.)'
  return null
}

export const ALL_ROLES: UserRole[] = [
  'ADMIN', 'HR_MANAGER', 'ACADEMICS',
  'CLASS_TEACHER', 'IG_CLASS_TEACHER', 'IG_JOINT_TEACHER', 'REPEATERS_JOINT_TEACHER', 'FACULTY',
]

export const ROLE_BADGE: Record<string, string> = {
  ADMIN:                'badge-red',
  HR_MANAGER:           'badge-yellow',
  ACADEMICS:            'badge-blue',
  ACADEMICS_MANAGER:    'badge-blue',
  IG_ACADEMICS_MANAGER: 'badge-blue',
  CLASS_TEACHER:          'badge-green',
  IG_CLASS_TEACHER:       'badge-green',
  IG_JOINT_TEACHER:       'badge-green',
  REPEATERS_JOINT_TEACHER: 'badge-green',
  FACULTY:              'badge-gray',
}

export const ROLE_DISPLAY: Record<string, string> = {
  ADMIN:                'Admin',
  HR_MANAGER:           'HR Manager',
  ACADEMICS:            'Academics',
  ACADEMICS_MANAGER:    'Academics Manager',
  IG_ACADEMICS_MANAGER: 'IG Academics Manager',
  CLASS_TEACHER:          'Class Teacher',
  IG_CLASS_TEACHER:       'IG Class Teacher',
  IG_JOINT_TEACHER:       'IG Joint Entry',
  REPEATERS_JOINT_TEACHER: 'Repeaters Joint Entry',
  FACULTY:              'Faculty',
}

export function getRoleLabel(role: string) {
  return ROLE_DISPLAY[role] ?? role.replace(/_/g, ' ')
}
