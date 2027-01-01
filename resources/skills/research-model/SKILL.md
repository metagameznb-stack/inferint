---
name: research-model
description: Deep-research a candidate AI model — locate it, check benchmarks, infer hardware fit, and present options.
---
Evaluate a new inference model before adoption.

Steps:
1. Locate the model (Hugging Face / official repo). Confirm license, weights availability, and quantization options.
2. Gather benchmarks and capabilities relevant to the user's tasks (reasoning, coding, vision, context length).
3. Infer fit for the detected hardware: memory footprint at each quant, expected speed, and context support.
4. Present options: the model, its quants, trade-offs, and a clear recommendation. Adoption is always the user's choice.

Verification: claims about size/fit are backed by the model card or measured numbers, not guesswork. Cite sources.

Limitations: this skill proposes; it does not install or switch models without approval.
