import { Tabs } from 'antd'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/Layout'
import { CommandsTable } from './CommandsTable'
import { DeviceDrawer } from './DeviceDrawer'
import { DevicesTab } from './DevicesTab'
import { FirmwareTab } from './FirmwareTab'
import { UplinkTable } from './UplinkTable'
import './devices.css'

const TABS = ['devices', 'commands', 'received', 'firmware'] as const

/**
 * Device administration: registry and configuration, commands sent to devices,
 * data received from devices, firmware.
 * URL parameters: `tab` and `id` (device drawer).
 */
export default function Devices() {
  const { t } = useTranslation('devices')
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((x) => x === params.get('tab')) ?? 'devices'
  const openId = params.get('id')

  const setParam = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      p.delete(k)
      if (v) p.set(k, v)
    }
    setParams(p, { replace: true })
  }
  const open = (id: string) => setParam({ id })

  return (
    <div className="page">
      <PageHeader title={t('title')} description={t('description')} />
      <Tabs
        activeKey={tab}
        onChange={(k) => setParam({ tab: k === 'devices' ? null : k })}
        items={[
          { key: 'devices', label: t('tabs.devices'), children: <DevicesTab openId={openId} onOpen={open} /> },
          { key: 'commands', label: t('tabs.commands'), children: <CommandsTable onOpenDevice={open} /> },
          { key: 'received', label: t('tabs.received'), children: <UplinkTable onOpenDevice={open} /> },
          { key: 'firmware', label: t('tabs.firmware'), children: <FirmwareTab /> },
        ]}
      />
      <DeviceDrawer deviceId={openId} onClose={() => setParam({ id: null })} />
    </div>
  )
}
