// Turns the concierge's plain-text/markdown-style replies into safe DOM.
// Nothing here uses innerHTML: every piece of text is inserted with textContent,
// and links are only ever created for validated http(s) or mailto targets.

const BULLET_LINE = /^\s*(?:[-*•–▪◦])\s+(.*)$/u;
const NUMBERED_LINE = /^\s*\d{1,2}[.)]\s+(.*)$/u;
const HEADING_LINE = /^\s*#{1,6}\s+(.*)$/u;

// One scan finds, in priority order: [label](url), **bold**, bare URLs,
// email addresses and scheme-less codeyourfuture.io addresses.
const INLINE_PATTERN = new RegExp(
  [
    String.raw`\[(?<mdLabel>[^\]\n]+)\]\((?<mdUrl>https?:\/\/[^\s)]+)\)`,
    String.raw`\*\*(?<bold>[^\n]+?)\*\*`,
    String.raw`(?<url>https?:\/\/[^\s<>]+)`,
    String.raw`(?<email>[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)`,
    String.raw`(?<domain>\b(?:[a-z0-9-]+\.)*codeyourfuture\.io(?:\/[^\s<>]*)?)`,
  ].join("|"),
  "giu",
);

const TRAILING_PUNCTUATION = /[.,;:!?'"*\]}]$/u;

/** Removes sentence punctuation that was typed straight after a URL. */
function trimUrl(rawUrl) {
  let url = rawUrl;
  for (;;) {
    if (TRAILING_PUNCTUATION.test(url)) {
      url = url.slice(0, -1);
      continue;
    }
    // Keep a closing bracket only when the URL itself opened one.
    if (url.endsWith(")") && (url.match(/\)/g) ?? []).length > (url.match(/\(/g) ?? []).length) {
      url = url.slice(0, -1);
      continue;
    }
    return url;
  }
}

/** Returns a safe absolute http(s) URL string, or undefined. */
function toSafeHttpUrl(candidate) {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** Splits a line of text into text, bold and link tokens. */
export function parseInline(text) {
  const tokens = [];
  let cursor = 0;

  const pushText = (value) => {
    if (value.length > 0) tokens.push({ type: "text", value });
  };

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const groups = match.groups ?? {};
    const start = match.index ?? 0;
    let consumed = match[0];
    let token;

    if (groups.mdUrl !== undefined) {
      const href = toSafeHttpUrl(groups.mdUrl);
      token = href === undefined
        ? { type: "text", value: match[0] }
        : { type: "link", href, label: groups.mdLabel };
    } else if (groups.bold !== undefined) {
      token = { type: "bold", children: parseInline(groups.bold) };
    } else if (groups.url !== undefined) {
      const url = trimUrl(groups.url);
      consumed = url;
      const href = toSafeHttpUrl(url);
      token = href === undefined ? { type: "text", value: url } : { type: "link", href, label: url };
    } else if (groups.email !== undefined) {
      token = { type: "link", href: `mailto:${groups.email}`, label: groups.email };
    } else if (groups.domain !== undefined) {
      const domain = trimUrl(groups.domain);
      consumed = domain;
      const href = toSafeHttpUrl(`https://${domain}`);
      token = href === undefined ? { type: "text", value: domain } : { type: "link", href, label: domain };
    }

    if (token === undefined) continue;
    pushText(text.slice(cursor, start));
    tokens.push(token);
    // A trimmed URL leaves its trailing punctuation behind; it becomes plain text in the next slice.
    cursor = start + consumed.length;
  }

  pushText(text.slice(cursor));
  return tokens;
}

/** Tidies common model habits before block parsing. */
export function normalizeMessage(text) {
  return text
    .replace(/\r\n?/g, "\n")
    // "A • B • C" run into one line becomes one bullet per line.
    .replace(/[ \t]+[•▪◦][ \t]+/gu, "\n- ")
    // A list glued to the end of a sentence ("... include: - a - b") is left alone on purpose:
    // splitting on plain hyphens would break ordinary prose.
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Groups lines into paragraphs, headings, bullet lists and numbered lists. */
export function parseBlocks(text) {
  const blocks = [];
  let paragraph = [];
  let list;

  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ type: "paragraph", lines: paragraph });
    paragraph = [];
  };
  const flushList = () => {
    if (list !== undefined) blocks.push(list);
    list = undefined;
  };

  for (const line of normalizeMessage(text).split("\n")) {
    if (line.trim().length === 0) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = HEADING_LINE.exec(line);
    if (heading !== null) {
      flushParagraph();
      flushList();
      blocks.push({ type: "heading", text: heading[1] });
      continue;
    }

    const bullet = BULLET_LINE.exec(line);
    const numbered = bullet === null ? NUMBERED_LINE.exec(line) : null;
    const item = bullet ?? numbered;
    if (item !== null) {
      const listType = bullet === null ? "ordered" : "unordered";
      flushParagraph();
      if (list !== undefined && list.type !== listType) flushList();
      list ??= { type: listType, items: [] };
      list.items.push(item[1]);
      continue;
    }

    // Indented continuation of the previous list item.
    if (list !== undefined && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }

    flushList();
    paragraph.push(line.trim());
  }

  flushParagraph();
  flushList();
  return blocks;
}

function appendTokens(doc, parent, tokens, stats) {
  for (const token of tokens) {
    if (token.type === "text") {
      parent.append(doc.createTextNode(token.value));
    } else if (token.type === "bold") {
      const strong = doc.createElement("strong");
      appendTokens(doc, strong, token.children, stats);
      parent.append(strong);
    } else {
      const anchor = doc.createElement("a");
      anchor.href = token.href;
      anchor.textContent = token.label;
      anchor.className = "message-link";
      if (token.href.startsWith("http")) {
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
      }
      parent.append(anchor);
      stats.links += 1;
    }
  }
}

/**
 * Renders reply text into `container`.
 * Returns how many links were created so callers can decide whether to add a fallback link.
 */
export function renderMessageContent(doc, container, text) {
  const stats = { links: 0 };

  for (const block of parseBlocks(text)) {
    if (block.type === "paragraph") {
      const paragraph = doc.createElement("p");
      block.lines.forEach((line, index) => {
        if (index > 0) paragraph.append(doc.createElement("br"));
        appendTokens(doc, paragraph, parseInline(line), stats);
      });
      container.append(paragraph);
    } else if (block.type === "heading") {
      const heading = doc.createElement("h3");
      appendTokens(doc, heading, parseInline(block.text), stats);
      container.append(heading);
    } else {
      const list = doc.createElement(block.type === "ordered" ? "ol" : "ul");
      for (const itemText of block.items) {
        const item = doc.createElement("li");
        appendTokens(doc, item, parseInline(itemText), stats);
        list.append(item);
      }
      container.append(list);
    }
  }

  return stats;
}
