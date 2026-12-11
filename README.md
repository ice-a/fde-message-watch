# 哨塔 · 网页变更监控

[![GitHub Pages](https://img.shields.io/badge/项目主页-ice--a.github.io%2Ffde--message--watch-d6ff4b?style=flat-square&labelColor=101510)](https://ice-a.github.io/fde-message-watch/)
[![License](https://img.shields.io/badge/license-MIT-54d98c?style=flat-square&labelColor=101510)](#许可证)

一个可自托管的网页内容变更监控工具。服务端定时抓取网页；浏览器插件可读取当前页面 DOM，两者检测到变化后，通过飞书机器人、Bark 或通用 Webhook 推送消息。

项目主页：**[ice-a.github.io/fde-message-watch](https://ice-a.github.io/fde-message-watch/)**

## 功能

- 网页 URL 定时监控，默认 30 秒至 24 小时可配置
- CSS Selector / XPath 精确提取正文，自动忽略脚本和样式
- 包含 / 排除关键词过滤，支持“任一命中”与“全部命中”
- Chrome 与 Firefox 两套独立 Manifest V3 插件
- 插件读取登录后页面、动态渲染页面和浏览器可见内容
- 插件将当前登录页面绑定到后台，后台与插件双向同步刷新频率和提取配置
- 后台统一判定浏览器页面内容变化并执行消息推送
- 飞书机器人、Bark、通用 Webhook 三类通知渠道
- 每个任务可指定推送渠道；未指定时使用全部已启用渠道
- 任务、渠道、设置、浏览器快照、事件记录持久化到磁盘
- 可选 `ADMIN_TOKEN` 保护管理接口
- Docker Compose 一键部署，数据目录独立挂载

## Docker 部署

```bash
cp .env.example .env
# 修改 .env 中的 ADMIN_TOKEN
docker compose up -d --build
```

访问 `http://服务器IP:3000`。若配置了 `ADMIN_TOKEN`，打开页面后在“全局设置 → 管理访问令牌”填写相同值。

数据保存在 `./data/state.json`。升级容器不会覆盖该文件。

停止服务：

```bash
docker compose down
```

## 浏览器插件

Chrome 和 Firefox 使用两套独立插件目录，浏览器 API 分别适配 `chrome.*` 与 `browser.*`。

先生成可安装压缩包：

```bash
npm run build:extensions
```

产物：

- `dist/extensions/chrome-web-watchtower.zip`：Chrome / Edge / Google Chrome
- `dist/extensions/firefox-web-watchtower.zip`：Firefox
- `dist/extensions/chrome/`：Chrome 解压安装目录
- `dist/extensions/firefox/`：Firefox 解压安装目录

也可以在 [GitHub Actions](https://github.com/ice-a/fde-message-watch/actions/workflows/build-extensions.yml) 中下载最近一次自动构建生成的插件包。

### Chrome 安装

1. 打开 `chrome://extensions/`。
2. 右上角启用“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择 `dist/extensions/chrome/`。
5. 点击插件图标，右侧会打开固定侧边栏。选择运行模式：
   - **独立运行（无需后端）**：仅在浏览器本地比较页面内容，变化后通过系统通知提醒。
   - **连接哨塔后台**：同时把页面绑定到哨塔服务，由后台统一管理和推送。
6. 首次使用系统通知时点击“授权并测试”，在浏览器权限提示中允许通知。

配置、任务列表和当前页面状态都保存在侧边栏；关闭侧边栏后任务和配置继续保存在插件本地，重新打开时自动恢复并同步。

发布到 Chrome Web Store 时，上传 `chrome-web-watchtower.zip`。

推送 `master` 分支后，GitHub Actions 会自动构建 Chrome 与 Firefox 插件包，并保存为工作流构建产物。推送 `v*` 标签时，同一批安装包会自动附加到 GitHub Release。

### Firefox 安装

1. 打开 `about:debugging#/runtime/this-firefox`。
2. 点击“临时载入附加组件”。
3. 选择 `dist/extensions/firefox/manifest.json`。
4. 点击插件图标，右侧侧边栏会打开。填写哨塔服务地址和访问令牌。

配置、任务列表和当前页面状态都保存在侧边栏；关闭侧边栏后任务和配置继续保存在插件本地，重新打开时自动恢复并同步。

发布到 Firefox Add-ons 时，上传 `firefox-web-watchtower.zip`。插件使用 Firefox Manifest V3，要求 Firefox 115 或更高版本。

### 插件工作方式

- 打开需要登录的网页，在右侧侧边栏设置关键词和刷新间隔。
- 点击“在网页上点选区域”，直接点击要监控的内容；插件会自动记录区域并绑定到后台，无需填写 XPath 或 CSS。
- 不点选区域时默认监控整页；点选后只监控所选区域。可以在同一页面重复点选，插件会把这些区域合并到同一个监控任务。
- 点击“绑定后台”，插件把页面、标签页和配置注册到哨塔服务。
- 侧边栏中的“监控任务”提供简易增删改查：可查看任务、手动检测、编辑名称/间隔/选择器/关键词/启用状态，以及删除任务。
- 每个任务卡片显示通知次数和最近通知时间。
- 页面检测到变化后，插件立即以新页面内容为基准继续监控；后台推送同样按新页面基准判断下一次变化。
- 新建、修改或删除任务后，侧边栏会实时刷新；关闭侧边栏后任务仍在插件本地保留，重新打开时自动恢复。
- 后台“浏览器任务”页面可修改刷新间隔；插件每 30 秒同步一次后台配置。
- 插件按同步后的间隔读取页面正文并把快照传给后台；后台比较内容哈希并执行消息推送。
- 点击“立即检测”可立即采集当前标签页正文。
- 插件使用 `scripting.executeScript` 读取当前页面，支持登录态和动态 DOM。
- 监控区域由插件的可视化点选器生成；用户无需理解或填写 XPath / CSS。
- 页面结构变化时，优先使用元素唯一 ID；没有 ID 时使用稳定的元素路径。
- 页面地址、标签页 ID、安装 ID 共同构成快照标识。
- 快照发送到 `POST /api/browser/snapshot`，服务端对比哈希并执行消息推送。
- 插件设置和当前采集结果保存在浏览器本地存储中。

## 本地开发

需要 Node.js 22 或更高版本。

```bash
npm install
npm run dev
```

前端开发地址为 `http://localhost:5173`，API 由 Vite 代理到 `http://localhost:3000`。

生产构建：

```bash
npm run build:all
npm start
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 端口 |
| `DATA_DIR` | `./data` | JSON 数据目录 |
| `ADMIN_TOKEN` | 空 | 管理接口访问令牌；为空时不鉴权 |
| `FETCH_TIMEOUT_MS` | `15000` | 默认请求超时，可在页面中覆盖 |
| `MAX_RESPONSE_BYTES` | `3000000` | 单次响应体大小上限 |

## 通知渠道格式

### 飞书机器人

填写飞书群自定义机器人 Webhook 地址，例如：

```text
https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxxxx
```

### Bark

填写 Bark 推送地址，例如：

```text
https://api.day.app/你的设备Key
```

### 通用 Webhook

收到结构化 JSON：

```json
{
  "event": "content_changed",
  "title": "网页更新：公告页",
  "text": "检测详情",
  "task": { "id": "...", "name": "公告页", "url": "https://example.com" },
  "content": "页面内容摘要",
  "timestamp": "2026-12-10T08:00:00.000Z"
}
```

## 常用场景

- 商品上新、价格和库存变化
- 招标、公告、活动页面更新
- 招聘、考试成绩、订单状态监控
- 新闻、博客、论坛内容更新
- 接口返回的 JSON 文本变化
- 登录后后台页面、动态渲染页面的 DOM 变化

## 项目主页

项目介绍、工具使用流程和快速部署说明发布在 GitHub Pages：

- [https://ice-a.github.io/fde-message-watch/](https://ice-a.github.io/fde-message-watch/)

`docs/` 是独立的项目主页，不影响 Vue 管理界面和浏览器扩展构建。推送到 `master` 分支后，GitHub Actions 会自动发布主页。

## 许可证

MIT License

