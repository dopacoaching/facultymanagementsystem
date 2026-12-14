/** HR/Admin may push entries and mark No Class for any campus from their own Push Board. */
export const isStaffRole = (role: string | null | undefined): boolean => role === 'HR_MANAGER' || role === 'ADMIN'

/** "Entered by" / "Marked by" on what HR/Admin push: set by the server, never typed. */
export function staffEntryName(p: { role: string; username?: string }): string {
  const who = p.role === 'ADMIN' ? 'Admin' : 'HR'
  return p.username ? `${who} (${p.username})` : who
}
