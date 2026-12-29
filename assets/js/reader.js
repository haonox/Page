(() => {
  const article = document.querySelector("#article");
  let titleNode = document.querySelector("#reader-title");
  const outline = document.querySelector("#reader-outline");
  const noteId = new URLSearchParams(location.search).get("id") || "";
  const note = window.noteCatalog?.notes?.find((item) => item.id === noteId);
  const isEssay = note?.category === "essay";
  const vditorRoot = new URL("../assets/vendor/vditor", location.href).href.replace(/\/$/, "");
  const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));

  function fail(message) {
    titleNode.textContent = "无法打开这篇文章";
    outline.hidden = true;
    document.querySelector(".article-header time").hidden = true;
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

  function renderHeader() {
    const heading = article.querySelector("h1");
    if (heading) {
      // Keep the original Markdown heading and both of Vditor's fragment IDs.
      titleNode.replaceWith(heading);
      titleNode = heading;
    } else {
      titleNode.textContent = note.title;
    }
    document.title = `${heading?.textContent.trim() || note.title} · Wenhao Liu`;
    const meta = document.querySelector(".article-header time");
    meta.dateTime = note.date;
    meta.textContent = note.date;
    meta.hidden = false;
  }

  function renderOutline() {
    const headings = [...article.querySelectorAll("h2[id]")];
    if (isEssay || !headings.length) return;

    const nav = document.querySelector("#reader-outline-links");
    const links = headings.map(heading => {
      const link = document.createElement("a");
      link.href = `#${encodeURIComponent(heading.id)}`;
      link.textContent = heading.textContent.trim();
      nav.append(link);
      return link;
    });
    outline.hidden = false;
    const narrow = matchMedia("(max-width: 1150px)");
    const syncOutline = () => { outline.open = !narrow.matches; };
    narrow.addEventListener("change", syncOutline);
    syncOutline();

    let current;
    function updateCurrent() {
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
      const threshold = atEnd ? window.innerHeight : window.innerHeight * 0.35;
      const index = headings.findLastIndex(heading => heading.getBoundingClientRect().top <= threshold);
      const link = links[Math.max(0, index)];
      if (current === link) return;
      current?.removeAttribute("aria-current");
      current = link;
      current.setAttribute("aria-current", "location");
      if (!narrow.matches) {
        const offset = link.getBoundingClientRect().top - nav.getBoundingClientRect().top;
        if (offset < 0 || offset + link.offsetHeight > nav.clientHeight) {
          nav.scrollTop += offset - nav.clientHeight / 2;
        }
      }
    }
    window.addEventListener("scroll", updateCurrent, { passive: true });
    window.addEventListener("resize", updateCurrent);
    updateCurrent();
  }

  async function copyCode(button, code) {
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = "已复制";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "请手动复制";
    }
    setTimeout(() => { button.textContent = "复制"; }, 1500);
  }

  async function renderCode() {
    const blocks = article.querySelectorAll("pre > code:not(.language-mermaid):not(.language-math)");
    if (!blocks.length) return;
    const toHighlight = [];
    for (const code of blocks) {
      const pre = code.parentElement;
      const box = document.createElement("div");
      box.className = "codebox";
      const bar = document.createElement("div");
      bar.className = "codebar";
      const label = document.createElement("span");
      const language = code.className.match(/language-([\w+-]+)/)?.[1] || "text";
      label.textContent = language;
      if (!/^(text|plain)$/i.test(language)) toHighlight.push({ code, language });
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "复制";
      button.addEventListener("click", () => copyCode(button, code));
      bar.append(label, button);
      pre.before(box);
      box.append(bar, pre);
    }
    if (!toHighlight.length) return;
    try {
      await loadScript(`${vditorRoot}/dist/js/highlight.js/highlight.pack.js`, "highlightScript");
      for (const { code, language } of toHighlight) {
        if (window.hljs.getLanguage(language)) window.hljs.highlightElement(code);
      }
    } catch (error) {
      console.warn("代码高亮不可用，保留纯文本", error);
    }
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
    if (target && document.querySelector("main").contains(target)) {
      const heading = target.closest("h1, h2, h3, h4, h5, h6");
      (heading || target).scrollIntoView();
    }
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
    renderHeader();
    resolveRelativeUrls(requestUrl);
    renderOutline();
    await renderCode();
    window.Vditor.mathRender(article, { cdn: vditorRoot, math });
    if (article.querySelector(".language-mermaid")) {
      try {
        await prepareMermaid();
        window.Vditor.mermaidRender(article, vditorRoot);
      } catch (error) {
        console.warn("无法渲染图表，保留 Mermaid 源码", error);
      }
    }
  }

  async function load() {
    if (!note || !/^posts\/[^/\\]+\.md$/i.test(note.path) || note.path.includes("..")) {
      return fail("没有找到对应的文章。");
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
      scrollToRequestedSection();
      window.addEventListener("hashchange", scrollToRequestedSection);
    } catch (error) {
      console.error("Note rendering failed", error);
      fail(error.message || "Markdown 文件读取失败。");
    }
  }

  titleNode.textContent = "正在载入…";
  const sectionLink = document.querySelector("#reader-section");
  if (isEssay) {
    document.querySelector(".reading").classList.add("essay");
    sectionLink.href = "../#essays";
    sectionLink.textContent = "随笔";
    const back = document.querySelector("#reader-back");
    back.href = sectionLink.href;
    back.textContent = "← 返回随笔";
  }
  document.querySelector(`.sidebar nav a[href$="${sectionLink.hash}"]`).setAttribute("aria-current", "page");
  load();
})();
