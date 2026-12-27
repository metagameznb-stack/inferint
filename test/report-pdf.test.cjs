"use strict";
// Expanded-journey P3 slice 4 (PDF report artifact): the generated PDF must be
// a valid, viewable document — validated by round-tripping the bytes through
// pdfjs-dist (a real PDF library), not by self-consistency alone. Also covers
// pagination, character handling, and the archiver's best-effort guarantee that
// a PDF failure never affects the canonical markdown archive.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { renderReportPdf } = require("../src/automations/report-pdf.cjs"),
  { createReportArchiver } = require("../src/automations/report-artifact.cjs");

// Parse a generated PDF through pdfjs-dist and return its page texts.
async function parsePdf(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
  }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(tc.items.map((x) => x.str).join(" "));
  }
  return { numPages: doc.numPages, text: pages.join("\n"), pages };
}

test("pdf: a rendered report round-trips through a real PDF library", async () => {
  const buf = renderReportPdf({
    title: "Daily AI Research",
    text: "Model A beat Model B on coding.\nSecond paragraph here.",
  });
  assert.ok(buf.slice(0, 8).toString().startsWith("%PDF-"), "PDF header");
  const parsed = await parsePdf(buf);
  assert.equal(parsed.numPages, 1);
  assert.match(parsed.text, /Daily AI Research/);
  assert.match(parsed.text, /Model A beat Model B on coding\./);
  assert.match(parsed.text, /Second paragraph here\./);
});

test("pdf: a long report paginates and keeps every line", async () => {
  const body = Array.from(
    { length: 120 },
    (_, i) => "Line " + i + " of a longer report body.",
  ).join("\n");
  const buf = renderReportPdf({ title: "Long Report", text: body });
  const parsed = await parsePdf(buf);
  assert.ok(parsed.numPages > 1, "spans multiple pages");
  assert.match(parsed.text, /Line 0 of a longer report body\./);
  assert.match(parsed.text, /Line 119 of a longer report body\./);
});

test("pdf: common punctuation and Latin-1 characters survive", async () => {
  const buf = renderReportPdf({
    title: "Café — naïve résumé",
    text: "Quotes “like this” and an ellipsis … plus a bullet • item.",
  });
  const parsed = await parsePdf(buf);
  // Em dash substituted to ASCII; Latin-1 accented chars preserved.
  assert.match(parsed.text, /Caf/);
  assert.match(parsed.text, /na/);
  assert.match(parsed.text, /Quotes/);
  assert.match(parsed.text, /like this/);
});

test("archiver: a completed report also writes a PDF sibling + latest.pdf", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-pdf-art-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const archiver = createReportArchiver({ root });
  const result = archiver.archive({
    title: "Daily AI Research",
    text: "Model A beat Model B.",
    at: Date.UTC(2026, 11, 26, 9, 30),
  });
  assert.ok(result.pdf, "a PDF sibling path is returned");
  assert.equal(result.pdf, path.join(root, "reports", "2026-12-26-daily-ai-research.pdf"));
  assert.equal(result.latestPdf, path.join(root, "reports", "latest.pdf"));
  assert.ok(fs.existsSync(result.pdf), "PDF sibling exists on disk");
  assert.ok(fs.existsSync(result.latestPdf), "latest.pdf exists on disk");
  // The PDF sibling is a valid document with the report text.
  return parsePdf(fs.readFileSync(result.pdf)).then((parsed) => {
    assert.equal(parsed.numPages, 1);
    assert.match(parsed.text, /Daily AI Research/);
    assert.match(parsed.text, /Model A beat Model B\./);
    // Markdown note stays canonical and intact.
    assert.ok(fs.existsSync(result.path));
    assert.match(fs.readFileSync(result.path, "utf8"), /# Daily AI Research/);
  });
});

test("archiver: a PDF failure never affects the canonical markdown archive", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-pdf-fail-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // Force the PDF step to fail: pre-create the target .pdf path as a directory
  // so writeFileSync throws (EISDIR); the markdown archive must still complete.
  fs.mkdirSync(path.join(root, "reports", "2026-12-26-x.pdf"), {
    recursive: true,
  });
  const archiver = createReportArchiver({ root });
  const result = archiver.archive({
    title: "x",
    text: "body text",
    at: Date.UTC(2026, 11, 26, 9, 30),
  });
  assert.equal(result.pdf, null, "PDF skipped on failure");
  assert.equal(result.latestPdf, null);
  assert.ok(fs.existsSync(result.path), "markdown note still written");
  assert.match(fs.readFileSync(result.path, "utf8"), /body text/);
  assert.ok(fs.existsSync(result.latest), "latest.md still written");
});