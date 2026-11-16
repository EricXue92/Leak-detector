# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 仓库现状

LeakDoc：供水管网声学检漏平台（传感器监测、相关分析定位、漏点与工单闭环、管网资产、设备通信）。

- `web/` — 前端，已全部实现，靠浏览器内的模拟层独立运行。
- `docs/api/openapi.yaml` — 接口契约，前后端唯一事实来源。
- `docs/architecture.md` — 技术路线、数据模型、状态流转、设备通信、后端实施阶段。
- `main.py`、`pyproject.toml` — 只是 uv/Python 3.12 的空骨架。**后端尚未开始**；动手前先读 `docs/architecture.md` 第 5–10 节（选型 FastAPI + SQLAlchemy 2 + PostgreSQL/TimescaleDB/PostGIS，建议放在 `server/` 下）。

## 命令

全部在 `web/` 目录下执行。

```bash
npm install
npm run dev          # http://localhost:5173，演示账号 admin@leakdoc.io / demo1234
npm run build        # tsc -b && vite build
npm run typecheck    # tsc -b
npm run lint         # oxlint
npm run format       # prettier --write src
npm run test         # Vitest，一次性跑完
npm run e2e          # Playwright（首次需 npx playwright install chromium）
npm run gen:api      # 从 ../docs/api/openapi.yaml 重新生成 src/api/schema.d.ts 和 types.ts
```

跑单个测试：

```bash
npx vitest run src/lib/csv.test.ts            # 单个文件
npx vitest run -t "rejects a wrong password"  # 按用例名
npx playwright test e2e/flows.spec.ts -g "alarms"
```

e2e 会复用已在 5173 端口运行的 dev server（`reuseExistingServer`），单 worker 串行执行；每个用例结束时断言控制台没有 error/warning，所以新增的控制台警告也会让 e2e 失败。

运行不需要任何 `.env` 文件：默认值在 `web/src/config.ts`，可配置项见 `web/.env.example`。

## 契约先行

改接口的顺序固定：改 `docs/api/openapi.yaml` → `npm run gen:api` → 改 mock handler 和页面 →（以后）后端跟进。

- `src/api/schema.d.ts` 和 `src/api/types.ts` 是生成物，不要手改。业务代码从 `@/api/types` 引入具名类型（`Device`、`AlarmPage`），不要重新声明接口形状。
- `src/mocks/contract.test.ts` 强制 mock 与契约**完全一致**：契约里的操作缺 handler 会失败，契约外多出 handler 也会失败（`DEMO_ONLY` 白名单除外）。
- mock 层同时是后端的可执行参考实现——筛选、排序、分页、状态流转（非法流转返回 409）、联动效果都以它为准。`src/mocks/api.test.ts` 覆盖页面依赖的这些行为。

## 前端架构

栈：Vite 8、React 19、TypeScript 5 严格模式、Ant Design 6、React Router 8、TanStack Query 5、Zustand 5、react-i18next、MapLibre GL、ECharts、MSW 3。

### 三处自动注册（`import.meta.glob`）

加文件即生效，不需要手动登记：

| 位置 | 约定 | 消费方 |
|---|---|---|
| `src/features/<name>/index.tsx` | default export 页面组件 | `app/router.tsx`，按需加载 |
| `src/features/<name>/locales/<locale>.ts` | default export 文案；命名空间是目录名的 camelCase（`leak-points` → `leakPoints`） | `i18n/index.ts` |
| `src/mocks/handlers/<area>.ts` | default export MSW handler 数组 | `mocks/handlers.ts` |

路由和侧边菜单都由 `app/nav.ts` 的 `NAV` 树生成，每项带 `permission` 和 `feature`（目录名）；路由级权限守卫在 `router.tsx`。新增页面 = 在 `NAV` 加一项 + 建 feature 目录。

### 数据流

- `api/client.ts`：`openapi-fetch` 客户端加一个中间件——带上 Bearer token；对匹配 `PROJECT_SCOPED` 正则的 **GET** 请求自动追加当前 `projectId`（调用方显式传了就不覆盖）；非 `/auth/` 请求遇 401 自动登出。**新增按项目隔离的资源时要把路径加进这个正则。** 所有调用包一层 `unwrap()`，非 2xx 抛 `ApiError`。
- Query key 的第一个元素必须是 API 集合名（`'devices'`、`'alarms'`、`'leak-points'`…）。`api/realtime.ts` 的 `INVALIDATES` 表把每种 WebSocket 事件映射到要失效的集合名，每 4 秒合并一次失效；前端不依赖消息体内容。组件内订阅事件用 `useRealtime()`。
- `stores/session.ts`（token、用户、当前组织/项目，`useCan('devices.write')`）和 `stores/ui.ts`（主题、语言）是 Zustand + persist，localStorage 键为 `ld.session`、`ld.ui`。

### 模拟层（`src/mocks`）

- `main.tsx` 在 `VITE_API_MOCK` 不为 `false` 时启动 MSW；对接真实后端只改环境变量，不改页面代码。
- `db.ts` 是内存数据库，每次页面加载用固定随机种子重建（刷新即重置）。多个接口域共用的集合放这里；只被一个域用的数据在对应 handler 文件顶部自行 seed。
- handler 用 `mocks/http.ts` 的工具（`path`、`authed`、`query`、`scoped`、`filterIn`、`search`、`sorted`、`page`、`ok`、`notFound`、`conflict`、`invalid`…），响应体必须标类型（`ok<DevicePage>(…)`），这样契约变更会在编译期报错。会改数据的 handler 调 `audit(…)`；别的页面关心的变更调 `emit(…)`。
- `mocks/realtime.ts` 模拟 WebSocket，并跑一个小仿真：设备唤醒/休眠、指令 `queued → sent → delivered → executed|failed`（休眠和离线设备的指令会一直排队）、偶发报警。
- 测试模式下 mock 延迟为 0；`*.test.ts` 用 `// @vitest-environment node` + `msw/node` 直接打 handler。

## 约定

`web/README.md` 的 Conventions 一节对新代码有约束力，写页面或 handler 前先读；其中有共享组件清单（`DataTable`、`StatusBadge`、`MapView`、`EChart`、`useFormat` 等），写新东西前先用现成的。参考实现：页面看 `features/sensors`、`features/dashboard`，handler 看 `mocks/handlers/devices.ts`、`mocks/handlers/leak-points.ts`。最容易踩的几条：

- 可见文字一律走 i18n，不硬编码。`locales/en.ts` 是源（`export type XStrings = typeof en`），`zh-CN.ts`、`zh-TW.ts` 用该类型约束，缺键即编译失败。繁体用台湾用语，不是简体直接转换。
- feature 内不要改共享文件（`components/`、`theme/`、`i18n/locales`、`app/`、`mocks/db.ts`、`mocks/http.ts`）；缺的东西先放在 feature 里。
- 颜色值只出现在 `theme/tokens.ts`，其他地方用 `var(--c-*)`。蓝/黄/灰/红专属于 正常/休眠/离线/报警 四种状态，操作色是深墨蓝；状态一律用 `StatusBadge`（形状 + 颜色 + 文字，定义在 `theme/status.ts`）。
- 详情视图是由 `id` 查询参数打开的抽屉（`/alarms?id=alm_00012`），跨页链接用 `app/nav.ts` 的 `linkTo.*`。
- `message`、`modal` 取自 `App.useApp()`，不用 antd 的静态方法。
- 改动要在浅色/暗色两套主题和三种语言（en、zh-CN、zh-TW）下都检查。

TypeScript 配置上的注意点：`erasableSyntaxOnly`（不能写 `enum`、构造函数参数属性）、`verbatimModuleSyntax`（类型必须 `import type`）、`noUnusedLocals`/`noUnusedParameters`。TypeScript 固定在 5.x，因为 `openapi-typescript` 尚不支持更高版本。路径别名 `@/` → `web/src/`。

坐标系是 WGS-84；底图来源集中在 `components/MapView/basemaps.ts`。同一文件里的 `MAP_REGION` 把全站地图的可视范围锁在香港（目前只服务香港客户），以后接入中国大陆时放宽它的 `bounds`；内地部署还需要换底图源，见 `docs/architecture.md` 第 4 节。演示数据的三个项目（旺角/油麻地、湾仔、荃湾）沿 `src/mocks/seed/streets.json` 里的真实街道生成，换演示区域要改 `scripts/build-seed-network.mjs` 的 `AREAS` 并重跑。
