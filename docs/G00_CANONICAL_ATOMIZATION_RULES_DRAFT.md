# G00 — proposed canonical atomization and denominator rules

Status: **DRAFT / NOT FROZEN / NOT INDEPENDENTLY APPROVED**

Scope: resolve how the approved V3.1 + V3.2 requirements are represented, without marking implementation status or changing product scope.

## Normative basis

- Plan Master V3.1 §3 defines G00–G11 and §4 defines U01–U18; §§5–8 add U19–U24, gates, acceptance rules and deliverables. Plan §7 requires an atomic matrix frozen after G00, preserves the 18 §10 acceptance criteria in the matrix, and defines progress as verified mandatory requirements divided by all mandatory requirements applicable to the profile, including blocked ones.
- GOAL Master V3.1 §§1–11 is normative for both product outcomes and execution. Its requirements and instructions must be reconciled clause by clause; §§5–10 specify records, evidence, gates and delivery details, including stable IDs and the rule that missing evidence is not PASS.
- Approved V3.2 addendum §§1–16 is normative within its stated precedence. Reconcile every mandatory clause, including architecture/contracts, integration profiles, UX, workspace/execution, delegation, sessions, cost, security, observability, incremental delivery, homologation, completion and initial-action obligations. A01–A09 are mapped subdeliveries, H01–H18 are mandatory homologation cases, and neither list is a substitute for clauses §§1–12 or an automatic denominator count. The addendum does not reduce G00–G11/U01–U24.

## Proposed counting unit

Count one canonical requirement atom for each distinct, mandatory, independently verifiable product or profile capability outcome. Keep mission execution, governance, report and evidence duties in a separate completion-gate ledger unless their source defines an independently verifiable product capability. An atom records the actor or system, action or invariant, object, applicable condition/profile, expected result, acceptance method, dependencies and rollback where relevant. A clause that contains multiple independently pass/fail outcomes is split. Several checks that jointly prove the same outcome remain evidence for one atom. Report functional/profile capability progress separately from mission-gate completion and release readiness; do not combine their denominators.

Two source statements may map to one atom only when their actor, action/invariant, object, condition/profile, expected result and acceptance outcome are materially identical. Keep both source references. If they overlap only in part, retain the shared outcome once and preserve each distinct residual outcome as a separate atom. Similar wording, shared tests, common parent IDs or an evaluator's `MERGE_DUPLICATE` label alone do not prove equivalence.

Gate headings and parent IDs are aggregation nodes, not extra atoms when their child obligations fully represent the gate. Preserve a gate-level acceptance atom only for an independently verifiable aggregate outcome that is not reducible to the represented children. A parent's acceptance must never be inferred merely from child test passes.

## Treatment of requirement sources

| Source | Proposed treatment |
|---|---|
| Plan Master V3.1 §§1–10 | Normative requirements and constraints. Reconcile every mandatory clause, not only G/U parent IDs or §10. Classify each as product/profile outcome or completion/evidence gate; atomize the former and preserve the latter in the gate ledger. Keep exact citations and all distinct outcomes. |
| G00–G11 and U01–U24 | Normative sources. Atomize each mandatory outcome; retain the parent and clause reference on every atom. Conditional clauses carry a condition and profile; blocked atoms remain in that profile's denominator. |
| GOAL Master V3.1 §§1–11 | Normative source. Reconcile every mandatory clause. Classify each as `PRODUCT_OUTCOME`, `PROFILE_DELIVERY_OUTCOME`, `MISSION_EXECUTION_GATE`, or `EVIDENCE/REPORT_DELIVERABLE`, with exact source citation and disposition. Product outcomes enter the functional profile denominator; delivery outcomes and mission/evidence duties remain mandatory completion gates but do not inflate the functional denominator unless the source defines an independently verifiable product capability. Never omit one: preserve separately in the relevant ledger and completion audit. |
| Plan §10's 18 acceptance criteria | Preserve all 18 as traceability/checklist entries and map each independently testable outcome to a canonical atom. Add an atom only for an outcome not already represented. Do not add 18 duplicate counts solely because the checklist repeats G/U outcomes. |
| Historical decision IDs D00–D12 and N01–N10 named by Plan §6 | Preserve each ID, exact source text, and the Plan-declared G/U/§7 backlink. Plan §6 says applicable historical technical criteria remain requirements. Inspect each decision/notes section, record applicability and outcomes, and compare each outcome against current atoms. A declared backlink is traceability only. Map equivalent outcomes only with field-by-field proof; retain any current, applicable residual requirement; never discard it as “historical.” |
| Historical F-phase references and notes | Plan V3.1 and GOAL V3.1 supersede prior versions; F phases and old F execution instructions are historical references, not current commands or automatic denominator units. Still audit every F reference/current-source pointer needed to preserve criteria that Plan §6/§7 or GOAL explicitly says remain applicable/tracked. Record each F disposition with the superseding/current clause; retain current-source residual outcomes, and mark only superseded F-only content as `HISTORICAL_REFERENCE_ONLY` with exact rationale. Lack of an F crosswalk is not evidence that no current preserved outcome exists. |
| V3.2 A01–A09 | Track as required subdeliveries and crosswalk coverage to G/U/§10 atoms. Their IDs do not create nine automatic denominator units. Any explicit mandatory outcome in an A clause that is absent from canonical atoms is added with its exact A-source citation. |
| V3.2 H01–H18 | Preserve all as mandatory full-profile homologation cases. Decompose each into independently verifiable outcomes, platforms, pairs or operations where the source makes them distinct. Map each outcome to an existing atom when equivalent; add a new atom for any unique homologation obligation. H is never reduced to a citation-only label and never counted again when it tests precisely the same canonical outcome. |
| V3.2 addendum §§1–16 | Reconcile every mandatory clause individually, including §§1–12; A/H references and §13–15 mappings do not prove coverage of these clauses. Use `docs/G00_V32_MISSING_CLAUSES_RECONCILIATION_DRAFT.md` as the current clause inventory (now including §§1–16), not as proof of complete atomization. Classify product outcomes separately from mission instructions, execution gates and evidence deliverables. Preserve residual product outcomes as atoms and non-product duties as mandatory completion-gate records, with exact source and disposition. |
| Test, CI, audit report, command output, screenshot or other evidence | Evidence attached to an atom; not an atom by itself. Evidence is scoped to SHA, environment, profile, command/version and observed result. |
| Historical reports and candidate atomization JSONs | Discovery/review inputs only. They may propose source links or splits but cannot create or remove normative obligations. |

For every one of the 18 Plan §10 criteria, retain its stable criterion ID, exact source section and text (or a reproducible text hash plus source artifact), mapped atom ID(s), and acceptance/evidence method. A criterion may map to multiple atoms or share an atom with another criterion only with an explicit, source-backed mapping rationale. A summary row saying “all 18 preserved” is insufficient to close traceability.

For each normative source clause, maintain an atomization decision record showing the source clause, independently pass/fail outcomes identified, resulting atom IDs, and rationale for each split, mapping, aggregation, or exclusion. For every proposed merge/equivalence, compare actor, action/invariant, object, condition/profile, expected result, and acceptance outcome field by field; record the compared source references and why no distinct residual outcome is lost. This decision record is required evidence for reconciliation, not optional commentary.

For each H01–H18 case, retain a case-level evidence record with command or procedure, tested runtime/version, source and artifact SHA, environment/profile, exit code or explicit non-process outcome, redacted evidence location, and expected-versus-observed result. Record the homologation case and its outcome-to-atom mapping; missing fields keep that case NOT_VERIFIED. These evidence fields prove a case execution and do not by themselves create extra denominator atoms.

## Profiles and applicability

Maintain one canonical union matrix with explicit applicability per release profile, rather than selecting a convenient denominator. At minimum, represent local stdio single-user and local multiprocess; represent HTTP gateway and HTTP native separately as specified by the Plan. The required universal local objective includes M1–M4. Remote activation, enterprise/multi-tenant claims and OAuth-native deployment are not implied by a local profile; remote-specific requirements remain in the union and are included in any profile that announces or requires them.

Each atom's applicability is `ALWAYS`, `PROFILE_CONDITIONAL`, or `CLAIM_CONDITIONAL`, with its condition recorded. A condition does not remove the atom from the union. For a selected profile, count every applicable mandatory atom, including `BLOCKED`, `NOT_VERIFIED` and `NOT_STARTED`. Mark `NOT_APPLICABLE` only when the source condition is false for that profile and the justification is recorded; it does not waive another profile. A profile not selected or not sufficiently specified has no official percentage.

## Canonical matrix schema proposal

Required columns: canonical ID; exact source references (document/version/section/ID/text hash); V3.1 G/U parent(s); stable §10 criterion ID(s), exact citation/text hash and mapping rationale; A/H cross-references; atomic outcome; actor/object; applicability and condition; priority; profile(s); dependencies; owner; acceptance criterion; positive/negative test; evidence record including command/procedure, tested version, exact SHA, environment/profile, exit code or explicit non-process outcome, redacted evidence location and expected-versus-observed result; status; rollback; risk; clause-level atomization decision; field-by-field rationale for every split/equivalence/aggregation/exclusion; reviewer and review SHA.

Keep current `V31:P:*` candidate IDs as provenance aliases until each row is reconciled. Do not silently delete or renumber candidates. Every candidate receives exactly one disposition: `MAPS_TO(atom_id)`, `SPLIT_INTO(atom_ids)`, `AGGREGATE_OF(atom_ids)`, `EVIDENCE_ONLY(atom_id)`, or `REJECTED_NON_NORMATIVE` with source-backed rationale. Any new atom gets a stable ID and exact normative citation.

## Freeze gates

1. Reconcile every mandatory clause in Plan Master V3.1 §§1–10, GOAL Master V3.1 §§1–11, and V3.2 addendum §§1–16; every G/U clause, each individual §10 criterion, each D/N historical decision/notes source, every A delivery and every H case must receive an exact-source disposition. Product outcomes map to atoms; mission/execution/evidence duties map to completion-gate records and are excluded from the functional denominator unless they define a product capability. Record F-phase references as superseded/history or trace current preserved outcomes. Preserve exact citations and bidirectional links.
2. Require a clause-level atomization decision record for every normative clause, including identified independent outcomes and field-by-field justification for each split, mapping, aggregation or exclusion; for every equivalence/merge, show the complete comparison and retained source references.
3. Verify no source obligation is omitted, no atom lacks a normative source, every applicability/profile condition is explicit, all candidate IDs have a disposition, all 18 §10 criteria and D/N identifiers have individual source dispositions/backlinks, every F-phase exclusion has a supersession rationale and any current-source residual is mapped, and all H cases have complete case-level evidence fields before any can be marked verified.
4. Preserve all existing mandatory scope. Any genuinely new scope or waiver requires owner approval; no scope is removed by deduplication.
5. Generate the matrix and decision/evidence ledgers deterministically, record their hashes, and run structural checks for duplicate IDs, missing fields, dangling references, unresolved applicability, §10 backlinks, clause-decision coverage and H evidence completeness.
6. Obtain independent read-only audit of those exact artifact hashes; resolve findings, regenerate the final candidate and repeat audit after material changes.
7. Freeze only after those checks. Compute product/profile capability progress separately for each declared profile from VERIFIED requirement atoms / total applicable mandatory requirement atoms. Report mission-gate completion and release readiness separately. Do not report the 54 tracker rows or 829 candidates as an official denominator unless the frozen matrix independently yields that count.

## Open items and current status

- The owner has authorized incorporating V3.2 and the full GOAL, but no distribution profile selecting remote activation has been located. Preserve remote requirements in the union; do not silently announce remote support or remove them.
- The existing 87 `MERGE_DUPLICATE` operations were rejected as count-reducing without atom-level proof. This draft does not reverse that decision; each candidate remains to be reconciled individually.
- This is a proposed method, not the frozen matrix. It does not decide every atom, prove baseline/source parity, resolve public npm access, or establish requirement acceptance.
- Independent method review by Hume on 2026-12-15 identified three traceability gaps: H evidence fields were not all required by the schema; §10's 18 criteria lacked mandatory per-criterion backlinks; and clause-level split/equivalence rationale was not specified as required evidence. The method has been amended above. Hume's follow-up reviewed the amended draft at SHA-256 `2E33BCE5C97B1AEBDC6610204F896D7CF48AA41D1E9957AA6CC13555B8F6884D` and confirmed all three method requirements are now explicit; this does not mean the matrix/backlinks/H evidence records are populated or accepted.
- G00 remains `IN_PROGRESS`; denominator/progress remain `NOT_VERIFIED`; product remains `NOT_RELEASE_READY`.

## Independent method review record

- Reviewer: Hume (separate read-only subagent; no external provider calls).
- Scope: method completeness against V3.1/V3.2 sources; not implementation validation, matrix audit, or release certification.
- Reviewed draft path: this file in the active worktree; reviewed before the amendments recorded above.
- Findings accepted: (1) add complete per-case H evidence fields; (2) require stable ID, exact citation/text hash, atom backlinks and acceptance method for each of the 18 §10 criteria; (3) require clause-level outcome decomposition and field-by-field merge/equivalence rationale.
- Findings rejected: none.
- Follow-up reviewer: Lorentz, separate read-only subagent, reviewed the exact amended artifact SHA listed above.
- Follow-up result: `PASS` for the bounded method review; all three prior findings corrected and scope/applicability/denominator rules preserved. Matrix completion, clause ledger population, H case evidence and release readiness were expressly outside the review and remain unverified.
