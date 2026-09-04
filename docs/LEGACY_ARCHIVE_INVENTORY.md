# Inventário do arquivo legado MM Editorial

## Snapshot

- **Fonte:** https://mmeditorial.com.br/ — API REST pública do WordPress, somente GET.
- **Snapshot concluído em:** 2026-09-04T23:41:40.059Z.
- **Versão do inventário:** `mm-wordpress-inventory/v1`.
- **Identidade do snapshot:** `293ae1167c9d3091babdb85fbbb1154e52fba95d85caf381eee3b8e7642b8e2c`.
- **Posts informados / obtidos:** 1292 / 1292, em 13 páginas.
- **Intervalo cronológico:** 2015-05-13T12:45:14Z (post 11319) a 2026-09-02T17:49:55Z (post 16912).
- **Requisições / retries:** 30 / 2.
- **Pilotos localizados:** 16905, 16908, 16912.

Este documento descreve um snapshot vivo da fonte na data acima, não uma verdade permanente. Uma alteração no WordPress exige uma nova execução e uma nova identidade de snapshot.

## Volume por ano

|  Ano | Posts |
| ---: | ----: |
| 2015 |    31 |
| 2016 |   100 |
| 2017 |    78 |
| 2018 |   103 |
| 2019 |   101 |
| 2020 |    99 |
| 2021 |   174 |
| 2022 |   152 |
| 2023 |   124 |
| 2024 |   143 |
| 2025 |   104 |
| 2026 |    83 |

Foram observados 55 posts cuja modificação pública ocorreu mais de 30 dias após a publicação. A métrica é temporal; não interpreta o motivo da alteração.

## Cenários neutros de escopo

| Coorte de planejamento                            | Posts |
| ------------------------------------------------- | ----: |
| Arquivo completo                                  |  1292 |
| 2020 em diante                                    |   879 |
| 2022 em diante                                    |   606 |
| 2024 em diante                                    |   330 |
| 2025 em diante                                    |   187 |
| Últimos 24 meses (desde 2024-09-04T23:41:40.059Z) |   239 |

São contagens de volume, não recomendações de migração nem avaliação de relevância editorial.

## Taxonomia legada do WordPress

Foram referenciadas 23 categorias e 88 tags únicas. Associações contam posts que referenciam o termo; um post pode ter vários termos.

### Categorias mais associadas

|  ID | Nome                 | Slug                 | Associações | % dos posts | Resolvido |
| --: | -------------------- | -------------------- | ----------: | ----------: | :-------: |
|  76 | ZF                   | zf                   |         654 |       50.6% |    sim    |
| 121 | Librelato            | librelato            |         261 |       20.2% |    sim    |
| 138 | Becomex              | becomex              |          91 |        7.0% |    sim    |
|   1 | Sem categoria        | sem-categoria        |          79 |        6.1% |    sim    |
| 127 | Foton                | foton                |          69 |        5.3% |    sim    |
| 136 | TE                   | te-release           |          53 |        4.1% |    sim    |
|  78 | FPT Industrial       | fpt-industrial       |          46 |        3.6% |    sim    |
| 131 | SVD Transportes      | svd                  |          16 |        1.2% |    sim    |
|  77 | MA8 Consulting Group | ma8-consulting-group |          10 |        0.8% |    sim    |
|  88 | MM Editorial         | mm-editorial         |          10 |        0.8% |    sim    |
| 130 | Cine Tupi            | cine-tupi            |           8 |        0.6% |    sim    |
| 135 | TE                   | te                   |           8 |        0.6% |    sim    |
| 134 | SOS Truck            | sos-truck            |           7 |        0.5% |    sim    |
|  82 | Corghi               | corghi               |           6 |        0.5% |    sim    |
|  84 | Eventos              | eventos              |           4 |        0.3% |    sim    |

### Tags mais associadas

|  ID | Nome           | Slug           | Associações | % dos posts | Resolvido |
| --: | -------------- | -------------- | ----------: | ----------: | :-------: |
|  96 | ZF             | zf             |          99 |        7.7% |    sim    |
| 126 | Librelato      | librelato      |          86 |        6.7% |    sim    |
| 139 | Becomex        | becomex        |          76 |        5.9% |    sim    |
| 180 | ZF Aftermarket | zf-aftermarket |          36 |        2.8% |    sim    |
| 164 | TE             | te             |          17 |        1.3% |    sim    |
| 100 | TRW            | trw            |          12 |        0.9% |    sim    |
| 184 | SACHS          | sachs          |           6 |        0.5% |    sim    |
| 141 | Agronegócio    | agronegocio    |           5 |        0.4% |    sim    |
| 159 | FIERGS         | fiergs         |           4 |        0.3% |    sim    |
| 156 | Amecomex       | amecomex       |           3 |        0.2% |    sim    |
| 140 | Deloitte       | deloitte       |           3 |        0.2% |    sim    |
| 197 | Foton          | foton          |           3 |        0.2% |    sim    |
| 157 | OEA            | oea            |           3 |        0.2% |    sim    |
| 166 | SVD            | svd            |           3 |        0.2% |    sim    |
|  97 | Aftermarket    | aftermarket    |           2 |        0.2% |    sim    |

Esses termos são **taxonomia legada do WordPress**. Nomes de empresas não estabelecem cliente atual/histórico, Organization, Case, conta ou autorização de página.

## Autoria técnica

A API expôs 2 IDs numéricos distintos. A distribuição de posts entre eles, sem consultar perfis ou identidades, é: 1289, 3. O inventário não consulta `/wp/v2/users` e não inclui dados pessoais.

## Featured media

| Medida                                     |        Total |
| ------------------------------------------ | -----------: |
| Posts com featured media                   |         1235 |
| Posts sem featured media                   |           57 |
| IDs únicos referenciados                   |         1162 |
| Registros resolvidos                       |         1161 |
| Registros não resolvidos                   |            1 |
| Registros resolvidos com alt não vazio     |    31 (2.7%) |
| Registros resolvidos com alt vazio         | 1130 (97.3%) |
| Registros resolvidos com caption não vazia |          234 |
| Total público da biblioteca de mídia       |         1655 |

A única referência não resolvida é o featured-media ID `12722`, associado pelo WordPress ao post `12727`. A associação indica apenas que o WordPress relaciona a mídia ao post. Ela não comprova direitos de reutilização. O total da biblioteca não prova uso em posts. Esta análise detalha somente featured media referenciada; imagens inline são contadas estruturalmente, sem inventário completo de seus metadados.

## Estruturas dos corpos

| Fato estrutural observado        | Posts | % do arquivo |
| -------------------------------- | ----: | -----------: |
| Estrutura textual simples¹       |  1057 |        81.8% |
| Imagens no corpo                 |    89 |         6.9% |
| Títulos internos                 |     7 |         0.5% |
| Listas                           |  1074 |        83.1% |
| Blockquotes                      |     1 |         0.1% |
| Tabelas                          |    16 |         1.2% |
| Iframe/embed/object/video/audio  |     7 |         0.5% |
| Embed do YouTube                 |     6 |         0.5% |
| Embed do Vimeo                   |     0 |         0.0% |
| Shortcodes reconhecíveis         |     4 |         0.3% |
| Construções entre colchetes      |    58 |         4.5% |
| Estilos inline                   |   192 |        14.9% |
| Markup ativo/script-like         |     0 |         0.0% |
| Marcadores Page N/M              |     1 |         0.1% |
| Comentários de bloco Gutenberg   |     0 |         0.0% |
| Tags fora do conjunto estrutural |    28 |         2.2% |
| Sem featured media               |    57 |         4.4% |

¹ Estrutura textual simples permite parágrafos, títulos, listas, blockquotes, links e ênfase, mas não contém imagem, embed, tabela, shortcode reconhecido, estilo inline, markup ativo, comentário Gutenberg ou tag incomum. É uma coorte técnica, não uma declaração de prontidão.

Os corpos foram parseados em memória e descartados. O snapshot persistido contém somente flags/contagens derivadas; não contém HTML bruto nem EditorialDocuments.

## Superfície de URLs legadas

| Medida                       | Total |
| ---------------------------- | ----: |
| Paths legados únicos válidos |  1292 |
| URLs inválidas               |     0 |
| URLs de origem estrangeira   |     0 |
| Paths duplicados             |     0 |
| Slugs duplicados             |     0 |

O inventário preserva e quantifica a superfície existente. Não escolhe URL futura, canonical, redirects ou estrutura `/releases`.

## O que o inventário não estabelece

- vínculo de cliente ou status de conta atual/histórico;
- direitos de reutilização de imagens;
- aprovação editorial ou de publicação;
- prioridade ou recorte recomendado de migração;
- URL final, canonical ou política de redirects;
- prontidão de produção de qualquer Article/revision.

## Decisões para Marta

1. Migrar o arquivo completo ou adotar um recorte cronológico explícito?
2. Preservar paths legados quando possível ou adotar nova estrutura com redirects revisados?
3. Quais imagens legadas podem ser reutilizadas, e quem confirma direitos e alt/caption?
4. Como categorias/tags com nomes de empresas devem ser revisadas contra o novo modelo de Organization, sem inferência automática?
5. Quem aprova conteúdo migrado e cada revisão para a nova publicação?
6. Quais estruturas legadas exigem revisão editorial/manual antes de qualquer normalização em escala?
