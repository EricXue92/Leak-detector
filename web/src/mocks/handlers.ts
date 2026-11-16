import type { RequestHandler } from 'msw'

/**
 * Every file in ./handlers default-exports an array of MSW handlers and is picked up here
 * automatically — add a file, no registration needed.
 */
const modules = import.meta.glob<{ default: RequestHandler[] }>('./handlers/*.ts', { eager: true })

export const handlers: RequestHandler[] = Object.keys(modules)
  .sort()
  .flatMap((k) => modules[k].default ?? [])
