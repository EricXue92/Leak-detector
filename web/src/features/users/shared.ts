import type { TFunction } from 'i18next'
import { useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'
import type { Role, User } from '@/api/types'
import { ENUM_VALUES } from '@/components/StatusBadge'

/** The server's explanation for a refused change (409, 422, 403); a generic message otherwise. */
export function errorText(e: unknown, t: TFunction): string {
  return e instanceof ApiError && [403, 409, 422].includes(e.status) ? e.message : t('messages.actionFailed')
}

export const isBuiltInKey = (key: string) => (ENUM_VALUES.roleKey as readonly string[]).includes(key)
export const roleLabel = (u: Pick<User, 'role' | 'roleName'>) => (isBuiltInKey(u.role) ? null : u.roleName)

export type RoleList = { items: Role[] }

/** Read and write URL query parameters, keeping the others. */
export function useUrlParams() {
  const [params, setParams] = useSearchParams()
  const setParam = (next: Record<string, string | string[] | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      p.delete(k)
      if (Array.isArray(v)) v.forEach((x) => p.append(k, x))
      else if (v) p.set(k, v)
    }
    setParams(p, { replace: true })
  }
  return { params, setParam }
}
