import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Input, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Archive, ArchiveRestore, ArrowRightLeft, ExternalLink, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { api, ApiError, unwrap } from '@/api/client'
import type { Organization, Project } from '@/api/types'
import { DataTable, useConfirmDelete, useTableState } from '@/components/DataTable'
import { DescList, PageHeader, Panel, Stat, StatRow } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { Glyph } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan, useSession } from '@/stores/session'
import { OrganizationForm } from './OrganizationForm'
import { ProjectDrawer } from './ProjectDrawer'
import { ProjectForm } from './ProjectForm'
import { useCountryName } from './options'
import './organizations.css'

/**
 * Organizations (left) and the projects of the selected one (right).
 * URL parameters: `org` (selected organization) and `id` (open the project drawer).
 */
export default function Organizations() {
  const { t } = useTranslation('organizations')
  const { message } = App.useApp()
  const f = useFormat()
  const countryName = useCountryName()
  const qc = useQueryClient()
  const confirmDelete = useConfirmDelete()
  const canWrite = useCan('organizations.write')
  const [params, setParams] = useSearchParams()
  const [term, setTerm] = useState('')
  const [orgForm, setOrgForm] = useState<'create' | 'edit' | null>(null)
  const [projectForm, setProjectForm] = useState(false)
  const table = useTableState({ pageSize: 10, sort: 'name' })

  const setParam = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      p.delete(k)
      if (v) p.set(k, v)
    }
    setParams(p, { replace: true })
  }

  const orgs = useQuery({
    queryKey: ['organizations', { q: term }],
    queryFn: () => unwrap(api.GET('/organizations', { params: { query: { q: term || undefined, pageSize: 200, sort: 'name' } } })),
    placeholderData: (prev) => prev,
  })
  const items = orgs.data?.items ?? []
  const selected = items.find((o) => o.id === params.get('org')) ?? items[0]

  const projects = useQuery({
    queryKey: ['projects', { organizationId: selected?.id }, table.params],
    queryFn: () => unwrap(api.GET('/projects', { params: { query: { organizationId: selected!.id, ...table.params } } })),
    enabled: !!selected,
    placeholderData: (prev) => prev,
  })

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['organizations'] })
    void qc.invalidateQueries({ queryKey: ['projects'] })
    void qc.invalidateQueries({ queryKey: ['me'] })
  }

  const reason = (e: unknown, fallbackKey: string) => (e instanceof ApiError && e.status === 409 ? e.message : t(fallbackKey))

  const removeOrg = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/organizations/{organizationId}', { params: { path: { organizationId: id } } })),
    onSuccess: () => {
      setParam({ org: null })
      refresh()
      void message.success(t('organization.deleted'))
    },
    onError: (e) => void message.error({ content: reason(e, 'organization.deleteBlocked'), duration: 6 }),
  })

  const removeProject = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/projects/{projectId}', { params: { path: { projectId: id } } })),
    onSuccess: () => {
      refresh()
      void message.success(t('projects.deleted'))
    },
    onError: (e) => void message.error({ content: reason(e, 'projects.deleteBlocked'), duration: 6 }),
  })

  const archive = useMutation({
    mutationFn: (p: Project) => unwrap(api.PATCH('/projects/{projectId}', { params: { path: { projectId: p.id } }, body: { archived: !p.archived } })),
    onSuccess: (p) => {
      refresh()
      void message.success(t(p.archived ? 'projects.archived' : 'projects.restored'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const switchTo = (p: Project) => {
    useSession.getState().setScope(p.organizationId, p.id)
    void message.success(t('projects.switched', { name: p.name }))
  }

  const iconButton = (title: string, icon: ReactNode, onClick: () => void, danger = false) => (
    <Tooltip title={title}>
      <Button type="text" size="small" danger={danger} aria-label={title} icon={icon} onClick={onClick} />
    </Tooltip>
  )

  const columns: ColumnsType<Project> = [
    { title: t('labels.name'), dataIndex: 'name', sorter: true, defaultSortOrder: 'ascend', render: (v: string) => <span style={{ fontWeight: 500 }}>{v}</span> },
    { title: t('labels.code'), dataIndex: 'code', sorter: true },
    { title: t('projects.columns.devices'), dataIndex: 'deviceCount', sorter: true, align: 'right', render: (v: number) => <span className="num">{f.number(v)}</span> },
    { title: t('projects.columns.openLeaks'), dataIndex: 'openLeakCount', sorter: true, align: 'right', render: (v: number) => <span className="num">{f.number(v)}</span> },
    { title: t('projects.columns.members'), dataIndex: 'memberCount', align: 'right', render: (v: number) => <span className="num">{f.number(v)}</span> },
    { title: t('fields.timezone'), dataIndex: 'timezone' },
    {
      title: t('labels.status'),
      dataIndex: 'archived',
      render: (archived: boolean) => (
        <span className="project-status">
          <Glyph shape={archived ? 'ring' : 'check'} tone={archived ? 'offline' : 'ok'} />
          {t(archived ? 'projects.status.archived' : 'projects.status.active')}
        </span>
      ),
    },
    {
      title: t('labels.actions'),
      align: 'right',
      render: (_, p) => (
        <span className="row" style={{ justifyContent: 'flex-end', gap: 0, flexWrap: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
          {iconButton(t('projects.switchTo'), <ArrowRightLeft size={15} />, () => switchTo(p))}
          {iconButton(t('projects.open'), <ExternalLink size={15} />, () => setParam({ id: p.id }))}
          {canWrite && iconButton(t(p.archived ? 'projects.restore' : 'projects.archive'), p.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />, () => archive.mutate(p))}
          {canWrite && iconButton(t('actions.delete'), <Trash2 size={15} />, () => confirmDelete(p.name, () => removeProject.mutateAsync(p.id).catch(() => undefined)), true)}
        </span>
      ),
    },
  ]

  return (
    <div className="page">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          canWrite && (
            <Button type="primary" icon={<Plus size={15} />} onClick={() => setOrgForm('create')}>
              {t('newOrganization')}
            </Button>
          )
        }
      />

      <div className="orgs__body">
        <div className="orgs__side">
          <Input allowClear prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('list.search')} aria-label={t('list.search')} value={term} onChange={(e) => setTerm(e.target.value)} />
          <Panel flush>
            <Async query={orgs} rows={5}>
              {() =>
                items.length === 0 ? (
                  <EmptyState
                    compact
                    title={term ? t('messages.noResults') : t('list.empty')}
                    hint={term ? t('messages.noResultsHint') : t('list.emptyHint')}
                    action={
                      canWrite && !term ? (
                        <Button type="primary" icon={<Plus size={15} />} onClick={() => setOrgForm('create')}>
                          {t('newOrganization')}
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <div role="list">
                    {items.map((o) => (
                      <button key={o.id} type="button" role="listitem" className="org-item" aria-current={o.id === selected?.id} onClick={() => setParam({ org: o.id })}>
                        <div className="row row--between" style={{ gap: 8 }}>
                          <span className="org-item__name truncate">{o.name}</span>
                          <span className="faint num">{o.code}</span>
                        </div>
                        <div className="org-item__sub">{countryName(o.country)}</div>
                        <div className="org-item__sub">{t('list.counts', { projects: f.number(o.projectCount), users: f.number(o.userCount), devices: f.number(o.deviceCount) })}</div>
                      </button>
                    ))}
                  </div>
                )
              }
            </Async>
          </Panel>
        </div>

        <div className="orgs__main">
          {selected ? (
            <OrganizationDetail
              org={selected}
              canWrite={canWrite}
              countryName={countryName(selected.country)}
              onEdit={() => setOrgForm('edit')}
              onDelete={() => confirmDelete(selected.name, () => removeOrg.mutateAsync(selected.id).catch(() => undefined))}
            />
          ) : (
            !orgs.isPending && (
              <Panel>
                <EmptyState title={t('noSelection')} hint={t('noSelectionHint')} />
              </Panel>
            )
          )}

          {selected && (
            <Panel
              title={t('projects.title')}
              flush
              extra={
                canWrite && (
                  <Button size="small" icon={<Plus size={14} />} onClick={() => setProjectForm(true)}>
                    {t('newProject')}
                  </Button>
                )
              }
            >
              <DataTable<Project>
                rowKey="id"
                columns={columns}
                query={projects}
                table={table}
                emptyTitle={t('projects.empty')}
                emptyHint={canWrite ? t('projects.emptyHint') : undefined}
                onRowClick={(p) => setParam({ id: p.id })}
                rowClassName={(p) => (p.id === params.get('id') ? 'ant-table-row-selected' : '')}
              />
            </Panel>
          )}
        </div>
      </div>

      <OrganizationForm open={orgForm !== null} organization={orgForm === 'edit' ? selected : null} onClose={() => setOrgForm(null)} onSaved={(o) => orgForm === 'create' && setParam({ org: o.id })} />
      <ProjectForm open={projectForm} organization={selected ?? null} onClose={() => setProjectForm(false)} />
      <ProjectDrawer projectId={params.get('id')} onClose={() => setParam({ id: null })} />
    </div>
  )
}

function OrganizationDetail({ org, canWrite, countryName, onEdit, onDelete }: { org: Organization; canWrite: boolean; countryName: string; onEdit: () => void; onDelete: () => void }) {
  const { t } = useTranslation('organizations')
  const f = useFormat()
  return (
    <>
      <div className="org-head">
        <div>
          <h2>{org.name}</h2>
          <span className="muted num">{org.code}</span>
        </div>
        {canWrite && (
          <div className="row">
            <Button icon={<Pencil size={15} />} onClick={onEdit}>
              {t('actions.edit')}
            </Button>
            <Button danger icon={<Trash2 size={15} />} onClick={onDelete}>
              {t('actions.delete')}
            </Button>
          </div>
        )}
      </div>
      <StatRow>
        <Stat label={t('stats.projects')} value={f.number(org.projectCount)} />
        <Stat label={t('stats.users')} value={f.number(org.userCount)} />
        <Stat label={t('stats.devices')} value={f.number(org.deviceCount)} />
      </StatRow>
      <Panel>
        <DescList
          columns={2}
          items={[
            { label: t('fields.country'), value: countryName },
            { label: t('fields.timezone'), value: org.timezone },
            { label: t('fields.contactName'), value: org.contactName },
            { label: t('fields.contactEmail'), value: org.contactEmail },
            { label: t('labels.createdAt'), value: f.dateTime(org.createdAt) },
          ]}
        />
      </Panel>
    </>
  )
}
