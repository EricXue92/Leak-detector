import { Button, Tooltip } from 'antd'
import { Download, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import WaveSurfer from 'wavesurfer.js'
import { usePalette } from '@/theme/usePalette'

interface AudioPlayerProps {
  /** Recording URL (`Recording.url`). */
  url: string
  /** File name offered when downloading. */
  fileName?: string
  height?: number
  /** Tone of the waveform: red for a sensor that hears a leak. */
  tone?: 'normal' | 'alarm'
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Waveform player for a noise recording, with play/pause and download. */
export function AudioPlayer({ url, fileName = 'recording.wav', height = 56, tone = 'normal' }: AudioPlayerProps) {
  const { t } = useTranslation()
  const p = usePalette()
  const el = useRef<HTMLDivElement>(null)
  const ws = useRef<WaveSurfer | null>(null)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    if (!el.current) return
    setReady(false)
    setFailed(false)
    setPlaying(false)
    setTime(0)
    const w = WaveSurfer.create({
      container: el.current,
      url,
      height,
      waveColor: p.borderStrong,
      progressColor: tone === 'alarm' ? p.alarm : p.normal,
      cursorColor: p.text,
      cursorWidth: 1,
      barWidth: 2,
      barGap: 1,
      barRadius: 1,
      normalize: true,
    })
    ws.current = w
    w.on('ready', (d) => {
      setReady(true)
      setDuration(d)
    })
    w.on('error', () => setFailed(true))
    w.on('play', () => setPlaying(true))
    w.on('pause', () => setPlaying(false))
    w.on('finish', () => setPlaying(false))
    w.on('timeupdate', (s) => setTime(s))
    return () => {
      w.destroy()
      ws.current = null
    }
  }, [url, height, tone, p])

  return (
    <div className="row" style={{ gap: 12, width: '100%' }}>
      <Button
        shape="circle"
        type="primary"
        disabled={!ready}
        aria-label={playing ? t('audio.pause') : t('audio.play')}
        icon={playing ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: 2 }} />}
        onClick={() => void ws.current?.playPause()}
      />
      <div className="grow">
        <div ref={el} style={{ minHeight: height, opacity: failed ? 0.4 : 1 }} />
      </div>
      <span className="num muted" style={{ fontSize: 12, minWidth: 74, textAlign: 'right' }}>
        {failed ? t('audio.unavailable') : `${fmt(time)} / ${fmt(duration)}`}
      </span>
      <Tooltip title={t('actions.download')}>
        <Button type="text" href={url} download={fileName} aria-label={t('actions.download')} icon={<Download size={16} />} />
      </Tooltip>
    </div>
  )
}
