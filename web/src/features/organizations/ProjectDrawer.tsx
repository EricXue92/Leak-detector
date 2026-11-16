import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Drawer, Form, Input, InputNumber, Select, Switch, Table, Tabs } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Plus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, ApiError, unwrap } from '@/api/client'
import type { Project, ProjectMember, RoleKey } from '@/api/types'
import { useFormat } from '@/lib/format'
import { MapView } from '@/components/MapView'
import { Panel, UserAvatar } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useCan } from '@/stores/session'
import { timezoneOptions } from './options'

type AssignableRole = Exclude<RoleKey, 'super_admin'>
const ROLES = ENUM_VALUES.roleKey.filter((r): r is AssignableRole => r !== 'super_admin')

interface Draft {
  userId: string
  name: string
  email: string
  role: RoleKey
  addedAt: string | null
}

const fromServer = (m: ProjectMember): Draft => ({ userId: m.user.id, name: m.user.name, email: m.email, role: m.role as RoleKey, addedAt: m.addedAt })

interface DetailsValues {
  name: string
  code: string
  description?: string
  timezone: string
  lat: number
  lng: number
  zoom: number
  archived: boolean
}

function Details({ project, canWrite }: { project: Project; canWrite: boolean }) {
  const { t } = useTranslation('organizations')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<DetailsValues>()
  const zones = useMemo(() => timezoneOptions(project.timezone), [project.timezone])

  const devices = useQuery({
    queryKey: ['devices', 'map', { projectId: project.id }],
    queryFn: () => unwrap(api.GET('/devices/map', { params: { query: { projectId: project.id } } })),
  })

  const save = useMutation({
    mutationFn: (v: DetailsValues) =>
      unwrap(api.PATCH('/projects/{projectId}', { params: { path: { projectId: project.id } }, body: { name: v.name, code: v.code, description: v.description?.trim() || null, timezone: v.timezone, zoom: v.zoom, center: { lat: v.lat, lng: v.lng }, archived: v.archived } })),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['projects'] })
      void qc.invalidateQueries({ queryKey: ['organizations'] })
      if (p.archived !== project.archived) void qc.invalidateQueries({ queryKey: ['me'] })
      void message.success(t('projects.updated'))
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) form.setFields([{ name: 'code', errors: [t('projects.codeTaken')] }])
      else void message.error(e instanceof ApiError && e.status === 422 ? e.message : t('messages.actionFailed'))
    },
  })

  return (
    <div className="stack">
      <Form<DetailsValues>
        form={form}
        layout="vertical"
        requiredMark="optional"
        disabled={!canWrite}
        initialValues={{ name: project.name, code: project.code, description: project.description ?? '', timezone: project.timezone, lat: project.center.lat, lng: project.center.lng, zoom: project.zoom, archived: project.archived }}
        onFinish={(v) => save.mutate(v)}
      >
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 'var(--s-4)' }}>
          <Form.Item name="name" label={t('labels.name')} rules={[{ required: true, whitespace: true, message: t('validation.name') }]}>
            <Input />
          </Form.Item>
          <Form.Item name="code" label={t('labels.code')} rules={[{ required: true, whitespace: true, message: t('validation.code') }]}>
            <Input />
          </Form.Item>
        </div>
        <Form.Item name="description" label={t('labels.description')}>
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item name="timezone" label={t('fields.timezone')} rules={[{ required: true, message: t('validation.timezone') }]}>
          <Select showSearch optionFilterProp="label" options={zones} />
        </Form.Item>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 110px', gap: 'var(--s-4)' }}>
          <Form.Item name="lat" label={t('projects.centerLat')} rules={[{ required: true, type: 'number', min: -90, max: 90, message: t('validation.lat') }]}>
            <InputNumber style={{ width: '100%' }} step={0.001} />
          </Form.Item>
          <Form.Item name="lng" label={t('projects.centerLng')} rules={[{ required: true, type: 'number', min: -180, max: 180, message: t('validation.lng') }]}>
            <InputNumber style={{ width: '100%' }} step={0.001} />
          </Form.Item>
          <Form.Item name="zoom" label={t('fields.zoom')} rules={[{ required: true, type: 'number', min: 1, max: 20, message: t('validation.zoom') }]}>
            <InputNumber style={{ width: '100%' }} min={1} max={20} step={0.5} />
          </Form.Item>
        </div>
        <Form.Item name="archived" label={t('fields.archived')} valuePropName="checked" extra={t('fields.archivedHint')}>
          <Switch />
        </Form.Item>
        {canWrite && (
          <Button type="primary" htmlType="submit" loading={save.isPending}>
            {t('actions.saveChanges')}
          </Button>
        )}
      </Form>

      <Panel title={t('drawer.mapTitle')} flush>
        <div style={{ height: 260 }}>
          <MapView devices={devices.data?.items ?? []} initialView={{ center: project.center, zoom: project.zoom }} fitKey={project.id} cluster legend={['devices']} showBasemapSwitch={false} style={{ height: 260 }} />
        </div>
      </Panel>
      {devices.isSuccess && devices.data.items.length === 0 && <span className="muted">{t('drawer.mapEmpty')}</span>}
    </div>
  )
}

function Members({ project, draft, setDraft, canWrite }: { project: Project; draft: Draft[] | null; setDraft: (d: Draft[] | null) => void; canWrite: boolean }) {
  const { t } = useTranslation('organizations')
  const { options } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const qc = useQueryClient()
  const [pickUser, setPickUser] = useState<string>()
  const [pickRole, setPickRole] = useState<AssignableRole>('viewer')

  const server = useQuery({ queryKey: ['projects', project.id, 'members'], queryFn: () => unwrap(api.GET('/projects/{projectId}/members', { params: { path: { projectId: project.id } } })) })
  const users = useQuery({
    queryKey: ['users', 'options', project.organizationId],
    queryFn: () => unwrap(api.GET('/users', { params: { query: { organizationId: project.organizationId, status: ['active'], pageSize: 200 } } })),
    staleTime: 60_000,
    retry: false,
  })

  const rows: Draft[] = draft ?? server.data?.items.map(fromServer) ?? []
  const edit = (next: Draft[]) => setDraft(next)

  const candidates = (users.data?.items ?? []).filter((u) => !rows.some((r) => r.userId === u.id))

  const save = useMutation({
    mutationFn: () => unwrap(api.PUT('/projects/{projectId}/members', { params: { path: { projectId: project.id } }, body: { members: rows.map((r) => ({ userId: r.userId, role: r.role })) } })),
    onSuccess: (list) => {
      qc.setQueryData(['projects', project.id, 'members'], list)
      setDraft(null)
      void qc.invalidateQueries({ queryKey: ['projects'] })
      void qc.invalidateQueries({ queryKey: ['users'] })
      void message.success(t('members.saved'))
    },
    onError: (e) => void message.error(e instanceof ApiError && e.status === 422 ? e.message : t('messages.actionFailed')),
  })

  const columns: ColumnsType<Draft> = [
    { title: t('members.columns.user'), render: (_, r) => <UserAvatar name={r.name} /> },
    { title: t('labels.email'), dataIndex: 'email', render: (v: string) => <span className="truncate">{v}</span> },
    {
      title: t('members.columns.role'),
      dataIndex: 'role',
      render: (v: RoleKey, r) => (
        <Select
          size="small"
          style={{ width: 140 }}
          disabled={!canWrite}
          value={v}
          options={options('roleKey', ROLES)}
          aria-label={t('members.columns.role')}
          onChange={(role) => edit(rows.map((x) => (x.userId === r.userId ? { ...x, role } : x)))}
        />
      ),
    },
    { title: t('members.columns.added'), dataIndex: 'addedAt', render: (v: string | null) => (v ? f.date(v) : <span className="faint">{t('members.justAdded')}</span>) },
  ]
  if (canWrite) {
    columns.push({
      title: '',
      width: 48,
      render: (_, r) => <Button type="text" size="small" aria-label={t('members.remove')} title={t('members.remove')} icon={<X size={15} />} onClick={() => edit(rows.filter((x) => x.userId !== r.userId))} />,
    })
  }

  const add = () => {
    const u = users.data?.items.find((x) => x.id === pickUser)
    if (!u) return
    edit([...rows, { userId: u.id, name: u.name, email: u.email, role: pickRole, addedAt: null }])
    setPickUser(undefined)
  }

  return (
    <div className="stack">
      {canWrite && (
        <div className="stack" style={{ gap: 8 }}>
          {users.isError && <Alert type="warning" showIcon title={t('members.usersFailed')} />}
          <div className="row row--wrap">
            <Select
              showSearch
              optionFilterProp="label"
              style={{ minWidth: 220, flex: 1 }}
              placeholder={t('members.addPlaceholder')}
              aria-label={t('members.addPlaceholder')}
              value={pickUser}
              disabled={users.isError}
              loading={users.isPending}
              notFoundContent={users.isSuccess ? t('members.none') : undefined}
              options={candidates.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))}
              onChange={(id) => {
                setPickUser(id)
                const role = users.data?.items.find((x) => x.id === id)?.role
                if (role && role !== 'super_admin') setPickRole(role as AssignableRole)
              }}
            />
            <Select style={{ width: 140 }} value={pickRole} options={options('roleKey', ROLES)} aria-label={t('members.rolePlaceholder')} onChange={setPickRole} />
            <Button icon={<Plus size={15} />} disabled={!pickUser} onClick={add}>
              {t('members.add')}
            </Button>
          </div>
        </div>
      )}

      <Async query={server} rows={5}>
        {() => (
          <Table<Draft>
            rowKey="userId"
            size="small"
            columns={columns}
            dataSource={rows}
            pagination={false}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <EmptyState compact title={t('members.empty')} hint={canWrite ? t('members.emptyHint') : undefined} /> }}
          />
        )}
      </Async>

      {canWrite && (
        <div className="row">
          <Button type="primary" loading={save.isPending} disabled={draft === null} onClick={() => save.mutate()}>
            {t('members.save')}
          </Button>
          <Button disabled={draft === null || save.isPending} onClick={() => setDraft(null)}>
            {t('members.discard')}
          </Button>
          {draft !== null && <span className="muted">{t('members.unsaved')}</span>}
        </div>
      )}
    </div>
  )
}

/** Project drawer opened by the `id` URL parameter. */
export function ProjectDrawer({ projectId, onClose }: { projectId: string | null; onClose: () => void }) {
  const { t } = useTranslation('organizations')
  const canWrite = useCan('organizations.write')
  const [tab, setTab] = useState('details')
  const [draftFor, setDraftFor] = useState<{ id: string; rows: Draft[] } | null>(null)

  const q = useQuery({
    queryKey: ['projects', projectId],
    queryFn: () => unwrap(api.GET('/projects/{projectId}', { params: { path: { projectId: projectId! } } })),
    enabled: !!projectId,
  })

  const draft = draftFor && draftFor.id === projectId ? draftFor.rows : null
  const setDraft = (rows: Draft[] | null) => setDraftFor(rows && projectId ? { id: projectId, rows } : null)

  return (
    <Drawer
      open={!!projectId}
      size={680}
      title={q.data?.name ?? t('projects.title')}
      onClose={() => {
        setTab('details')
        setDraftFor(null)
        onClose()
      }}
      destroyOnHidden
    >
      <Async query={q} rows={8}>
        {(project) => (
          <div className="stack">
            {draft !== null && tab !== 'members' && (
              <Alert
                type="warning"
                showIcon
                title={t('members.unsavedBanner')}
                action={
                  <Button size="small" onClick={() => setTab('members')}>
                    {t('members.review')}
                  </Button>
                }
              />
            )}
            <Tabs
              activeKey={tab}
              onChange={setTab}
              items={[
                { key: 'details', label: t('drawer.details'), children: <Details key={project.id} project={project} canWrite={canWrite} /> },
                { key: 'members', label: t('drawer.members'), children: <Members project={project} draft={draft} setDraft={setDraft} canWrite={canWrite} /> },
              ]}
            />
          </div>
        )}
      </Async>
    </Drawer>
  )
}
