# LeakDoc web

Front end of the leak monitoring platform. It runs on its own with built-in sample data and
switches to a real backend by configuration only.

## Run

```bash
npm install
npm run dev        # http://localhost:5173  — sign in with admin@leakdoc.io / demo1234
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run typecheck` | Type-check only |
| `npm run lint` | oxlint |
| `npm run test` | Unit tests (Vitest) |
| `npm run e2e` | Browser smoke tests (Playwright) |
| `npm run gen:api` | Regenerate `src/api/schema.d.ts` and `src/api/types.ts` from `../docs/api/openapi.yaml` |

## Mock data and the real backend

`docs/api/openapi.yaml` is the contract. The front end is typed from it, and the mock API in
`src/mocks` answers exactly those endpoints in the browser (MSW), including a simulated
realtime channel.

To use a real backend, create `.env.local`:

```
VITE_API_MOCK=false
VITE_API_BASE_URL=https://your-host/api/v1
VITE_WS_URL=wss://your-host/api/v1/ws
```

No page code changes. See `src/config.ts`.

## Hosted demo (GitHub Pages)

`.github/workflows/pages.yml` builds this folder on every push to `main` that touches `web/`
and publishes it, on sample data, to `https://<owner>.github.io/<repository>/`. One-time
setup: repository Settings → Pages → Source: "GitHub Actions".

The site is served from a sub-path, so the build passes Vite's `--base`; the router and the
mock service worker read it from `import.meta.env.BASE_URL`. To try the same build locally:

```bash
npm run build -- --base=/Leak-detector/
npm run preview -- --base=/Leak-detector/   # http://localhost:4173/Leak-detector/
```

Each visitor gets their own copy of the sample data in the browser; a reload resets it. The
map tiles still come from the network.

## Layout

```
src/
  app/          shell, header, navigation tree (nav.ts), router
  api/          schema.d.ts + types.ts (generated), client.ts, realtime.ts
  components/   shared building blocks (see below)
  features/     one directory per page
  i18n/         setup + shared strings (locales/<locale>/core.ts)
  lib/          format.ts (dates, numbers), csv.ts
  mocks/        db.ts (seed data), handlers/*.ts (one file per API area), realtime.ts
  stores/       ui.ts (theme, language), session.ts (user, project scope)
  theme/        tokens.ts (all colours), status.ts (every status: colour + shape)
```

## Conventions

These are binding for new code. `features/sensors` and `features/dashboard` are the
reference pages; `mocks/handlers/devices.ts` and `mocks/handlers/leak-points.ts` are the
reference handlers.

### A feature

```
features/<name>/
  index.tsx          default export = the page (picked up by the router automatically)
  <Part>.tsx         drawers, forms, tabs
  <name>.css         only what the shared classes do not cover
  locales/en.ts      default export; source of truth, `export type XStrings = typeof en`
  locales/zh-CN.ts   `const zhCN: XStrings = { … }`  (a missing key fails the build)
  locales/zh-TW.ts   Traditional Chinese with Taiwan wording, not converted Simplified
```

- The route and menu entry already exist in `app/nav.ts`. The i18n namespace is the directory
  name in camelCase (`leak-points` → `leakPoints`) and is registered automatically.
- `const { t } = useTranslation('<namespace>')`. Keys missing from the feature namespace fall
  back to `common`, then `enums`, then `nav`, so `t('actions.save')` and
  `t('enums:deviceStatus.alarm')` work everywhere. Never hard-code visible text.
- Do not edit shared files (`components/`, `theme/`, `i18n/locales`, `app/`, `mocks/db.ts`,
  `mocks/http.ts`) from a feature. If something is missing there, put it in the feature.

### Data

```ts
const q = useQuery({
  queryKey: ['alarms', filters, table.params],          // first element = API collection name
  queryFn: () => unwrap(api.GET('/alarms', { params: { query: { ...filters, ...table.params } } })),
})
const ack = useMutation({
  mutationFn: (id: string) => unwrap(api.POST('/alarms/{alarmId}/acknowledge', { params: { path: { alarmId: id } }, body: {} })),
  onSuccess: () => { void qc.invalidateQueries({ queryKey: ['alarms'] }); void message.success(t('…')) },
  onError: () => void message.error(t('messages.actionFailed')),
})
```

- Types come from `@/api/types` (`Device`, `AlarmPage`, …). Never redeclare an API shape.
- The client adds the auth token and the current `projectId` to project-scoped GET requests.
- Query keys start with the collection name (`'devices'`, `'alarms'`, `'leak-points'`,
  `'work-orders'`, `'commands'`, `'notifications'`, `'dashboard'`) so realtime events and
  mutations can invalidate them.
- Use `message`, `modal` from `App.useApp()`, not the static antd functions.

### Shared components — use these before writing anything new

| Import | Use for |
|---|---|
| `PageHeader`, `Panel`, `Stat`, `StatRow`, `DescList`, `UserAvatar`, `TimeAgo` from `@/components/Layout` | page title row, bordered surface, headline numbers, label/value lists |
| `DataTable`, `useTableState`, `useConfirmDelete` from `@/components/DataTable` | every server-side table (loading/empty/error/paging/sorting built in) |
| `StatusBadge`, `EnumTag`, `Glyph`, `useEnum`, `ENUM_VALUES` from `@/components/StatusBadge` | every status and enum label, select options |
| `Async`, `EmptyState`, `ErrorState`, `LoadingBlock` from `@/components/States` | loading / empty / error of a query |
| `MapView` from `@/components/MapView`, `DevicePopup`, `LeakPopup`, `PopupCard` from `@/components/MapView/popups` | the only map component |
| `EChart`, `chartBase`, `axis` from `@/components/EChart` | every chart |
| `PipeBar` from `@/components/PipeBar` | a total split into statuses |
| `AudioPlayer` from `@/components/AudioPlayer` | recordings |
| `Battery`, `Signal`, `LeakScore` from `@/components/Meters` | device meters |
| `useFormat` from `@/lib/format` | all dates, numbers, distances, durations |
| `downloadCsv` from `@/lib/csv` | CSV export |
| `linkTo` from `@/app/nav` | links to a record (`linkTo.device(id)`) |
| `useCan('devices.write')` from `@/stores/session` | hide actions the user may not perform |

CSS helpers (global.css): `.page`, `.page--fill`, `.panel`, `.toolbar`, `.row`, `.row--between`,
`.stack`, `.grid`, `.grow`, `.muted`, `.faint`, `.truncate`, `.num`; spacing `var(--s-1…8)`;
colours `var(--c-*)` only — no hex values outside `theme/tokens.ts`.

### Design rules

- Blue, yellow, grey and red mean normal, sleep, offline and alarm. Do not use them for
  anything that is not a status; the action colour is the dark ink (`type="primary"`).
- A status is always shape + colour + text: use `StatusBadge`.
- Surfaces are flat with hairline borders (`Panel`). No shadows, gradients or decoration.
- Sentence case everywhere. Buttons say what they do ("Acknowledge alarm", not "OK"), and the
  success message uses the same verb ("Alarm acknowledged").
- Every list has an empty state that says what to do next, a "no results" state when filters
  are applied, and an error state with retry (`DataTable` and `Async` provide them).
- Detail views are drawers opened by the `id` search parameter (`/alarms?id=alm_00012`), so
  links from search, notifications and other pages can open them directly.
- Destructive actions ask first (`useConfirmDelete`).
- Works from 1280 px wide down to tablet width; test both themes and all three languages.

### Mock handlers

One file per API area in `src/mocks/handlers`, default-exporting an array of MSW handlers
(registered automatically). Use the helpers in `mocks/http.ts` (`path`, `authed`, `query`,
`scoped`, `filterIn`, `search`, `between`, `sorted`, `page`, `ok`, `created`, `noContent`,
`notFound`, `invalid`, `conflict`) and type every response body from `@/api/types`
(`ok<AlarmPage>(…)`). Handlers that change data call `audit(…)`; changes other screens care
about call `emit(…)`. Data shared by several areas lives in `mocks/db.ts`; data used by one
area is seeded at the top of its handler file.

Demo street geometry in `src/mocks/seed/streets.json` is © OpenStreetMap contributors (ODbL),
fetched by `scripts/build-seed-network.mjs`.
