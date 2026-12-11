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

## 下载哪个安装包？

| 浏览器 | 安装包 |
| --- | --- |
| Chrome / Edge / 其他 Chromium 浏览器 | `chrome-web-watchtower.zip` |
| Firefox | `firefox-web-watchtower.zip` |

下载后先解压 ZIP。Chrome / Edge 不能直接安装 ZIP 压缩包，必须选择解压后的插件目录。

最新安装包：

- [v1.1.0 Release](https://github.com/ice-a/fde-message-watch/releases/tag/v1.1.0)
- [GitHub Actions 构建产物](https://github.com/ice-a/fde-message-watch/actions/workflows/build-extensions.yml)

## 方法一：安装 Chrome / Edge 版

1. 下载 `chrome-web-watchtower.zip`。
2. 右键解压到一个长期保留的文件夹，例如：
   - `D:\Extensions\fde-message-watch-chrome`
   - 不要放在 `下载` 目录后随手删除。
3. 打开 Chrome 或 Edge，进入扩展管理页：
   - Chrome：`chrome://extensions/`
   - Edge：`edge://extensions/`
4. 打开右上角 / 左侧边栏中的 **开发者模式**。
5. 点击 **加载已解压的扩展程序**。
6. 选择解压后的目录。注意：要选择包含 `manifest.json` 的那一级目录，例如 `fde-message-watch-chrome`。
7. 安装后点击浏览器工具栏里的 **哨塔** 图标。
8. 右侧会打开插件侧边栏。建议把插件图标固定到工具栏：
   - Chrome：点击拼图图标 → 找到哨塔 → 点击图钉。
   - Edge：点击拼图图标 → 找到哨塔 → 显示在工具栏。

### Chrome / Edge 更新版本

1. 下载新版 `chrome-web-watchtower.zip`。
2. 解压并覆盖原来的插件目录。
3. 回到 `chrome://extensions/` 或 `edge://extensions/`。
4. 找到哨塔，点击 **重新加载** / 刷新按钮。
5. 尽量使用原来的插件目录，避免更换路径。更换路径可能改变开发版扩展 ID，浏览器本地保存的任务可能无法继续读取。

发布到 Chrome Web Store 时，上传 `chrome-web-watchtower.zip`。

## 方法二：安装 Firefox 版

1. 下载 `firefox-web-watchtower.zip`。
2. 解压 ZIP 到任意长期保留的文件夹。
3. 打开 Firefox，访问：
   - `about:debugging#/runtime/this-firefox`
4. 点击 **临时载入附加组件**。
5. 选择解压目录里的 `manifest.json`。
6. 安装后点击工具栏里的 **哨塔** 图标，右侧会打开侧边栏。

> Firefox 的“临时载入附加组件”通常会在浏览器重启后失效。长期使用可以选择以下任一方式：
> - 使用 Firefox Developer Edition / Nightly，并在 `about:config` 中把 `xpinstall.signatures.required` 设置为 `false`；
> - 后续将插件发布到 Firefox Add-ons 并完成签名；
> - 每次需要使用时重新临时载入。

发布到 Firefox Add-ons 时，上传 `firefox-web-watchtower.zip`。插件使用 Firefox Manifest V3，要求 Firefox 115 或更高版本。

## 从源码构建

需要 Node.js 22 或更高版本。

```bash
git clone https://github.com/ice-a/fde-message-watch.git
cd fde-message-watch
npm run build:extensions
```

构建产物：

- `dist/extensions/chrome-web-watchtower.zip`
- `dist/extensions/firefox-web-watchtower.zip`
- `dist/extensions/chrome/`
- `dist/extensions/firefox/`

## 首次使用

1. 打开要监控的网页，例如商品页、公告页或登录后的后台页面。
2. 点击工具栏里的哨塔图标，打开右侧侧边栏。
3. 确认顶部显示的是当前页面标题。
4. 选择监控方式：
   - **整页监控**：直接点击 **开始监控**。
   - **区域监控**：点击 **在网页上点选区域**，然后在页面里点击价格、公告标题、状态值等内容。
5. 同一页面可以重复点选，多个区域会合并到同一个监控任务。
6. 在侧边栏设置：
   - 检测间隔：最短 30 秒。
   - 包含关键词：可选。
   - 排除关键词：可选。
   - 匹配方式：任一命中 / 全部命中。
   - 系统桌面通知。
   - 首次检测也推送。
7. 点击 **保存设置**。
8. 首次使用系统通知时，点击 **授权并测试**，并在浏览器弹窗中允许通知。

## 查看任务

- 任务卡片显示监控地址、启用状态、检测间隔、监控范围。
- 如果选了区域，会显示类似 `2 个区域：商品价格 / 库存状态`。
- 卡片中还会显示 **通知次数** 和 **最近通知时间**。
- 点击 **检测** 可以立即采集当前内容。
- 点击 **编辑** 可以修改任务名称、检测间隔、关键词和启用状态。
- 点击 **删除** 可以移除任务。

## 数据存储

- 任务、区域、关键词和通知统计保存在浏览器本地。
- 关闭侧边栏后，后台定时检测继续运行。
- 关闭目标网页后任务会保留；重新打开相同网址时插件会尝试恢复检测。
- 卸载插件或清除浏览器站点数据可能会删除本地任务。

## 通知与基准

- 首次绑定会建立页面基线，默认不发送通知。
- 如果开启“首次检测也推送”，首次绑定也会发送系统通知。
- 页面变化时，插件以新页面内容为基准继续监控。
- 关键词过滤命中后才发送通知。
- 每个任务的通知次数和最近通知时间保存在浏览器本地。

## 常见问题

### 页面读取失败

- 确认目标网页仍然打开。
- Chrome / Edge：进入扩展详情 → **网站访问权限**，选择 **在所有网站上** 或按需允许当前网站。
- 部分浏览器内部页、Chrome Web Store、Firefox Add-ons 页面不允许扩展脚本读取。

### 通知没有出现

- 打开侧边栏，点击 **授权并测试**。
- 检查系统通知是否被 Windows / macOS 的专注模式、勿扰模式拦截。
- 在插件设置里确认 **系统桌面通知** 已开启。
- 如果只想首次建立基线时不提醒，保持 **首次检测也推送** 关闭。

### 选区监控不到变化

- 重新点击 **在网页上点选区域**，选择更靠近目标内容的最小区域。
- 页面刷新或结构变化后，旧选择器可能失效，需要重新点选。
- 检查包含 / 排除关键词是否把通知拦截了。
- 点击任务卡片里的 **检测**，确认是否能读到当前内容。

### Firefox 重启后插件消失

Firefox 的临时载入插件在浏览器重启后通常会失效。请重新按上面的 Firefox 步骤临时载入，或使用 Firefox Developer Edition / Nightly 并关闭签名校验。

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
