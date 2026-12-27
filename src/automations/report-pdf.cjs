"use strict";
// Expanded-journey P3 slice 7 (markdown-aware PDF): a dependency-free,
// deterministic PDF 1.4 writer that renders a *markdown subset* instead of
// plain text, so research reports keep their structure in the PDF view:
//   - headings (#..######) -> bold, sized by level
//   - horizontal rules (---, ***, ___) -> a drawn line
//   - bullet/numbered lists -> indent + marker
//   - blockquotes (>) -> indent + oblique
//   - fenced code (```) and inline code (`) -> Courier
//   - inline **bold**, *italic*, and [links](url)
// Links become clickable PDF link annotations (the label text is shown).
//
// The markdown note stays canonical; this is a best-effort viewable copy and a
// render failure must never affect the archive (callers wrap it in try/catch).
// Verified by round-trip through pdfjs-dist in test/report-pdf.test.cjs.
//
// Documented limitations:
// - base-14 fonts (no embedding): characters outside Latin-1 (after common
//   punctuation substitution) render as "?"; CJK/emoji need font embedding.
// - line breaking uses the standard Helvetica width table with a conservative
//   bold scale, so mixed-font runs wrap slightly early rather than overflow.
// - a single newline is a line break (not a soft-merge), matching the prior
//   plain-text renderer's line-oriented layout.

const PAGE_W = 612,
  PAGE_H = 792; // US Letter, points
const MARGIN = 54; // 0.75 inch
const TEXT_W = PAGE_W - 2 * MARGIN;
const TOP_Y = PAGE_H - MARGIN,
  BOTTOM_Y = MARGIN;

// base-14 fonts: F1 regular, F2 bold, F3 oblique, F4 mono.
const FONT_NAMES = {
  F1: "Helvetica",
  F2: "Helvetica-Bold",
  F3: "Helvetica-Oblique",
  F4: "Courier",
};

// Standard Helvetica glyph widths (units per 1000 em) for ASCII 32..126,
// index = charCode - 32 (95 entries). Used for wrapping and x-advance.
const HELV_W = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
  500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
];

// Common Unicode punctuation -> ASCII/Latin-1 so typical reports stay readable.
const SUBS = [
  [/\u2014/g, "-"],
  [/\u2013/g, "-"],
  [/\u2018/g, "'"],
  [/\u2019/g, "'"],
  [/\u201C/g, '"'],
  [/\u201D/g, '"'],
  [/\u2022/g, "*"],
  [/\u00A0/g, " "],
  [/\u2026/g, "..."],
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
    if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) out += ch;
    else out += "?";
  }
  return out;
}

// Glyph width in points for one character. Helvetica table for F1/F2/F3 (bold
// scaled conservatively), fixed 0.6em for Courier.
function charWidth(ch, font, size) {
  if (font === "F4") return size * 0.6;
  const cp = ch.codePointAt(0);
  let w;
  if (cp >= 32 && cp <= 126) w = HELV_W[cp - 32] / 1000;
  else w = 0.556; // Latin-1 supplement + fallback: average
  const scale = font === "F2" ? 1.08 : 1.0;
  return size * w * scale;
}
function strWidth(str, font, size) {
  let w = 0;
  for (const ch of String(str)) w += charWidth(ch, font, size);
  return w;
}

// ---- inline markdown -> styled segments [{text, font, size, link}] ----
function parseInline(src, size) {
  const segs = [];
  let plain = "";
  const flush = () => {
    if (plain) {
      segs.push({ text: plain, font: "F1", size, link: null });
      plain = "";
    }
  };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "`") {
      const e = src.indexOf("`", i + 1);
      if (e > i) {
        flush();
        segs.push({ text: src.slice(i + 1, e), font: "F4", size, link: null });
        i = e + 1;
        continue;
      }
    }
    if (c === "*" && src[i + 1] === "*") {
      const e = src.indexOf("**", i + 2);
      if (e > i + 1) {
        flush();
        segs.push({ text: src.slice(i + 2, e), font: "F2", size, link: null });
        i = e + 2;
        continue;
      }
    }
    if (c === "*" || c === "_") {
      const e = src.indexOf(c, i + 1);
      if (e > i + 1 && c === "*") {
        flush();
        segs.push({ text: src.slice(i + 1, e), font: "F3", size, link: null });
        i = e + 1;
        continue;
      }
    }
    if (c === "[") {
      const cl = src.indexOf("]", i + 1);
      if (cl > i && src[cl + 1] === "(") {
        const p = src.indexOf(")", cl + 2);
        if (p > cl) {
          flush();
          segs.push({
            text: src.slice(i + 1, cl),
            font: "F1",
            size,
            link: src.slice(cl + 2, p),
          });
          i = p + 1;
          continue;
        }
      }
    }
    plain += c;
    i++;
  }
  flush();
  return segs;
}

// ---- block markdown -> flat flow items (line-oriented) ----
const HEAD_SIZE = [0, 20, 16.5, 14, 12.5, 12, 11.5];
function parseBlocks(text, baseSize) {
  const lines = String(text == null ? "" : text)
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const flow = [];
  const lead = baseSize * 1.32;
  let inCode = false;
  for (const raw of lines) {
    const line = raw.replace(/\t/g, "    ");
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      flow.push({
        kind: "line",
        segments: [{ text: line, font: "F4", size: baseSize, link: null }],
        indent: 12,
        size: baseSize,
        leading: lead,
      });
      continue;
    }
    if (!trimmed) {
      flow.push({ kind: "gap", height: baseSize * 0.55 });
      continue;
    }
    if (/^ {0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flow.push({ kind: "rule", height: baseSize * 0.5 });
      continue;
    }
    const h = /^ {0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      const size = HEAD_SIZE[level] || baseSize;
      const segments = parseInline(h[2], size).map((s) =>
        s.font === "F1" ? { ...s, font: "F2" } : s,
      );
      flow.push({
        kind: "gap",
        height: size * 0.6,
      });
      flow.push({
        kind: "line",
        segments,
        indent: 0,
        size,
        leading: size * 1.25,
      });
      flow.push({ kind: "gap", height: size * 0.25 });
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      const depth = Math.min(Math.floor(li[1].length / 2), 3);
      const indent = 14 + depth * 16;
      const marker = /\d/.test(li[2]) ? li[2] + " " : "\u2022 ";
      flow.push({
        kind: "line",
        segments: [
          { text: marker, font: "F1", size: baseSize, link: null },
          ...parseInline(li[3], baseSize),
        ],
        indent,
        size: baseSize,
        leading: lead,
      });
      continue;
    }
    const bq = /^ {0,3}>\s?(.*)$/.exec(line);
    if (bq) {
      const segments = parseInline(bq[1], baseSize).map((s) =>
        s.font === "F1" ? { ...s, font: "F3" } : s,
      );
      flow.push({
        kind: "line",
        segments,
        indent: 18,
        size: baseSize,
        leading: lead,
      });
      continue;
    }
    flow.push({
      kind: "line",
      segments: parseInline(line, baseSize),
      indent: 0,
      size: baseSize,
      leading: lead,
    });
  }
  return flow;
}

// ---- layout: wrap each line's segments into physical word-lines ----
function layoutFlow(flow) {
  const laid = [];
  for (const item of flow) {
    if (item.kind === "gap") {
      laid.push({ kind: "gap", height: item.height });
      continue;
    }
    if (item.kind === "rule") {
      laid.push({ kind: "rule", height: item.height });
      continue;
    }
    const words = [];
    for (const seg of item.segments) {
      for (const part of String(seg.text).split(/\s+/)) {
        if (!part) continue;
        words.push({
          text: part,
          font: seg.font,
          size: seg.size,
          link: seg.link,
        });
      }
    }
    const avail = TEXT_W - item.indent;
    const spaceW = strWidth(" ", "F1", item.size);
    const lines = [];
    let cur = [];
    let curW = 0;
    for (const w of words) {
      const ww = strWidth(w.text, w.font, w.size);
      const add = cur.length ? spaceW + ww : ww;
      if (cur.length && curW + add > avail) {
        lines.push(cur);
        cur = [w];
        curW = ww;
      } else {
        cur.push(w);
        curW += add;
      }
    }
    if (cur.length) lines.push(cur);
    if (!lines.length) lines.push([]);
    for (const wl of lines) {
      laid.push({
        kind: "line",
        words: wl,
        indent: item.indent,
        size: item.size,
        leading: item.leading,
      });
    }
  }
  return laid;
}

// ---- pagination ----
function paginate(laid) {
  const pages = [];
  let page = [];
  let y = TOP_Y;
  const newPage = () => {
    if (page.length) pages.push(page);
    page = [];
    y = TOP_Y;
  };
  for (const el of laid) {
    if (el.kind === "gap") {
      if (y - el.height < BOTTOM_Y && page.length) newPage();
      y -= el.height;
      continue;
    }
    if (el.kind === "rule") {
      if (y - el.height < BOTTOM_Y && page.length) newPage();
      page.push({ kind: "rule", y: y - el.height / 2 });
      y -= el.height;
      continue;
    }
    if (y - el.leading < BOTTOM_Y && page.length) newPage();
    page.push({
      kind: "line",
      words: el.words,
      indent: el.indent,
      size: el.size,
      y: y - el.leading,
    });
    y -= el.leading;
  }
  newPage();
  if (!pages.length) pages.push([]);
  return pages;
}

function renderReportPdf({ title, text }) {
  const baseSize = 11;
  const flow = [];
  const t =
    title == null || !String(title).trim() ? "Report" : String(title).trim();
  flow.push({
    kind: "line",
    segments: [{ text: t, font: "F2", size: 18, link: null }],
    indent: 0,
    size: 18,
    leading: 22,
  });
  flow.push({ kind: "gap", height: 8 });
  flow.push(...parseBlocks(text, baseSize));
  const pages = paginate(layoutFlow(flow));

  // Build every PDF object in a number->body map, then serialize in order.
  const bodies = new Map();
  let next = 1;
  const catalogNum = next++; // 1
  const pagesNum = next++; // 2
  const fontNum = { F1: next++, F2: next++, F3: next++, F4: next++ }; // 3..6
  for (const ref of ["F1", "F2", "F3", "F4"]) {
    bodies.set(
      fontNum[ref],
      `<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_NAMES[ref]} /Encoding /WinAnsiEncoding >>`,
    );
  }
  const pageNums = [];
  for (const page of pages) {
    const pageNum = next++;
    const contentNum = next++;
    pageNums.push(pageNum);
    let stream = "BT\n";
    const annotNums = [];
    for (const el of page) {
      if (el.kind === "rule") {
        stream += "ET\n";
        const y = el.y.toFixed(2);
        stream += `0.75 w ${MARGIN} ${y} m ${PAGE_W - MARGIN} ${y} l S\nBT\n`;
        continue;
      }
      if (el.kind !== "line") continue;
      let x = MARGIN + el.indent;
      const spaceW = strWidth(" ", "F1", el.size);
      for (let i = 0; i < el.words.length; i++) {
        const w = el.words[i];
        stream += `/${w.font} ${w.size} Tf\n`;
        stream += `1 0 0 1 ${x.toFixed(2)} ${el.y.toFixed(2)} Tm\n`;
        stream += `(${encodeText(w.text)}) Tj\n`;
        const ww = strWidth(w.text, w.font, w.size);
        if (w.link) {
          const rect =
            [
              x.toFixed(2),
              (el.y - el.size * 0.25).toFixed(2),
              (x + ww).toFixed(2),
              (el.y + el.size * 0.75).toFixed(2),
            ].join(" ");
          const annotNum = next++;
          annotNums.push(annotNum);
          bodies.set(
            annotNum,
            `<< /Type /Annot /Subtype /Link /Rect [${rect}] /Border [0 0 0] /A << /S /URI /URI (${encodeText(w.link)}) >> >>`,
          );
        }
        x += ww;
        if (i < el.words.length - 1) x += spaceW;
      }
    }
    stream += "ET\n";
    bodies.set(
      contentNum,
      `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}endstream`,
    );
    const annots = annotNums.length
      ? " /Annots [" + annotNums.map((n) => `${n} 0 R`).join(" ") + "]"
      : "";
    bodies.set(
      pageNum,
      `<< /Type /Page /Parent ${pagesNum} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
        `/Resources << /Font << /F1 ${fontNum.F1} 0 R /F2 ${fontNum.F2} 0 R /F3 ${fontNum.F3} 0 R /F4 ${fontNum.F4} 0 R >> >> ` +
        `/Contents ${contentNum} 0 R${annots} >>`,
    );
  }
  bodies.set(catalogNum, `<< /Type /Catalog /Pages ${pagesNum} 0 R >>`);
  bodies.set(
    pagesNum,
    `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageNums.length} >>`,
  );

  let out = "%PDF-1.4\n";
  const maxObj = Math.max(...bodies.keys());
  const offsets = new Array(maxObj + 1).fill(0);
  for (let i = 1; i <= maxObj; i++) {
    offsets[i] = Buffer.byteLength(out, "latin1");
    out += `${i} 0 obj\n${bodies.get(i)}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${maxObj + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= maxObj; i++)
    out += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  out += `trailer\n<< /Size ${maxObj + 1} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

module.exports = { renderReportPdf };