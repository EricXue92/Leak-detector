import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { User, UserStatus } from '@/api/types'
import { useConfirmDelete } from '@/components/DataTable'
import { errorText } from './shared'

/** Disable, enable, reset password and delete, shared by the table menu and the detail drawer. */
export function useUserActions(onDeleted?: (u: User) => void) {
  const { t } = useTranslation('users')
  const { message, modal } = App.useApp()
  const qc = useQueryClient()
  const confirmDelete = useConfirmDelete()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['users'] })
    void qc.invalidateQueries({ queryKey: ['roles'] })
  }
  const onError = (e: unknown) => void message.error(errorText(e, t))

  const setStatus = useMutation({
    mutationFn: ({ user, status }: { user: User; status: UserStatus }) => unwrap(api.PATCH('/users/{userId}', { params: { path: { userId: user.id } }, body: { status } })),
    onSuccess: (_, v) => {
      refresh()
      void message.success(v.status === 'active' ? t('users.enabledDone') : t('users.disabledDone'))
    },
    onError,
  })
  const reset = useMutation({
    mutationFn: (user: User) => unwrap(api.POST('/users/{userId}/reset-password', { params: { path: { userId: user.id } } })),
    onSuccess: (_, user) => void message.success(t('users.resetSent', { email: user.email })),
    onError,
  })
  const remove = useMutation({
    mutationFn: (user: User) => unwrap(api.DELETE('/users/{userId}', { params: { path: { userId: user.id } } })),
    onSuccess: (_, user) => {
      refresh()
      void message.success(t('users.deleted'))
      onDeleted?.(user)
    },
    onError,
  })

  return {
    toggle: (user: User) => {
      if (user.status === 'disabled') return setStatus.mutate({ user, status: 'active' })
      modal.confirm({
        title: t('users.disableConfirmTitle', { name: user.name }),
        content: t('users.disableConfirmBody'),
        okText: t('actions.disable'),
        cancelText: t('actions.cancel'),
        okButtonProps: { danger: true },
        onOk: () => setStatus.mutateAsync({ user, status: 'disabled' }).catch(() => undefined),
      })
    },
    reset: (user: User) =>
      modal.confirm({
        title: t('users.resetConfirmTitle', { name: user.name }),
        content: t('users.resetConfirmBody', { email: user.email }),
        okText: t('users.resetPassword'),
        cancelText: t('actions.cancel'),
        onOk: () => reset.mutateAsync(user).catch(() => undefined),
      }),
    remove: (user: User) => confirmDelete(user.name, () => remove.mutateAsync(user).catch(() => undefined)),
    refresh,
  }
}
