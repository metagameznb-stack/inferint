# Qwen local memory setup

**Accepted baseline (2026-11-17):** Qwen3 Embedding 0.6B Q8 and the current general hybrid retrieval configuration are locked in for this tuning round. See [the decision and exact freeze](decisions/2026-11-17-memory-retrieval.md).

The source preview now prefers **Qwen3 Embedding 0.6B Q8**, using full 1,024-dimensional vectors. It uses no hosted embedding API. Open **Memory → Semantic retrieval → Start Qwen and probe**, then explicitly **Build new generation → Use this generation**. Conversations must still select their Memory Spaces.

The current workspace has the model and CPU runtime staged. Launch with `Start-Inferint-Source.ps1`. GPU mode is configured to use `E:\agent\llama.cpp\b11960-cuda13.4\llama-server.exe`; another installation must be selected through **Choose GPU runtime** and match the pinned build. CPU is an explicit alternative. Startup failures do not switch modes.

## Model and recipe

- Publisher: [Qwen/Qwen3-Embedding-0.6B-GGUF](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF), revision `370f27d7550e0def9b39c1f16d3fbaa13aa67728`.
- File: `Qwen3-Embedding-0.6B-Q8_0.gguf`, 639,150,592 bytes, SHA-256 `06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439`.
- Last-token pooling, 1,024 dimensions, normalized float32 cosine vectors. App input budget: 2,048 tokens including instructions and special tokens. This is an app resource bound, not the publisher's maximum context.
- Query prefix: `Instruct: Given a web search query, retrieve relevant passages that answer the query` followed by a newline and `Query:`. Documents have no prefix. Tokenization includes the model's special tokens.

The model plus portable CPU runtime adds approximately **667 MB of uncompressed payload**. GPU mode uses a separately installed CUDA runtime; the roughly 754 MB GPU runtime from the benchmark is not included in the bundle. Qwen scored 76.29 nDCG@10 on the project's public comparison, versus 72.23 for BGE Q8. See [benchmark scope and results](benchmarks/embedding-footprint/challengers/RESULTS.md). These results do not measure generated answer correctness.

## Preparing another checkout

Provision the exact publisher model and tested llama.cpp b11960 runtime before staging. The staging script verifies hashes against [the immutable inventory](../src/memory/qwen-model.json); it performs no network download. The portable CPU subset was extracted from the tested b11960 CUDA 13.4 installation and contains only the files listed under `cpuFiles`, with GPU libraries omitted and CPU mode forced. A different official CPU archive is not assumed to have matching hashes. Copy the listed files from the pinned installation into the CPU subset directory. The GPU selection requires all files listed under `gpuFiles`; unrelated DLLs in that directory are rejected.

```powershell
npm run prepare:embeddings -- --model 'C:\models\Qwen3-Embedding-0.6B-Q8_0.gguf' --cpu-runtime 'C:\runtimes\llama-cpu-min' --gpu-runtime 'C:\runtimes\b11960-cuda13.4\llama-server.exe'
```

Omit `--gpu-runtime` for a CPU-only checkout without the benchmark cache. Model and CPU runtime defaults use the existing benchmark cache. The bundle is written to `.cache/qwen-memory/bundle`, with model notices and runtime licenses. A development-only GPU path is written outside that bundle. Release packaging stages the assets through `predist` and copies only the bundle to `resources/embeddings/qwen3`; it does not copy local runtime settings or credentials.

Qwen's model card declares Apache-2.0; llama.cpp uses MIT. Retained notices are in [resources/embeddings/qwen/notices](../resources/embeddings/qwen/notices), and the CPU bundle retains its OpenMP notice. The publisher model card is a pinned snapshot. CUDA drivers/libraries are not redistributed by this feature.

## Operation and limits

Starting Qwen verifies its model and runtime, launches a hidden owned process on literal IPv4 loopback with a protected local API key, then probes public text. It does not ingest sources or activate retrieval. Stop it before switching compute modes. After restarting the app, start Qwen explicitly; compatible profiles and existing generations are reused. CPU and GPU runtime paths form separate profiles, so switching requires building and activating a generation for that profile. Changing models also requires a separate index generation.

Background GPU indexing pauses during active chat and requires explicit resume after the reply. Interactive embeddings may still compete with chat, and Qwen remains loaded until stopped. The raw embedding benchmark timing excludes the app's process identity and behavior checks; it is not an end-to-end search latency claim. Low-VRAM and concurrent chat throughput are not qualified.

The app closes its owned server on stop, memory revocation and normal quit. Independent crash containment is not yet qualified. See [semantic behavior, recovery and bounds](TOPIC_MEMORY_SEMANTIC.md) and [qualification evidence](qualification-qwen-memory/README.md).
