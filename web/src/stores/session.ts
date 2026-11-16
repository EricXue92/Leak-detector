import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CurrentUser } from '@/api/types'

interface SessionState {
  accessToken: string | null
  refreshToken: string | null
  user: CurrentUser | null
  /** Organisation and project the whole interface is scoped to. `null` project = all projects. */
  organizationId: string | null
  projectId: string | null
  signIn: (s: { accessToken: string; refreshToken: string; user: CurrentUser }) => void
  setUser: (u: CurrentUser) => void
  signOut: () => void
  setScope: (organizationId: string | null, projectId: string | null) => void
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      user: null,
      organizationId: null,
      projectId: null,
      signIn: ({ accessToken, refreshToken, user }) =>
        set((s) => ({
          accessToken,
          refreshToken,
          user,
          // Start in the first project; "All projects" stays available in the switcher.
          organizationId: s.organizationId ?? user.projects[0]?.organizationId ?? null,
          projectId: s.projectId ?? user.projects[0]?.id ?? null,
        })),
      setUser: (user) => set({ user }),
      signOut: () => set({ accessToken: null, refreshToken: null, user: null }),
      setScope: (organizationId, projectId) => set({ organizationId, projectId }),
    }),
    { name: 'ld.session' },
  ),
)

/** True when the signed-in user holds the permission (or the wildcard). */
export function can(permission: string): boolean {
  const perms = useSession.getState().user?.permissions ?? []
  return perms.includes('*') || perms.includes(permission)
}

export function useCan(permission: string): boolean {
  return useSession((s) => {
    const perms = s.user?.permissions ?? []
    return perms.includes('*') || perms.includes(permission)
  })
}
