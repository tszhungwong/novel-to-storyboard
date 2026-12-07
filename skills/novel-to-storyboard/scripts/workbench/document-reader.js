function appendReaderText(node, text, base) {
  const inline = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^\s)]+)\)/g;
  let end = 0;
  for (const match of text.matchAll(inline)) {
    node.append(text.slice(end, match.index));
    const [raw, strong, code, label, href] = match;
    if (strong) node.append(el('strong', strong));
    else if (code) node.append(el('code', code));
    else {
      let url;
      try { url = new URL(href, base); } catch { /* Invalid link in the source document. */ }
      node.append(url && ['file:', 'http:', 'https:', 'mailto:'].includes(url.protocol) ? link(label, url.href) : raw);
    }
    end = match.index + raw.length;
  }
  node.append(text.slice(end));
}

const readerHeading = (line) => /^(#{1,6})\s+(.+?)\s*$/.exec(line);
const readerListItem = (line) => /^\s*([-+*]|\d+[.)])\s+(.+)$/.exec(line);
const readerTableRow = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));

function readerTableStarts(line, separator) {
  if (!line.includes('|') || !separator?.includes('|')) return false;
  const columns = readerTableRow(line);
  const rules = readerTableRow(separator);
  return columns.length === rules.length && rules.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function makeReaderTable(lines, base, number) {
  const shell = el('div', null, 'reader-table');
  shell.tabIndex = 0;
  shell.setAttribute('role', 'region');
  shell.setAttribute('aria-label', '表格 ' + number);
  const table = el('table');
  const row = table.createTHead().insertRow();
  for (const cell of readerTableRow(lines[0])) {
    const heading = el('th');
    heading.scope = 'col';
    appendReaderText(heading, cell, base);
    row.append(heading);
  }
  const body = table.createTBody();
  for (const line of lines.slice(2)) {
    const row = body.insertRow();
    for (const cell of readerTableRow(line)) appendReaderText(row.insertCell(), cell, base);
  }
  shell.append(table);
  return shell;
}

function renderReaderBody(lines, body, doc, base) {
  const headings = [];
  const sectionDepth = Math.min(...lines.map((line) => readerHeading(line)?.[1].length ?? Infinity));
  let tableNumber = 0;
  let paragraph = [];
  function flushParagraph() {
    if (!paragraph.length) return;
    const node = el('p');
    appendReaderText(node, paragraph.join('\n'), base);
    body.append(node);
    paragraph = [];
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = readerHeading(line);
    const item = readerListItem(line);
    const dialogue = doc.id === 'script' && /^(\*\*[^*]+\*\*(?:[（(][^）)]+[）)])?[：:])\s*(.+)$/.exec(line);
    if (!line.trim()) flushParagraph();
    else if (heading) {
      flushParagraph();
      const level = Math.min(6, 2 + heading[1].length - sectionDepth);
      const node = el('h' + level);
      node.id = 'reading-' + doc.id + '-' + (headings.length + 1);
      node.tabIndex = -1;
      const source = doc.id === 'performance' && /^(.*?)（原文：(.+)$/.exec(heading[2]);
      appendReaderText(node, source ? source[1] : heading[2], base);
      if (source) {
        const quotation = el('span', null, 'reader-quotation');
        appendReaderText(quotation, '（原文：' + source[2], base);
        node.append(quotation);
      }
      headings.push({ node, level });
      body.append(node);
    } else if (readerTableStarts(line, lines[i + 1])) {
      flushParagraph();
      let end = i + 2;
      while (lines[end]?.includes('|') && lines[end].trim() && !readerHeading(lines[end]) && !readerListItem(lines[end])) end++;
      body.append(makeReaderTable(lines.slice(i, end), base, ++tableNumber));
      i = end - 1;
    } else if (item) {
      flushParagraph();
      const ordered = /^\d/.test(item[1]);
      const list = el(ordered ? 'ol' : 'ul');
      if (ordered) list.start = Number.parseInt(item[1], 10);
      let next = item;
      do {
        const entry = el('li');
        appendReaderText(entry, next[2], base);
        list.append(entry);
        next = readerListItem(lines[i + 1] ?? '');
        if (!next || ordered !== /^\d/.test(next[1])) break;
        i++;
      } while (next);
      body.append(list);
    } else if (/^\s*(?:-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph();
      body.append(el('hr'));
    } else if (dialogue) {
      flushParagraph();
      const row = el('p', null, 'reader-dialogue');
      const cue = el('span', null, 'reader-cue');
      const speech = el('span');
      appendReaderText(cue, dialogue[1], base);
      appendReaderText(speech, dialogue[2], base);
      row.append(cue, speech);
      body.append(row);
    } else if (doc.id === 'script') {
      const node = el('p', null, 'reader-action');
      appendReaderText(node, line, base);
      body.append(node);
    } else paragraph.push(line);
  }
  flushParagraph();
  return headings.filter(({ level }) => level === 2);
}

function makeReaderContents(headings) {
  const nav = el('nav', null, 'reader-contents');
  nav.setAttribute('aria-label', '本頁目錄');
  const disclosure = el('details');
  disclosure.open = matchMedia('(min-width: 861px)').matches;
  disclosure.append(el('summary', '本頁目錄'));
  const list = el('ul');
  for (const { node } of headings) {
    const entry = el('li');
    const jump = el('a', node.textContent);
    jump.href = '#' + node.id;
    jump.addEventListener('click', (event) => {
      event.preventDefault();
      node.focus({ preventScroll: true });
      node.scrollIntoView();
    });
    entry.append(jump);
    list.append(entry);
  }
  disclosure.append(list);
  nav.append(disclosure);
  return nav;
}

function showDocument(article, doc) {
  if (!doc.text?.trim()) {
    article.append(el('h1', doc.label), el('p', doc.missing ? '找不到已設定的' + doc.label + '檔案。' : '本集尚未掛載' + doc.label + '。', 'muted'));
    return;
  }
  const base = new URL(doc.url, document.baseURI);
  const lines = doc.text.split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim());
  const title = readerHeading(lines[first]);
  const start = first + (title ? 1 : 0);
  const sceneLines = new Set(doc.sceneLines);
  const bodyLines = lines.slice(start).map((line, index) =>
    sceneLines.has(start + index + 1) && !readerHeading(line) ? '### ' + line : line);
  const banner = el('header', null, 'reader-header');
  const name = el('h1');
  appendReaderText(name, title ? title[2] : doc.label, base);
  banner.append(name, link('開啟原文 ↗', doc.url, 'button'));
  const layout = el('div', null, 'reader-layout');
  const body = el('div', null, 'reader-body');
  const sections = renderReaderBody(bodyLines, body, doc, base);
  if (sections.length > 1) layout.append(makeReaderContents(sections));
  layout.append(body);
  article.append(banner, layout);
}
