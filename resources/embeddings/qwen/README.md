# Qwen bundle notices

These checked-in notices are copied beside the pinned model by `scripts/prepare-qwen-memory.cjs`.

- `notices/Qwen-model-card.md`: publisher card from `Qwen/Qwen3-Embedding-0.6B-GGUF`, revision `370f27d7550e0def9b39c1f16d3fbaa13aa67728`; model declares Apache-2.0.
- `notices/Apache-2.0.txt`: https://www.apache.org/licenses/LICENSE-2.0.txt
- `notices/llama.cpp-LICENSE.txt`: https://raw.githubusercontent.com/ggml-org/llama.cpp/8642541b2/LICENSE

The CPU runtime's pinned `LICENSE-LLVM-OpenMP` is included with its runtime files. The model is an unmodified official Q8 GGUF. The app does not bundle the GPU runtime or system CUDA drivers. See `src/memory/qwen-model.json` for exact runtime/model hashes and `docs/QWEN_MEMORY.md` for preparation and scope.
