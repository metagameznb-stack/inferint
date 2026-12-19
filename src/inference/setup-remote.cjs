"use strict";
// Return fixed guidance only. Remote bodies, URLs and transport error messages
// can contain credentials and must not reach IPC diagnostics.
function problem(error) {
  const code = String(error?.cause?.code || error?.code || "");
  if (
    /^(?:CERT_|ERR_TLS_CERT_|UNABLE_TO_(?:VERIFY|GET_ISSUER)|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|INVALID_CA|CA_MD_TOO_WEAK|EE_KEY_TOO_SMALL)/.test(
      code,
    )
  )
    return {
      problem: "certificate",
      message:
        "Certificate verification failed. Check the HTTPS hostname and system clock, or ask the server owner to fix the certificate chain. Then retry.",
    };
  if (/^HTTP (401|403)\b/.test(error?.message || ""))
    return {
      problem: "key",
      message:
        "The server rejected access. Enter a valid API key with model access, or ask the server owner to grant access. Then retry.",
    };
  if (/^HTTP (404|405)\b/.test(error?.message || ""))
    return {
      problem: "model",
      message:
        "No model list at /v1/models. Check the base address or select the API protocol and enter the exact model ID.",
    };
  if (
    error instanceof SyntaxError ||
    /compatible model list|model attachment/i.test(error?.message || "")
  )
    return {
      problem: "protocol",
      message:
        "The response was not a compatible model list. Check the API base address and protocol. A web page cannot be used as an inference endpoint.",
    };
  return {
    problem: "address",
    message:
      "Could not read the server’s model list. Check the HTTPS address, network and server availability, then retry.",
  };
}
module.exports = { problem };
