// Compatibility adapter for the observed P7/#178 MCP response contract.
// Only inspect protocol-level fields and error messages, never nested document
// descriptions or model prose. This is post-execution evidence, not a write guard.
const warning = /(?:Operation ID already recorded \((?:pending|uncertain|acknowledged)\); no replay|Mutation outcome requires reconciliation; write receipt retained:|Unresolved MCP mutation receipt for this world\. Operator reconciliation required|Previous mutation outcome uncertain; no further writes in this operation\.)/;
const exactWarning = /^(?:(?:Foundry error: |Erreur Foundry : )?)(?:Operation ID already recorded \((?:pending|uncertain|acknowledged)\); no replay|Mutation outcome requires reconciliation; write receipt retained:|Unresolved MCP mutation receipt for this world\. Operator reconciliation required|Previous mutation outcome uncertain; no further writes in this operation\.)/;
export function requiresReconciliation(state) {
  if (!state || !["completed","error"].includes(state.status)) return false;
  function inspect(value, error, depth = 0) {
    if (depth > 4) return false;
    if (typeof value === "string") {
      const text = value.trim();
      if (/^[{\[]/.test(text)) {
        try { return inspect(JSON.parse(text), error, depth + 1); } catch { /* plain diagnostic */ }
      }
      return error ? warning.test(text) : exactWarning.test(text);
    }
    if (Array.isArray(value)) return value.some(item =>
      item?.type === "text" && typeof item.text === "string" && inspect(item.text, error, depth + 1));
    if (!value || typeof value !== "object") return false;
    if (["pending","uncertain"].includes(value._meta?.["foundry/operation"]?.status) || value.native_completion?.requires_reconciliation===true) return true;
    if (value.outcome === "uncertain" || value.acteur_partiel || value.actor?.partial === true) return true;
    if (Array.isArray(value.content)) return inspect(value.content, error || value.isError === true, depth + 1);
    return false;
  }
  if (["pending","uncertain"].includes(state.metadata?.["foundry/operation"]?.status)) return true;
  return inspect(state.output, state.status === "error" || state.metadata?.isError === true) ||
    (state.status === "error" && typeof state.error === "string" && warning.test(state.error));
}
