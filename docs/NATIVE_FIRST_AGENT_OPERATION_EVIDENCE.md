# Native operation evidence and decision handling

Reviewed #179 compliance.status, diagnostics, blocking, history statuses; #181
decision_required / invalid_decision and replacement / linked Cast choices,
partial build, acquisition_unavailable. No new tools assumed. #180 remains
unwired. The prompt consumes only advertised native options and distinguishes
recovered from proven historic evidence.

Per sender the private checkpoint now records last request ID and hash,
role/revision, bounded native tool events, input/output SHA-256 digests,
observed result status, native actor/message IDs, decision step key/type and
bounded offered IDs, choice keys, compliance statuses and codes, and recovered
choice value hashes. No document text, tool arguments, secret or private book
excerpt is copied. The source request remains in Foundry chat and the exact
dialogue in its isolated OpenCode session. Evidence is not a full decision
transcript: option IDs may be incomplete, hashes cannot reconstruct choices,
and observed native statuses are not independent persistence proof. Never
auto-resume or use a digest as authorization. The private evidence is replaced
by the next execution for that sender; held messages do not overwrite it.
It is not shared with a model or another user. Role changes discard it on
detected in-flight access change. Keep checkpoint permissions 0600; inspect
with operator only. A durable per-operation journal with full typed decisions
and a server-issued continuation ID remains a joint Agent 1/4 gate.

In the same authorized thread the model can follow the existing conversation
and reuse explicit choices. For a lost session, a new preview and explicit
user decisions are required; do not reconstruct from hashes. A new fixed
compliance notice protects against omitted non-pass diagnostics. It says
nothing about the legality of all characters or unspecified rules.

Live acceptance: replacement round then fresh options, cast parent+child one
use, partial build and uncertain response, missing content, conflicting
history, independent compliance status alongside passed_native_checks.
Check actual state and no duplicate resource consumption, not just output.
