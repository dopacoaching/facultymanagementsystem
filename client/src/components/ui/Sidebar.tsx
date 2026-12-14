'use client'
import { JOINT_ENTRY_CAMPUS_LOGINS } from '@/lib/constants/jointCampuses'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { clearCredentials } from '@/store/slices/authSlice'
import { logout, changePassword } from '@/services/auth.service'
import { getRouteMeta, navLabelFor, type Role } from '@/lib/routeMeta'
import PasswordInput from './PasswordInput'
import { FormField } from './FormField'
import { Modal } from './Modal'
import { Icon } from './Icon'
import { SALARY_ENABLED, SALARY_TEMPORARY_ENABLED } from '@/lib/constants/features'

/** Mirror of the server validatePasswordComplexity rule. */
function validatePasswordComplexity(pw: string): string | null {
  if (!pw || pw.length < 8)  return 'Password must be at least 8 characters'
  if (pw.length > 64)         return 'Password must be at most 64 characters'
  if (!/[A-Z]/.test(pw))     return 'Password must contain at least one uppercase letter'
  if (!/[a-z]/.test(pw))     return 'Password must contain at least one lowercase letter'
  if (!/[0-9]/.test(pw))     return 'Password must contain at least one digit'
  if (!/[!@#$%^&*()\-_=+\[\]{};':"\\|,.<>/?`~]/.test(pw))
    return 'Password must contain at least one special character (!@#$%^&* etc.)'
  return null
}

// ─── Role navigation ──────────────────────────────────────────────────────────
// Each role's sidebar is a hand-curated list of section markers + route paths.
// Labels and titles come from `routeMeta` so nothing can
// drift out of sync. Routes deliberately kept out of the sidebar (secondary
// academics screens, etc.) are reached from in-page links.

type NavEntry = { section: string } | { href: string }

const ROLE_NAV: Record<string, NavEntry[]> = {
  ADMIN: [
    { href: '/admin' },
    { section: 'System' },
    { href: '/admin/users' },
    { href: '/admin/audit-log' },
    { section: 'HR' },
    { href: '/hr/faculty' },
    { href: '/hr/salary' },
    { href: '/hr/push-board' },
    { href: '/hr/reports' },
    { href: '/hr/reports/not-submitted' },
    { href: '/hr/reports/no-class' },
    { href: '/hr/reports/salary' },
    { href: '/hr/reports/faculty-hours' },
    { href: '/hr/reports/temporary-weekly' },
    { href: '/hr/reports/class-sessions' },
    { href: '/hr/reports/ig-sessions' },
    { href: '/hr/setup/campuses' },
    { href: '/hr/setup/batches' },
    { href: '/hr/setup/chapters' },
    { href: '/hr/setup/teachers' },
    { section: 'Academics' },
    { href: '/academics/sessions' },
    { href: '/academics/syllabus' },
  ],
  HR_MANAGER: [
    { href: '/hr' },
    { href: '/hr/faculty' },
    { href: '/hr/salary' },
    { href: '/hr/push-board' },
    { href: '/hr/reports' },
    { href: '/hr/reports/not-submitted' },
    { href: '/hr/reports/no-class' },
    { href: '/hr/reports/salary' },
    { href: '/hr/reports/faculty-hours' },
    { href: '/hr/reports/temporary-weekly' },
    { href: '/hr/reports/class-sessions' },
    { href: '/hr/reports/ig-sessions' },
    { href: '/hr/setup/campuses' },
    { href: '/hr/setup/batches' },
    { href: '/hr/setup/chapters' },
    { href: '/hr/setup/teachers' },
  ],
  // View-only: every entries report, no editing.
  ACADEMICS: [
    { href: '/hr/reports' },
    { href: '/hr/reports/not-submitted' },
    { href: '/hr/reports/no-class' },
    { href: '/hr/reports/faculty-hours' },
    { href: '/hr/reports/class-sessions' },
    { href: '/hr/reports/ig-sessions' },
  ],
  CLASS_TEACHER: [
    { href: '/coordinator' },
    { href: '/coordinator/history' },
  ],
  IG_CLASS_TEACHER: [
    { href: '/coordinator' },
    { href: '/ig/sessions/history' },
  ],
  IG_JOINT_TEACHER: [
    { href: '/ig-joint' },
    { href: '/ig-joint/history' },
  ],
  REPEATERS_JOINT_TEACHER: [
    { href: '/joint-entry' },
    { href: '/joint-entry/history' },
  ],
  FACULTY: [
    { href: '/faculty' },
    { href: '/faculty/sessions' },
    { href: '/faculty/salary' },
  ],
}

// Temporary-faculty pay keeps the HR/Admin salary screens live; the faculty's own salary page stays hidden.
const SALARY_PATHS = new Set(SALARY_TEMPORARY_ENABLED ? ['/faculty/salary'] : ['/hr/salary', '/hr/reports/salary', '/faculty/salary'])

function navForRole(role: string | null, campusName: string | null): NavEntry[] {
  let entries = (role && ROLE_NAV[role]) || []
  // Campus logins with joint-entry permission (Studio) keep their own pages and add the joint ones.
  if (role === 'CLASS_TEACHER' && campusName && (JOINT_ENTRY_CAMPUS_LOGINS as readonly string[]).includes(campusName)) {
    entries = [...entries, { href: '/joint-entry' }, { href: '/joint-entry/history' }]
  }
  // Salary calculation is on hold — hide the held screens from the nav.
  return SALARY_ENABLED ? entries : entries.filter((e) => !('href' in e) || !SALARY_PATHS.has(e.href))
}

function roleLabel(role: string | null): string {
  if (!role) return ''
  const map: Record<string, string> = {
    ADMIN:                'Admin',
    HR_MANAGER:           'HR Manager',
    ACADEMICS:            'Academics',
    CLASS_TEACHER:        'Class Teacher',
    IG_CLASS_TEACHER:     'IG Class Teacher',
    IG_JOINT_TEACHER:     'IG Joint Entry',
    REPEATERS_JOINT_TEACHER: 'Repeaters Joint Entry',
    FACULTY:              'Faculty',
  }
  return map[role] ?? role.replace(/_/g, ' ')
}


function initials(label: string): string {
  const words = label.trim().split(/\s+/)
  return (words.length >= 2 ? words[0][0] + words[1][0] : label.slice(0, 2)).toUpperCase()
}

// ─── Component ────────────────────────────────────────────────────────────────

interface SidebarProps {
  mobileOpen?: boolean
  onClose?: () => void
}

export default function Sidebar({ mobileOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const dispatch = useAppDispatch()
  const { role, accessToken, campusName } = useAppSelector((s) => s.auth)
  const entries = navForRole(role, campusName)
  const linkPaths = entries
    .filter((e): e is { href: string } => 'href' in e)
    .map((e) => e.href)

  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    try { setCollapsed(localStorage.getItem('railCollapsed') === '1') } catch {}
  }, [])
  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c
      try { localStorage.setItem('railCollapsed', next ? '1' : '0') } catch {}
      return next
    })
  }

  const [loggingOut, setLoggingOut] = useState(false)
  const [showChangePwd, setShowChangePwd] = useState(false)
  const [pwdForm, setPwdForm] = useState({ current: '', next: '', confirm: '' })
  const [pwdError, setPwdError] = useState('')
  const [pwdSuccess, setPwdSuccess] = useState(false)
  const [pwdSaving, setPwdSaving] = useState(false)

  async function handleLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    try { await logout(accessToken!) } catch {}
    dispatch(clearCredentials())
    router.push(role === 'ADMIN' ? '/admin/login' : '/login')
  }

  async function handleChangePassword() {
    setPwdError('')
    if (!pwdForm.current) { setPwdError('Enter your current password'); return }
    const complexityError = validatePasswordComplexity(pwdForm.next)
    if (complexityError) { setPwdError(complexityError); return }
    if (pwdForm.next !== pwdForm.confirm) { setPwdError('Passwords do not match'); return }
    if (!accessToken) return
    setPwdSaving(true)
    try {
      await changePassword(pwdForm.current, pwdForm.next, accessToken)
      setPwdSuccess(true)
      setTimeout(() => {
        setShowChangePwd(false)
        setPwdSuccess(false)
        setPwdForm({ current: '', next: '', confirm: '' })
      }, 1800)
    } catch (e: unknown) {
      setPwdError(e instanceof Error ? e.message : 'Failed to change password')
    } finally { setPwdSaving(false) }
  }

  function closePwdModal() {
    setShowChangePwd(false)
    setPwdForm({ current: '', next: '', confirm: '' })
    setPwdError('')
    setPwdSuccess(false)
  }

  return (
    <>
      <aside className={`sidebar${mobileOpen ? ' sidebar-open' : ''}${collapsed ? ' is-collapsed' : ''}`}>
        <button
          type="button"
          className="rail-toggle"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          title={collapsed ? 'Expand' : 'Collapse'}
        >
          <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={14} />
        </button>

        <div className="sidebar-brand">
          <div className="sidebar-brand-logo">
            <Image src="/logo.png" alt="" width={26} height={26} style={{ objectFit: 'contain' }} />
          </div>
          <div className="sidebar-brand-text">
            <span className="sidebar-brand-name">DOPA FMS</span>
            <span className="sidebar-brand-role">{roleLabel(role)}</span>
          </div>
          <button className="sidebar-close-btn" onClick={onClose} aria-label="Close menu"><Icon name="x" size={18} /></button>
        </div>

        <nav className="sidebar-nav" aria-label="Primary">
          {entries.map((entry, idx) => {
            if ('section' in entry) {
              return <div key={`section-${idx}`} className="nav-section">{entry.section}</div>
            }
            const meta = getRouteMeta(entry.href)
            const label = meta ? navLabelFor(meta, role as Role) : entry.href
            // Active when exact, or a descendant that has no nearer sidebar entry.
            const hasNearerChild = linkPaths.some(
              (p) => p !== entry.href && p.startsWith(entry.href + '/'),
            )
            const isActive =
              pathname === entry.href ||
              (!hasNearerChild && pathname.startsWith(entry.href + '/'))
            return (
              <Link
                key={entry.href}
                href={entry.href}
                prefetch={false}
                className={`nav-link${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                title={label}
              >
                <Icon name={meta?.icon ?? 'list'} className="rail-icon" />
                <span className="rail-label">{label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-card">
            <span className="avatar" aria-hidden="true">{initials(campusName || roleLabel(role) || 'U')}</span>
            <span className="user-card-text">
              <span className="user-card-name">{campusName || roleLabel(role)}</span>
              <span className="user-card-role">{campusName ? roleLabel(role) : 'Signed in'}</span>
            </span>
          </div>
          <button
            type="button"
            className="sidebar-action"
            onClick={() => setShowChangePwd(true)}
            title="Change password"
          >
            <Icon name="key" className="rail-icon" />
            <span className="rail-label">Change password</span>
          </button>

          <button
            type="button"
            className="sidebar-action"
            onClick={handleLogout}
            disabled={loggingOut}
            title="Sign out"
          >
            <Icon name="logout" className="rail-icon" />
            <span className="rail-label">{loggingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </aside>

      <Modal
        open={showChangePwd}
        onClose={closePwdModal}
        title="Change password"
        footer={!pwdSuccess && (
          <>
            <button type="button" className="btn btn-ghost" onClick={closePwdModal}>Cancel</button>
            <button type="submit" form="change-pwd-form" className="btn btn-primary" disabled={pwdSaving}>
              {pwdSaving ? <><span className="spinner spinner-on-solid" /> Saving…</> : 'Change password'}
            </button>
          </>
        )}
      >
        {pwdSuccess ? (
          <div className="alert alert-success"><span className="alert-icon" aria-hidden="true">✓</span>Password changed successfully.</div>
        ) : (
          <form id="change-pwd-form" onSubmit={(e) => { e.preventDefault(); handleChangePassword() }}>
            {pwdError && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
                <span className="alert-icon" aria-hidden="true">!</span>{pwdError}
              </div>
            )}
            <div className="form-stack">
              <FormField label="Current password" htmlFor="pwd-current">
                <PasswordInput
                  id="pwd-current"
                  showStrength={false}
                  autoFocus
                  value={pwdForm.current}
                  onChange={(e) => setPwdForm({ ...pwdForm, current: e.target.value })}
                  autoComplete="current-password"
                />
              </FormField>

              <FormField
                label="New password"
                htmlFor="pwd-next"
                hint="8+ characters, with an uppercase letter, a lowercase letter, a digit and a symbol."
              >
                <PasswordInput
                  id="pwd-next"
                  value={pwdForm.next}
                  onChange={(e) => setPwdForm({ ...pwdForm, next: e.target.value })}
                  autoComplete="new-password"
                />
              </FormField>

              <FormField label="Confirm new password" htmlFor="pwd-confirm">
                <PasswordInput
                  id="pwd-confirm"
                  showStrength={false}
                  value={pwdForm.confirm}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirm: e.target.value })}
                  autoComplete="new-password"
                />
              </FormField>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}
