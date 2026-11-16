import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Modal, Table, Upload } from 'antd'
import type { UploadFile } from 'antd'
import { Download, Inbox } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { ImportResult } from '@/api/types'
import { downloadCsv } from '@/lib/csv'
import { useSession } from '@/stores/session'

const TEMPLATE_COLUMNS = ['serialNumber', 'name', 'type', 'lifecycle', 'zone', 'group', 'installationPoint', 'latitude', 'longitude', 'address', 'networkType', 'imei', 'iccid', 'notes']

export function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('devices')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const projectId = useSession((s) => s.projectId) ?? useSession.getState().user?.projects[0]?.id ?? ''
  const [files, setFiles] = useState<UploadFile[]>([])
  const [result, setResult] = useState<ImportResult | null>(null)

  const reset = () => {
    setFiles([])
    setResult(null)
  }
  const run = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      fd.append('file', files[0].originFileObj as Blob)
      fd.append('projectId', projectId)
      return unwrap(api.POST('/devices/import', { body: { file: '', projectId }, bodySerializer: () => fd }))
    },
    onSuccess: (r) => {
      setResult(r)
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void message.success(t('import.done', { count: r.created }))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const template = () => downloadCsv(`${t('import.templateFile')}.csv`, [] as Record<string, never>[], TEMPLATE_COLUMNS.map((c) => ({ header: c, value: () => '' })))

  return (
    <Modal
      open={open}
      title={t('import.title')}
      onCancel={onClose}
      afterOpenChange={(o) => !o && reset()}
      destroyOnHidden
      width={620}
      footer={
        result ? (
          <Button type="primary" onClick={onClose}>{t('actions.close')}</Button>
        ) : (
          <>
            <Button onClick={onClose}>{t('actions.cancel')}</Button>
            <Button type="primary" disabled={!files.length} loading={run.isPending} onClick={() => run.mutate()}>{t('import.submit')}</Button>
          </>
        )
      }
    >
      {result ? (
        <div className="stack">
          <Alert type={result.errors.length ? 'warning' : 'success'} showIcon title={t('import.result', { created: result.created, skipped: result.skipped })} />
          {result.errors.length > 0 && (
            <Table
              size="small"
              rowKey="row"
              pagination={false}
              dataSource={result.errors}
              columns={[
                { title: t('import.row'), dataIndex: 'row', width: 90 },
                { title: t('import.problem'), dataIndex: 'message' },
              ]}
            />
          )}
        </div>
      ) : (
        <div className="stack">
          <p className="dev-note">{t('import.hint')}</p>
          <Upload.Dragger accept=".csv,text/csv" maxCount={1} fileList={files} beforeUpload={() => false} onChange={(e) => setFiles(e.fileList.slice(-1))}>
            <p style={{ margin: 0 }}><Inbox size={28} color="var(--c-text-tertiary)" /></p>
            <p style={{ margin: '8px 0 0', fontWeight: 600 }}>{t('import.drop')}</p>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>{t('import.dropHint')}</p>
          </Upload.Dragger>
          <div>
            <Button icon={<Download size={15} />} onClick={template}>{t('import.template')}</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
