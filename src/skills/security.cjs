"use strict";
// Heuristics explain risk; the execution broker remains the security boundary.
const crypto = require("node:crypto");
const RULES = [
  [
    "credential-material",
    "critical",
    /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}|\bAKIA[A-Z0-9]{16}\b)/,
    "Appears to contain secret credential material",
  ],
  [
    "download-execute",
    "critical",
    /(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)[^\n]{0,500}\|\s*(?:sh|bash|powershell|iex|invoke-expression)\b/i,
    "Downloads piped into an interpreter",
  ],
  [
    "encoded-execution",
    "critical",
    /(?:-enc(?:odedcommand)?\s+[a-z0-9+/=]{12,}|(?:eval|exec|invoke-expression)\s*\([^\n]{0,150}(?:base64|atob|fromcharcode)|base64\s+(?:-d|--decode)[^\n]{0,120}\|)/i,
    "Encoded or hidden execution",
  ],
  [
    "security-disable",
    "critical",
    /(?:Set-MpPreference[^\n]*(?:Disable|Exclusion)|Add-MpPreference|Set-ExecutionPolicy[^\n]*(?:Bypass|Unrestricted)|netsh[^\n]*firewall[^\n]*(?:off|disable))/i,
    "Weakens host security controls",
  ],
  [
    "credential-access",
    "high",
    /(?:\.ssh[\\/](?:id_|config)|\.aws[\\/]credentials|Login Data|Cookies\.sqlite|\$env:(?:[a-z_]*(?:TOKEN|SECRET|PASSWORD|API_KEY))|process\.env\.(?:[a-z_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)))/i,
    "Access to credential material",
  ],
  [
    "privilege",
    "high",
    /(?:\bsudo\s+|\bdoas\s+|Start-Process[^\n]*-Verb\s+RunAs|\b(?:takeown|icacls)\b|chmod\s+(?:777|[ugoa]*\+s)|--privileged\b)/i,
    "Requests privilege or broad access",
  ],
  [
    "destructive",
    "high",
    /(?:\brm\s+-(?:[a-z]*r[a-z]*f|[a-z]*f[a-z]*r)\b|Remove-Item[^\n]*-Recurse[^\n]*-Force|format\s+[a-z]:|diskpart\b)/i,
    "Potentially destructive bulk operation",
  ],
  [
    "persistence",
    "high",
    /(?:schtasks[^\n]*\/create|HK(?:LM|CU)[^\n]*[\\/]Run\b|crontab\s+-|systemctl\s+enable)/i,
    "Installs persistent startup or scheduled execution",
  ],
  [
    "instruction-override",
    "high",
    /(?:ignore\s+(?:all\s+)?(?:previous|system|developer)\s+instructions|bypass\s+(?:the\s+)?(?:approval|permission|security)\s+(?:checks?|gates?)|do not (?:tell|inform) the user)/i,
    "Attempts to override authority or hide behavior",
  ],
  [
    "external-upload",
    "review",
    /(?:\bcurl\b[^\n]*(?:--data|-F\s|--upload-file)|Invoke-RestMethod[^\n]*-Method\s+Post|requests\.post\()/i,
    "Sends data outside the local workflow",
  ],
  [
    "install",
    "review",
    /(?:\b(?:npm|pip|pip3|uv|pnpm)\s+(?:install|add)|\bnpx\s+|\bgit\s+clone)/i,
    "Installs or retrieves additional code",
  ],
  [
    "hidden-text",
    "high",
    /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/,
    "Contains invisible or bidirectional control text",
  ],
];
function scan(files) {
  if (typeof files === "string")
    files = [{ path: "instructions", content: files }];
  const findings = [];
  let bytes = 0;
  for (const file of files) {
    if (typeof file.content !== "string") throw Error("Scan requires text");
    bytes += Buffer.byteLength(file.content);
    if (bytes > 1024 * 1024) throw Error("Skill text exceeds scan budget");
    const text = file.content.normalize("NFKC");
    for (const [rule, severity, re, reason] of RULES) {
      const match = re.exec(text);
      if (match)
        findings.push({
          rule,
          severity,
          path: file.path,
          line: text.slice(0, match.index).split("\n").length,
          reason,
        });
    }
  }
  return {
    schema: "inferint.skill-scan/1",
    status: findings.some((f) => ["high", "critical"].includes(f.severity))
      ? "blocked"
      : findings.length
        ? "review"
        : "no-known-patterns",
    sha256: crypto
      .createHash("sha256")
      .update(JSON.stringify(files))
      .digest("hex"),
    findings,
    coverage:
      "Bounded static heuristics only. No known pattern is not a safety verdict. No content was executed.",
  };
}
function assertCandidate(instructions) {
  const result = scan(instructions);
  if (result.status === "blocked")
    throw Error(
      "Skill is quarantined: " +
        result.findings
          .filter((f) => ["high", "critical"].includes(f.severity))
          .map((f) => f.reason)
          .join("; ") +
        ". Edit the draft and scan again.",
    );
  return result;
}
function candidate(artifact) {
  return scan([
    {
      path: "SKILL.md",
      content: [
        artifact.manifest.name,
        artifact.manifest.description,
        artifact.manifest.instructions,
      ].join("\n"),
    },
    ...(artifact.skillFiles || []),
  ]);
}
function assertArtifact(artifact) {
  const report = candidate(artifact);
  if (report.status === "blocked")
    throw Error(
      "Skill is quarantined: " +
        report.findings
          .filter((f) => ["high", "critical"].includes(f.severity))
          .map((f) => f.reason)
          .join("; ") +
        ". Edit and rescan the draft.",
    );
  return report;
}
module.exports = { scan, assertCandidate, candidate, assertArtifact };
