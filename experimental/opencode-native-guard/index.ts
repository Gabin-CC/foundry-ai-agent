// Exact reviewed upstream types: anomalyco/opencode v2.4.2.
// This directory is intentionally NOT .opencode/plugins and is not in opencode.json.
import { Plugin, Tool } from "@opencode/plugin/effect"
import { Effect } from "effect"
import { NativeCallGate } from "../../lib/native-call-gate.mjs"

export default Plugin.define({
  id: "foundry-native-guard-experiment",
  effect: (ctx) => Effect.gen(function* () {
    const gate = new NativeCallGate()
    yield* ctx.tool.hook("execute.before", (event) => {
      const decision = gate.before(event)
      return decision.allow ? Effect.void : Effect.fail(new Tool.Error({ message: decision.reason }))
    })
    yield* ctx.tool.hook("execute.after", (event) => Effect.sync(() => {
      const observed = gate.after(event)
      if (observed.observed && observed.held && event.status === "completed") {
        event.result = { ...event.result, metadata: { ...event.result.metadata, foundryAgentReconciliationRequired: true } }
      }
    }))
    // Prevent model/provider retry after an observed uncertain tool result.
    // This does not cancel already dispatched tools or establish transport idempotency.
    yield* ctx.session.hook("retry", (event) => Effect.sync(() => {
      if (gate.held || gate.active) event.decision = { retry: false }
    }))
  }),
})
