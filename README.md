# 哨塔 · 网页变更监控

[![GitHub Pages](https://img.shields.io/badge/项目主页-ice--a.github.io%2Ffde--message--watch-d6ff4b?style=flat-square&labelColor=101510)](https://ice-a.github.io/fde-message-watch/)
[![License](https://img.shields.io/badge/license-MIT-54d98c?style=flat-square&labelColor=101510)](#许可证)

一个浏览器独立运行的网页变更监控插件。打开需要监控的网页，点选要盯住的内容；页面变化后通过系统通知提醒，不需要服务器、账号或第三方推送服务。

项目主页：**[ice-a.github.io/fde-message-watch](https://ice-a.github.io/fde-message-watch/)**

## 功能

- Chrome / Edge 与 Firefox 两套独立 Manifest V3 插件
- 点击浏览器工具栏图标，在右侧侧边栏配置和查看任务
- 读取当前标签页内容，支持登录后页面、动态渲染页面和浏览器可见内容
- 可视化点选监控区域，无需填写 XPath 或 CSS
- 同一页面可点选多个区域；未点选时默认监控整页
- 包含 / 排除关键词过滤，支持“任一命中”与“全部命中”
- 页面变化后以新页面内容为基准继续监控
- 系统桌面通知提醒
- 每个任务显示通知次数和最近通知时间
- 任务保存在浏览器本地；关闭侧边栏后继续监控，重新打开时自动恢复

## 构建

需要 Node.js 22 或更高版本。

```bash
npm run build:extensions
```

产物：

- `dist/extensions/chrome-web-watchtower.zip`：Chrome / Edge
- `dist/extensions/firefox-web-watchtower.zip`：Firefox
- `dist/extensions/chrome/`：Chrome 解压安装目录
- `dist/extensions/firefox/`：Firefox 解压安装目录

也可以在 [GitHub Actions](https://github.com/ice-a/fde-message-watch/actions/workflows/build-extensions.yml) 下载最近一次自动构建生成的插件包。推送 `v*` 标签时，安装包会自动附加到 GitHub Release。

## Chrome 安装

1. 打开 `chrome://extensions/`。
2. 右上角启用“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择 `dist/extensions/chrome/`。
5. 点击工具栏中的哨塔图标，右侧会打开侧边栏。

发布到 Chrome Web Store 时，上传 `chrome-web-watchtower.zip`。

## Firefox 安装

1. 打开 `about:debugging#/runtime/this-firefox`。
2. 点击“临时载入附加组件”。
3. 选择 `dist/extensions/firefox/manifest.json`。
4. 点击工具栏中的哨塔图标，右侧会打开侧边栏。

发布到 Firefox Add-ons 时，上传 `firefox-web-watchtower.zip`。插件使用 Firefox Manifest V3，要求 Firefox 115 或更高版本。

## 使用方式

1. 打开要监控的网页，保持在当前标签页。
2. 点击插件图标，打开右侧侧边栏。
3. 选择运行方式：
   - **整页监控**：直接点击“开始监控”。
   - **区域监控**：点击“在网页上点选区域”，再点击页面上的价格、公告标题或其他内容。可重复点选，追加多个区域。
4. 配置检测间隔、包含 / 排除关键词和通知方式，点击“保存设置”。
5. 页面变化后，插件发送系统通知；任务卡片会更新通知次数和最近通知时间。

侧边栏中的“监控任务”可以查看、手动检测、编辑名称 / 间隔 / 关键词 / 启用状态，以及删除任务。关闭目标网页或侧边栏后任务仍会保留；目标网址重新打开时，插件会自动恢复检测。

## 通知与基准

- 首次绑定会建立页面基线，默认不发送通知。
- 如果开启“首次检测也推送”，首次绑定也会发送系统通知。
- 页面变化时，插件以新页面内容为基准继续监控。
- 关键词过滤命中后才发送通知。
- 每个任务的通知次数和最近通知时间保存在浏览器本地。

## 本地开发

```bash
npm test
npm run build:extensions
```

项目没有服务端依赖。插件逻辑只使用浏览器扩展 API 和浏览器本地存储。

## 项目主页

插件介绍、使用流程和安装说明发布在 GitHub Pages：

- [https://ice-a.github.io/fde-message-watch/](https://ice-a.github.io/fde-message-watch/)

`docs/` 是独立的项目主页，不影响浏览器扩展构建。推送到 `master` 分支后，GitHub Actions 会自动发布主页。

## 许可证

MIT License
