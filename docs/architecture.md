# LeakDoc 技术路线与架构

本文说明平台的整体架构、技术选型和后端的实现路线。前端已经按本文实现并可独立运行；后端尚未开始，按第 5–9 节实现即可与前端对接。

接口契约：[`api/openapi.yaml`](api/openapi.yaml)（138 个接口）。前端开发约定：[`../web/README.md`](../web/README.md)。

## 1. 目标与范围

平台服务于供水管网的声学检漏：安装在阀门、消火栓上的噪声记录仪 24 小时监听管网，录音并上传，平台做相关分析定位漏点，并跟踪到修复完成。

| 模块 | 说明 |
|---|---|
| 总览 | 传感器与漏点的状态分布、地图、待处理报警、趋势 |
| 传感器 | 地图与列表联动，遥测曲线，录音播放与下载 |
| 相关分析 | 两台传感器的互相关结果、频谱、滤波、管段参数，一键生成漏点 |
| 管网资产 | 分区（DMA）、管线、阀门等点状资产；为相关分析提供管材与管长 |
| 报警 | 报警的确认、指派、解决 |
| 漏点 | 疑似 → 已确认 → 已修复 的闭环与时间线 |
| 工单 | 排查、维修、复测、设备维护的派发与现场反馈 |
| 报表 | 指标、趋势、分区与项目对比，导出与定期报表 |
| 设备管理 | 登记、配置、**指令下发**、**上行数据日志**、固件升级 |
| 用户与角色 | 用户、角色权限矩阵、登录记录、密码策略 |
| 通知 | 站内通知、通知规则、渠道、模板、发送记录 |
| 组织与项目 | 多组织、多项目的数据隔离 |
| 审计日志、系统设置 | 操作留痕；平台默认值、数据保留期、API 密钥 |

## 2. 总体架构

```
┌────────────┐  MQTT/TLS   ┌──────────────┐        ┌─────────────────────────────┐
│  传感器     │────────────▶│ 接入网关      │───────▶│ 消息处理（ingest worker）     │
│ NB-IoT/4G  │◀────────────│ EMQX         │◀───────│ 解码 · 校验 · 入库 · 触发规则  │
└────────────┘  下行指令    └──────────────┘        └──────────────┬──────────────┘
                                                                  │
        ┌──────────────────────────┬──────────────────────────────┼───────────────┐
        ▼                          ▼                              ▼               ▼
┌───────────────┐        ┌──────────────────┐          ┌────────────────┐  ┌────────────┐
│ PostgreSQL     │        │ 对象存储 S3/MinIO │          │ Redis           │  │ 任务队列     │
│ +TimescaleDB   │        │ 录音 · 照片 · 报表 │          │ 缓存 · 发布订阅  │  │ 相关计算     │
│ +PostGIS       │        └──────────────────┘          └───────┬────────┘  │ 通知 · 报表  │
└───────▲────────┘                                              │           └─────▲──────┘
        │                                                       │                 │
        │                 ┌─────────────────────────────────────▼─────────────────┴──┐
        └─────────────────│ API 服务（FastAPI）  REST /api/v1  +  WebSocket /api/v1/ws │
                          └─────────────────────────▲───────────────────────────────┘
                                                    │ HTTPS
                                          ┌─────────┴─────────┐
                                          │ 浏览器（React SPA） │
                                          └───────────────────┘
```

## 3. 技术路线：契约先行

1. `docs/api/openapi.yaml` 是唯一事实来源。字段、枚举、分页、错误格式都在这里定。
2. 前端用 `npm run gen:api` 从契约生成类型（`src/api/schema.d.ts`、`src/api/types.ts`），请求客户端 `openapi-fetch` 因此是类型安全的：契约一改，受影响的页面在编译期报错。
3. 前端的模拟层（`web/src/mocks`，MSW）在浏览器里实现了同一份契约，包括实时通道。它同时是后端的**可执行参考实现**：每个接口的筛选、排序、状态流转、联动效果都能在里面看到。
4. 后端实现同一份契约。FastAPI 会自动生成 OpenAPI，CI 里把它和本契约做差异检查（推荐 `oasdiff`），不一致即失败。
5. 对接时前端只改环境变量（`VITE_API_MOCK=false`、`VITE_API_BASE_URL`、`VITE_WS_URL`），不改页面代码。

改接口的流程：先改 `openapi.yaml` → `npm run gen:api` → 改 mock 和页面 → 后端跟进。

## 4. 前端架构（已实现）

| 层 | 选型 | 说明 |
|---|---|---|
| 构建 | Vite 8、React 19、TypeScript 5（严格模式） | TypeScript 用 5.x 是因为类型生成工具暂不支持 7 |
| 组件库 | Ant Design 6 | 主题由 `theme/tokens.ts` 的颜色派生，浅色/暗色两套 |
| 路由 | React Router 8 | 路由表由 `app/nav.ts` 的导航树生成，页面按需加载，路由级权限守卫 |
| 服务端数据 | TanStack Query 5 | 查询键以资源名开头，实时事件按资源名失效缓存 |
| 界面状态 | Zustand 5 | `stores/ui.ts`（主题、语言）、`stores/session.ts`（登录态、当前项目） |
| 多语言 | react-i18next | English、简体中文、繁體中文；英文为源，其他语言用类型约束保证键齐全 |
| 地图 | MapLibre GL 6 + react-map-gl | 街道底图 OpenFreeMap（OpenStreetMap 数据，免密钥），卫星图 Esri World Imagery；底图来源集中在 `components/MapView/basemaps.ts` |
| 图表 | ECharts 6 | 统一封装在 `components/EChart.tsx` |
| 音频 | wavesurfer.js 8 | 录音波形播放 |
| 模拟层 | MSW 3 | HTTP + WebSocket；演示管网沿真实街道生成 |
| 质量 | oxlint、Vitest、Playwright | — |

设计规则（详见 `web/README.md`）：

- 状态颜色全站统一：蓝=正常、黄=休眠、灰=离线、红=报警；漏点：琥珀菱形=疑似、红色水滴=已确认、绿色对勾=已修复。每个状态都是“形状 + 颜色 + 文字”，定义集中在 `theme/status.ts`。
- 操作色是深墨蓝，不占用状态色。
- 所有颜色值只出现在 `theme/tokens.ts`。

坐标系为 WGS-84。若以后要在中国大陆部署，需要在 `basemaps.ts` 换成高德或天地图底图，并在地图组件入口处做 GCJ-02 转换；页面代码不受影响。

## 5. 后端选型（待实现）

| 部分 | 选型 | 理由 |
|---|---|---|
| 语言与框架 | Python 3.12、FastAPI、Pydantic v2 | 仓库已是 uv/Python；相关计算依赖 numpy/scipy，同语言最省事；FastAPI 自带 OpenAPI 便于与契约比对 |
| ORM 与迁移 | SQLAlchemy 2（异步）、Alembic | — |
| 数据库 | PostgreSQL 16 + TimescaleDB + PostGIS | 业务数据、遥测时序、地理查询放在一个库里，运维简单；遥测用超表并按保留期自动清理 |
| 设备接入 | EMQX（MQTT 5，TLS，按设备证书或密钥认证） | 蜂窝低功耗设备的事实标准；支持离线消息、共享订阅、规则引擎 |
| 缓存与消息 | Redis 7 | 会话黑名单、限流、WebSocket 多实例广播（发布订阅）、任务队列后端 |
| 异步任务 | Celery 或 ARQ | 相关计算、通知发送、报表生成、固件分发、数据清理 |
| 对象存储 | S3 兼容（生产用云存储，私有化用 MinIO） | 录音、工单照片、报表文件、固件包；前端通过预签名 URL 下载 |
| 认证 | JWT：短期访问令牌 + 可撤销的刷新令牌；密码用 Argon2id；可选 TOTP 两步验证 | 与契约中的 `/auth/*` 一致 |
| 部署 | Docker Compose 起步；规模上来后迁 Kubernetes | — |
| 可观测性 | 结构化日志、Prometheus 指标、OpenTelemetry 链路 | — |

建议的仓库结构：

```
server/
  app/
    api/v1/          路由，按契约的 tag 分文件（devices.py、alarms.py …）
    schemas/         Pydantic 模型（与 openapi.yaml 的 schema 一一对应）
    models/          SQLAlchemy 模型
    services/        业务逻辑（漏点流转、工单流转、通知规则匹配 …）
    ingest/          MQTT 消费、报文解码适配器
    workers/         异步任务（correlation.py、notify.py、reports.py、firmware.py）
    realtime/        WebSocket 连接管理与广播
    core/            配置、鉴权、权限、多租户过滤、审计
  migrations/        Alembic
  tests/
```

## 6. 数据模型

所有业务表带 `id`（UUID 或带前缀的字符串）、`created_at`、`updated_at`；项目级的表带 `project_id` 并建索引。

| 表 | 关键字段 | 说明 |
|---|---|---|
| `organizations`、`projects`、`project_members` | 项目有地图中心、缩放、时区 | 多租户的两级范围 |
| `users`、`roles`、`role_permissions`、`login_logs`、`api_keys` | 角色可自定义，权限是 `资源.动作` 字符串 | — |
| `zones` | `boundary geometry(Polygon, 4326)` | 分区（DMA） |
| `pipes` | `path geometry(LineString, 4326)`、材质、管径、声速、敷设年份 | 管线 |
| `network_assets` | `location geometry(Point, 4326)`、类型、所属管线 | 阀门、消火栓等 |
| `devices` | 序列号唯一、类型、生命周期、`location`、IMEI/ICCID、固件版本、最近在线、最新读数的冗余字段 | 在线状态由平台根据最近上行时间和设备上报推导 |
| `device_configs` | `desired jsonb`、`reported jsonb`、时间戳 | 设备影子：期望配置与已上报配置 |
| `device_groups` | 树形 | 用于相关分析分组 |
| `telemetry`（超表） | `device_id, time, metric, value` | 噪声、泄漏评分、电量、信号、温度 |
| `recordings` | 设备、录制时间、时长、采样率、对象存储键、噪声强度、峰值频率 | 音频文件本体在对象存储 |
| `uplink_messages`（超表） | 设备、接收时间、类型、大小、`payload jsonb`、原始报文 | 上行数据日志，按保留期清理 |
| `commands` | 设备、类型、参数、状态、各阶段时间戳、过期时间、批次 | 下行指令队列 |
| `firmware`、`firmware_rollouts`、`firmware_rollout_items` | — | 固件与升级任务 |
| `correlations` | 两端设备、录音、管段 `jsonb`、滤波、置信度、时延、距离、位置、曲线与频谱（`jsonb` 或对象存储） | — |
| `alarms` | 类型、级别、状态、设备、值与阈值、确认/解决信息、关联漏点 | — |
| `leak_points`、`leak_point_events` | 状态、来源、位置、置信度、估计漏量、所在管线与分区 | 事件表即时间线 |
| `work_orders`、`work_order_activities`、`attachments` | 类型、优先级、状态、负责人、各阶段时间戳 | — |
| `notifications`、`notification_rules`、`notification_channels`、`notification_templates`、`notification_deliveries` | — | — |
| `report_exports`、`report_schedules` | — | — |
| `audit_logs` | 操作人、动作、对象、摘要、`changes jsonb`、IP | 只追加 |
| `settings` | 单行 `jsonb` | 平台默认值 |

状态流转（服务层强制，非法流转返回 409）：

- 漏点：`suspected → confirmed | dismissed`，`confirmed → repaired | dismissed`，`repaired → confirmed`（复测失败重开），`dismissed → suspected`。
- 工单：`open → assigned → in_progress → completed → verified`；`completed → in_progress`（验收退回）；未结束的可 `cancelled`。
- 指令：`queued → sent → delivered → executed | failed`；超过有效期为 `timeout`；`queued` 时可 `cancelled`。

## 7. 设备通信

设备是电池供电的低功耗终端：传感器 24 小时监听，但通信模块大部分时间休眠，只在上行窗口短暂在线。这决定了下行必须排队。

**主题约定（建议）**

| 方向 | 主题 | 内容 |
|---|---|---|
| 上行 | `ld/{deviceSn}/up/telemetry` | 噪声强度、泄漏评分、电量、信号、温度 |
| 上行 | `ld/{deviceSn}/up/heartbeat` | 在线心跳 |
| 上行 | `ld/{deviceSn}/up/alarm` | 设备侧判定的报警（噪声超阈值、被移动） |
| 上行 | `ld/{deviceSn}/up/recording/{recId}/{seq}` | 录音分片；最后一片带总片数与校验 |
| 上行 | `ld/{deviceSn}/up/config` | 当前生效配置 |
| 上行 | `ld/{deviceSn}/up/ack` | 指令回执（指令 id、结果） |
| 下行 | `ld/{deviceSn}/down/cmd` | 指令（id、类型、参数） |

**上行流程**：EMQX → ingest worker（共享订阅，可水平扩展）→ 适配器解码 → 写 `uplink_messages` → 按类型分发：遥测写超表并刷新 `devices` 的冗余字段；录音分片落对象存储，收齐后登记 `recordings` 并触发相关计算；报警走规则引擎；配置上报更新设备影子。每条处理完通过 Redis 发布事件，由 API 服务广播到 WebSocket。

**下行流程**：用户在界面下发指令 → 写 `commands`（`queued`）→ 设备下次上行时，ingest worker 查出它的待发指令并发布到下行主题（`sent`）→ 收到 MQTT 送达确认（`delivered`）→ 收到设备回执（`executed` / `failed`）。超过有效期未发出的置为 `timeout`。修改配置等同于写入期望配置并排队一条 `set_config` 指令；设备上报的配置与期望一致时标为已同步。

**协议适配**：报文解码放在 `ingest/adapters/` 下，每种设备型号一个适配器，输出统一的内部事件。实际硬件的报文格式确定后只需要写适配器，其余链路不变。

## 8. 关键业务流程

**相关计算**（异步任务）：取两端同一时段的录音 → 重采样对齐 → 带通滤波 → 广义互相关（GCC-PHAT 或 SCOT）→ 取峰值得到时延 τ 和置信度 → 结合各管段的长度 L 与声速 v 求漏点距 A 端的距离（单一管材时 `dA = (L + v·τ) / 2`，多管段时按分段传播时间求解）→ 沿管线几何求出坐标 → 置信度超过阈值时自动创建疑似漏点并触发报警。频谱和相干函数一并保存，供界面展示和调整滤波范围后重算。管段参数默认由 `GET /network/route` 沿管网求得，用户可手工修改。

**通知**：报警、漏点、工单等事件 → 匹配通知规则（事件类型、级别、项目、条件）→ 检查静默时段与节流 → 按渠道渲染模板（按收件人语言）→ 发送并写发送记录；站内通知同时推送到 WebSocket。

**实时推送**：`GET /api/v1/ws?token=…`。消息格式 `{type, occurredAt, data}`，类型见契约里的 `RealtimeEventType`。服务端按用户可见的项目过滤。前端收到后按资源名让对应查询失效，不依赖消息体的完整性，所以丢一两条消息只影响时效，不影响正确性。

**多租户与权限**：每个请求从令牌得到用户 → 角色的权限集合 + 可访问的项目集合。项目级资源的查询在服务层统一加 `project_id IN (…)` 过滤；`projectId` 查询参数只能在这个集合内收窄。写操作检查 `资源.动作` 权限（如 `devices.command`），并写审计日志。

## 9. 部署与安全

- 环境：开发（Docker Compose 一键起全部依赖）、测试、生产。配置全部走环境变量。
- 前端构建为静态文件，由 Nginx 或对象存储 + CDN 提供；`/api` 反向代理到 API 服务。
- 全链路 TLS；设备侧 MQTT 用 TLS + 每设备凭证；API 密钥只保存哈希，明文只在创建时返回一次。
- 登录失败次数限制与锁定、密码策略、会话超时由 `PasswordPolicy` 配置驱动。
- 数据保留：遥测、录音、上行消息、审计日志各自的保留天数在系统设置里配置，由定时任务清理（TimescaleDB 保留策略 + 对象存储生命周期规则）。
- 备份：数据库每日全量 + WAL 归档；对象存储开启版本控制。
- 卫星底图：开发阶段使用 Esri World Imagery 的公开瓦片；正式商用前需要确认其授权条款，或换成自有影像源（只改 `basemaps.ts`）。

## 10. 实施路线

| 阶段 | 内容 | 完成标志 |
|---|---|---|
| 0（已完成） | 接口契约、前端全部页面、模拟层 | 前端可独立演示 |
| 1 | 后端骨架：认证、组织/项目/用户/角色、审计、设置；数据库迁移；契约差异检查接入 CI | 前端关闭模拟层后可登录并管理用户 |
| 2 | 设备登记、管网资产、设备接入（MQTT、适配器、上行日志、遥测、设备影子） | 真实设备的数据出现在传感器页 |
| 3 | 指令下发、固件升级 | 界面下发的指令在设备上执行并回执 |
| 4 | 录音入库、相关计算、漏点 | 上传的录音自动产出相关结果和疑似漏点 |
| 5 | 报警、通知、工单、实时推送 | 从报警到修复的闭环走通 |
| 6 | 报表、导出、定期报表；性能与安全加固 | — |

## 11. 待确认的问题

这些不影响前端，但决定后端第 2–4 阶段的细节：

1. 传感器的实际通信协议和报文格式（MQTT 直连，还是经运营商物联网平台转发？是否有现成的协议文档？）。
2. 录音的格式、采样率、单条大小，以及是整段上传还是分片。
3. 相关计算在平台端做，还是设备/网关已经给出结果？两端录音的时间同步精度是多少？
4. 是否需要对接已有的 GIS 或 SCADA 系统（决定管网数据是导入还是同步）。
5. 部署形态：公有云 SaaS、客户私有化部署，还是两者都要。
