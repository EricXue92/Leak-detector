import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Checkbox, Form, Input, Modal } from 'antd'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Permission, Role } from '@/api/types'
import { useConfirmDelete } from '@/components/DataTable'
import { Panel } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { useCan } from '@/stores/session'
import { errorText } from './shared'

function RoleEditor({ role, permissions, onSelect, onDeleted }: { role: Role; permissions: Permission[]; onSelect: (id: string) => void; onDeleted: () => void }) {
  const { t } = useTranslation('users')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const confirmDelete = useConfirmDelete()
  const canWrite = useCan('users.write')
  const wildcard = role.permissions.includes('*')
  const readOnly = role.builtIn || !canWrite

  const [name, setName] = useState(role.name)
  const [description, setDescription] = useState(role.description ?? '')
  const [selected, setSelected] = useState<Set<string>>(() => new Set(wildcard ? permissions.map((p) => p.key) : role.permissions))

  const groups = useMemo(() => {
    const map = new Map<string, Permission[]>()
    for (const p of permissions) map.set(p.group, [...(map.get(p.group) ?? []), p])
    return [...map.entries()]
  }, [permissions])

  const dirty = name.trim() !== role.name || description.trim() !== (role.description ?? '') || selected.size !== role.permissions.length || role.permissions.some((k) => !selected.has(k))
  const refresh = () => void qc.invalidateQueries({ queryKey: ['roles'] })
  const onError = (e: unknown) => void message.error({ content: errorText(e, t), duration: 6 })

  const toggle = (keys: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)))
      return next
    })

  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH('/roles/{roleId}', { params: { path: { roleId: role.id } }, body: { name: name.trim(), description: description.trim(), permissions: [...selected] } })),
    onSuccess: () => {
      refresh()
      void qc.invalidateQueries({ queryKey: ['users'] })
      void message.success(t('roles.updated'))
    },
    onError,
  })
  const duplicate = useMutation({
    mutationFn: () => unwrap(api.POST('/roles', { body: { name: `${role.name} ${t('roles.copySuffix')}`, description: role.description ?? undefined, permissions: wildcard ? permissions.map((p) => p.key) : role.permissions } })),
    onSuccess: (r) => {
      refresh()
      void message.success(t('roles.created'))
      onSelect(r.id)
    },
    onError,
  })
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/roles/{roleId}', { params: { path: { roleId: role.id } } })),
    onSuccess: () => {
      refresh()
      void message.success(t('roles.deleted'))
      onDeleted()
    },
    onError,
  })

  return (
    <div className="stack" style={{ gap: 16 }}>
      {role.builtIn && <Alert type="info" showIcon title={t('roles.builtInNote')} />}
      {wildcard && <Alert type="info" showIcon title={t('roles.allPermissions')} />}

      <div className="users-roles__meta">
        <label>
          <span className="users-roles__label">{t('roles.name')}</span>
          <Input value={name} disabled={readOnly} onChange={(e) => setName(e.target.value)} status={name.trim() ? undefined : 'error'} />
        </label>
        <label>
          <span className="users-roles__label">{t('roles.description')}</span>
          <Input value={description} disabled={readOnly} onChange={(e) => setDescription(e.target.value)} />
        </label>
      </div>

      <div className="row row--between">
        <h3 className="users-drawer__heading">{t('roles.permissions')}</h3>
        <span className="muted num">{t('roles.permissionsCount', { selected: selected.size, total: permissions.length })}</span>
      </div>

      <div className="users-matrix">
        {groups.map(([group, items]) => {
          const keys = items.map((p) => p.key)
          const count = keys.filter((k) => selected.has(k)).length
          return (
            <fieldset key={group} className="users-matrix__group" disabled={readOnly || wildcard}>
              <legend className="visually-hidden">{t(`roles.groups.${group}`, { defaultValue: group })}</legend>
              <div className="users-matrix__head">
                <span className="users-matrix__title">{t(`roles.groups.${group}`, { defaultValue: group })}</span>
                <Checkbox checked={count === keys.length} indeterminate={count > 0 && count < keys.length} disabled={readOnly || wildcard} onChange={(e) => toggle(keys, e.target.checked)}>
                  {t('roles.selectGroup')}
                </Checkbox>
              </div>
              <div className="users-matrix__items">
                {items.map((p) => (
                  <Checkbox key={p.key} checked={selected.has(p.key)} disabled={readOnly || wildcard} onChange={(e) => toggle([p.key], e.target.checked)} className="users-matrix__item">
                    <span>{p.description}</span>
                    <span className="users-matrix__key">{p.key}</span>
                  </Checkbox>
                ))}
              </div>
            </fieldset>
          )
        })}
      </div>

      {canWrite && (
        <div className="row row--wrap">
          {!role.builtIn && (
            <Button type="primary" disabled={!dirty || !name.trim()} loading={save.isPending} onClick={() => save.mutate()}>
              {t('roles.saveRole')}
            </Button>
          )}
          <Button icon={<Copy size={15} />} loading={duplicate.isPending} onClick={() => duplicate.mutate()}>
            {t('roles.duplicate')}
          </Button>
          {!role.builtIn && (
            <>
              <span className="grow" />
              <Button danger icon={<Trash2 size={15} />} onClick={() => confirmDelete(role.name, () => remove.mutateAsync().catch(() => undefined))}>
                {t('roles.deleteRole')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function NewRoleModal({ onClose, onCreated }: { onClose: () => void; onCreated: (r: Role) => void }) {
  const { t } = useTranslation('users')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<{ name: string; description?: string }>()
  const create = useMutation({
    mutationFn: (v: { name: string; description?: string }) => unwrap(api.POST('/roles', { body: { name: v.name.trim(), description: v.description?.trim() || undefined, permissions: [] } })),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['roles'] })
      void message.success(t('roles.created'))
      onCreated(r)
      onClose()
    },
    onError: (e) => void message.error(errorText(e, t)),
  })
  return (
    <Modal open title={t('roles.newTitle')} onCancel={onClose} onOk={() => form.submit()} okText={t('roles.newSubmit')} cancelText={t('actions.cancel')} confirmLoading={create.isPending} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v)} style={{ marginTop: 16 }}>
        <Form.Item name="name" label={t('roles.name')} rules={[{ required: true, whitespace: true, message: t('roles.nameRequired') }]}>
          <Input autoFocus />
        </Form.Item>
        <Form.Item name="description" label={t('roles.description')}>
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export function RolesTab() {
  const { t } = useTranslation('users')
  const canWrite = useCan('users.write')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/roles')) })
  const perms = useQuery({ queryKey: ['permissions'], queryFn: () => unwrap(api.GET('/permissions')), staleTime: 300_000 })

  const items = roles.data?.items ?? []
  const current = items.find((r) => r.id === selectedId) ?? items[0]

  return (
    <div className="users-roles">
      <Panel
        title={t('roles.listTitle')}
        flush
        extra={
          canWrite && (
            <Button size="small" icon={<Plus size={14} />} onClick={() => setCreating(true)}>
              {t('roles.newRole')}
            </Button>
          )
        }
      >
        <Async query={roles} rows={5}>
          {(data) =>
            data.items.length === 0 ? (
              <EmptyState compact title={t('roles.empty')} />
            ) : (
              <ul className="users-roles__list">
                {data.items.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="users-roles__item" aria-pressed={r.id === current?.id} onClick={() => setSelectedId(r.id)}>
                      <span className="row row--between">
                        <span className="users-roles__name truncate">{r.name}</span>
                        {r.builtIn && <span className="enum-tag">{t('roles.builtIn')}</span>}
                      </span>
                      <span className="faint">{t('roles.userCount', { count: r.userCount })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Async>
      </Panel>

      <Panel title={current?.name ?? t('roles.permissions')}>
        {!current && !roles.isPending ? (
          <EmptyState compact title={t('roles.pick')} />
        ) : (
          <Async query={perms} rows={8}>
            {(p) => current && <RoleEditor key={`${current.id}:${current.name}:${current.description ?? ''}:${current.permissions.join(',')}`} role={current} permissions={p.items} onSelect={setSelectedId} onDeleted={() => setSelectedId(null)} />}
          </Async>
        )}
      </Panel>

      {creating && <NewRoleModal onClose={() => setCreating(false)} onCreated={(r) => setSelectedId(r.id)} />}
    </div>
  )
}
