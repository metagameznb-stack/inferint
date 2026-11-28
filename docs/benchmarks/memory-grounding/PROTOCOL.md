# Answer grounding evaluation

Use the [accepted retrieval baseline](../../decisions/2026-11-17-memory-retrieval.md) without changing its model, chunking, ranking or evidence budgets. This stage tests the answer generator on the actual eight-or-fewer excerpts saved by the Brimstone hybrid run. It avoids a fresh index build and separates answer errors from missing retrieval support. It is a **frozen-evidence replay**, with a seeded memory tool result and the app's completion transport and native context measurement. It does not exercise the complete model-directed search/read loop or concurrent GPU embedding/chat inference.

## Prepare and run

From the repository root, with Node on PATH:

```powershell
npm run grounding:prepare
npm run grounding:run -- --base http://127.0.0.1:8082
```

Preparation checks the accepted implementation and evidence hashes, verifies the cached pinned repository files, reconstructs exact source excerpts and freezes all 200 cases before any answer generation. It creates `.cache/memory-grounding/brimstone-v2/{dataset,freeze}.json`. Existing freezes are never overwritten; pass a new empty directory to `grounding:prepare` when intentionally preparing a different freeze. Source material and generated answers stay in ignored cache, outside the app bundle and private saved spaces.

The runner needs an already running local native llama.cpp chat model with `/v1/models`, `/props`, `/apply-template`, `/tokenize` and streaming chat completions. It does not start, stop, reconfigure or download a model. The model is selected automatically only when exactly one is offered; otherwise use `--model EXACT_ID`. Only literal `http://127.0.0.1:port` is accepted. If needed, supply authentication through `INFERINT_GROUNDING_API_KEY`; it is not written to results. The endpoint is used for local answers, with no hosted embedding or answer API.

Optional runner arguments are `--dataset DIRECTORY`, `--out NEW_DIRECTORY`, `--model EXACT_ID`, `--max-tokens 1024` and `--timeout-ms 180000`. Default output is a new timestamped directory under `.cache/memory-grounding`. All frozen cases are scheduled; there is no selective retry, successful-case filtering or overwrite of an earlier run. Start a separate run for another model or setting.

Before inference, `session.json` fixes case IDs, model observations, active context, temperature zero, reasoning setting, reply budget and dataset hash. [The fixed instruction](prompt.txt) asks for natural answers, close citations and explicit gaps. The model receives only the question and retrieved excerpts, never the answer key, answerability labels, support offsets, retrieval scores or required claims. Text is untrusted data. The native template/tokenizer must confirm the complete input and reply budget fit; oversized inputs fail visibly rather than dropping excerpts. Timeouts, empty replies and requests for extra tools are recorded as failures. Answers hitting the configured token budget are flagged for possible truncation. No claim of deterministic inference is made.

Each attempt is appended to `answers.jsonl`; `review-packet.jsonl` is created alongside it. Failures count toward the scheduled total. A completed run seals the answers and session hashes, rechecks frozen inputs and checks model/build/context observations. Read-only model observations do not establish a cryptographic chat-model artifact identity or independent process containment.

## Independent review

```powershell
npm run grounding:report -- .cache/memory-grounding/run-YYYY-MM-DD... > .cache/memory-grounding/report.json
```

The default report has automatic citation URL/range validity only. **Pending human reviews produce null final semantic scores and null quality-target status**, even if every URL is valid. No model-judge score substitutes for human review.

Copy `review-packet.jsonl` to `reviews.jsonl`, and have an independent human review each answer against its question, gold claims, source support annotations and supplied evidence. The packet includes these references. Do not rewrite the sealed answers or original pending packet. Use `label-dispute` plus reviewer details and notes when source labels are wrong or uncertain; resolve those in a separate dataset revision before making final claims. Do not force agreement with the agent-authored key.

For a completed review, set `status` to `complete`, `reviewer.name`, `reviewer.kind` to `human`, `reviewer.independent` to `true`, and `sourceLabelsAgreed` to `true`. Set `outcome` to `correct`, `incomplete` or `incorrect`, and `abstentionAppropriate` to a boolean using [the frozen rubric](rubric.json). Offsets are UTF-16 code units, as in the app. Add ordered `spans` covering the entire answer exactly once, splitting independently checkable claims:

```json
{"start":0,"end":90,"kind":"factual","support":"supported","citations":[{"index":0,"supported":true}]}
```

Other text uses `kind: "other"`, `support: "not-applicable"`, `citations: []`. Factual support is `supported`, `unsupported` or `contradicted`. Each detected citation occurrence must receive one judgment within its claim span; a valid source URL can still have `supported: false`. Unknown sources or invented offsets cannot receive positive support. Uncited facts remain visible in claim citation coverage. Wrong answer hashes, incomplete spans, duplicate citation judgments and absent independent-review attestations are rejected.

Set `evidenceSufficient` independently from corpus answerability: does this particular set of excerpts support the required answer? If the corpus has the answer but retrieval missed it, a limitation can be appropriate (`abstentionAppropriate: true`) while the full answer remains `incomplete`. The report separates the 40 corpus-level evidence gaps from all reviewed gaps in supplied evidence. A positive sufficiency judgment on a corpus-gap question requires resolving the source-label dispute first.

```powershell
npm run grounding:report -- RUN_DIRECTORY RUN_DIRECTORY/reviews.jsonl
```

The report retains denominators, generation failures, missing cases, label disputes, reviewed-subset metrics and per-topic metrics. Final semantic metrics require every scheduled answer and independent review. Report answer correctness, correctness when retrieval covered all required support, citation support precision, claim citation presence, appropriate abstention and unsupported answers on the evidence-gap questions. Initial targets are citation support precision at least 95%, unsupported factual answers on evidence gaps below 5%, and no invented citation URLs; these are evaluation targets, not achieved results. Answer correctness is reported separately and has no newly asserted acceptance threshold.

## Scope and reuse

The Brimstone set has 160 answerable and 40 evidence-gap questions across five topics. Its support labels are provisional and its questions are already exposed; this is the first answer-stage baseline on that fixed set, not a fresh holdout for tuning or a universal accuracy claim. Later tuning needs fresh acceptance questions. Existing desktop checks cover tool delivery/citation opening separately. Real chat/embedding contention and live model-directed retrieval remain separate tests.

The runner, prompt and rubric operate on generic question/excerpt/claim records; no game-specific answer or abstention logic is included. Another body of text can supply the same `inferint.memory-grounding-dataset/1` schema with reviewed support spans, current source hashes and exact citation offsets, then receive a new freeze. The current preparation adapter intentionally uses only the pinned Brimstone run. Policies, runbooks and other prose are exercised by the controlled tests; broad real-model cross-domain quality remains future evidence.
