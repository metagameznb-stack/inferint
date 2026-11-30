# Automatic server discovery and executable setup

Installed release **0.50.0**, 2026-11-30. See [deployment](qualification-0.50.0/DEPLOYMENT.md).

## If your server is already running

Open Inferint. Before an environment has been approved, the first-run screen
automatically looks for local inference servers. It checks saved local endpoints,
familiar server ports and TCP listening endpoints reported by the operating system.
Windows and Linux listener enumeration covers IPv4 and IPv6 loopback, including
servers listening on wildcard addresses that are reachable through loopback.

Review the detected server, model and hardware, then choose **Confirm this
environment**. Multiple results remain choices; Inferint does not choose a model
or take control of someone else's process. A known server without a model is
reported as running, with confirmation unavailable until a model is listed.

While the visible first-run screen has no ready result, Inferint checks again
every 15 seconds. It pauses retries while executable setup is open and preserves
ready candidates while you review them. **Check again** runs an immediate check.
An already-approved environment reconnects to its chosen endpoint through the
existing recovery flow; discovering another server does not move conversations.

## If your server is not running

1. Choose **Choose server executable…** on the first-run screen.
2. Select the actual server executable you already have installed.
3. Review its name, adapter, endpoint, arguments and optional environment settings.
4. For `llama-server`, choose **Choose GGUF model…** if needed. The picker updates
   the model argument while retaining the other launch arguments. Initial suggestions
   use loopback port 8080 and context 2,048; these are proposed settings, not hardware
   optimization or proof that the model fits in memory.
5. For the `ollama` executable, the setup suggests `serve`, loopback port 11434
   and a matching `OLLAMA_HOST`. Model installation remains an existing server task.
6. For another executable, enter its documented launch arguments/configuration
   and the matching endpoint. Inferint leaves unknown syntax for you to specify.
7. Save the profile. Choose **Start** on its saved card and review the existing
   native launch confirmation. Saving or selecting a file does not execute it.
8. Inferint checks the launched endpoint and retries during first-run setup as it
   becomes ready. Confirm the detected environment when a model is available.

The dialog reuses **Managed runners**' profile editor, saved profiles, resource
checks, launch confirmation and owned-process controls. Closing it restores the
editor to its normal location. Cancelling Start preserves the saved profile and
does not run it. Existing port-occupancy checks prevent launching over another
listener. Existing crash recovery remains a profile option; merely discovering a
process does not make it managed or add it to automatic boot configuration.

Arguments and environment settings are editable because servers expose different
startup interfaces. This feature does not turn an arbitrary desktop launcher,
container entry point or executable into a working HTTP inference server, nor
install missing runtimes, models, dependencies or drivers. Change the endpoint
and the server's binding arguments/environment together when choosing another port.

## Discovery boundaries

No network-wide or full port-range scan is performed. The automatic check is
limited to 128 deduplicated local endpoints, with at most eight inspections in
parallel. Saved endpoints have priority. If the limit is reached, the screen says
so and the port field can check a specific endpoint directly. The port field also
provides a fallback when OS listener enumeration is unavailable.

Only allowed loopback HTTP endpoints are added automatically. Remote servers,
HTTPS-only local services, non-root API paths and protected APIs may require an
explicit connection and its normal credential settings. Missing API credentials
are not inferred from process arguments. OS metadata can be unavailable without
preventing a read-only API connection. Discovery sends metadata requests, not
generation prompts, and does not load weights, activate MTP or allocate context.

Windows and Linux listener parsing have fixture coverage. The actual desktop and
owned-child journey was tested on Windows with a model-free HTTP server. Real
llama.cpp/Ollama startup and native Linux/macOS acceptance are separate; macOS
retains known/saved-port fallback without an OS listener-enumeration adapter.

## Implementation and evidence

- `src/platform.cjs`: read Windows netstat/Linux proc listener information.
- `src/environment-service.cjs`: deduplicate saved/known/listening endpoints,
  bound concurrency, capture metadata and retain approval identity checks.
- `src/renderer/app.js`: automatic first-run check/retry and shared setup dialog.
- `src/main.cjs` / `src/preload.cjs`: GGUF file picker and existing launch path.
- `test/automatic-discovery.test.cjs`: listener parsing, bounded custom-port
  discovery, denied metadata and running-but-empty server behavior.
- `test/automatic-discovery-app.cjs`: actual first-run UI, file/model selection,
  cancelled launch, real model-free child, rediscovery and environment approval.

See [qualification](qualification-0.50.0/REPORT.md) and
[managed recovery/startup](RECOVERY_AND_STARTUP.md).

Launch suggestions were checked against the primary
[llama.cpp server reference](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md),
[Ollama CLI reference](https://docs.ollama.com/cli) and
[Ollama configuration FAQ](https://docs.ollama.com/faq).
