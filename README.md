# Stealth Writer

极简跨端私人写作平台（macOS / Windows / Android / iOS），纯静态单文件 `index.html` + GitHub Contents API 直连同步。

## 特性

- **零后端、单文件**：托管于 GitHub Pages，文章存放在私有 GitHub 仓库（默认 `alphabet-he/stealth-writer-notes`）。
- **自动拉取 / 快捷键推送**：打开或刷新页面自动从 GitHub 拉取最新文本；按 `Cmd+S` / `Ctrl+S`（或手机端点击状态栏/底部按钮）推送更新。
- **双摸鱼皮肤**：
  - **摸鱼-VSCode**：暗色编辑器 + 行号 + 左侧文件树 + 底部蓝色状态栏（同步状态伪装为 `main` / `main*`）。
  - **摸鱼-AI Agent**：类 AI 对话窗口，正文输入区伪装为 AI 回复输出区。
  - 按 `Cmd+Shift+M` / `Ctrl+Shift+M` 一键切换。
- **移动端一键配置**：在设置弹窗中点击「复制手机配置链接」，发给手机浏览器打开一次即可自动写入 `localStorage`。

## 首次使用

1. 前往 GitHub -> Settings -> Developer settings -> Personal access tokens -> **Fine-grained tokens**，新建一个 Token：
   - **Repository access**：仅选择 `stealth-writer-notes`
   - **Permissions -> Repository permissions -> Contents**：`Read and write`
2. 打开 GitHub Pages 网址，在弹出的设置框里粘贴 Token，点击「保存并拉取」即可。
