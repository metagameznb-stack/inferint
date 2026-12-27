"use strict";
// Expanded-journey P3 (deep research pipeline): the PDF sibling of the dated
// markdown report artifact. A minimal, dependency-free PDF 1.4 writer using the
// base-14 Helvetica font (no embedding). Reports are plain text; this renders
// them to a valid, viewable PDF. Best-effort: the markdown note stays the
// canonical artifact and a PDF failure must never affect the archive (callers
// wrap it). Verified by round-trip through pdfjs-dist in test/report-pdf.test.cjs.
//
// Documented limitations (see docs/plans/2026-12-26-p3-slice4-pdf-seam-notes.md):
// wrapping uses a conservative fixed-width estimate; characters outside Latin-1
// (after common-punctuation substitution) render as "?"; base-14 fonts cannot
// represent CJK/emoji without embedding.

const PAGE_W = 612,
  PAGE_H = 792; // US Letter, points
const MARGIN = 54; // 0.75 inch
const BODY_SIZE = 11,
  BODY_LEADING = 14;
const TITLE_SIZE = 16,
  TITLE_LEADING = 22;
const TOP_Y = PAGE_H - MARGIN,
  BOTTOM_Y = MARGIN;
// Conservative chars-per-line so wrapped prose stays inside the text width.
const CHARS_PER_LINE = 88;

// Common Unicode punctuation -> ASCII/Latin-1 so typical reports stay readable.
const SUBS = [
  [/\u2014/g, "-"],
  [/\u2013/g, "-"],
  [/\u2018/g, "'"],
  [/\u2019/g, "'"],
  [/\u201C/g, '"'],
  [/\u201D/g, '"'],
  [/\u2026/g, "..."],
  [/\u2022/g, "*"],
  [/\u00A0/g, " "],
  [/\u2032/g, "'"],
  [/\u2033/g, '"'],
];

function encodeText(str) {
  let s = String(str);
  for (const [re, rep] of SUBS) s = s.replace(re, rep);
  // Escape PDF string-literal specials.
  s = s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    // Printable ASCII + Latin-1 supplement; anything else becomes "?".
    if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) out += ch;
    else out += "?";
  }
  return out;
}

function wrapLine(line, max) {
  const words = String(line).split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const out = [];
  let cur = "";
  for (const w of words) {
    const candidate = cur ? cur + " " + w : w;
    if (candidate.length > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = candidate;
    // Hard-break a single word longer than the line.
    while (cur.length > max) {
      out.push(cur.slice(0, max));
      cur = cur.slice(max);
    }
  }
  if (cur) out.push(cur);
  return out;
}

function buildLines(title, text) {
  const lines = [];
  const t = String(
    title == null || !String(title).trim() ? "Report" : title,
  ).trim();
  const titleMax = Math.floor((CHARS_PER_LINE * BODY_SIZE) / TITLE_SIZE);
  for (const seg of wrapLine(t, titleMax))
    lines.push({ text: seg, size: TITLE_SIZE, leading: TITLE_LEADING });
  lines.push({ text: "", size: BODY_SIZE, leading: BODY_LEADING });
  const body = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
  for (const para of body.split(/\n/)) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push({ text: "", size: BODY_SIZE, leading: BODY_LEADING });
      continue;
    }
    for (const seg of wrapLine(trimmed, CHARS_PER_LINE))
      lines.push({ text: seg, size: BODY_SIZE, leading: BODY_LEADING });
  }
  return lines;
}

function paginate(lines) {
  const pages = [];
  let page = [],
    y = TOP_Y;
  for (const ln of lines) {
    if (y - ln.leading < BOTTOM_Y && page.length) {
      pages.push(page);
      page = [];
      y = TOP_Y;
    }
    page.push({ ...ln, y: y - ln.leading });
    y -= ln.leading;
  }
  if (page.length) pages.push(page);
  return pages;
}

function contentStream(pageLines) {
  let s = "BT\n",
    lastSize = 0;
  for (const ln of pageLines) {
    if (ln.size !== lastSize) {
      s += `/F1 ${ln.size} Tf\n`;
      lastSize = ln.size;
    }
    s += `1 0 0 1 ${MARGIN} ${ln.y.toFixed(2)} Tm\n`;
    if (ln.text) s += `(${encodeText(ln.text)}) Tj\n`;
  }
  return s + "ET\n";
}

function renderReportPdf({ title, text }) {
  const pages = paginate(buildLines(title, text));
  if (!pages.length) pages.push([]);
  const objects = []; // 1-indexed; index 0 unused
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objects[3] =
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  pages.forEach((pageLines, i) => {
    const pageObj = 4 + i * 2,
      contentObj = 5 + i * 2;
    const stream = contentStream(pageLines);
    objects[pageObj] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObj} 0 R >>`;
    objects[contentObj] =
      `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\n` +
      `stream\n${stream}endstream`;
  });
  const size = objects.length; // highest object number + 1
  let out = "%PDF-1.4\n";
  const offsets = new Array(size).fill(0);
  for (let i = 1; i < size; i++) {
    offsets[i] = Buffer.byteLength(out, "latin1");
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++)
    out += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  out += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

module.exports = { renderReportPdf };