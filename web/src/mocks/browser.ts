import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'
import { realtimeHandlers, startSimulation } from './realtime'

/** Start answering API calls in the browser from mock data. */
export async function startMocking() {
  const worker = setupWorker(...handlers, ...realtimeHandlers)
  await worker.start({
    // The worker file sits next to index.html, which is not the site root when `base` is set.
    serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
    // Map tiles, fonts and the app's own files go to the network untouched.
    onUnhandledFrame({ frame, defaults }) {
      if (frame.protocol !== 'http') return
      const { request } = frame.data as { request: Request }
      if (new URL(request.url).pathname.includes('/api/')) defaults.warn()
    },
    quiet: true,
  })
  startSimulation()
}
