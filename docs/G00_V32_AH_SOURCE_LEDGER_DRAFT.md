# G00 V3.2 A/H source ledger — DRAFT

**Status:** DRAFT ONLY. Every A/H record status is `NOT_VERIFIED`. This artifact does not approve equivalence, acceptance, applicability, a denominator, or release readiness; it does not freeze G00.

## Provenance

- Requested standalone source `C:\Users\lmpra\Downloads\DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`: **unavailable** at creation time.
- Normative tracked repository copy used as fallback: `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt` (Git-tracked).
- SHA-256 of the exact source file bytes: `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`.
- Existing provenance record: `docs/G00_ATOMIZATION_AUDIT_DECISIONS.md` states the versioned repository copy is normative per owner decision/traceability and that byte identity to a standalone attachment is `NOT_VERIFIED`. `docs/GOAL_V3.2_ADENDUM_TRACEABILITY.md` points to this source and to the A/H crosswalk. No claim is made that the unavailable Downloads copy is byte-identical.
- Source anchors: A clauses are on §13, physical source line 42, ID anchors `A01`–`A09`; H clauses are on §14, physical source line 45, ID anchors `H01`–`H18`. Each `clause_sha256` hashes the exact UTF-8 text shown in the “Literal source wording” cell, excluding the following separator/next ID. The file SHA above binds these line/anchor locations to the complete source snapshot.
- Link classification: A→G/U links below are exactly those declared in the A clauses. H→A/G/U/Plan §10 links are analytical candidates from `docs/GOAL_V3.2_A_H_CROSSWALK_DRAFT.md`; they are not declared by the source, imply no equivalence, and remain `NOT_VERIFIED`. `UNKNOWN` means the existing crosswalk does not assign a specific link.

## A01–A09 — source-declared delivery links

| ID / source | Normative A→G/U link | Literal source wording | clause_sha256 | State |
|---|---|---|---|---|
| A01 — §13, line 42, anchor `A01` | G00–G01 (`SOURCE_DECLARED`) | A01 inventário baseline e paridade com plugin de referência (G00–G01). | `6ACF7A700D51CDFE3EC39047F6B78536E57EDC50E8F43A925CBF027B3040FB74` | NOT_VERIFIED |
| A02 — §13, line 42, anchor `A02` | G01–G03 (`SOURCE_DECLARED`) | A02 contratos HostAdapter/ModelProvider/AgentRuntime e migrações (G01–G03). | `3FBF43D2BAA352EF1F51E6D83A0230B8F80FC3667EE4B6868E066B4833587726` | NOT_VERIFIED |
| A03 — §13, line 42, anchor `A03` | G02/G08 (`SOURCE_DECLARED`) | A03 políticas e workspace isolado (G02/G08). | `0B1B72BBFFCF94F0109755CE9C66E9B5624A9A8F36A28BD9E32454FF77D62DA4` | NOT_VERIFIED |
| A04 — §13, line 42, anchor `A04` | G03–G06 (`SOURCE_DECLARED`) | A04 jobs duráveis, leases, sessões e ledger (G03–G06). | `8D8FE882008B3ECC0E8B2192D698A4F14E2EC226AD0E30FE261462EDC34AB9BD` | NOT_VERIFIED |
| A05 — §13, line 42, anchor `A05` | G05/G09 (`SOURCE_DECLARED`) | A05 adaptadores P0 e autenticação oficial (G05/G09). | `F458325CF332302553C468A57A423A7AD4C5DA1106A3D07E34228C090379E4C2` | NOT_VERIFIED |
| A06 — §13, line 42, anchor `A06` | G07–G09 (`SOURCE_DECLARED`) | A06 operações MCP/CLI/plugins e setup (G07–G09). | `4E882418569C48249A041295E5960D6851EDA655C0B0E97233C8B67D135A8CD4` | NOT_VERIFIED |
| A07 — §13, line 42, anchor `A07` | G07–G09 (`SOURCE_DECLARED`) | A07 swarm, revisão, rescue, handoff e integração (G07–G09). | `34C7ED7AAA65FEF5405D6977B672496946E3A7DA498DA6590AB882D2FA166E07` | NOT_VERIFIED |
| A08 — §13, line 42, anchor `A08` | G06/G10 (`SOURCE_DECLARED`) | A08 observabilidade, benchmarks, distribuição e segurança supply chain (G06/G10). | `607F4DF24BB2098EDCFC902A2FEABBE49FDFB406612BDDF77C60E175B6323FB6` | NOT_VERIFIED |
| A09 — §13, line 42, anchor `A09` | G11 (`SOURCE_DECLARED`) | A09 homologação e auditoria independente (G11). | `E83D3B762BEF31E440C7E503025629EB42F86B1688CC96ED1FBC56903A4278E8` | NOT_VERIFIED |

**A→§10:** not source-declared. Any future association must be separately labeled analytical and must not expand or replace the declared A→G/U relationships.

## H01–H18 — homologation source and analytical crosswalk

The H sentence has combined source wording on one physical line. Subcases below split only the stated scenarios/dimensions for evidence tracking; they do not create additional requirements or change the literal clause.

| ID / source | Literal source wording | Subcases for evidence records (non-normative split) | Analytical links only: A / G/U / Plan §10 | clause_sha256 | State |
|---|---|---|---|---|---|
| H01 — §14, line 45, `H01` | H01 instalação limpa Windows/Linux e macOS quando anunciado, update/uninstall/rollback sem destruir config. | OS anunciados; instalação limpa; update; uninstall; rollback; preservação da configuração. | A: none assigned; G/U: G09,G11 / U12,U13,U18,U19,U23; Plan §10: 10.01,10.14,10.18 | `CFBBD72457FB10D647B1CC8C065910FD1151A88A784DDB8A56DAE720E539E4CB` | NOT_VERIFIED |
| H02 — §14, line 45, `H02` | H02 Claude Code→Gemini CLI e Claude Code→Qwen Code com tarefa real e resultado verificável. | Claude Code→Gemini CLI; Claude Code→Qwen Code; tarefa real e resultado por par. | A: none assigned; G/U: G01,G09,G11 / U02,U06,U13,U16,U23; Plan §10: 10.03,10.18 | `8D34EBFF285B99A100B29928D32D0AF9002C1AACC5EE62BF462BD0C3ADC63B80` | NOT_VERIFIED |
| H03 — §14, line 45, `H03` | H03 Codex→runtime independente; outro host compatível→DZ23; mínimo três hosts reais e três runtimes reais, incluindo Gemini e Qwen para perfil completo. | Codex→runtime independente; outro host compatível→DZ23; mínimo de três hosts reais; mínimo de três runtimes reais; Gemini e Qwen no perfil completo. | A: none assigned; G/U: G01,G09,G11 / U01,U02,U06,U13,U16,U23; Plan §10: 10.03,10.18 | `B1737EC1D89F3AC7726BC3DB28DA6669E862F938C82376705B26E4CB6BBA0687` | NOT_VERIFIED |
| H04 — §14, line 45, `H04` | H04 revisão read-only sem alterações, revisão adversarial com falha semeada detectável. | Revisão read-only sem alteração; revisão adversarial; falha semeada detectada. | A: none assigned; G/U: G07,G08,G11 / U16,U21; Plan §10: 10.09,10.11 | `D493358B30A9343F4C325087A2F6E9D74E6822F09AF177158E58A27BCA164C1E` | NOT_VERIFIED |
| H05 — §14, line 45, `H05` | H05 rescue corrige defeito reproduzível, testes falham antes e passam depois. | Defeito reproduzível; teste falha antes; rescue corrige; teste passa depois. | A: none assigned; G/U: G04,G07,G08,G11 / U11,U16,U21; Plan §10: 10.06,10.09 | `CC6B8C86E335F18C89BF992326609D8D2A7ED3A86F3C8DB3CA4F1344645BD945` | NOT_VERIFIED |
| H06 — §14, line 45, `H06` | H06 swarm paralelo com conflito controlado, revisão independente e integração sem sobrescrever mudanças. | Swarm paralelo; conflito controlado; revisão independente; integração preservando mudanças. | A: none assigned; G/U: G04,G07,G08,G11 / U04,U11,U16,U21; Plan §10: 10.06,10.09 | `76B62DE8CED6A5BFB9022CB503CA28E5E9CBFCF2983A0157597F7901EF6E4579` | NOT_VERIFIED |
| H07 — §14, line 45, `H07` | H07 background, status/result, pause/resume/cancel, crash/restart e orphan reconciliation. | Background; status/result; pause/resume/cancel; crash/restart; reconciliação de órfãos. | A: none assigned; G/U: G03,G04,G11 / U11,U17; Plan §10: 10.06,10.08,10.10 | `EC55F7DAF40A938A200992B1F2601B7578CA5697AF44F3F5827607E29DB2C9CE` | NOT_VERIFIED |
| H08 — §14, line 45, `H08` | H08 handoff entre hosts sem perda de requisitos ou duplicação; import nativo somente onde comprovado. | Handoff entre hosts; preservação de requisitos; ausência de duplicação; import nativo apenas onde comprovado. | A: none assigned; G/U: G01,G04,G09,G11 / U04,U05,U16,U17; Plan §10: 10.03,10.06,10.17,10.18 | `1F30406213BAE5323BD5220D98CBBE1C52BDC2869B51DA166AA0937129CC9C96` | NOT_VERIFIED |
| H09 — §14, line 45, `H09` | H09 fallback quota/timeout/indisponibilidade sem duplicar efeitos. | Fallback por quota; timeout; indisponibilidade; sem duplicar efeitos. | A: none assigned; G/U: G04,G05,G11 / U07,U08,U11,U17; Plan §10: 10.06,10.07,10.08 | `3158D3525D795A4BC12A77F711DE4D71464F8FCEFE7EDB21841D2F55AE3C79BD` | NOT_VERIFIED |
| H10 — §14, line 45, `H10` | H10 ledger concorrente e bloqueio de custo desconhecido/pago não autorizado. | Ledger concorrente; bloquear custo desconhecido; bloquear gasto pago não autorizado. | A: none assigned; G/U: G05,G11 / U08,U17; Plan §10: 10.07,10.08,10.10 | `B466B22122102ECBAE78FE444CBBD2F74B62E745EF152E420A38A636B13706E2` | NOT_VERIFIED |
| H11 — §14, line 45, `H11` | H11 ataques de isolamento, injection, traversal, symlinks, egress, secrets, IDOR, privilege escalation, replay e recursão. | Isolamento; injection; traversal; symlinks; egress; secrets; IDOR; privilege escalation; replay; recursão. | A: none assigned; G/U: G02,G08,G11 / U09,U10,U20,U21; Plan §10: 10.04,10.05,10.11,10.12,10.13 | `50C370924C9F1C4AA1D78C25441BD516F722914CFC883760BB625C48EC377269` | NOT_VERIFIED |
| H12 — §14, line 45, `H12` | H12 backup/restore, migração e rollback. | Backup; restore; migração; rollback. | A: none assigned; G/U: G03,G06,G10,G11 / U05,U20,U23; Plan §10: 10.14 | `DE609EC29608214E694D667E8D5BBF630CCFC45DE1D24F0F0B5648205D82DABD` | NOT_VERIFIED |
| H13 — §14, line 45, `H13` | H13 compatibilidade MCP real, negociação, schemas, erros, cancelamento, clientes e transporte anunciados. | Compatibilidade MCP real; negociação; schemas; erros; cancelamento; cada cliente e transporte anunciado. | A: none assigned; G/U: G01,G09,G11 / U02,U03,U13,U16,U23; Plan §10: 10.03,10.18 | `95AD0708A75EEB8931A682F938D712B36D2F461B8F973DF678EFD3F65599FAA3` | NOT_VERIFIED |
| H14 — §14, line 45, `H14` | H14 regressão de todas as ferramentas existentes. | Inventário de ferramentas existente; regressão correspondente por ferramenta. | A: none assigned; G/U: G11; G/U específicos `UNKNOWN` até vínculo ao inventário de tools; Plan §10: `UNKNOWN` | `A594B4F48E165D21A53E448CEE9BC053CE981106134718D88BBCCCB957A6640D` | NOT_VERIFIED |
| H15 — §14, line 45, `H15` | H15 release reproducível, SBOM, licenças, provenance, secret/dependency scan e documentação sincronizada. | Release reproduzível; SBOM; licenças; provenance; secret/dependency scan; documentação sincronizada. | A: none assigned; G/U: G00,G10,G11 / U18,U19,U23; Plan §10: 10.01,10.16,10.17,10.18 | `B7B1EB91D8FAC934BBD7E39F966A476FD1C3810414928AEA28CC7840274E2A66` | NOT_VERIFIED |
| H16 — §14, line 45, `H16` | H16 benchmark contra codex-plugin-cc em fluxos comuns e contra baseline DZ23 em qualidade, latência, custo, taxa de sucesso e recuperação; comparação justa, mesmas tarefas, ambiente e orçamento, amostras e resultados brutos. | codex-plugin-cc em fluxos comuns; baseline DZ23; qualidade; latência; custo; taxa de sucesso; recuperação; mesmas tarefas/ambiente/orçamento; amostras; resultados brutos. | A: none assigned; G/U: G07,G10,G11 / U14,U24; Plan §10: 10.15 (10.17 somente para claims resultantes) | `832F2E7FEF9D8F4AB7506FA21FB8665981231CBF6727AA9EBD7DDE50829D890E` | NOT_VERIFIED |
| H17 — §14, line 45, `H17` | H17 auditoria independente do SHA final e artefato instalado. | Auditoria independente; SHA final; artefato instalado; correspondência entre ambos. | A: none assigned; G/U: G10,G11 / U18,U23; Plan §10: 10.01,10.16,10.17 | `2DD503854F87873293039ACC550AE934E6ACE217439306EF39713E8F6CE4A5A1` | NOT_VERIFIED |
| H18 — §14, line 45, `H18` | H18 falhas externas não viram sucesso; testes reais separados de fixtures. | Falhas externas não classificadas como sucesso; testes reais distinguidos de fixtures. | A: none assigned; G/U: G01,G04,G05,G09,G11; U específico `UNKNOWN` até inventário; Plan §10 por cenário `UNKNOWN` | `32726889700B1251D9DA7C6FFF9F6693ED3358A558A5AA59837AF5CCC2AEE143` | NOT_VERIFIED |

## Evidence fields — required separately for every case/subcase

No evidence is asserted by this draft. Create one evidence record per applicable case/subcase with all fields below; leave unknowns explicit. Redact secrets and personal data while retaining enough output to reproduce the claim.

| Field | Value |
|---|---|
| Case/subcase ID | `NOT_VERIFIED` |
| Command / invocation | `NOT_VERIFIED` |
| Tool/runtime/client version | `NOT_VERIFIED` |
| Source and candidate SHA | `NOT_VERIFIED` |
| Environment (OS, architecture, profile, relevant configuration) | `NOT_VERIFIED` |
| Exit code | `NOT_VERIFIED` |
| Redacted evidence path or excerpt + digest | `NOT_VERIFIED` |
| Expected result (source-derived) | `NOT_VERIFIED` |
| Observed result | `NOT_VERIFIED` |
| Evidence classification (real / fixture / static / other) | `NOT_VERIFIED` |
| Case status | `NOT_VERIFIED` |

## Overlaps and non-merger rule

Potential overlaps recorded by the existing analytical crosswalk are not deduplications: A05 with H02/H03; A06 with H01/H13/H14; A07 with H04–H09; A09 with H01–H18. Preserve each ID and its own evidence record. Any later merge/equivalence proposal must compare requirement object, behavior and acceptance evidence, remain explicitly analytical, and receive independent review; this draft makes no such decision.

## Scope and limitations

- All 27 IDs remain `NOT_VERIFIED`; this ledger does not alter any existing matrix, status, progress count or release state.
- H subcase labels and all H→A/G/U/Plan §10 relationships are analytical aids from the existing draft crosswalk, not added normative requirements.
- The standalone Downloads source was absent; identity of that file against the tracked source is `NOT_VERIFIED`.
- DRAFT ONLY; no denominator freeze or G00 approval.
