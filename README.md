# Wenhao Liu — Static Personal Website

静态个人技术网站，部署不需要 Node.js、数据库或构建步骤。首页和笔记列表直接以 HTML 提供；文章页用自托管的 Vditor 读取 Markdown。

## 视觉设计

首页按关于、项目、随笔、笔记排列。首页和阅读器使用 Tailwind CSS Typography 的 `prose` 样式，配合 `tools/site.css` 调整中文行距、链接、代码块和表格。宽表格和代码块在窄屏上可以单独横向滚动。至少有三个二级标题的文章在篇首提供可折叠的目录。

修改 `tools/site.css` 或页面里的 Tailwind 样式类后，在仓库根目录运行以下命令，并提交生成的 `assets/css/site.css`。GitHub Pages 直接使用这份 CSS。

```bash
npm ci
npm run build:css
```

## 页面

- `index.html`：个人介绍、联系方式、教育经历、获奖、项目，以及各自按日期倒序排列的随笔和技术笔记
- `notes/index.html`：将旧笔记列表地址跳转至首页笔记区
- `notes/reader.html`：Markdown 笔记阅读器
- `posts/`：Markdown 原文与笔记图片；新增正文继续放在这里
- `assets/vendor/vditor/`：自托管的 Vditor 3.10.6 运行时，用于 Markdown、KaTeX 和 Mermaid

首页的随笔和笔记列表由 `tools/build_notes.py` 写入 HTML。文章链接使用 `notes/reader.html?id=…`，阅读器使用同一脚本生成的 `assets/js/notes-data.js` 来定位 Markdown 原文。

## 笔记管理

笔记元数据写在每篇 Markdown 顶部的 front-matter 中：

```markdown
---
id: agent-runtime
date: 2026-08-01
title: Agent Runtime Notes
---

# 正文标题
```

新增或修改笔记后，在仓库根目录运行：

```bash
python3 tools/build_notes.py
```

`id` 和 `date` 是已发布笔记的必填字段。`id` 是用于公开链接的稳定短标识，只能包含小写字母、数字和连字符，并且不能重复；`date` 必须是真实的 `YYYY-MM-DD` 日期。`title` 省略时取正文首个一级标题。

随笔在 front-matter 中填写 `category: essay`。技术笔记可填写 `category: note`，省略时默认为技术笔记。

脚本会校验元数据、代码围栏和本地图片引用，再更新首页生成区和 `assets/js/notes-data.js`。新增或修改笔记后，将这些生成结果与原文一并提交。可以用下面的命令检查生成结果是否为最新：

```bash
python3 tools/build_notes.py --check
```

## 本地预览

Markdown 阅读器需要通过 HTTP 读取文章，不能直接用 `file://` 打开。可在仓库根目录运行：

```bash
python3 -m http.server 8000
```

然后访问 `http://localhost:8000/`。

## 部署到 GitHub Pages

1. 将项目内容放到 GitHub 仓库根目录并推送。
2. 打开仓库的 `Settings → Pages`。
3. 在 `Build and deployment` 中选择 `Deploy from a branch`。
4. 选择 `main` 分支和 `/ (root)` 目录。
5. 保存并等待部署完成。

阅读器用 Vditor 解析并净化 CommonMark/GFM 输出，修正正文中的相对链接和图片路径，按需渲染 KaTeX 公式和 Mermaid 图表。代码用原生 HTML 等宽文本显示。Mermaid 使用 `strict` 安全级别。运行时不依赖 CDN。升级 Vditor 时，需要同步更新 HTML 的版本标记并检查公式、图表和代码块。
