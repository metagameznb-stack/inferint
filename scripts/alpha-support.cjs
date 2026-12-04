"use strict";
const registry = require("../src/runner-adapters.cjs");
function inventory({ version = require("../package.json").version } = {}) {
  const id = require("./alpha-metadata.cjs").identity(version);
  const primary = new Set(["llama.cpp", "ollama", "lmstudio"]),
    subset = new Set(["llama.cpp", "ollama", "lmstudio", "strata"]);
  const rows = Object.keys(registry.CATALOG)
    .sort()
    .map((id) => {
      const native = registry.nativeSettings(id),
        declared = ["mlx-lm", "lmdeploy"].includes(id);
      return {
        server: id,
        tier: primary.has(id)
          ? "primary pilot"
          : declared
            ? "declared launch"
            : "experimental",
        discovery: declared
          ? "explicit adapter selection"
          : "native passive fingerprint",
        staging: !!registry.settings(id),
        requestApply: !!native?.request,
        ownedRestart: !!native?.profile,
        nativeControls: subset.has(id)
          ? "mapped subset; version/model checks apply"
          : "request controls; no inferred native lifecycle authority",
        deploymentProvider: !!registry.deployment(id),
        effectVerification: "per setting/version/model; not implied by catalog",
      };
    });
  rows.push({
    server: "OpenAI / Anthropic compatible",
    tier: "generic",
    discovery: "protocol/model evidence",
    staging: true,
    requestApply: true,
    ownedRestart: true,
    nativeControls:
      "no inferred native ownership; explicit owned launch required",
    deploymentProvider: false,
    effectVerification: "six chat probes are separate from setting effects",
  });
  return {
    schema: "inferint.alpha-support/1",
    version: id.version,
    build: id.build,
    platform: "Windows 11 x64 pilot",
    rows,
    features: [
      {
        feature: "Automatic local discovery / executable setup",
        scope:
          "Known/saved/listening local endpoints; reviewed owned launch; user-selected executable and compatible model",
        qualification:
          "Packaged alpha onboarding recipe; native picker/confirmation selections simulated",
      },
      {
        feature: "Chat / universal composer",
        scope:
          "Streaming, cancellation, Auto/Chat/Coding; supported file, image, audio and document inputs",
        qualification:
          "Existing source/packaged fixtures; native model modality and content fidelity vary",
      },
      {
        feature: "Large PDF / Office import",
        scope:
          "Bounded extraction, page/text/time/resource budgets and partial coverage; PDF admission ceiling 2 GiB",
        qualification:
          "A ceiling is not qualification of every document at that size; Office macros do not run",
      },
      {
        feature: "Speech / vision / motion",
        scope:
          "Bundled local defaults, explicit sources and resident/custom routes; bounded CPU/GPU admission",
        qualification:
          "0.50 packaged native checks on this NVIDIA host; alpha device/driver tests on other PCs pending",
      },
      {
        feature: "Memory / master prompt",
        scope:
          "Scoped notes, keyword/vector retrieval, editable versioned standing instructions",
        qualification:
          "Local embedding resources included; retrieval quality is workload-dependent",
      },
      {
        feature: "Coding / tool actions",
        scope:
          "Approved workspace, fixed command recipes, verification and review",
        qualification:
          "Account privileges and isolation policy matter; not unrestricted automatic execution",
      },
      {
        feature: "Web assistance",
        scope:
          "No required paid search API; blocked-page handoff and scoped helper/manual resume",
        qualification:
          "User may need login/CAPTCHA; sessions and site access can expire",
      },
      {
        feature: "Optimization",
        scope:
          "Resource assessment, staged settings and admitted measured trials",
        qualification:
          "A trial is specific to server/model/hardware/workload; no universal best-settings claim",
      },
      {
        feature: "Recovery / snapshots",
        scope:
          "Portable saved conversation/task state; rebuilt context; uncertain actions require reconciliation",
        qualification:
          "Native KV reuse only under qualified llama.cpp conditions; no arbitrary mid-stream restoration",
      },
      {
        feature: "Backup / configured deployment",
        scope:
          "Reviewed private GitHub setup snapshots and provider-specific full offline export",
        qualification:
          "External assets, ownership, credentials and destination hardware require explicit handling",
      },
      {
        feature: "Startup / notifications",
        scope:
          "Existing optional Windows user-session supervision; isolated alpha does not register production notification shortcut",
        qualification:
          "No reboot or boot-service qualification of this alpha; no automatic startup enablement",
      },
    ],
    capabilities:
      require("../src/inference/settings-discovery.cjs").LIBRARY.map(
        ({ id, label, category }) => ({
          id,
          label,
          category,
          status: "passive evidence; unknown when not reported",
        }),
      ),
    experimental: [
      "MTP/speculative decoding: model weights, native implementation and runtime effect require separate proof",
      "YaRN/context extension: declared ceiling is not quality or memory qualification",
      "Native KV restore: qualified llama.cpp conditions only",
      "Linux/macOS and AMD/Intel acceleration: not qualified by this Windows/NVIDIA pilot",
      "Native server installation/deployment is provider-specific",
      "Windows toast activation is not registered by the isolated alpha launcher",
    ],
    legend: {
      staging: "review/save a proposal; no application implied",
      requestApply:
        "compiler exists; host guards and supported native keys still apply",
      ownedRestart:
        "only a verified Inferint-owned process, mapped launch and reviewed restart",
      deploymentProvider:
        "provider code exists; destination acceptance and closure still apply",
    },
    excluded: [
      "Messaging channel catalog entries do not ship Telegram/Slack/Discord integration",
      "No automatic driver, server or chat-model download",
      "No blanket verification of all 53 setting categories",
    ],
  };
}
function markdown(m = inventory()) {
  return (
    "# Alpha support matrix\n\nBuild " +
    (m.build || m.version) +
    ". Windows 11 x64 pilot. Support is conditional on the installed server/model version and explicit ownership.\n\n| Server | Pilot tier | Discovery | Stage | Request apply | Owned restart | Native controls | Deployment provider |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n" +
    m.rows
      .map(
        (r) =>
          "| " +
          [
            r.server,
            r.tier,
            r.discovery,
            r.staging ? "yes" : "no",
            r.requestApply ? "mapped keys" : "no",
            r.ownedRestart ? "conditional" : "no",
            r.nativeControls,
            r.deploymentProvider ? "provider-specific" : "no",
          ].join(" | ") +
          " |",
      )
      .join("\n") +
    "\n\n## App features\n\n| Feature | Included scope | Qualification and limits |\n| --- | --- | --- |\n" +
    m.features
      .map(
        (r) => "| " + [r.feature, r.scope, r.qualification].join(" | ") + " |",
      )
      .join("\n") +
    "\n\n## What these labels mean\n\n" +
    Object.entries(m.legend)
      .map(([k, v]) => "- **" + k + "**: " + v)
      .join("\n") +
    "\n\n## Experimental\n\n" +
    m.experimental.map((x) => "- " + x).join("\n") +
    "\n\n## Outside this alpha\n\n" +
    m.excluded.map((x) => "- " + x).join("\n") +
    "\n\n## Model/settings inventory\n\n" +
    m.capabilities
      .map((c) => "- " + c.label + " (`" + c.id + "`): " + c.status)
      .join("\n") +
    "\n"
  );
}
module.exports = { inventory, markdown };
