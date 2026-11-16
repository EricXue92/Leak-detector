import type { QueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { config } from '@/config'
import { useSession } from '@/stores/session'
import type { RealtimeEvent, RealtimeEventType } from './types'

type Handler = (event: RealtimeEvent) => void
const handlers = new Set<Handler>()
let socket: WebSocket | null = null
let retry: ReturnType<typeof setTimeout> | undefined

/**
 * Which cached lists go stale when an event arrives. Query keys start with the resource
 * name (`['devices', …]`, `['alarms', …]`), so invalidating by first element is enough.
 */
const INVALIDATES: Record<RealtimeEventType, string[]> = {
  'device.status_changed': ['devices', 'dashboard'],
  'device.telemetry': [],
  'alarm.created': ['alarms', 'dashboard', 'notifications'],
  'alarm.updated': ['alarms', 'dashboard'],
  'command.updated': ['commands', 'uplink-messages'],
  'leak_point.updated': ['leak-points', 'dashboard'],
  'work_order.updated': ['work-orders', 'dashboard'],
  'notification.created': ['notifications'],
}

/** Open the realtime channel and keep TanStack Query caches fresh. Returns a disconnect function. */
export function connectRealtime(queryClient: QueryClient): () => void {
  let closed = false
  // Coalesce bursts: at most one invalidation per resource every 4 seconds.
  const pending = new Set<string>()
  const flush = setInterval(() => {
    pending.forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }))
    pending.clear()
  }, 4000)

  const open = () => {
    if (closed) return
    const base = config.wsUrl.startsWith('ws') ? config.wsUrl : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${config.wsUrl}`
    const token = useSession.getState().accessToken
    socket = new WebSocket(token ? `${base}?token=${encodeURIComponent(token)}` : base)
    socket.onmessage = (msg) => {
      try {
        const event = JSON.parse(String(msg.data)) as RealtimeEvent
        INVALIDATES[event.type]?.forEach((k) => pending.add(k))
        handlers.forEach((h) => h(event))
      } catch {
        // ignore malformed frames
      }
    }
    socket.onclose = () => {
      if (!closed) retry = setTimeout(open, 5000)
    }
  }
  open()
  return () => {
    closed = true
    clearInterval(flush)
    clearTimeout(retry)
    socket?.close()
    socket = null
  }
}

/** Run `handler` for realtime events of the given types while the component is mounted. */
export function useRealtime(types: RealtimeEventType[], handler: Handler) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  const key = types.join(',')
  useEffect(() => {
    const wanted = new Set(key.split(','))
    const h: Handler = (e) => {
      if (wanted.has(e.type)) ref.current(e)
    }
    handlers.add(h)
    return () => {
      handlers.delete(h)
    }
  }, [key])
}
