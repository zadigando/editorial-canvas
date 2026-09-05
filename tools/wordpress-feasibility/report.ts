import type {
  FeasibilityOutcome,
  FeasibilityResultRow,
  FeasibilitySummary,
  SampleCohort,
  SampleSelectionEntry,
  StructuralCategory,
} from "./contracts.ts";

function percent(value: number, total: number): string {
  return total === 0 ? "0.0%" : `${((value / total) * 100).toFixed(1)}%`;
}

const OUTCOME_ORDER: FeasibilityOutcome[] = [
  "NORMALIZED_CLEAN",
  "NORMALIZED_WITH_REVIEW",
  "CONTENT_WITHHELD",
  "NORMALIZATION_FAILED",
  "SOURCE_CHANGED",
];

const COHORT_LABELS: Record<SampleCohort, string> = {
  pilot: "Pilotos conhecidos",
  pageMarker: "Marcador Page N/M",
  recognizedShortcode: "Shortcode reconhecido",
  embed: "Embed/iframe/object/video/audio",
  table: "Tabela",
  inlineImage: "Imagem inline",
  inlineStyle: "Estilo inline",
  bracketConstruct: "Construção entre colchetes",
  unusualTag: "Tag incomum",
  simpleStructureBaseline: "Estrutura simples (baseline)",
  noFeaturedMedia: "Sem featured media",
  chronologyFloor: "Cobertura pré-2020",
  chronologyCeiling: "Cobertura 2024+",
};

const STRUCTURAL_LABELS: Record<StructuralCategory, string> = {
  headings: "Títulos internos",
  lists: "Listas",
  inlineImages: "Imagens inline",
  tables: "Tabelas",
  embeds: "Embeds",
  shortcodes: "Shortcodes/colchetes",
  inlineStyles: "Estilos inline",
  unusualTags: "Tags incomuns",
  pageMarkers: "Marcadores Page N/M",
};

function cohortCoverageTable(summary: FeasibilitySummary, results: FeasibilityResultRow[]): string {
  const rows = summary.cohortCoverage.map(({ cohort, archiveCount, selectedCount }) => {
    const evaluatedCount = results.filter(
      (row) =>
        row.selectedForCohorts.includes(cohort) && row.sourceConsistencyStatus === "consistent",
    ).length;
    const note =
      selectedCount >= archiveCount
        ? `Todos os ${archiveCount} posts do arquivo com este sinal foram selecionados.`
        : `Amostra parcial de ${archiveCount} posts do arquivo com este sinal.`;
    return `| ${COHORT_LABELS[cohort]} | ${archiveCount} | ${selectedCount} | ${evaluatedCount} | ${note} |`;
  });
  return [
    "| Coorte | Contagem no arquivo | Selecionados | Avaliados | Nota de cobertura |",
    "|---|---:|---:|---:|---|",
    ...rows,
  ].join("\n");
}

function outcomeCountsTable(summary: FeasibilitySummary): string {
  // SOURCE_CHANGED posts are, by definition, not evaluated against the stale
  // inventory row (task §16) — their percentage is of the selected coverage
  // set, never of the evaluated denominator the other four outcomes use.
  const rows = OUTCOME_ORDER.map((outcome) => {
    const count = summary.outcomeCounts[outcome] ?? 0;
    if (outcome === "SOURCE_CHANGED")
      return `| ${outcome} | ${count} | ${percent(count, summary.coverageSetSize)} do conjunto selecionado (não avaliado) |`;
    return `| ${outcome} | ${count} | ${percent(count, summary.evaluatedCount)} do conjunto avaliado |`;
  });
  return ["| Resultado | Contagem | % |", "|---|---:|---:|", ...rows].join("\n");
}

function diagnosticTable(summary: FeasibilitySummary): string {
  // Occurrences = every actual BodyDiagnostic record; affected posts = distinct
  // evaluated posts carrying that code at least once. These differ whenever a
  // single post accumulates the same code more than once (e.g. two unresolved
  // images) — the two counts must never be conflated (see task correction).
  const codes = new Set([
    ...Object.keys(summary.diagnosticOccurrenceCounts),
    ...Object.keys(summary.diagnosticAffectedPostCounts),
  ]);
  const entries = [...codes]
    .map((code) => ({
      code,
      occurrences: summary.diagnosticOccurrenceCounts[code] ?? 0,
      affectedPosts: summary.diagnosticAffectedPostCounts[code] ?? 0,
    }))
    .sort(
      (a, b) =>
        b.occurrences - a.occurrences ||
        b.affectedPosts - a.affectedPosts ||
        a.code.localeCompare(b.code, "en"),
    );
  if (!entries.length) return "Nenhum diagnóstico do normalizador foi emitido na amostra.\n";
  return [
    "| Código | Ocorrências | Posts afetados |",
    "|---|---:|---:|",
    ...entries.map((e) => `| \`${e.code}\` | ${e.occurrences} | ${e.affectedPosts} |`),
  ].join("\n");
}

function structuralSection(category: StructuralCategory, results: FeasibilityResultRow[]): string {
  const evaluated = results.filter((row) => row.structuralComparison.length > 0);
  const observations = evaluated
    .map((row) => row.structuralComparison.find((item) => item.category === category))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const sourceTotal = observations.reduce((sum, item) => sum + item.sourceCount, 0);
  const normalizedTotals = observations.filter((item) => item.normalizedCount !== null);
  const normalizedTotal = normalizedTotals.reduce(
    (sum, item) => sum + (item.normalizedCount ?? 0),
    0,
  );
  const withSource = observations.filter((item) => item.sourceCount > 0).length;
  const sample = observations.find((item) => item.sourceCount > 0)?.observation ?? "—";
  return `### ${STRUCTURAL_LABELS[category]}

- Posts avaliados com este sinal na fonte: ${withSource} de ${evaluated.length}.
- Soma de contagens na fonte: ${sourceTotal}.
- ${normalizedTotals.length ? `Soma de contagens representadas no documento normalizado: ${normalizedTotal}.` : "O grid fechado do EditorialDocument não representa esta categoria como bloco (ver observação)."}
- Exemplo de observação técnica: ${sample}
`;
}

const ORDERED_LIST_GAP =
  "Listas ordenadas com `reversed`, um `start` inválido/não inteiro seguro, ou um `<li value=...>` " +
  'explícito descartam a lista inteira em vez de renumerar; um `start` numérico válido (ex.: `start="5"`) ' +
  "é representado normalmente e não é, por si só, um gatilho de descarte.";

/**
 * Splits the normalizer-gap findings by whether THIS run's own data actually
 * evidences them, rather than presenting known-but-unencountered
 * characterization findings as if they were observed live (task correction).
 * Each bullet is included in at most one section; a bullet with no supporting
 * evidence either way is simply omitted, never fabricated.
 */
function apparentGapsSections(
  summary: FeasibilitySummary,
  results: FeasibilityResultRow[],
): string {
  const evaluated = results.filter((row) => row.structuralComparison.length > 0);
  const hasTableInSample = evaluated.some((row) => row.inventorySourceFeatures.tables > 0);
  const hasEmbedWithheld = (summary.diagnosticOccurrenceCounts["EMBED_WITHHELD"] ?? 0) > 0;
  const hasListStructure = (summary.diagnosticOccurrenceCounts["LIST_STRUCTURE"] ?? 0) > 0;

  const observed: string[] = [];
  const characterized: string[] = [];
  if (hasTableInSample)
    observed.push(
      "Tabelas nunca são representadas (`EditorialDocument` não tem bloco de tabela) — " +
        "todo `<table>` fonte é retido como `UNSUPPORTED_STRUCTURE`.",
    );
  if (hasEmbedWithheld)
    observed.push(
      "Embeds não-YouTube (iframe/object/embed de outros provedores) são sempre descartados via `EMBED_WITHHELD`.",
    );
  if (hasListStructure) observed.push(ORDERED_LIST_GAP);
  else characterized.push(ORDERED_LIST_GAP);

  const section = (title: string, items: string[], note: string) =>
    items.length
      ? `## ${title}\n\n${note}\n\n${items.map((item) => `- ${item}`).join("\n")}\n`
      : "";

  return [
    section(
      "Observed in the live technical coverage set",
      observed,
      "Achados abaixo evidenciados pelos próprios diagnósticos/estruturas desta execução — nenhuma correção foi feita nesta slice:",
    ),
    section(
      "Known normalizer behavior confirmed by characterization",
      characterized,
      "Comportamento determinístico comprovado pelo normalizador existente e por testes offline, " +
        "mas não necessariamente encontrado nesta amostra de 60 posts:",
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Pure template renderer — no I/O, no clock reads. Mirrors wordpress-inventory/report.ts's style. */
export function renderFeasibilityReport(input: {
  summary: FeasibilitySummary;
  sampleSelection: SampleSelectionEntry[];
  results: FeasibilityResultRow[];
}): string {
  const { summary, sampleSelection, results } = input;
  const pilotLines = summary.pilotIdsPresent
    .map((id) => {
      const row = results.find((result) => result.postId === id);
      return `- Post ${id}: ${row ? row.normalizationOutcome : "não avaliado nesta amostra"}.`;
    })
    .concat(summary.pilotIdsAbsent.map((id) => `- Post ${id}: ausente do arquivo carregado.`));

  return `# Legacy Migration Feasibility

## Basis

Este relatório descreve achados de **viabilidade técnica de normalização de corpo**
sobre um conjunto de cobertura estrutural determinístico, não uma extrapolação
para o arquivo completo. Fatos de arquivo (Slice 12) e achados de amostra
(Slice 13) são mantidos separados em todo este documento.

- **Fonte:** ${summary.inventorySnapshotId ? "https://mmeditorial.com.br/ — API REST pública do WordPress, somente GET." : "—"}
- **Identidade do snapshot de inventário usado:** \`${summary.inventorySnapshotId}\`.
- **Execução da feasibility concluída em:** ${summary.completedAt} (iniciada em ${summary.startedAt}).
- **Versão do algoritmo de seleção:** \`${summary.schemaVersion}\`.
- **Tamanho do conjunto de cobertura:** ${summary.coverageSetSize} posts selecionados.
- **Conjunto avaliado (consistência de origem confirmada):** ${summary.evaluatedCount} posts.
- **Requisições HTTP / retries:** ${summary.requestCount} / ${summary.retryCount}.
- **Discrepância de consistência de origem:** ${summary.sourceConsistency.changed + summary.sourceConsistency.removed} de ${summary.coverageSetSize} (${percent(summary.sourceConsistency.changed + summary.sourceConsistency.removed, summary.coverageSetSize)}).

## Coverage

${cohortCoverageTable(summary, results)}

IDs pilotos incluídos (16905, 16908, 16912) — presentes no arquivo carregado:
${summary.pilotIdsPresent.join(", ") || "nenhum"}; ausentes: ${summary.pilotIdsAbsent.join(", ") || "nenhum"}.

## Outcomes

${outcomeCountsTable(summary)}

Percentuais de resultado de normalização (NORMALIZED_CLEAN, NORMALIZED_WITH_REVIEW,
CONTENT_WITHHELD, NORMALIZATION_FAILED) usam o **conjunto avaliado**
(${summary.evaluatedCount}) como denominador. SOURCE_CHANGED usa o **conjunto
de cobertura selecionado** (${summary.coverageSetSize}) como denominador, porque
esses posts nunca foram normalizados contra a revisão de inventário desatualizada
— não fazem parte do conjunto avaliado. Nenhum percentual nesta seção usa o
arquivo completo de 1.292 posts como denominador.

## Diagnostic patterns

${diagnosticTable(summary)}

Estes são os códigos de diagnóstico já existentes no normalizador
(\`tools/wordpress-probe/normalize-body.ts\`), não uma nova taxonomia.

## Structural findings

${structuralSection("headings", results)}
${structuralSection("lists", results)}
${structuralSection("inlineImages", results)}
${structuralSection("tables", results)}
${structuralSection("embeds", results)}
${structuralSection("shortcodes", results)}
${structuralSection("inlineStyles", results)}
${structuralSection("unusualTags", results)}
${structuralSection("pageMarkers", results)}

## Media implications

Esta amostra observa apenas **representação de normalização de corpo**. Ela não
busca metadados de biblioteca de mídia (nenhuma chamada a \`/wp/v2/media\`) — o
normalizador recebe \`media: []\` deliberadamente, então toda imagem inline
produz \`MEDIA_UNRESOLVED\` como achado estrutural esperado, não como defeito do
normalizador. Acessibilidade (alt text) e direitos de reuso permanecem
completamente fora do escopo desta amostra: nenhum texto alternativo foi
inferido, nenhum direito de reuso foi avaliado ou aprovado.

${apparentGapsSections(summary, results)}
## What this DOES NOT establish

- prontidão de publicação;
- aprovação de publicação;
- vínculo de cliente ou status de conta atual/histórico;
- direitos de reutilização de imagens;
- prioridade de migração;
- escopo final de migração;
- estrutura final de URL;
- estratégia de redirect;
- prontidão de SEO;
- percentual de normalização limpa do arquivo completo (esta amostra cobre
  ${summary.coverageSetSize} de 1.292 posts do arquivo, não o arquivo inteiro).

Os resultados de normalização de corpo para os três pilotos conhecidos nesta
amostra são um cross-check de leitura apenas — não substituem nem revertem os
vereditos BLOCKED de \`docs/ARTICLE_PRODUCTION_READINESS.md\`, que avaliam uma
questão mais ampla (prontidão de produção, incluindo autorização e mapeamento
de relacionamento), não normalização de corpo isoladamente:

${pilotLines.join("\n")}

## Engineering questions after Marta

1. Quais gaps aparentes do normalizador (tabelas, embeds não-YouTube, listas
   com numeração não suportada — reversed/start inválido/value por item)
   merecem uma slice isolada futura?
2. Quais estruturas legadas exigem uma fila de exceção manual em vez de
   normalização automática?
3. Quanto de ferramental de revisão de migração se torna necessário sob uma
   migração de arquivo completo?
4. O que muda sob um subconjunto de migração cronológico (por exemplo, apenas
   posts a partir de 2020)?
5. Quais etapas de acessibilidade/mídia permanecem fora da normalização de
   corpo e precisam de um processo dedicado?
6. A amostra de ${sampleSelection.length} posts revelou diagnósticos
   ambíguos o suficiente para justificar uma segunda rodada de amostragem
   dirigida a cohortes específicas?
`;
}
