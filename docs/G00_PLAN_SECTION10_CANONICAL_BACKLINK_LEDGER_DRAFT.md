# G00 — Plan V3.1 §10 individual backlink ledger

Status: **DRAFT / SOURCE-LINKED / CANONICAL ATOM BACKLINKS NOT RECONCILED**

## Provenance and hash convention

Normative source: Plan Master V3.1 §10, source artifact SHA-256 `164A71476F9F1A1C89205BCDC89CF976A56698DF3FA235A729ACB22242905D66`. The local source copy used for extraction has this exact whole-file hash.

Each row hash below is SHA-256 of the exact numbered criterion line, including its number and punctuation, after Unicode NFC normalization and UTF-8 encoding without a BOM or line terminator. This identifies the source criterion text; it does not prove its mapping or acceptance.

`Candidate G/U parents` repeat the analytical parent references in `GOAL_V3.1_18_CRITERIA_CROSSWALK.md`; they are not canonical atom IDs and do not prove equivalence. `Canonical atom backlink` intentionally remains `NOT_MAPPED` until a source-clause decision maps the outcome to a canonical atom under `G00_CANONICAL_ATOMIZATION_RULES_DRAFT.md`.

## Criterion ledger

| Criterion key | Normative source | Criterion text | Source line SHA-256 | Candidate G/U parents (analytical) | Canonical atom backlink | Mapping state |
|---|---|---|---|---|---|---|
| PLAN10-01 | Plan V3.1 §10 item 1 | Código, tag, pacote e documentação correspondem ao mesmo SHA. | `2FA32C1D092EBDC19898E607012A89693020BE04D694EF5EC8723CADAAD13266` | G00, G10, G11, U18 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-02 | Plan V3.1 §10 item 2 | Baseline reproduzível em ambiente limpo. | `3133206828C6741EEB42013417A4D8F855BFF620396B228083D2F2B4CCD1B1EA` | G00, U17 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-03 | Plan V3.1 §10 item 3 | Contrato MCP e clientes alvo testados. | `AE32105515D6F89AEAB7B65134B078969B87D614732718F94C48894440C48124` | G01, G09, U02, U03, U13, U16 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-04 | Plan V3.1 §10 item 4 | Identidade e autorização aplicadas no servidor. | `48CD81C6F95377ABBCAEF5400423E40A1A08AAA49CEF90A0F7BF3FC1D5F46822` | G02, U04, U10 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-05 | Plan V3.1 §10 item 5 | Projetos não atravessam memória, logs, cache ou jobs. | `9C4D09E4FDFCB25D359B338EC06ED5E8345A0D3E6663BB1DAF29191A996639EC` | G02, G03, G04, U10, U20 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-06 | Plan V3.1 §10 item 6 | Estado e jobs sobrevivem a concorrência e restart. | `90182A1DCDC25A2F8C36D575C4A5B086ECDB77BC8B968E800543C84A24585FCF` | G03, G04, U04, U11, U21 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-07 | Plan V3.1 §10 item 7 | Orçamento impede ultrapassagem concorrente. | `2553D9946E517F49A8432E0BD7F5D04FFA7A61BC58B0BD705F6DE900ED7E369E` | G05, U08 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-08 | Plan V3.1 §10 item 8 | Retries, reviewers e escaladas são contabilizados. | `526055717EC66FFE677F8A556E3257D385E018AC75FD0FC9764D8E4045C8F286` | G04, G05, G07, U08, U17 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-09 | Plan V3.1 §10 item 9 | Auditoria não compartilha o contexto do executor. | `FB28EEA47C00F8EA0ECA300C120064DF1638C82BCB6563F54071A010B8A7534D` | G07, U16 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-10 | Plan V3.1 §10 item 10 | Escalada tem limite de custo, tempo e tentativas. | `488FEF55FD234DA8EE53B4CDBE8D35789604C354415B0F0732C081031A5232AA` | G00, G05, U17 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-11 | Plan V3.1 §10 item 11 | Prompt injection e contexto não confiável são testados. | `D91F3526258FF560467F5D8C4301054E85BB042CE445477725B7B1AB8CF98B83` | G02, G08, U09, U10, U21 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-12 | Plan V3.1 §10 item 12 | Sandbox não executa comandos fora da política. | `570BA58A65908B02734BFBA5F87251014C409AD78CC7342A390DE63CB97D992A` | G08, U09, U10, U21 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-13 | Plan V3.1 §10 item 13 | Logs e traces não vazam segredo ou PII. | `DC33F3D3F0B8C574DEE5473C76A72A507CEBA1214D22DEEA65C1CEAF68AAAA31` | G02, G06, U15, U20 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-14 | Plan V3.1 §10 item 14 | Backup, restore e rollback foram ensaiados. | `6F455A66F6922328B68950599A44701E54774AB669D9DFC92B8DBB653D82E8E9` | G03, G06, U05, U20 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-15 | Plan V3.1 §10 item 15 | Golden set e holdout medem qualidade. | `9C3524099AAD8D5F94F251E4B4F3F1BCBB15327954AC0445C82B44CC612590A1` | G07, G10, U14, U24 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-16 | Plan V3.1 §10 item 16 | SBOM, licença e provenance estão disponíveis. | `8A6D8285269F1EFA95AB4AF1A4B5944C505D0663B4E5B83648D081356BE5B05D` | G10, G11, U18, U23 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-17 | Plan V3.1 §10 item 17 | Cada claim de produto tem evidência. | `F147F94B2C5903D7601F00BA456B75A6FA064020832100F5F2CD7381638762F0` | G00, G11, U18 | `NOT_MAPPED` | `OPEN_G00` |
| PLAN10-18 | Plan V3.1 §10 item 18 | Limitações e perfis suportados estão documentados. | `4D8F2F4D794D2FFE9D43222556E59B09E2E92478141294931193EAEB1EDB3488` | G00, G09, G11, U13, U18 | `NOT_MAPPED` | `OPEN_G00` |

## Current reconciliation state

- 18/18 source criteria have stable ledger keys, exact source line hashes, and a source citation.
- 18/18 canonical atom backlinks remain `NOT_MAPPED`; candidate parent IDs are not substitutes.
- The ledger does not add 18 units to the denominator. It is a traceability record for the normative §10 gates.
- No criterion is promoted to `VERIFIED`; implementation status remains in the separate crosswalk.
- This ledger is a draft; independent verification of all row hashes and a clause-level canonical atom audit remain required before G00 can freeze.

## Initial candidate decision notes — PLAN10-01..PLAN10-06

These are analytical dispositions for candidate review only. They do not resolve the final atomization or authorize a count reduction. All six canonical backlinks remain `NOT_MAPPED` until source-clause comparisons, residual outcomes, and acceptance fields are reconciled in the frozen matrix.

| Criterion | Candidate rows inspected | Current decision | Evidence and unresolved outcome |
|---|---|---|---|
| PLAN10-01 | `V31:P:G00:01–06` (`docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md:11–16`) | `NOT_MAPPED` | The candidate rows separately compare SHA without fixing the expected SHA; inspect ZIP and branch without defining expected parity; prohibit tag mutation; inspect npm without identifying the object/state; and compare README/changelog without specifying parity. These are potential partial overlaps with “package” and other artifact components, but none establishes that code, tag, package and documentation all identify the same expected SHA. Decompose artifact identity and expected equality before mapping; do not discard the ZIP/branch/npm relations without a row-level decision. |
| PLAN10-02 | `V31:P:G00:07`, `V31:P:G00:08`, `V31:P:G00:17` (`docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md:17–18,27`) | `POSSIBLE_MAP_PENDING_PROOF` / backlink `NOT_MAPPED` | `G00:07` identifies a source of truth; `G00:08` reproduces in a clean checkout with a lockfile; `G00:17` is an aggregate of those rows. `G00:08` may cover the criterion's clean reproducibility outcome, but equivalence and required acceptance details (source SHA, environment, install/test commands and exit results) have not been compared and approved. Do not count `G00:17` as a separate atom. |
| PLAN10-03 | `V31:P:G01:07–10`, `V31:P:G01:13` (`docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md:44–50`) | `NEEDS_DECOMPOSITION` / backlink `NOT_MAPPED` | The candidates select at least three real clients, make Codex/Claude conditional on authorization and availability, require another independent client when accessible, call for fixtures/real smoke checks, and aggregate contract/compatibility tests. These indicate distinct contract/protocol and client-coverage outcomes. This is an initial subset, not an exhaustive search of all G01 relations; reconcile client conditions and real-client evidence separately before mapping. |
| PLAN10-04 | `V31:P:G02:01–04` (`docs/G00_ATOMS_G00_G02_U01_U06_DRAFT.md:54–57`) | `NEEDS_DECOMPOSITION` / backlink `NOT_MAPPED` | Candidates include threat model/trust boundaries, the constraint that local identity is not remote authentication, object authorization, and project scopes. Object/scope details remain unknown, and the rows do not prove identity and server-side authorization across applicable surfaces. Enumerate the distinct identity, object, scope and negative-test outcomes before linking. |
| PLAN10-05 | Candidate parents G02, G03, G04, U10, U20 from the crosswalk; no single candidate row selected | `NEEDS_DECOMPOSITION` / backlink `NOT_MAPPED` | The source criterion names memory, logs, cache and jobs as isolation boundaries. The current crosswalk says isolated tests exist but integrated coverage by project/profile is incomplete. Retain each named boundary as an outcome to verify, but decide atomization from independent acceptance outcomes rather than presuming one atom per boundary; an aggregate acceptance may map only if it proves the full set. Do not infer a mapping from parent overlap. |
| PLAN10-06 | `V31:P:G04:01`, `V31:P:G04:03`, `V31:P:G04:05`, `V31:P:G04:07`, `V31:P:G04:08`, `V31:P:G04:24`, `V31:P:G04:25` (`docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md:38,40,42,44,45,61–62`) | `NEEDS_DECOMPOSITION` / backlink `NOT_MAPPED` | Rows concern separate TaskState/JobState, persistent queues, lease/fencing, idempotency, safe retry, restart and an aggregate no-loss/no-duplicate gate. These are candidates for distinct outcomes in the source criterion “state and jobs survive concurrency and restart”; no single row has yet been proven equivalent to the full criterion. Evaluate each directly and treat `G04:25` as aggregate unless an independently testable residual result is demonstrated. |

Review provenance: read-only candidate analysis by Sagan and follow-up bounded review by Feynman. Sagan corrected its initial erroneous file hash to the raw-byte hash `BD530C6BFFD756C1D9DF7DD1742225011DD57DA0891831AB286DC7FDEB2E25DD` and confirmed the committed ledger was not modified. Feynman confirmed the original row/line citations and flags the missing candidate rows now included above, the need to keep PLAN10-03 search explicitly non-exhaustive, and the wording constraint for PLAN10-05. These dispositions remain draft and require source-row reconciliation before becoming canonical backlinks; they are not a matrix audit.

See `docs/GOAL_V3.1_18_CRITERIA_CROSSWALK.md` for current candidate parent relationships and evidence gaps. See `docs/G00_CANONICAL_ATOMIZATION_RULES_DRAFT.md` for the required mapping, split/equivalence rationale, profile rules, and freeze gates.
