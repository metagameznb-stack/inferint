# Local reranker redistribution review

Checked 2026-11-16 against publisher model cards and repository licenses. These conclusions concern the named revisions/artifacts, not every model with a similar name.

| Candidate | Published terms | Bundling assessment |
|---|---|---|
| BAAI BGE-small-en-v1.5 | MIT model declaration; the tested Q8 GGUF is derived from the pinned F16 artifact | Suitable with MIT copyright/license notices and artifact attribution retained. |
| cross-encoder/ms-marco-TinyBERT-L2-v2 | Apache 2.0 model declaration | Suitable; include license, applicable attribution/NOTICE, and mark modifications. |
| cross-encoder/ms-marco-MiniLM-L6-v2 | Apache 2.0 model declaration | Same conditions. |
| jinaai/jina-reranker-v1-tiny-en | Apache 2.0 model declaration | Suitable; specifically the v1 tiny checkpoint, not a blanket conclusion about newer Jina models. |
| AnyJev | Apache 2.0 library | Library may be redistributed under its terms. It is an adapter/readout approach, not a standalone tiny model: separately review the chosen backbone and any distributed heads/checkpoints. |
| NanoJev | MIT source code; Qwen3-0.6B base Apache 2.0 | Source and base have permissive terms. The current model card explicitly licenses **source code** and preserves the base license, but does not clearly give a separate license grant for all fine-tuned checkpoint/head contributions. Do not treat a downloadable checkpoint as sufficient redistribution permission; obtain clarification before bundling that checkpoint. |
| TypeSafe Jev | Official documentation lists hosted API models | No local redistributable weights identified in the official catalog. Excluded: user requires fully local inference. |

Apache 2.0 permits commercial distribution and does not require publishing the application's source. Section 4 requires a license copy, preservation of applicable notices, prominent modification notices, and inclusion of relevant NOTICE attribution when one accompanies the work. MIT requires preservation of its copyright and permission text. The standard licenses do not provide trademark rights.

The Native ONNX runtime is MIT-licensed; retain its license and applicable third-party notices. The GGUF runtime and its bundled dependencies likewise retain their own notices. Model licensing and runtime licensing are separate. The candidate archives are benchmark prototypes, not a completed release/legal packaging audit.

## Primary sources

- [BGE publisher card](https://huggingface.co/BAAI/bge-small-en-v1.5)
- [TinyBERT publisher card](https://huggingface.co/cross-encoder/ms-marco-TinyBERT-L2-v2/tree/81d1926f67cb8eee2c2be17ca9f793c7c3bd20cc)
- [MiniLM publisher card](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2/tree/233902d25c440f23af6f7d6e94d2946bac0bee0a)
- [Jina Tiny publisher card](https://huggingface.co/jinaai/jina-reranker-v1-tiny-en/tree/aca45de6945b5dc6399abcd2a9c55ded5dc9111f)
- [AnyJev Apache license](https://github.com/nokia-applied-research/AnyJev/blob/main/LICENSE)
- [AnyJev description and dependencies](https://github.com/nokia-applied-research/AnyJev)
- [NanoJev MIT source license](https://github.com/TianyuCodings/NanoJev/blob/main/LICENSE)
- [NanoJev checkpoint card](https://huggingface.co/C-Tianyu/NanoJev/tree/047b927b30882a1138fc504821b82ac145a4b81a)
- [Qwen3-0.6B Apache license](https://huggingface.co/Qwen/Qwen3-0.6B/blob/c1899de289a04d12100db370d81485cdf75e47ca/LICENSE)
- [TypeSafe official models catalog](https://docs.typesafe.ai/models)
- [Apache 2.0 full terms](https://www.apache.org/licenses/LICENSE-2.0)
- [ONNX Runtime license](https://github.com/microsoft/onnxruntime/blob/main/LICENSE)

NanoJev's current published checkpoint targets game decisions and is approximately 2.39 GB before quantization; its demonstrated task performance is not evidence of document reranking quality. AnyJev needs an underlying language model, so a small framework install does not imply a comparably small model bundle. These are reasons to establish the compact cross-encoder baselines before a Jev-style model experiment.
