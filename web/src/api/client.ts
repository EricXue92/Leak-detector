import createClient, { type Middleware } from 'openapi-fetch'
import { config } from '@/config'
import { useSession } from '@/stores/session'
import type { paths } from './schema'

/** Error thrown for any non-2xx response. `code` and `message` come from the API `Error` schema. */
export class ApiError extends Error {
  status: number
  code: string
  details?: unknown
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

/** Endpoints that are filtered by the project chosen in the header switcher. */
const PROJECT_SCOPED =
  /\/(devices|device-groups|dashboard|correlations|alarms|leak-points|work-orders|reports|zones|pipes|assets|network|commands|uplink-messages|search)(\/|$|\?)/

const middleware: Middleware = {
  onRequest({ request }) {
    const { accessToken, projectId } = useSession.getState()
    if (accessToken) request.headers.set('Authorization', `Bearer ${accessToken}`)
    // Scope list/summary reads to the current project unless the caller chose one explicitly.
    if (request.method === 'GET' && projectId) {
      const url = new URL(request.url)
      if (PROJECT_SCOPED.test(url.pathname) && !url.searchParams.has('projectId')) {
        url.searchParams.set('projectId', projectId)
        return new Request(url, request)
      }
    }
    return request
  },
  onResponse({ response, request }) {
    if (response.status === 401 && !new URL(request.url).pathname.includes('/auth/')) {
      useSession.getState().signOut()
    }
    return response
  },
}

/**
 * Typed API client generated from docs/api/openapi.yaml.
 *
 *   const page = await unwrap(api.GET('/devices', { params: { query: { status: ['alarm'] } } }))
 */
export const api = createClient<paths>({ baseUrl: config.apiBaseUrl })
api.use(middleware)

interface FetchResult<T> {
  data?: T
  error?: unknown
  response: Response
}

/** Resolve to the response body, or throw an `ApiError`. */
export async function unwrap<T>(call: Promise<FetchResult<T>>): Promise<T> {
  const { data, error, response } = await call
  if (!response.ok || error !== undefined) {
    const e = (error ?? {}) as { code?: string; message?: string; details?: unknown }
    throw new ApiError(
      response.status,
      e.code ?? 'unknown_error',
      e.message ?? response.statusText ?? 'Request failed',
      e.details,
    )
  }
  return data as T
}
