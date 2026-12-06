# Wenhao Liu — Static Personal Website

纯静态个人技术网站，不需要 Node.js、数据库或构建步骤。页面使用语义化 HTML 和共享 CSS；笔记由自托管的 Vditor 静态预览引擎呈现。

## 视觉设计

网站采用白底、单栏和带下划线的文字链接。首页按关于我、全部笔记和项目排列。共享样式位于 `assets/css/base.css`，首页样式位于 `assets/css/home.css`。阅读器使用 Typora GitHub 风格的正文排版，并为至少有三个二级标题的文章在篇首生成可折叠的目录。

## 页面

- `index.html`：个人介绍、联系方式、教育经历、获奖、按日期倒序排列的全部笔记和项目
- `notes/index.html`：将旧笔记列表地址跳转至首页笔记区
- `notes/reader.html`：Markdown 笔记阅读器
- `posts/`：Markdown 原文与笔记图片；新增正文继续放在这里
- `assets/vendor/vditor/`：Vditor 3.10.6 静态预览运行时，包含 Markdown、KaTeX、Mermaid 和代码高亮资源

首页和阅读器共用生成的 `assets/js/notes-data.js`。首页由 `assets/js/notes-list.js` 渲染文章列表，标题链接使用 `notes/reader.html?id=…` 格式。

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

脚本会严格校验所有元数据，同时检查未闭合的代码围栏和失效的本地图片引用，再重新生成 `assets/js/notes-data.js`。该生成文件需要和代码一起提交，不要手动编辑。CI 或提交前可以使用下面的命令检查数据是否为最新：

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

所有站内资源均使用相对路径。阅读器由 Vditor 统一解析并安全输出 CommonMark/GFM；`assets/css/typora-github.css` 参照 Typora 默认 GitHub 主题处理正文的标题、表格、引用和代码样式，并将行宽限制在适合长文阅读的范围内。共享的 `base.css` 负责网站外框与阅读器页头页脚。阅读器仍会修正正文中的相对链接和图片路径，并按需渲染 KaTeX 公式、Mermaid 图表与代码高亮；Mermaid 保持 `strict` 安全级别。运行时不依赖 CDN。Vditor 资源当前固定为 `3.10.6`，升级时需同步更新 HTML 中的版本标记并回归检查公式、图表和代码块。
