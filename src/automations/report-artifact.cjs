"use strict";
// Expanded-journey P3 (deep research pipeline): the "archive a dated note"
// layer of the Hermes daily-briefing model. A completed report fire is persisted
// as a dated, frontmatter-tagged markdown artifact under the runtime root, with a
// canonical latest.md copy. Additive to automation custody — the sealed inbox
// output stays the authority; this is a browsable file copy, and a failure here
// must never affect fire settlement (callers wrap it best-effort).
const fs = require("node:fs"),
  path = require("node:path");

const pad = (n) => String(n).padStart(2, "0");
const utcDate = (at) => {
  const d = new Date(at);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const slugify = (title) => {
  const s = String(title == null ? "" : title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return s || "report";
};

function createReportArchiver({ root }) {
  if (typeof root !== "string" || !path.isAbsolute(root))
    throw Error("Report archiver needs an absolute data root");
  const dir = path.join(root, "reports");
  return {
    dir,
    archive({
      title,
      text,
      automationId = null,
      chatId = null,
      identity = null,
      at = Date.now(),
    }) {
      if (typeof text !== "string" || !text.trim())
        throw Error("Report artifact needs body text");
      // Optional identity tag (P3 slice 7): lets the benchmark-research feed
      // match an archived artifact to a live model/engine/hardware target without
      // parsing prose. Plain bounded object only; never carries credentials.
      let identityTag = null;
      if (identity && typeof identity === "object" && !Array.isArray(identity)) {
        const clean = {};
        for (const [k, v] of Object.entries(identity)) {
          if (typeof v === "string" && v.trim() && v.length <= 128) clean[k] = v.trim();
          if (Object.keys(clean).length >= 8) break;
        }
        if (Object.keys(clean).length) identityTag = clean;
      }
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const date = utcDate(at),
        slug = slugify(title);
      // Same-day repeats stay distinct notes; history is never overwritten.
      let file = path.join(dir, `${date}-${slug}.md`),
        n = 2;
      while (fs.existsSync(file))
        file = path.join(dir, `${date}-${slug}-${n++}.md`);
      // Best-effort dedup against the most recent prior notes (Hermes "dedup
      // against the previous run"): label continuing stories so reused sources
      // aren't passed off as new. Never blocks the archive.
      let continues = null;
      try {
        const prior = fs
          .readdirSync(dir)
          .filter((f) => f.endsWith(".md") && f !== "latest.md")
          .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
          .sort((a, b) => b.m - a.m)
          .slice(0, 3)
          .map((p) => fs.readFileSync(path.join(dir, p.f), "utf8"));
        if (prior.length)
          continues = require("./report-dedup.cjs").continuationsAgainst(
            text,
            prior,
          );
      } catch {}
      const heading =
          String(title == null || !String(title).trim() ? "Report" : title),
        body = [
          "---",
          "schema: inferint.report-artifact/1",
          `title: ${JSON.stringify(heading)}`,
          `date: ${date}`,
          automationId ? `automation: ${automationId}` : null,
          chatId ? `chat: ${chatId}` : null,
          identityTag ? `identity: ${JSON.stringify(identityTag)}` : null,
          continues && continues.isContinuation && continues.urls.length
            ? `continues-urls: ${JSON.stringify(continues.urls)}`
            : null,
          continues && continues.isContinuation && continues.headings.length
            ? `continues-headings: ${JSON.stringify(continues.headings)}`
            : null,
          "---",
          "",
          `# ${heading}`,
          "",
          text.trimEnd(),
          "",
        ]
          .filter((line) => line !== null)
          .join("\n");
      fs.writeFileSync(file, body, { mode: 0o600 });
      fs.writeFileSync(path.join(dir, "latest.md"), body, { mode: 0o600 });
      // Best-effort PDF sibling (P3 slice 4): a viewable copy of the same
      // report. The markdown note stays canonical; a PDF failure never affects
      // the archive (same posture as the dedup hook above).
      let pdf = null,
        latestPdf = null;
      try {
        const { renderReportPdf } = require("./report-pdf.cjs");
        const pdfBytes = renderReportPdf({ title: heading, text });
        const pdfFile = file.replace(/\.md$/, ".pdf");
        fs.writeFileSync(pdfFile, pdfBytes, { mode: 0o600 });
        latestPdf = path.join(dir, "latest.pdf");
        fs.writeFileSync(latestPdf, pdfBytes, { mode: 0o600 });
        pdf = pdfFile;
      } catch {}
      return {
        path: file,
        latest: path.join(dir, "latest.md"),
        pdf,
        latestPdf,
        date,
        slug,
      };
    },
  };
}
module.exports = { createReportArchiver, slugify, utcDate };