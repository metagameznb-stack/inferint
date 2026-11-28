# Live inference optimization lab

Updated: 2026-11-23T18:33:13.693Z

These are hardware-specific, concurrency-one experiments using existing local models and isolated runner ports. A screening maximum is not a certified winner. No installed desktop profile was changed and no configuration was automatically staged or applied to production.

The three server products are llama.cpp, Ollama and LM Studio; their tested backends share llama.cpp lineage. This is adapter/product coverage, not three independent kernel implementations. vLLM, SGLang and Halogen are not qualified by these Windows/NVIDIA measurements. The existing large Strata model was excluded from this first matrix because its previous logs showed extreme VRAM pressure and its full host allocation was not calibrated against the conservative RAM reserve.

## Resource policy and observed headroom

Preflight reserves: 3 GiB GPU memory, 24 GiB physical RAM and 8 GiB disk. A fresh check precedes launches, control transactions and samples; a background monitor samples every 1.5 seconds. Proposed weight, KV and workspace growth is conservatively budgeted. This reduces risk; sampled telemetry cannot guarantee that no transient allocation can fail.

Observed across 4659 telemetry snapshots: minimum free VRAM 4.04 GiB; minimum free RAM 71.76 GiB; maximum GPU temperature 65 °C.

## Measurements

Decode is engine-native where the server reports timings; otherwise it is client-visible streaming throughput derived from the server token count. Prefill is native where available; otherwise it is effective input tokens divided by client-visible TTFT, which includes transport/scheduling and possibly reasoning. These definitions are recorded per sample and must not be compared as identical metrics across engines. Warmups are excluded. Shared template prefixes can remain cached; cached-token counts are retained. These are warm-service measurements, not certified cold-prefill measurements. The separate capacity probes disable prompt caching.

| Server | Model | Configuration | Decode tok/s | TTFT short / long ms | Prefill tok/s | Quality smoke |
|---|---|---|---:|---:|---:|---|
| llama.cpp | qwen35-08b (dense) | baseline | 409.2 | 48.4 / 166.4 | 10282.2 | FAIL |
| llama.cpp | qwen35-08b (dense) | context-2048 | 410.7 | 48.3 / 163.3 | 10461.4 | FAIL |
| llama.cpp | qwen35-08b (dense) | kv-q8 | 390.6 | 47.5 / 167.2 | 10224.7 | FAIL |
| llama.cpp | qwen35-08b (dense) | prefill-512 | 410.2 | 48.7 / 116.6 | 15272.8 | FAIL |
| llama.cpp | qwen35-08b (dense) | ngram | 400.9 | 48.3 / 167.6 | 10400.0 | FAIL |
| llama.cpp | qwen35-4b (dense) | baseline | 181.0 | 90.9 / 306.9 | 5601.1 | pass |
| llama.cpp | qwen35-4b (dense) | context-2048 | 181.6 | 88.5 / 301.9 | 5702.0 | pass |
| llama.cpp | qwen35-4b (dense) | kv-q8 | 173.8 | 89.0 / 306.6 | 5561.6 | pass |
| llama.cpp | qwen35-4b (dense) | prefill-512 | 182.8 | 89.1 / 248.9 | 7046.0 | pass |
| llama.cpp | qwen35-4b (dense) | ngram | 180.6 | 90.6 / 296.5 | 5814.1 | pass |
| llama.cpp | gpt-oss-20b (moe) | baseline | 32.2 | 991.5 / 4312.6 | 336.8 | pass |
| llama.cpp | gpt-oss-20b (moe) | context-2048 | 31.9 | 991.9 / 4335.4 | 330.2 | pass |
| llama.cpp | gpt-oss-20b (moe) | kv-q8 | 31.7 | 1006.8 / 4417.7 | 326.5 | pass |
| llama.cpp | gpt-oss-20b (moe) | prefill-512 | 31.6 | 1010.4 / 2870.6 | 577.5 | pass |
| llama.cpp | gpt-oss-20b (moe) | ngram | 31.9 | 961.5 / 4291.6 | 334.1 | pass |
| llama.cpp | gpt-oss-20b (moe) | offload-18 | 38.2 | 827.3 / 3536.3 | 409.4 | pass |

A–B–A confirmation (llama.cpp/gpt-oss-20b): `{"decode":{"status":"candidate","gain":0.1838716728940386,"ttftRegression":-0.17480131769099305,"prefillRegression":-0.2070935928018951,"dispersion":0.008282135908223997,"before":{"decodeTps":32.22139933392412,"ttftMs":984.297499999986,"prefillTps":118.64210176049812,"wallMs":8415.42564999999},"candidate":{"decodeTps":38.14600193243961,"ttftMs":812.2410000000382,"prefillTps":145.7344429407604,"wallMs":7095.780550000025},"after":{"decodeTps":32.19849859423409,"ttftMs":993.8516999999993,"prefillTps":120.73168460987593,"wallMs":8443.314849999966},"qualification":false},"prefill":{"status":"candidate","gain":0.2037632839838981,"ttftRegression":-0.17819474537137303,"prefillRegression":-0.2159688185054658,"dispersion":0.01176871692897991,"before":{"decodeTps":30.04190922831596,"ttftMs":4301.293500000029,"prefillTps":334.6232391709614,"wallMs":12032.970300000045},"candidate":{"decodeTps":36.16334730982379,"ttftMs":3534.825599999982,"prefillTps":410.3821229435065,"wallMs":9940.688049999997},"after":{"decodeTps":30.01403738340705,"ttftMs":4312.659650000045,"prefillTps":337.4939527215038,"wallMs":11993.859699999914},"qualification":false}}`

| ollama | qwen35-08b (dense) | baseline | 418.3 | 54.1 / 132.1 | 13973.2 | FAIL |
| ollama | qwen35-08b (dense) | context-2048 | 420.4 | 55.0 / 125.9 | 15495.0 | FAIL |
| ollama | qwen35-08b (dense) | kv-q8 | 390.2 | 52.7 / 124.9 | 14904.8 | FAIL |
| ollama | qwen35-08b (dense) | prefill-512 | 415.6 | 54.9 / 99.2 | 19810.1 | FAIL |
| ollama | qwen35-4b (dense) | baseline | 184.8 | 96.0 / 252.7 | 7146.1 | FAIL |
| ollama | qwen35-4b (dense) | context-2048 | 185.9 | 97.0 / 255.7 | 7049.5 | FAIL |
| ollama | qwen35-4b (dense) | kv-q8 | 180.8 | 90.6 / 259.1 | 6876.7 | pass |
| ollama | qwen35-4b (dense) | prefill-512 | 185.8 | 97.5 / 231.6 | 7923.9 | FAIL |
| ollama | gpt-oss-20b (moe) | baseline | 32.0 | 908.8 / 2396.4 | 786.2 | pass |
| ollama | gpt-oss-20b (moe) | context-2048 | 32.3 | 919.1 / 2386.5 | 790.2 | pass |
| ollama | gpt-oss-20b (moe) | kv-q8 | 32.2 | 915.7 / 2430.6 | 791.7 | pass |
| ollama | gpt-oss-20b (moe) | prefill-512 | 32.3 | 913.3 / 1895.6 | 1169.7 | pass |
| ollama | gpt-oss-20b (moe) | offload-18 | 38.5 | 749.7 / 1971.0 | 958.6 | pass |

A–B–A confirmation (ollama/gpt-oss-20b): `{"decode":{"status":"candidate","gain":0.19667632612158026,"ttftRegression":-0.16874454421495044,"prefillRegression":-0.23144870805178686,"dispersion":0.007577439231306433,"before":{"decodeTps":32.08431985645946,"ttftMs":898.4728999999934,"prefillTps":296.6012929095606,"wallMs":8398.687649999978},"candidate":{"decodeTps":38.46732562312967,"ttftMs":746.8605000000098,"prefillTps":368.18279172102257,"wallMs":6996.864100000006},"after":{"decodeTps":32.14513798213257,"ttftMs":912.8642499999842,"prefillTps":298.98345689403993,"wallMs":8383.152449999994},"qualification":false},"prefill":{"status":"candidate","gain":0.2171610681230023,"ttftRegression":-0.17513477819089773,"prefillRegression":-0.22031881730485137,"dispersion":0.009692789623855868,"before":{"decodeTps":29.837044242810087,"ttftMs":2394.9535000000033,"prefillTps":786.7913659243811,"wallMs":10166.6728},"candidate":{"decodeTps":36.41386490083204,"ttftMs":1975.5138499999885,"prefillTps":960.1363091305093,"wallMs":8343.585550000076},"after":{"decodeTps":29.917047015795756,"ttftMs":2417.3486000000266,"prefillTps":785.9200804782163,"wallMs":10124.41764999996},"qualification":false}}`

| lmstudio | qwen35-08b (dense) | baseline | 326.9 | 45.7 / 122.0 | 12827.6 | FAIL |
| lmstudio | qwen35-08b (dense) | context-2048 | 323.2 | 46.0 / 117.6 | 13304.2 | FAIL |
| lmstudio | qwen35-08b (dense) | prefill-512 | 325.3 | 44.7 / 96.4 | 16240.9 | FAIL |
| lmstudio | qwen35-4b (dense) | baseline | 158.7 | 73.3 / 247.9 | 6313.0 | pass |
| lmstudio | qwen35-4b (dense) | context-2048 | 158.2 | 73.2 / 248.5 | 6296.9 | pass |
| lmstudio | qwen35-4b (dense) | prefill-512 | 158.8 | 74.2 / 224.0 | 6986.0 | pass |
| lmstudio | gpt-oss-20b (moe) | baseline (768-token budget) | 30.9 | 7385.4 / 9559.8 | 128.5 | pass |
| lmstudio | gpt-oss-20b (moe) | context-2048 (768-token budget) | 30.7 | 7350.3 / 9354.0 | 131.3 | pass |
| lmstudio | gpt-oss-20b (moe) | offload-18 (768-token budget) | 36.9 | 6054.1 / 7015.1 | 175.1 | pass |

Confirmation deferred (lmstudio/gpt-oss-20b): Screening only: native reasoning-off is rejected for this model, generation budget differs from the common 256-token pilot, and reasoning control remains unverified.


## Supplemental speculation, placement and restoration

| Model / server | Configuration | State | Decode tok/s | TTFT ms | Exact output agreement with control |
|---|---|---|---:|---:|---|
| qwen35-08b | supplement-control | completed | 411.5 | 49.3 | 6/6 |
| qwen35-08b | mtp-3 | completed | 342.2 | 53.2 | 0/6 |
| qwen35-4b | supplement-control | completed | 183.4 | 89.5 | 6/6 |
| qwen35-4b | draft-simple-3 | completed | 47.3 | 133.2 | 1/6 |
| gpt-oss-20b | supplement-control | completed | 31.8 | 1016.9 | 6/6 |
| gpt-oss-20b | offload-20 | completed | 50.0 | 647.0 | 0/6 |
| qwen35-4b / ollama | lifecycle-restore | completed | — | — | — |
| qwen35-4b / lmstudio | lifecycle-restore | completed | — | — | — |

Exact agreement is only a check on these fixed prompts. A speed gain with divergent output is not established as lossless. Lifecycle recall artifacts distinguish unchanged/reopened durable history from the model’s ability to repeat a saved identifier.


## Exact-token context checks (llama.cpp only)

| Model | Allocated context | State | Accepted without truncation | Raw exact / final-channel exact retrieval |
|---|---:|---|---|---|
| qwen35-08b | 4096 | completed | 3/3 | 3/3 / 3/3 |
| qwen35-08b | 8192 | completed | 3/3 | 3/3 / 3/3 |
| qwen35-08b | 16384 | completed | 3/3 | 3/3 / 3/3 |
| qwen35-4b | 4096 | completed | 3/3 | 3/3 / 3/3 |
| qwen35-4b | 8192 | completed | 3/3 | 3/3 / 3/3 |
| qwen35-4b | 16384 | completed | 3/3 | 3/3 / 3/3 |
| gpt-oss-20b | 4096 | completed | 3/3 | 0/3 / 3/3 |
| gpt-oss-20b | 8192 | completed | 3/3 | 0/3 / 2/3 |
| gpt-oss-20b | 16384 | completed | 3/3 | 0/3 / 3/3 |

Requests use the server’s chat-template/tokenizer, target at least 90% of capacity minus a 256-token allowance, reserve 128 output tokens and disable prompt caching. Verification codes appear at 5%, 50% and 90% document depth. Native GPT-OSS completions include Harmony analysis/final framing: raw exact-match and the separately parsed final-channel exact-match are both reported, rather than interpreting a formatting difference as lost context. Raw completions and exact token counts remain in capacity.json. This does not certify other servers, concurrency, or every long-context task.


## Longer-conversation speculation experiment

The same Qwen 0.8B artifact is tested with real tokenized multi-turn histories at roughly 80% of allocated context. Workloads separate a novel prose answer from reuse of repeated Python templates. Controls, MTP and n-gram arms receive identical token IDs. Native prefix caching is disabled to isolate speculation. Each arm excludes a warmup and retains three measured repetitions per workload; these are screening comparisons.

| Context | Arm | Workload | Input / cached tokens | Decode tok/s | TTFT ms | Draft acceptance | Exact code-copy trials |
|---:|---|---|---:|---:|---:|---:|---|
| 8192 | control-before | novel-prose | 6417 / 0 | 394.9 | 371.6 | — | — |
| 8192 | control-before | copy-code | 6480 / 0 | 396.2 | 376.5 | — | 3/3 |
| 8192 | mtp | novel-prose | 6417 / 0 | 325.9 | 481.3 | 39.4% | — |
| 8192 | mtp | copy-code | 6480 / 0 | 555.9 | 473.7 | 100.0% | 3/3 |
| 8192 | control-after | novel-prose | 6417 / 0 | 395.9 | 375.4 | — | — |
| 8192 | control-after | copy-code | 6480 / 0 | 394.1 | 388.6 | — | 3/3 |
| 8192 | ngram | novel-prose | 6417 / 0 | 388.4 | 381.1 | — | — |
| 8192 | ngram | copy-code | 6480 / 0 | 842.4 | 376.4 | 82.1% | 3/3 |
| 32768 | control-before | novel-prose | 26081 / 0 | 348.5 | 1475.1 | — | — |
| 32768 | control-before | copy-code | 26162 / 0 | 347.8 | 1501.5 | — | 3/3 |
| 32768 | mtp | novel-prose | 26081 / 0 | 323.3 | 1995.8 | 47.5% | — |
| 32768 | mtp | copy-code | 26162 / 0 | 508.2 | 2067.4 | 100.0% | 3/3 |
| 32768 | control-after | novel-prose | 26081 / 0 | 348.4 | 1467.6 | — | — |
| 32768 | control-after | copy-code | 26162 / 0 | 348.3 | 1492.2 | — | 3/3 |
| 32768 | ngram | novel-prose | 26081 / 0 | 338.2 | 1474.0 | — | — |
| 32768 | ngram | copy-code | 26162 / 0 | 838.3 | 1478.5 | 82.1% | 3/3 |
| 65536 | control-before | novel-prose | 52276 / 0 | 302.9 | 3380.3 | — | — |
| 65536 | control-before | copy-code | 52326 / 0 | 298.5 | 3360.5 | — | 3/3 |
| 65536 | mtp | novel-prose | 52276 / 0 | 258.7 | 4677.2 | 36.6% | — |
| 65536 | mtp | copy-code | 52326 / 0 | 447.7 | 4757.6 | 100.0% | 3/3 |
| 65536 | control-after | novel-prose | 52276 / 0 | 303.7 | 3412.5 | — | — |
| 65536 | control-after | copy-code | 52326 / 0 | 303.8 | 3352.2 | — | 3/3 |
| 65536 | ngram | novel-prose | 52276 / 0 | 291.7 | 3402.4 | — | — |
| 65536 | ngram | copy-code | 52326 / 0 | 758.7 | 3419.8 | 82.1% | 3/3 |

Longer history alone does not establish a speculation gain. Interpret measured acceptance, end-to-end latency, prompt processing, output agreement and headroom together. N-gram prompt reuse and learned MTP drafting are separate mechanisms. Raw samples and comparisons are in long-speculation.json.


## Warm cached-history speculation

The same Qwen 0.8B artifact is tested with real tokenized multi-turn histories at roughly 80% of allocated context. Workloads separate a novel prose answer from reuse of repeated Python templates. Controls, MTP and n-gram arms receive identical token IDs. Each workload is primed independently; measured requests must confirm at least 90% of the input came from the native prefix cache. Each arm excludes a warmup and retains three measured repetitions per workload; these are screening comparisons.

| Context | Arm | Workload | Input / cached tokens | Decode tok/s | TTFT ms | Draft acceptance | Exact code-copy trials |
|---:|---|---|---:|---:|---:|---:|---|
| 65536 | control-before | novel-prose | 52276 / 52272 | 298.4 | 45.5 | — | — |
| 65536 | control-before | copy-code | 52326 / 52322 | 297.8 | 45.3 | — | 3/3 |
| 65536 | mtp | novel-prose | 52276 / 52272 | 251.7 | 46.2 | 36.1% | — |
| 65536 | mtp | copy-code | 52326 / 52322 | 442.3 | 46.3 | 100.0% | 3/3 |
| 65536 | control-after | novel-prose | 52276 / 52272 | 302.7 | 44.9 | — | — |
| 65536 | control-after | copy-code | 52326 / 52322 | 300.3 | 44.9 | — | 3/3 |
| 65536 | ngram | novel-prose | 52276 / 52272 | 287.4 | 44.9 | — | — |
| 65536 | ngram | copy-code | 52326 / 52322 | 803.3 | 44.9 | 82.1% | 3/3 |

Longer history alone does not establish a speculation gain. Interpret measured acceptance, end-to-end latency, prompt processing, output agreement and headroom together. N-gram prompt reuse and learned MTP drafting are separate mechanisms. Raw samples and comparisons are in long-speculation.json.


## Live native staging checks

- llama.cpp: passed; persisted/reopened draft 5cad9f57-da76-43ec-a50d-10ae03b6c91e; runtime unchanged true; apply available false.
- ollama: passed; persisted/reopened draft ec61352c-37cd-4813-a998-8c8c136a2ad2; runtime unchanged true; apply available false.
- lmstudio: passed; persisted/reopened draft f4bed05d-50b1-44de-babe-db02d69fa4a4; runtime unchanged true; apply available false.

These are private lab drafts. Staging an arbitrary native value is distinct from executable, verified control.


## Interpretation and limits

- Three screening repetitions per workload/configuration; six repetitions in each A–B–A group only for prospective decode winners. Protected TTFT and prefill gates can reject a faster decode result. Missing checks remain unqualified.
- LM Studio/GPT-OSS exhausted the common 256-token budget in reasoning without an answer. Its separate rerun reserves 768 tokens and is explicitly labelled; do not compare its workload budget with the 256-token cells as identical. The native API rejected reasoning-off for this model. The pilot also found and fixed LM Studio’s string `reasoning` response-field handling in the shared harness client.
- Arithmetic is a small quality smoke, not a model-quality benchmark. Its sampling policy is recorded by the runner script version; older smoke calls used runner defaults. No broad accuracy, full-context retrieval or concurrency qualification follows from a pass.
- Requested GPU layer counts and configured KV types are not proof of effective execution. Consult discovery reports and native logs for observed allocation, placement and warnings.
- Models are existing quantizations. This run does not manufacture a lower-bit weight quantization and call it equivalent quality.
- YaRN is applicable to context extension, not a general decode-speed switch. Avoid artificial extension beyond the workload requirement and trained context. Existing model-native scaling is preserved.
- Memory-mapped weights exercise disk-backed loading; cached RAM access is not evidence of sustained SSD expert offload. Storage media were not benchmarked as an expert-streaming tier.
- MTP/draft speculation requires compatible model weights, tokenizer and engine support. Unsupported experiments must remain explicit failures rather than silently falling back.
- Shared Inferint discovery, chat, generation controls, checkpointed lifecycle transactions, observed state and restoration artifacts live beside each configuration. Native flags launched by this lab are separate from a production adapter’s ability to apply arbitrary settings.

## Evidence and reuse

`inventory.json` records hardware and model file identity; `telemetry.jsonl` preserves resource observations; `samples.jsonl` preserves token counts, hashes, timing definitions, configuration and raw server timings; `report.json` retains completed, failed and interrupted attempts. Per-configuration directories contain native logs, discovery, quality and harness transaction checkpoints. These records support later calibration; persistent user-hardware learning and the desktop Optimize workflow remain separate work.

Official references: [llama.cpp b11960](https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md), [Ollama memory/KV configuration](https://docs.ollama.com/faq), [Ollama model creation](https://docs.ollama.com/api/create), [LM Studio loading](https://lmstudio.ai/docs/developer/rest/load).
