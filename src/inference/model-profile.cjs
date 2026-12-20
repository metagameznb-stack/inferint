"use strict";

// A server's summary can describe its first loaded model. Never borrow that
// window when a sibling has its own context and this model reports none.
function modelContext(connection, model) {
  const entry = connection.models?.find((m) => m.id === model);
  const positive = (n) => Number.isSafeInteger(n) && n > 0;
  if (connection.kind === "ollama" || connection.kind === "lmstudio")
    return entry?.loaded === true && positive(entry.context)
      ? entry.context
      : null;
  if (positive(entry?.context)) return entry.context;
  const advertised = entry?.advertised;
  const limit = [
    advertised?.context_length,
    advertised?.max_context_length,
    advertised?.max_model_len,
    advertised?.max_input_tokens,
  ].find(positive);
  const shared = connection.models?.some(
    (m) => m.id !== model && positive(m.context),
  )
    ? null
    : connection.context;
  if (!positive(shared)) return limit ?? null;
  return limit ? Math.min(shared, limit) : shared;
}

function modelProperties(connection, model) {
  if (connection.kind !== "llama.cpp") return null;
  const props = connection.props;
  const entry = connection.models?.find((m) => m.id === model);
  if (!entry || !props) return null;
  if (props.model_alias && props.model_alias !== model) return null;
  return props.model_alias === model || connection.models.length === 1
    ? props
    : null;
}

function modelProfile(connection, model, controls) {
  const entry = connection.models?.find((m) => m.id === model);
  const caps =
    entry?.advertised?.capabilities ??
    entry?.metadata?.capabilities ??
    entry?.capabilities;
  const template = modelProperties(connection, model)?.chat_template_caps;
  const tools = [
    entry?.supports_tools,
    caps?.tools,
    caps?.tool_calling,
    caps?.trained_for_tool_use,
    entry?.advertised?.supports_tools,
    template?.supports_tools,
    template?.supports_tool_calls,
  ].find((v) => typeof v === "boolean");
  const context = modelContext(connection, model);
  return {
    context: controls
      ? controls.context(connection.base, model, context)
      : context,
    tools:
      tools ?? (Array.isArray(caps) && caps.includes("tools") ? true : null),
  };
}

module.exports = { modelContext, modelProfile, modelProperties };
