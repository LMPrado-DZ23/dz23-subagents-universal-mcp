# G00 — proveniência dos relatórios de candidatos

Verificação original dos JSONs e hashes: 2026-12-12. Os quatro JSONs abaixo estão no diretório `outputs` local, fora deste repositório. Os hashes e contagens permitem confirmar identidade quando os arquivos estiverem disponíveis; o conteúdo integral não está versionado neste checkout.

| Lote | Arquivo externo | SHA-256 | Registros / IDs únicos | Recomendações conforme o schema de origem |
|---|---|---|---:|---|
| G00–G02/U01–U06 | `DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json` | `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad` | 124 / 124 | AGGREGATE_GATE 7; CONDITIONAL 12; CONSTRAINT 28; DISTINCT_REQUIREMENT 38; NOT_VERIFIED 2; SUBCHECK 37 |
| G03–G05/U07–U12 | `DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json` | `dabd8d6df02ad27b00bcec4acdfe1b3e8fe95334fd6ecac59539bca93268662a` | 271 / 271 | DISTINCT_REQUIREMENT 76; CONSTRAINT 24; CONDITIONAL 36; SUBCHECK 123; AGGREGATE_GATE 3; MERGE_DUPLICATE 9 |
| G06–G08/U13–U18 | `DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json` | `356f82159aca989c92d188875c98d92b9e237ab3a1c83fb58406f195bd77d8c7` | 249 / 249 | retain_distinct 13; subcheck 60; NOT_VERIFIED 7; conditional 21; aggregate 31; merge_duplicate 74; constraint 43 |
| G09–G11/U19–U24 | `DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json` | `6464bbcc63609cf179925cbabac923b1b3835de0ef21916b7fa08e46b2b13dd1` | 179 / 179 | retain_distinct 40; conditional 31; constraint 16; aggregate 5; subcheck 83; merge_duplicate 4 |

## Verificação local

Revalidação em 2026-12-13: comparação dos JSONs-fonte com os quatro drafts Markdown confirmou 823 IDs originais, seis adições locais no draft G00–G02 (`G00:22–27`) e 829 IDs Markdown atuais, sem colisões entre lotes.

- Os quatro JSONs externos foram parseados; as somas por lote dão 823 registros-fonte com IDs globalmente únicos.
- O inventário Markdown atual contém 829 IDs únicos: os 823 IDs-fonte mais seis candidatos documentais acrescentados depois à atomização G00–G02 (`V31:P:G00:22–27`). Esses seis não são registros presentes no JSON externo e precisam permanecer identificados como adições do draft.
- O schema e a taxonomia diferem entre lotes; os rótulos acima não foram normalizados nem somados como decisões canônicas.
- Os relatórios declaram recomendações de auditoria, `implementation_status=NOT_ASSESSED`/`evidence_status=NOT_VERIFIED` ou equivalentes e `denominator_effect=NONE`. Eles não aprovam candidatos nem congelam a matriz.
- Os inventários Markdown por lote e os rascunhos de reconciliação versionados estão em `G00_ATOMS_*.md` e `G00_ATOMIZATION_AUDIT_DECISIONS.md`.

EVIDENCE: PowerShell `ConvertFrom-Json`, contagem de `decisions`, extração dos IDs únicos dos quatro JSONs e `Get-FileHash -Algorithm SHA256` -> 124+271+249+179 = 823 registros-fonte/IDs únicos, hashes conferem; comparação do inventário Markdown com o JSON G00–G02 -> 130 IDs únicos, incluindo seis adições G00:22–27; total Markdown atual 130+271+249+179 = 829 IDs únicos, sem colisões entre lotes.

### Revalidação local de paridade — 2026-12-15

Os quatro JSONs continuam fora do checkout Git, mas estavam disponíveis no diretório local `outputs` durante a revalidação. `node scripts/verify-g00-atomization-parity.mjs <diretório-local-outputs>` verificou os quatro SHA-256, schema/disposição, IDs-fonte e a classificação consultiva gravada em cada draft: `G00_ATOMIZATION_PARITY=PASS source_ids=823 missing=0 unexpected=0 recommendation_mismatches=0 schemas=4`. Isso confirma paridade estrutural com aqueles arquivos locais, incluindo os rótulos de recomendação por ID; não confirma correção semântica das recomendações, independência dos requisitos, completude normativa nem denominador aprovado. A reprodução em outro clone requer os quatro JSONs de origem.

## Pendências G00

Ainda é necessária a reconciliação por ID com as cláusulas normativas, critérios de aceite, perfil/aplicabilidade e ligações G↔U↔§10↔A/H. Agregadores, subchecks, restrições, casos de teste e alvos condicionais não entram automaticamente no denominador. O denominador 54 continua sendo apenas roll-up provisório; 823 é a contagem de registros nos JSONs-fonte e 829 a contagem atual de IDs únicos nos drafts Markdown, nenhum dos quais é denominador aprovado. Esta verificação não fecha G00.
