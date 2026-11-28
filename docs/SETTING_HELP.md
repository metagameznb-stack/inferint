# Setting names, support and explanatory help

All editable runner controls and conversation-compression policies have explicit plain-language names and catalog explanations. Common read-only runner flags/defaults use the same catalog; unmapped fields keep their exact identity and state when their meaning or support is unknown. Read-only evidence never implies an editable or verified capability.

Each runner control displays a support badge. Supported-by-adapter, conditionally-supported, not-mapped, unsupported, unverified and inactive prerequisites remain distinct. A separate indicator marks an invalid draft or a setting that is not recommended under the current conditions. Observed legacy GPU flags outside the normalized selector range are not falsely marked as invalid drafts.

The ? help button supports mouse hover, keyboard focus, and click to pin. Escape or clicking outside dismisses it. Help remains accessible for disabled/grey controls. Arrow/Page keys scroll long help while its trigger has focus. The overlay is placed outside greyed fields and clamped to the window. It closes when its source control is removed.

Help explains the real effect, practical guidance, known restrictions/failure conditions, support evidence, activation timing, current-value source and range source. Current cross-setting rules (for example micro-batch above logical batch or a missing YaRN multiplier) appear as validation explanations. Recommendations and possible quality/memory risks are labelled separately from established validation failures. In particular, short YaRN inference does not validate long-context quality, and a verified launch flag is not independent proof of physical activation.

Descriptions use the installed runner help, Inferint's implemented/verified contracts, and primary references including the [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) and [Qwen3.5-4B long-context guidance](https://huggingface.co/Qwen/Qwen3.5-4B#processing-ultra-long-texts). Undocumented fields are not assigned invented meanings or guarantees. No model or configuration changes are made by opening help.

Verification: 106 automated tests cover catalog completeness, support distinctions, dynamic validation conditions and preservation of legacy observations. Native UI checks cover 28 modular controls and 86 read-only rows, keyboard opening/dismissal, disabled-field help, known failure content and viewport positioning.
