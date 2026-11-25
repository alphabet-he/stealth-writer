# Stealth Writer

极简跨端私人写作平台（macOS / Windows / Android / iOS），纯静态 ES Modules + GitHub Contents API 直连同步，零构建直接托管于 GitHub Pages。

## 目录结构

- `index.html` — 页面骨架
- `styles/base.css` — 通用布局、弹窗与移动端抽屉适配
- `styles/vscode.css` — 摸鱼-VSCode 皮肤与代码分屏高亮样式
- `styles/ai.css` — 摸鱼-AI Agent 皮肤与对话分屏样式
- `styles/clean.css` — 纯净明/暗写作主题（纯色背景、居中排版）
- `js/github.js` — UTF-8 Base64 编解码与 GitHub Contents API
- `js/decoys.js` — VSCode 40+ 文件树、3 份可分屏高亮代码文件、2 组 AI 对话展示
- `js/app.js` — 应用状态、主题切换、分屏与同步逻辑

## 四套主题

| 主题 | 说明 | 默认设备 |
| --- | --- | --- |
| **摸鱼-VSCode** | 40+ 嵌套目录文件树 + 右侧 Split Window（可打开 `token_refresh.ts` / `pool.go` / `k8s-deployment.yaml` 语法高亮代码） | 电脑端首次默认 |
| **摸鱼-AI Agent** | AI 对话界面 + 右侧 Split Window（可打开 2 组完整技术排查对话） | 快捷键或设置切换 |
| **纯净-暗黑** | 纯色暗背景、居中排版，顶部带明/暗一键切换按钮 | 手机端首次默认 |
| **纯净-明亮** | 纯色浅背景、居中排版，顶部带明/暗一键切换按钮 | 顶部按钮切换 |

> 摸鱼模式下界面不展示主题切换按钮，可通过快捷键或在左下角 `⚙` 设置弹窗中切换。

## 快捷键

- `Cmd/Ctrl + S`：推送当前文稿到 GitHub
- `Cmd/Ctrl + Shift + M`：循环切换 4 套主题
- `Cmd/Ctrl + Shift + 1 / 2 / 3 / 4`：直达 VSCode / AI Agent / 纯净明 / 纯净暗
