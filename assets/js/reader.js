(() => {
  const article = document.querySelector("#article");
  const titleNode = document.querySelector("#reader-title");
  const outline = document.querySelector("#reader-outline");
  const noteId = new URLSearchParams(location.search).get("id") || "";
  const note = window.noteCatalog?.notes?.find((item) => item.id === noteId);
  const vditorRoot = new URL("../assets/vendor/vditor", location.href).href.replace(/\/$/, "");
  const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));

  function fail(message) {
    titleNode.hidden = false;
    titleNode.textContent = "无法打开这篇笔记";
    article.innerHTML = `<p>${escapeHtml(message)}</p>`;
  }

  function resolveRelativeUrls(baseUrl) {
    article.querySelectorAll("img[src]").forEach((image) => {
      const value = image.getAttribute("src");
      if (!/^(?:[a-z]+:|\/|#)/i.test(value)) image.src = new URL(value, baseUrl).href;
      image.loading = "lazy";
      image.decoding = "async";
    });
    article.querySelectorAll("a[href]").forEach((link) => {
      const value = link.getAttribute("href");
      const external = /^https?:/i.test(value);
      if (!/^(?:[a-z]+:|\/|#)/i.test(value)) link.href = new URL(value, baseUrl).href;
      if (external) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
    });
  }

  function loadScript(src, id) {
    return new Promise((resolve, reject) => {
      const loaded = document.getElementById(id);
      if (loaded) return resolve();

      const script = document.createElement("script");
      script.id = id;
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }

  async function prepareMermaid(markdown) {
    if (!/^[ \t]*(?:```|~~~)mermaid\b/im.test(markdown)) return;

    await loadScript(`${vditorRoot}/dist/js/mermaid/mermaid.min.js`, "vditorMermaidScript");
    if (!window.mermaid?.initialize) throw new Error("Mermaid 渲染器加载失败");

    const initialize = window.mermaid.initialize.bind(window.mermaid);
    window.mermaid.initialize = (options) => initialize({
      ...options,
      securityLevel: "strict",
      // Mermaid scopes themeCSS to each generated SVG. Match each diagram type separately.
      themeCSS: `
        &[aria-roledescription^="flowchart"] {
          .node :is(rect, circle, ellipse, polygon, path) {
            fill: #f8f9fa;
            stroke: #333;
            stroke-width: 1.5px;
          }

          .cluster rect {
            fill: #fff;
            stroke: #adb5bd;
          }

          .edgeLabel, .labelBkg {
            background-color: #f8f9fa;
          }

          .edgeLabel rect {
            fill: #f8f9fa;
          }
        }

        &[aria-roledescription="sequence"] {
          rect.actor {
            fill: #f8f9fa;
            stroke: #333;
            stroke-width: 1.5px;
            rx: 0;
            ry: 0;
          }

          .actor-line, line[id^="actor"], .loopLine {
            stroke: #adb5bd;
          }

          .messageLine0, .messageLine1 {
            stroke: #333;
          }

          #arrowhead path, #crosshead path, #filled-head path {
            fill: #333;
            stroke: #333;
          }

          .note, .labelBox, .activation0, .activation1, .activation2 {
            fill: #f8f9fa;
            stroke: #adb5bd;
          }

          text.actor > tspan, .messageText, .labelText > tspan,
          .loopText > tspan, .noteText > tspan {
            fill: #333;
          }
        }
      `,
    });
  }

  function estimateMinutes(markdown) {
    const prose = markdown.replace(/(?:```|~~~)[\s\S]*?(?:```|~~~)/g, " ");
    const cjk = (prose.match(/[\u3400-\u9fff]/g) || []).length;
    const words = (prose.replace(/[\u3400-\u9fff]/g, " ").match(/[A-Za-z0-9][A-Za-z0-9'’._-]*/g) || []).length;
    return Math.max(1, Math.round(cjk / 350 + words / 220));
  }

  function prependMeta(markdown) {
    const meta = document.createElement("p");
    const time = document.createElement("time");
    meta.className = "reader-meta";
    time.dateTime = note.date;
    time.textContent = note.date;
    meta.append(time, ` · 约 ${estimateMinutes(markdown)} 分钟`);
    article.prepend(meta);
    return meta;
  }

  function renderOutline(afterNode) {
    const anchors = article.querySelectorAll("h2 > a.vditor-anchor[id]");
    if (anchors.length < 3) return;

    const list = document.createElement("ul");
    for (const anchor of anchors) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `#${encodeURIComponent(anchor.id)}`;
      link.textContent = anchor.parentElement.textContent.trim();
      item.append(link);
      list.append(item);
    }
    document.querySelector("#reader-outline-links").append(list);
    afterNode.after(outline);
    outline.hidden = false;
  }

  function scrollToRequestedSection() {
    if (!location.hash) return;
    let fragment;
    try {
      fragment = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    // Vditor uses the unprefixed slug in its heading links.
    const target = document.getElementById(fragment) || document.getElementById(`vditorAnchor-${fragment}`);
    if (article.contains(target)) target.scrollIntoView();
  }

  async function renderMarkdown(markdown, requestUrl) {
    if (!window.Vditor?.preview) throw new Error("Markdown 渲染器加载失败");
    await prepareMermaid(markdown);

    await window.Vditor.preview(article, markdown, {
      mode: "light",
      lang: "zh_CN",
      cdn: vditorRoot,
      anchor: 1,
      hljs: {
        enable: true,
        lineNumber: false,
        style: "github",
      },
      math: {
        engine: "KaTeX",
        inlineDigit: true,
      },
      markdown: {
        footnotes: true,
        gfmAutoLink: true,
        linkBase: new URL(".", requestUrl).href,
        sanitize: true,
      },
      render: {
        media: { enable: false },
      },
      theme: {
        current: "light",
        path: `${vditorRoot}/dist/css/content-theme`,
      },
    });
  }

  async function load() {
    if (!note || !/^posts\/[^/\\]+\.md$/i.test(note.path) || note.path.includes("..")) {
      return fail("没有找到对应的笔记。");
    }
    if (location.protocol === "file:") {
      return fail("浏览器不允许网页直接读取本地 Markdown。请通过本地 HTTP 服务或 GitHub Pages 打开网站。");
    }

    try {
      const requestUrl = new URL(`../${note.path}`, location.href);
      const response = await fetch(requestUrl);
      if (!response.ok) throw new Error(`文件读取失败（${response.status}）`);
      const raw = await response.text();
      const markdown = raw.replace(/^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "");
      await renderMarkdown(markdown, requestUrl);
      const meta = prependMeta(markdown);

      const firstHeading = article.querySelector("h1, h2");
      const title = firstHeading?.textContent.trim() || note.title;
      document.title = `${title} · Wenhao Liu`;
      // Keep the Markdown h1 inside the article so it receives the same
      // theme styling and heading anchors as a Typora HTML export.
      titleNode.hidden = firstHeading?.tagName === "H1";
      if (!titleNode.hidden) titleNode.textContent = title;
      resolveRelativeUrls(requestUrl);
      renderOutline(titleNode.hidden ? firstHeading : meta);
      scrollToRequestedSection();
    } catch (error) {
      console.error("Note rendering failed", error);
      fail(error.message || "Markdown 文件读取失败。");
    }
  }

  load();
})();
