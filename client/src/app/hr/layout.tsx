'use client'
import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAppSelector } from '@/store/hooks'
import Shell from '@/components/ui/Shell'

const ALLOWED_ROLES = ['HR_MANAGER', 'ADMIN']

/** The view-only Academics role may open only these report screens under /hr. */
const ACADEMICS_PATHS = [
  '/hr/reports',
  '/hr/reports/not-submitted',
  '/hr/reports/no-class',
  '/hr/reports/faculty-hours',
  '/hr/reports/class-sessions',
  '/hr/reports/ig-sessions',
]

const ROLE_HOMES: Record<string, string> = {
  ADMIN: '/admin',
  HR_MANAGER: '/hr',
  ACADEMICS: '/hr/reports',
  IG_CLASS_TEACHER: '/coordinator',
  IG_JOINT_TEACHER: '/ig-joint',
  REPEATERS_JOINT_TEACHER: '/joint-entry',
  CLASS_TEACHER: '/coordinator',
  FACULTY: '/faculty',
}

function canOpen(role: string | null, pathname: string): boolean {
  if (!role) return false
  if (ALLOWED_ROLES.includes(role)) return true
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  return role === 'ACADEMICS' && ACADEMICS_PATHS.includes(path)
}

export default function HRLayout({ children }: { children: React.ReactNode }) {
  const { accessToken, role } = useAppSelector((s) => s.auth)
  const router = useRouter()
  const pathname = usePathname()
  const allowed = canOpen(role, pathname)

  useEffect(() => {
    if (accessToken && !allowed) {
      const home = role ? ROLE_HOMES[role] : '/login'
      router.replace(home || '/login')
    }
  }, [accessToken, allowed, role, router])

  if (accessToken && !allowed) return null

  return <Shell>{children}</Shell>
}
