# Automatic browser assistance candidate 0.39.0

Scope: selected-page watching, completion detection and automatic continuation of
the original research conversation. Production remains 0.38.0; this candidate has
not been promoted.

The full-app automatic fixture passed: a real renderer page changed from a
challenge to an article, one bounded candidate was accepted, the original
conversation continued without a second Share/Resume click, and duplicate resume
was rejected. The existing manual flow also passed. These fixtures use actual
main/preload/renderer, utility process, encrypted uploads and queued web results.
The protected website, model and Chrome message transport are simulated. Four
model requests include the existing answer-grounding round; this is one research
continuation, not four continuation attempts.

See [automatic app](auto-app.json), [DOM watcher](auto-dom.json),
[manual fallback](manual-app.json), and [design/research](../plans/2026-11-28-web-assistance.md).
Test/build/integrity receipts are recorded alongside this report.

- Full native Windows regression: **938/938 passed** ([log](tests-full.log)).
- Focused web/extension/continuation checks: **37/37 passed** ([log](tests-focused.log)).
- Candidate build passed; 272 source files and eight schemas match its archive
  ([receipt](source-check.json)); all 519 resource pins match
  ([receipt](resource-integrity.json)).
- Isolated packaged startup passed with no renderer errors and bridge/runtime
  available ([receipt](packaged-smoke.json)).

Limits: paired Chrome/Edge helper and one Watch click per requested page; 15-minute
grant, four watched tabs, fixed page/evidence budgets; no CAPTCHA solving or
credential extraction. Cross-origin login requires re-arming. Preview jobs and
changed conversation/model/endpoint/account remain explicit review paths. Restart
requests lost session-only evidence again and does not replay consumed claims.
Real browser installation and live protected-site/account qualification remain open.
