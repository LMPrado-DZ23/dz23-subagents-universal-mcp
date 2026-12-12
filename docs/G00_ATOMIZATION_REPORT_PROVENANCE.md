# G00 — proveniência dos relatórios de candidatos

Data da verificação: 2026-12-12. Os quatro JSONs abaixo estão no diretório `outputs` local, fora deste repositório. Os hashes e contagens permitem confirmar identidade quando os arquivos estiverem disponíveis; o conteúdo integral não está versionado neste checkout.

| Lote | Arquivo externo | SHA-256 | Registros / IDs únicos | Recomendações conforme o schema de origem |
|---|---|---|---:|---|
| G00–G02/U01–U06 | `DZ23_AUDITORIA_ATOMIZACAO_G00_G02_U01_U06.json` | `e1c4dad556a8abcf94caa295f78f09b240a3acf3c7149d8ddce837c53d23d5ad` | 124 / 124 | AGGREGATE_GATE 7; CONDITIONAL 12; CONSTRAINT 28; DISTINCT_REQUIREMENT 38; NOT_VERIFIED 2; SUBCHECK 37 |
| G03–G05/U07–U12 | `DZ23_AUDITORIA_ATOMIZACAO_G03_G05_U07_U12.json` | `dabd8d6df02ad27b00bcec4acdfe1b3e8fe95334fd6ecac59539bca93268662a` | 271 / 271 | DISTINCT_REQUIREMENT 76; CONSTRAINT 24; CONDITIONAL 36; SUBCHECK 123; AGGREGATE_GATE 3; MERGE_DUPLICATE 9 |
| G06–G08/U13–U18 | `DZ23_AUDITORIA_ATOMIZACAO_G06_G08_U13_U18.json` | `356f82159aca989c92d188875c98d92b9e237ab3a1c83fb58406f195bd77d8c7` | 249 / 249 | retain_distinct 13; subcheck 60; NOT_VERIFIED 7; conditional 21; aggregate 31; merge_duplicate 74; constraint 43 |
| G09–G11/U19–U24 | `DZ23_AUDITORIA_ATOMIZACAO_G09_G11_U19_U24.json` | `6464bbcc63609cf179925cbabac923b1b3835de0ef21916b7fa08e46b2b13dd1` | 179 / 179 | retain_distinct 40; conditional 31; constraint 16; aggregate 5; subcheck 83; merge_duplicate 4 |

## Verificação local

- Os quatro JSONs foram parseados; as somas por lote dão 823 registros.
- Os 823 IDs são globalmente únicos entre os quatro relatórios.
- O schema e a taxonomia diferem entre lotes; os rótulos acima não foram normalizados nem somados como decisões canônicas.
- Os relatórios declaram recomendações de auditoria, `implementation_status=NOT_ASSESSED`/`evidence_status=NOT_VERIFIED` ou equivalentes e `denominator_effect=NONE`. Eles não aprovam candidatos nem congelam a matriz.
- Os inventários Markdown por lote e os rascunhos de reconciliação versionados estão em `G00_ATOMS_*.md` e `G00_ATOMIZATION_AUDIT_DECISIONS.md`.

EVIDENCE: PowerShell `ConvertFrom-Json`, contagem de `decisions`/`candidates`, `Sort-Object -Unique` nos IDs e `Get-FileHash -Algorithm SHA256` nos quatro arquivos externos -> 124+271+249+179 = 823; 823 IDs únicos; hashes correspondem à tabela.

## Pendências G00

Ainda é necessária a reconciliação por ID com as cláusulas normativas, critérios de aceite, perfil/aplicabilidade e ligações G↔U↔§10↔A/H. Agregadores, subchecks, restrições, casos de teste e alvos condicionais não entram automaticamente no denominador. O denominador 54 continua sendo apenas roll-up provisório e 823 continua sendo inventário de candidatos. Esta verificação não fecha G00.
