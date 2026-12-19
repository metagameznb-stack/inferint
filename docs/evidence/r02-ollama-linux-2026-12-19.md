# R02 Ollama on Linux x64

Tested Inferint 0.54.4 from source on GNOME Wayland with an isolated loopback daemon, temporary desktop profile and keyring. The desktop fixture approves model operations automatically. Windows, installed builds and authenticated Ollama endpoints remain unverified.

Set OLLAMA_BIN and OLLAMA_MODELS to absolute paths and OLLAMA_TEST_MODEL to qwen3:0.6b. Run `node test/live-ollama-r02.cjs --desktop` with a disposable profile and unlocked keyring. Set INFERINT_R02_RECEIPT to a new file for a JSON receipt.

The picker and Health controls reflected load, unload, load and reload. The draft preview estimated 1,453 tokens with all three tools and reserved 1,024 tokens in a 4,096-token window. Template overhead remains estimated. Streaming, stop, another send and reopen passed. Activity started collapsed, expanded on demand and kept request records separate from chat before and after reopen.

## Run receipt

```json
{
  "at": "2026-12-19T14:21:50.363Z",
  "platform": "linux",
  "arch": "x64",
  "node": "v24.14.0",
  "version": "0.40.21",
  "model": "qwen3:0.6b",
  "digest": "7df6b6e09427a769808717c0a93cadc4ae99ed4eb8bf5ca557c90846becea435",
  "desktop": true,
  "report": {
    "installed": true,
    "loaded": false,
    "context": null,
    "modelLimit": 40960,
    "architecture": "qwen3",
    "quantization": "Q4_K_M",
    "capabilities": [
      "completion",
      "tools",
      "thinking"
    ],
    "configured": {
      "repeat_penalty": 1,
      "temperature": 0.6,
      "top_k": 20,
      "top_p": 0.95
    },
    "loadedBytes": null,
    "vramBytes": null
  },
  "trace": [
    {
      "step": "discovery",
      "installed": true,
      "loaded": false,
      "context": null
    },
    {
      "step": "load",
      "installed": true,
      "loaded": true,
      "context": 4096
    },
    {
      "step": "unload",
      "installed": true,
      "loaded": false,
      "context": null
    },
    {
      "step": "load",
      "installed": true,
      "loaded": true,
      "context": 4096
    },
    {
      "step": "reload",
      "installed": true,
      "loaded": true,
      "context": 4096
    },
    {
      "step": "unload",
      "installed": true,
      "loaded": false,
      "context": null
    }
  ],
  "operations": [
    "load",
    "unload",
    "load",
    "unload",
    "load",
    "unload"
  ],
  "streamed": true,
  "cancelled": true,
  "timeout": true,
  "reconnected": true,
  "authentication": "Local daemon, no API key",
  "unsupported": "Thread setting rejected by lifecycle controls",
  "reply": "OK"
}
```
