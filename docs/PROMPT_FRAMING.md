# Prompt framing fix — 0.5.1

Inferint previously included full platform metadata in every system prompt, including casual chat. The small local model repeatedly reused that context in unrelated answers. OS logical processor count was also named cores, encouraging a false physical-core count.

The new default system prompt contains no machine snapshot. Explicit hardware/runner/context-window questions receive a compact platform packet, collected lazily. The packet labels logicalThreadCount separately and leaves independently unmeasured physicalCoreCount null. A relevance instruction discourages unrelated computing analogies; tool-result trust boundaries remain intact.

70 tests pass, including casual-prompt metadata isolation and thread-count labeling. Fresh live macaroni/watermelon replies contained no machine framing. The car-wash reply selected driving but still invented a poor justification involving keys. This fix addresses harness-induced framing; it does not establish the small model's reasoning reliability.

Existing conversation history is retained unchanged and may continue to influence style. Start a fresh conversation to compare the new default without earlier tech-heavy assistant replies. No history is deleted, and the model runner is not restarted for this update. Technical-context detection is heuristic; prior hardware facts can also remain in a conversation's history.
