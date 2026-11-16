/**
 * Synthetic signals for the demo: telemetry curves, night recordings (real WAV audio),
 * correlation functions and spectra. Deterministic per entity id.
 */
import type { Correlation, CorrelationDetail, Device, Recording, TelemetryMetric, TelemetrySeries } from '@/api/types'
import { config } from '@/config'
import { toGeo } from './seed/geo'
import { effectiveVelocity, type CorrelationExtra } from './seed/operations'
import { DAY, HOUR, iso } from './seed/people'
import { clamp, createRng, hash, round } from './seed/rng'

const UNITS: Record<TelemetryMetric, string> = { noise_level_db: 'dB', leak_score: '', battery_pct: '%', signal_dbm: 'dBm', temperature_c: '°C' }

const isLeaky = (d: Device) => (d.leakScore ?? 0) > 60

export function telemetrySeries(d: Device, metric: TelemetryMetric, from: number, to: number, interval: 'raw' | 'hour' | 'day'): TelemetrySeries {
  const rng = createRng(hash(d.id + metric))
  const step = interval === 'day' ? DAY : interval === 'hour' ? HOUR : (metric === 'noise_level_db' || metric === 'leak_score' ? DAY : 6 * HOUR)
  const points: TelemetrySeries['points'] = []
  const leaky = isLeaky(d)
  // The leak "starts" some days before now: noise ramps up from baseline.
  const onset = Date.now() - (3 + (hash(d.id) % 9)) * DAY
  const baseNoise = 12 + (hash(d.id) % 9)
  const offlineSince = d.status === 'offline' && d.lastSeenAt ? Date.parse(d.lastSeenAt) : Infinity
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) {
    if (t > offlineSince) {
      points.push({ t: iso(t), v: null })
      continue
    }
    const ramp = leaky ? clamp((t - onset) / (2 * DAY), 0, 1) : 0
    let v: number
    switch (metric) {
      case 'noise_level_db':
        v = baseNoise + rng.gauss(0, 1.6) + ramp * ((d.noiseLevelDb ?? 45) - baseNoise)
        break
      case 'leak_score':
        v = clamp(8 + rng.gauss(0, 4) + ramp * ((d.leakScore ?? 85) - 8), 0, 100)
        break
      case 'battery_pct':
        v = clamp((d.batteryPct ?? 60) + ((Date.now() - t) / DAY) * 0.06 + rng.gauss(0, 0.3), 0, 100)
        break
      case 'signal_dbm':
        v = (d.network.signalDbm ?? -95) + rng.gauss(0, 2.5)
        break
      default:
        v = 12 + 4 * Math.sin((t / DAY) * 2 * Math.PI) + rng.gauss(0, 0.6)
    }
    points.push({ t: iso(t), v: round(v, 1) })
  }
  return { deviceId: d.id, metric, unit: UNITS[metric], points }
}

export const RECORDING_SECONDS = 8
export const RECORDING_RATE = 8000

/** Night recordings of a device, newest first. Ids are `rec_<deviceId>_<n>`. */
export function recordingsFor(d: Device, count = 21): Recording[] {
  if (!d.lastUploadAt) return []
  const rng = createRng(hash(d.id + 'rec'))
  const last = new Date(d.lastUploadAt)
  last.setUTCHours(1, 30, 0, 0)
  const out: Recording[] = []
  const leaky = isLeaky(d)
  for (let i = 0; i < count; i++) {
    const at = last.getTime() - i * DAY + rng.int(0, 40) * 60_000
    const loud = leaky && i < 3 + (hash(d.id) % 9)
    out.push({
      id: `rec_${d.id}_${i}`,
      deviceId: d.id,
      deviceName: d.name,
      recordedAt: iso(at),
      durationSec: RECORDING_SECONDS,
      sampleRateHz: RECORDING_RATE,
      sizeBytes: 44 + RECORDING_SECONDS * RECORDING_RATE * 2,
      format: 'wav',
      url: `${config.apiBaseUrl}/mock-audio/rec_${d.id}_${i}.wav`,
      noiseLevelDb: round(loud ? (d.noiseLevelDb ?? 46) + rng.gauss(0, 1.5) : 14 + rng.gauss(0, 2), 1),
      peakFrequencyHz: Math.round(loud ? 520 + rng.gauss(0, 60) : 90 + rng.gauss(0, 25)),
    })
  }
  return out
}

/** 16-bit mono WAV: low rumble, plus a band-limited hiss when the logger hears a leak. */
export function wavFor(recordingId: string, leaky: boolean): ArrayBuffer {
  const n = RECORDING_SECONDS * RECORDING_RATE
  const rng = createRng(hash(recordingId))
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + n * 2, true)
  str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, RECORDING_RATE, true)
  v.setUint32(28, RECORDING_RATE * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, n * 2, true)
  let low = 0
  let bp1 = 0
  let bp2 = 0
  for (let i = 0; i < n; i++) {
    const white = rng.next() * 2 - 1
    low += 0.02 * (white - low) // rumble below ~25 Hz
    // crude band-pass around 400–900 Hz for the leak hiss
    bp1 += 0.45 * (white - bp1)
    bp2 += 0.12 * (bp1 - bp2)
    const hiss = bp1 - bp2
    const swell = 0.85 + 0.15 * Math.sin((i / RECORDING_RATE) * 2 * Math.PI * 0.4)
    const s = low * 0.9 + white * 0.015 + (leaky ? hiss * 0.34 * swell : hiss * 0.012)
    v.setInt16(44 + i * 2, clamp(s, -1, 1) * 32767, true)
  }
  return buf
}

/** Cross-correlation curve and spectra for a correlation result. */
export function correlationDetail(c: Correlation, extra: CorrelationExtra): CorrelationDetail {
  const rng = createRng(hash(c.id))
  const velocity = effectiveVelocity(extra.pipeSegments)
  const travelMs = extra.pipeSegments.reduce((s, x) => s + (x.lengthM / x.velocityMps) * 1000, 0)
  const span = Math.max(20, travelMs * 1.25)
  const N = 401
  const conf = (c.confidencePct ?? 0) / 100
  const lag = c.timeLagMs ?? 0
  const width = span * 0.012 + 0.4
  const lagMs: number[] = []
  const amplitude: number[] = []
  for (let i = 0; i < N; i++) {
    const x = -span + (2 * span * i) / (N - 1)
    const dx = x - lag
    // Sinc-like main lobe with decaying side lobes, over a noise floor.
    const lobe = Math.exp(-(dx * dx) / (2 * width * width)) + 0.22 * Math.exp(-Math.abs(dx) / (width * 6)) * Math.cos(dx / (width * 0.9))
    const floor = Math.abs(rng.gauss(0, 0.07)) + 0.03
    lagMs.push(round(x, 2))
    amplitude.push(round(c.status === 'completed' ? clamp(conf * lobe + floor * (1.15 - conf), 0, 1) : floor, 4))
  }
  const plastic = extra.pipeSegments.some((s) => s.material === 'pvc' || s.material === 'pe')
  const centre = plastic ? 140 : 720
  const frequencyHz: number[] = []
  const a: number[] = []
  const b: number[] = []
  const coherence: number[] = []
  const F = 180
  for (let i = 0; i < F; i++) {
    const f = 30 * (3000 / 30) ** (i / (F - 1))
    const hump = Math.exp(-((Math.log(f / centre)) ** 2) / (2 * 0.55 ** 2))
    const roll = 1 / (1 + (f / 2400) ** 4)
    frequencyHz.push(Math.round(f))
    a.push(round(clamp((0.12 + 0.8 * hump * (0.4 + 0.6 * conf)) * roll + rng.gauss(0, 0.035), 0.01, 1), 4))
    b.push(round(clamp((0.1 + 0.7 * hump * (0.35 + 0.6 * conf)) * roll + rng.gauss(0, 0.04), 0.01, 1), 4))
    const inBand = f >= extra.filter.lowHz && f <= extra.filter.highHz
    coherence.push(round(clamp(conf * hump * (inBand ? 1 : 0.5) + Math.abs(rng.gauss(0, 0.05)), 0, 1), 4))
  }
  return {
    ...c,
    pipeSegments: extra.pipeSegments,
    filter: extra.filter,
    soundVelocityMps: Math.round(velocity),
    recordingAId: extra.recordingAId,
    recordingBId: extra.recordingBId,
    curve: { lagMs, amplitude },
    spectrum: { frequencyHz, a, b, coherence },
    pathAToB: extra.path.map(toGeo),
  }
}
