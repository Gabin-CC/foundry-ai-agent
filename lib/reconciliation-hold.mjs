// Offline operator-only release. No Foundry calls, no replay, no session reuse.
export function releaseHold(state, {worldId, aiId, sender, requestId, verified, deploymentScope}) {
  if (verified !== true || state.identity?.worldId !== worldId || state.identity?.aiId !== aiId ||
      state.identity?.deploymentScope !== deploymentScope || !worldId || !aiId || !sender || !requestId)
    throw Error("Verified matching checkpoint identity and request required");
  if (Object.keys(state.requestJournal || {}).length)
    throw Error("Pending request journal: resolve before releasing holds");
  const holds = {...state.reconciliationHolds};
  if (!Object.hasOwn(holds,sender) || holds[sender].requestId !== requestId)
    throw Error("Hold not found or request mismatch");
  delete holds[sender];
  const threads={...state.threads};delete threads[sender];
  return {...state, reconciliationHolds:holds,threads};
}
