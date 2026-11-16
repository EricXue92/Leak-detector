import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

/** Common country codes offered when creating an organization. Names come from Intl.DisplayNames. */
export const COUNTRY_CODES = ['NL', 'BE', 'DE', 'FR', 'GB', 'ES', 'IT', 'PT', 'SE', 'NO', 'DK', 'CH', 'US', 'CA', 'MX', 'BR', 'CL', 'AU', 'NZ', 'SG', 'MY', 'TH', 'ID', 'PH', 'VN', 'IN', 'CN', 'HK', 'TW', 'JP', 'KR', 'AE', 'SA', 'ZA', 'EG']

const FALLBACK_ZONES = ['Europe/Amsterdam', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Sao_Paulo', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Kolkata', 'Asia/Dubai', 'Africa/Johannesburg', 'Australia/Sydney', 'Pacific/Auckland', 'UTC']

export function useCountryOptions(extra?: string) {
  const { i18n } = useTranslation()
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([i18n.language], { type: 'region' })
    } catch {
      names = null
    }
    const codes = extra && !COUNTRY_CODES.includes(extra) ? [extra, ...COUNTRY_CODES] : COUNTRY_CODES
    return codes.map((code) => ({ value: code, label: `${names?.of(code) ?? code} (${code})` })).sort((a, b) => a.label.localeCompare(b.label, i18n.language))
  }, [i18n.language, extra])
}

export function useCountryName() {
  const { i18n } = useTranslation()
  return (code: string) => {
    try {
      return new Intl.DisplayNames([i18n.language], { type: 'region' }).of(code) ?? code
    } catch {
      return code
    }
  }
}

export function timezoneOptions(extra?: string) {
  const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
  let zones: string[] = FALLBACK_ZONES
  try {
    const all = supported?.('timeZone')
    if (all?.length) zones = all.includes('UTC') ? all : [...all, 'UTC']
  } catch {
    zones = FALLBACK_ZONES
  }
  if (extra && !zones.includes(extra)) zones = [extra, ...zones]
  return zones.map((z) => ({ value: z, label: z }))
}
