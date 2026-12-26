"use strict";
// Expanded-journey P3: report dedup — detect + label stories that continue from
// a prior report (Hermes daily-briefing "dedup against the previous run").
const { test } = require("node:test"),
  assert = require("node:assert"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
  extractUrls,
  extractHeadings,
  continuationsAgainst,
} = require("../src/automations/report-dedup.cjs");
const {
  createReportArchiver,
} = require("../src/automations/report-artifact.cjs");

const tmpRoot = () =>
  fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "inferint-dedup-"));

test("extractUrls pulls unique, trimmed source URLs", () => {
  const urls = extractUrls(
    "See https://a.test/x and https://b.test/y, then https://a.test/x again.",
  );
  assert.deepEqual(urls.sort(), ["https://a.test/x", "https://b.test/y"]);
});

test("extractHeadings pulls lowercase markdown headings", () => {
  const h = extractHeadings("# Model A Beats B\n## Results\nplain line");
  assert.deepEqual(h.sort(), ["model a beats b", "results"]);
});

test("continuationsAgainst flags reused URLs and headings", () => {
  const prev = "# Daily Brief\nhttps://old.test/story\n",
    next =
      "# Daily Brief\nNew thing https://new.test/x\nhttps://old.test/story\n";
  const c = continuationsAgainst(next, [prev]);
  assert.equal(c.isContinuation, true);
  assert.deepEqual(c.urls, ["https://old.test/story"]);
  assert.deepEqual(c.headings, ["daily brief"]);
});

test("a wholly new report is not a continuation", () => {
  const c = continuationsAgainst("# Fresh\nhttps://new.test\n", [
    "# Old\nhttps://old.test\n",
  ]);
  assert.equal(c.isContinuation, false);
});

test("archiver annotates a continuing story in the note frontmatter", () => {
  const root = tmpRoot(),
    archiver = createReportArchiver({ root });
  archiver.archive({
    title: "Day 1",
    text: "Big news https://s.test/story",
    at: Date.UTC(2026, 11, 24),
  });
  const second = archiver.archive({
    title: "Day 2",
    text: "More https://s.test/story and fresh items",
    at: Date.UTC(2026, 11, 25),
  });
  const body = fs.readFileSync(second.path, "utf8");
  assert.match(body, /continues-urls: \["https:\/\/s\.test\/story"\]/);
  // a wholly fresh report gets no continuation annotation
  const fresh = archiver.archive({
    title: "Day 3",
    text: "Entirely new https://fresh.test/x",
    at: Date.UTC(2026, 11, 26),
  });
  assert.doesNotMatch(fs.readFileSync(fresh.path, "utf8"), /continues-urls:/);
});