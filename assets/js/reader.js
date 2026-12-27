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

  async function prepareMermaid() {
    await loadScript(`${vditorRoot}/dist/js/mermaid/mermaid.min.js`, "vditorMermaidScript");
    if (!window.mermaid?.initialize) throw new Error("Mermaid 渲染器加载失败");

    const initialize = window.mermaid.initialize.bind(window.mermaid);
    window.mermaid.initialize = (options) => initialize({ ...options, securityLevel: "strict" });
  }

  function insertPublicationDate(heading) {
    const meta = document.createElement("p");
    meta.className = "article-date";
    const time = document.createElement("time");
    time.dateTime = note.date;
    time.textContent = note.date;
    meta.append(time);
    if (heading) heading.after(meta);
    else article.prepend(meta);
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
    if (!window.Vditor?.md2html) throw new Error("Markdown 渲染器加载失败");
    const math = { engine: "KaTeX", inlineDigit: true };
    article.innerHTML = await window.Vditor.md2html(markdown, {
      cdn: vditorRoot,
      anchor: 1,
      math,
      markdown: {
        footnotes: true,
        gfmAutoLink: true,
        linkBase: new URL(".", requestUrl).href,
        sanitize: true,
      },
    });
    // Keep the fragment targets without the preview theme's heading icons.
    article.querySelectorAll("a.vditor-anchor[id]").forEach((anchor) => {
      anchor.replaceChildren();
      anchor.removeAttribute("href");
    });
    article.querySelectorAll("table").forEach((table) => {
      const scroll = document.createElement("div");
      scroll.className = "table-scroll";
      table.before(scroll);
      scroll.append(table);
    });
    window.Vditor.mathRender(article, { cdn: vditorRoot, math });
    const diagrams = article.querySelectorAll(".language-mermaid");
    if (diagrams.length > 0) {
      diagrams.forEach((diagram) => diagram.classList.add("not-prose"));
      await prepareMermaid();
      window.Vditor.mermaidRender(article, vditorRoot);
    }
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
      const firstHeading = article.querySelector("h1, h2");
      const title = firstHeading?.textContent.trim() || note.title;
      document.title = `${title} · Wenhao Liu`;
      titleNode.hidden = firstHeading?.tagName === "H1";
      if (!titleNode.hidden) titleNode.textContent = title;
      const meta = insertPublicationDate(titleNode.hidden ? firstHeading : null);
      resolveRelativeUrls(requestUrl);
      renderOutline(meta);
      scrollToRequestedSection();
      window.addEventListener("hashchange", scrollToRequestedSection);
    } catch (error) {
      console.error("Note rendering failed", error);
      fail(error.message || "Markdown 文件读取失败。");
    }
  }

  titleNode.textContent = "正在载入…";
  if (note?.category === "essay") {
    const sectionLink = document.querySelector("#reader-section");
    sectionLink.href = "../#essays";
    sectionLink.textContent = "全部随笔";
  }
  load();
})();
