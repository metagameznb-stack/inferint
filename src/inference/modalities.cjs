"use strict";
// C3: input and output modality types, native server support kept separate
// from Inferint helper routes. Every entry is a C1 fact (origin, source,
// status, timestamp). A missing projector, a denied microphone and a
// helper-extracted PDF stay distinct explanations; nothing is merged into a
// generic "unsupported". Helper routes are supplied by the caller and never
// guessed; microphone permission is a client authorization state owned by the
// speech capture flow, not a server modality fact.
const { fact } = require("./evidence.cjs");

const HELPER_ROUTES = Object.freeze({
  vision: "Local vision and OCR helper",
  transcription: "Speech-to-text helper",
  documents: "PDF and Office text extraction",
  speech: "Text-to-speech helper",
  imageGeneration: "Image generation helper",
});

function advertisedCapabilities(selected) {
  const caps =
    selected?.advertised?.capabilities ??
    selected?.metadata?.capabilities ??
    selected?.capabilities;
  return Array.isArray(caps) ? caps : [];
}

function build(c, selected, observedAt, helpers = {}) {
  const props = c.props || {};
  const reported =
    props.modalities && typeof props.modalities === "object"
      ? props.modalities
      : {};
  const caps = advertisedCapabilities(selected);
  const input = {};
  for (const key of ["vision", "audio", "video"]) {
    const serverReported = typeof reported[key] === "boolean";
    const advertised = caps.includes(key);
    if (!serverReported && !advertised) continue;
    const value = serverReported ? reported[key] : advertised;
    input[key] = fact({
      origin: "server",
      source: serverReported
        ? "/props.modalities." + key
        : "Model advertised capabilities",
      status: "reported",
      value,
      at: observedAt,
      ...(value === false && advertised
        ? {
            qualification:
              "Model metadata advertises " +
              key +
              " but the running server does not report it; a missing projector or disabled input keeps this unavailable. This is not a statement about client devices.",
          }
        : {}),
    });
  }
  const output = {
    text: fact({
      origin: "harness",
      source: "Chat completion contract",
      status: "verified",
      value: true,
      at: observedAt,
    }),
  };
  const helperFacts = {};
  for (const [key, route] of Object.entries(HELPER_ROUTES)) {
    if (typeof helpers[key] !== "boolean") continue;
    helperFacts[key] = fact({
      origin: "harness",
      source: route,
      status: helpers[key] ? "verified" : "restricted",
      value: helpers[key],
      at: observedAt,
      ...(helpers[key]
        ? {}
        : {
            qualification:
              "Helper route exists but is not enabled; enable it before use. An unavailable helper never changes what the server natively reports.",
          }),
    });
  }
  return { input, output, helpers: helperFacts };
}

module.exports = { HELPER_ROUTES, build };
