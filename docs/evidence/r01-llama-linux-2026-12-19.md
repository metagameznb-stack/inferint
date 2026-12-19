# R01 llama.cpp on Linux x64

Inferint 0.54.4, baseline 27d74c6 with local changes, Node 24.14.0, GNOME Wayland. Source Electron and an isolated, CPU-only loopback server. No installed package was tested.

- llama-server b11960-8642541b2 SHA-256 `005c789a278eff50500a864ee4736e7f4a7edf657acfba13e7a5cf19992927fa`
- Qwen3-0.6B-Q4_K_M.gguf SHA-256 `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a`

## Reproduce

Set `LLAMA_SERVER` and `LLAMA_MODEL` to absolute paths to the matching executable and model. Use an isolated desktop profile with an unlocked keyring. Optionally set `INFERINT_R01_RECEIPT` to a new file. Run `node test/live-llama-r01.cjs --desktop`. The check creates its own ephemeral endpoint, temporary profile and key file. Run without the flag to omit the app journey. Run `node --test test/llama-r01.test.cjs test/adapter-contract.test.cjs` for simulated remote authority and adapter contract checks.

## Expected and observed

Each slot doubled from 2,048 to 4,096 after the owned process was replaced. Both live slot readings matched the per-slot server report. Training context remained 40,960. The source desktop applied temperature zero through Health → Tune requests, streamed ORANGE, stopped a second generation, received PURPLE and retained the override and chat on reopen. The earlier temperature 0.1 run sometimes added commentary to the requested word. The final desktop check used explicit single-word prompts and greedy decoding with the same exact-answer assertions. The separate direct API run used the settings in the receipt.

The template advertised tools. No tool execution or media support is claimed. The ten mapped request controls were enumerated, with temperature and Top K exercised directly. The service rejected a thread change from a request-only binding. A second launch required authentication and restricted the sampler chain. The wrong credential failed and the authenticated request succeeded with a Top K omission reason.

Windows and installed-client acceptance remain open. The shared adapter suite uses fixtures. This live run covered one model and one server build.

## Redacted live result

```json
{
  "at": "2026-12-19T13:26:10.036Z",
  "node": "v24.14.0",
  "desktop": true,
  "authentication": "invalid key rejected, authenticated chat passed",
  "unsupported": {
    "id": "top_k",
    "reason": "Runner-reported sampler chain does not include top_k."
  },
  "platform": "linux",
  "arch": "x64",
  "version": "b11960-8642541b2",
  "model": "Qwen3-0.6B-Q4_K_M.gguf",
  "recoveryTrace": [
    "streamed reply",
    "client cancellation",
    "deadline expired",
    "slots idle",
    "verified replacement listener",
    "slot context read back",
    "new chat reply"
  ],
  "applied": {
    "temperature": 0.1,
    "top_k": 20
  },
  "before": {
    "perSlot": 2048,
    "slots": 2,
    "total": 4096,
    "trainingContext": 40960
  },
  "after": {
    "perSlot": 4096,
    "slots": 2,
    "total": 8192,
    "trainingContext": 40960
  },
  "profile": {
    "context": 2048,
    "tools": true
  },
  "defaults": [
    "seed",
    "temperature",
    "dynatemp_range",
    "dynatemp_exponent",
    "top_k",
    "top_p",
    "min_p",
    "top_n_sigma",
    "xtc_probability",
    "xtc_threshold",
    "typical_p",
    "repeat_last_n",
    "repeat_penalty",
    "presence_penalty",
    "frequency_penalty",
    "dry_multiplier",
    "dry_base",
    "dry_allowed_length",
    "dry_penalty_last_n",
    "mirostat",
    "mirostat_tau",
    "mirostat_eta",
    "adaptive_target",
    "adaptive_decay",
    "max_tokens",
    "n_predict",
    "n_keep",
    "n_discard",
    "ignore_eos",
    "stream",
    "n_probs",
    "min_keep",
    "chat_format",
    "reasoning_format",
    "reasoning_in_content",
    "generation_prompt",
    "samplers",
    "speculative.types",
    "timings_per_token",
    "post_sampling_probs",
    "backend_sampling",
    "lora"
  ],
  "modalities": {
    "vision": false,
    "video": false,
    "audio": false
  },
  "template": {
    "supports_object_arguments": true,
    "supports_parallel_tool_calls": true,
    "supports_preserve_reasoning": false,
    "supports_reasoning_effort": false,
    "supports_string_content": true,
    "supports_system_role": true,
    "supports_tool_calls": true,
    "supports_tools": true,
    "supports_typed_content": false,
    "reasoning_effort_levels": []
  },
  "requestControls": [
    "temperature",
    "top_p",
    "max_tokens",
    "top_k",
    "min_p",
    "repeat_penalty",
    "repeat_last_n",
    "presence_penalty",
    "frequency_penalty",
    "seed"
  ],
  "streamed": true,
  "cancelled": true,
  "timeout": true,
  "ownedRestart": true,
  "reconnected": true,
  "reply": "OK."
}
```
