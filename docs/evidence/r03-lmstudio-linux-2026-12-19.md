# R03 LM Studio instance routing on Linux x64

2026-12-19, Inferint 0.54.4 source at 65a1bef plus the R03 changes, Node 24.14.0, llmster 0.1.5-1, llama.cpp runtime 2.86.1, Qwen3-0.6B Q4_K_M. Isolated loopback API, no key. The native model limit was 40,960 tokens.

The original picker data contained a third shared key with unknown state. After the change the test found exactly two routes. The 8,192-token instance inferint-b answered first. The 4,096-token instance inferint-a was cancelled on its first delta and answered after fresh discovery. Both successful streams contained OK and reported the same instance ID as the outgoing request. The shared key and embedding model were absent from the chat choices.

## Reproduce

In a disposable LM Studio profile with only qwen3-0.6b installed as a language model, run the following from the repository root.

```sh
lms daemon up
lms server start --port 19234 --bind 127.0.0.1
lms load qwen3-0.6b --identifier inferint-a --context-length 4096 --gpu off -y
lms load qwen3-0.6b --identifier inferint-b --context-length 8192 --gpu off -y
node test/live-lmstudio-r03.cjs
lms daemon down
```

This checks source API routing. Desktop selection, authenticated service, timeout, unsupported settings and matched installed runs on both OSes remain outstanding. Keep R03 open.
