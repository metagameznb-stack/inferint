# Answer grounding setup

The first [live local-model run](RESULTS.md) is complete: 200 attempts with Qwen3.5-4B Q4_K_M, zero request errors and one reply-limit warning. Citation presence/formatting issues are recorded; independent semantic review is pending. The original frozen checker and separate delimiter-aware URL diagnostic are both retained.

The later [answer-source policy](../../ANSWER_GROUNDING.md) adds enabled-web/current-conversation fallback, supporting/challenging checks and explicit low-confidence provenance to the actual chat loop. The preserved replay below predates that policy and does not exercise it. See [behavior qualification](../../qualification-answer-grounding/verification.json); new real-model source-policy quality measurements remain pending.

The evaluator is ready for the accepted Qwen/general hybrid retrieval baseline. It replays the exact saved Brimstone excerpts into a local chat model with no answer key in the prompt. The dataset has **200 cases: 160 answerable and 40 evidence gaps**. Retrieval settings and saved benchmark results are preserved.

```powershell
npm run grounding:prepare
npm run grounding:run -- --base http://127.0.0.1:8082
npm run grounding:report -- RUN_DIRECTORY
```

The workspace dataset is already frozen at `.cache/memory-grounding/brimstone-v2`; preparation refuses to overwrite it, so proceed directly to the run command here. Start the chosen local chat model first. Use `--model EXACT_ID` if the endpoint offers multiple models.

The report checks citation URLs automatically and creates a human review packet for answer correctness, claim support and abstention. Final semantic scores remain pending until independent review. The setup tests use controlled responses, including deliberately unsupported answers with valid links; they are not real-model quality results. See [setup verification](setup-verification.json).

For the completed run, the supplemental diagnostic is `node scripts/report-memory-grounding-links.cjs .cache/memory-grounding/live-run-01/answers`. It excludes bare-URL Markdown delimiters from source identity checks while preserving wrong sources, offsets and literal link hrefs as invalid. This is a separately tested post-run diagnostic; it does not change the frozen evaluator or claim semantic support.

Read the [protocol and commands](PROTOCOL.md), [fixed grounding instruction](prompt.txt) and [review rubric](rubric.json). This evaluates the answer stage on an exposed question set; live model-directed search and GPU contention are separate work.
