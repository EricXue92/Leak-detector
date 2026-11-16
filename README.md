# LeakDoc — 水管泄漏传感器监控平台

声学检漏平台：传感器监测、相关分析定位、漏点与工单闭环、管网资产、设备通信管理。

| 目录 | 内容 |
|---|---|
| [`web/`](web/) | 前端（React + TypeScript）。自带模拟数据，可独立运行 |
| [`docs/architecture.md`](docs/architecture.md) | 技术路线、整体架构、数据模型、设备通信、后端实施路线 |
| [`docs/api/openapi.yaml`](docs/api/openapi.yaml) | 接口契约，前后端共同的唯一事实来源 |
| `main.py`、`pyproject.toml` | Python 骨架，后端将在此基础上开发 |

## 启动前端

```bash
cd web
npm install
npm run dev
```

打开 <http://localhost:5173>，用演示账号 `admin@leakdoc.io` / `demo1234` 登录。界面支持 English、简体中文、繁體中文，以及浅色和暗色主题。

演示数据在浏览器内生成，刷新页面后所有改动重置。对接真实后端的方法见 [`web/README.md`](web/README.md)。
