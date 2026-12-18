function stableSlug(value) {
  return value.trim().toLocaleLowerCase()
    .replace(/[^\w\u3400-\u9fff-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "page";
}

export function routeHash(pageId, sectionId = "") {
  const params = new URLSearchParams();
  params.set("page", pageId);
  if (sectionId) params.set("section", sectionId);
  return `#${params.toString()}`;
}

export function readRoute(hash = window.location.hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return { pageId: params.get("page"), sectionId: params.get("section") || "" };
}

function headingText(tokens, index, parser) {
  for (let i = index + 1; i < tokens.length && tokens[i].type !== "heading_close"; i += 1) {
    if (tokens[i].type === "inline") {
      return parser.renderer.renderInlineAsText(tokens[i].children || [], parser.options, {}).trim();
    }
  }
  return "";
}

export function buildDocumentModel(source, parser, t) {
  const normalized = source.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const environment = {};
  const tokens = parser.parse(normalized, environment);
  const headings = tokens
    .map((token, index) => ({ token, index }))
    .filter(item => item.token.type === "heading_open" && item.token.level === 0 && item.token.map);
  const h1s = headings.filter(item => item.token.tag === "h1");
  const h2s = headings.filter(item => item.token.tag === "h2");
  const categoryStarts = h1s.length
    ? h1s.map(item => ({ ...item, start: item.token.map[0], end: lines.length }))
    : [{ index: -1, token: null, start: 0, end: lines.length, title: t("文档","Documentation") }];

  categoryStarts.forEach((category, index) => {
    if (category.token) {
      category.title = headingText(tokens, category.index, parser) || t("未命名分类","Untitled group");
      category.end = categoryStarts[index + 1]?.start ?? lines.length;
    }
  });

  const usedPageIds = new Set();
  const resultCategories = categoryStarts.map((category, categoryIndex) => {
    const categoryHeadingEnd = category.token?.map?.[1] ?? category.start;
    const sectionHeadings = h2s.filter(item =>
      item.token.map[0] >= categoryHeadingEnd && item.token.map[0] < category.end);
    let categoryIntro = sectionHeadings.length
      ? lines.slice(categoryHeadingEnd, sectionHeadings[0].token.map[0]).join("\n").trim()
      : lines.slice(categoryHeadingEnd, category.end).join("\n").trim();
    if (categoryIndex === 0 && category.start > 0) {
      categoryIntro = [lines.slice(0, category.start).join("\n").trim(), categoryIntro].filter(Boolean).join("\n\n");
    }
    const categorySlug = stableSlug(category.title);
    const categoryResult = { title: category.title, id: `${categoryIndex + 1}-${categorySlug}`, pages: [] };

    if (!sectionHeadings.length) {
      const fallbackSource = category.token
        ? `# ${category.title}\n\n${categoryIntro}`.trim()
        : normalized;
      const page = {
        id: `${categoryResult.id}/overview`,
        title: category.title,
        category: categoryResult,
        markdown: fallbackSource,
        searchText: `${category.title} ${fallbackSource}`.toLocaleLowerCase()
      };
      categoryResult.pages.push(page);
      usedPageIds.add(page.id);
      return categoryResult;
    }

    sectionHeadings.forEach((section, sectionIndex) => {
      const startLine = section.token.map[0];
      const endLine = sectionHeadings[sectionIndex + 1]?.token.map[0] ?? category.end;
      const headingEnd = section.token.map[1];
      const title = headingText(tokens, section.index, parser) || t("未命名页面","Untitled page");
      const titleSource = lines.slice(startLine, headingEnd).join("\n");
      const contentSource = lines.slice(headingEnd, endLine).join("\n");
      const markdown = [titleSource, sectionIndex === 0 ? categoryIntro : "", contentSource]
        .filter(part => part.trim())
        .join("\n\n");
      let pageId = `${categoryResult.id}/${stableSlug(title)}`;
      let suffix = 2;
      while (usedPageIds.has(pageId)) pageId = `${categoryResult.id}/${stableSlug(title)}-${suffix++}`;
      usedPageIds.add(pageId);
      categoryResult.pages.push({
        id: pageId,
        title,
        category: categoryResult,
        markdown,
        searchText: `${category.title} ${title} ${markdown}`.toLocaleLowerCase()
      });
    });
    return categoryResult;
  });

  return { categories: resultCategories, pages: resultCategories.flatMap(category => category.pages), environment };
}

// Single-line footnotes are parsed as tokens so code examples remain unchanged.
export function footnotesPlugin(parser,t) {
  parser.block.ruler.before("reference", "docs_footnote", (state, line, endLine, silent) => {
    if (state.sCount[line] - state.blkIndent >= 4) return false;
    const start = state.bMarks[line] + state.tShift[line];
    const match = state.src.slice(start, state.eMarks[line]).match(/^\[\^([^\]\s]+)\]:\s*(.*)$/);
    if (!match) return false;
    if (silent) return true;
    state.env.docsFootnotes ||= new Map();
    state.env.docsFootnotes.set(match[1], match[2]);
    state.line = line + 1;
    return true;
  });

  parser.inline.ruler.before("link", "docs_footnote_ref", (state, silent) => {
    if (state.env.renderingFootnote) return false;
    const match = state.src.slice(state.pos).match(/^\[\^([^\]\s]+)\]/);
    if (!match || !state.env.docsFootnotes?.has(match[1])) return false;
    if (!silent) {
      state.env.docsFootnoteOrder ||= new Map();
      if (!state.env.docsFootnoteOrder.has(match[1])) {
        state.env.docsFootnoteOrder.set(match[1], state.env.docsFootnoteOrder.size + 1);
      }
      const token = state.push("docs_footnote_ref", "", 0);
      token.meta = { id: state.env.docsFootnoteOrder.get(match[1]) };
    }
    state.pos += match[0].length;
    return true;
  });

  parser.core.ruler.after("inline", "docs_footnotes_tail", state => {
    if (!state.inlineMode && !state.env.renderingFootnote && state.env.docsFootnoteOrder?.size) {
      state.tokens.push(new state.Token("docs_footnotes_tail", "", 0));
    }
  });

  parser.renderer.rules.docs_footnote_ref = (tokens, index) => {
    const id = tokens[index].meta.id;
    return `<sup><a href="#fn-${id}" aria-label="${t("脚注","Footnote")} ${id}">[${id}]</a></sup>`;
  };
  parser.renderer.rules.docs_footnotes_tail = (tokens, index, options, env) => {
    const notes = [...env.docsFootnoteOrder].map(([label, id]) => {
      const text = parser.renderInline(env.docsFootnotes.get(label), { ...env, renderingFootnote: true });
      return `<li id="fn-${id}">${text}</li>`;
    }).join("");
    return `<section class="footnotes"><h3>${t("脚注","Footnotes")}</h3><ol>${notes}</ol></section>`;
  };
}
