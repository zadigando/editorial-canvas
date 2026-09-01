# DESIGN.md — MM Editorial

Fonte de verdade para a direção de arte e o sistema de design **atualmente implementados** neste repositório. Descreve o que existe, o que deve ser preservado e o que pode evoluir intencionalmente — não é uma reformulação nem uma cópia do briefing original (ver `README.md`, que é histórico; ver `CLAUDE.md` para a hierarquia de fontes de verdade do projeto).

## 1. Tese de design

Este site não é um site institucional de agência nem um site de produto. É pensado como uma **publicação editorial viva** — a home é composta como um fluxo de capítulos narrativos (`NarrativeSection`), não como a sequência convencional Hero → Sobre → Serviços → Clientes → Cases → Blog → Footer. Mesmo com componentes tecnicamente separados, a intenção visual é a de um único fluxo editorial contínuo, amarrado pelo "fio editorial" (`ThreadRule`/`ThreadSpine`/`ThreadFrame`).

A MM Editorial é uma redação antes de ser uma agência. O site precisa comunicar isso pela composição — silêncio, ritmo, escala, tipografia, narrativa — não por afirmação verbal.

## 2. Personalidade visual

Editorial, autoral, sóbria, deliberadamente composta. Assimetria controlada (larguras de coluna variadas por capítulo, nunca um grid uniforme de cards do mesmo tamanho) em vez de simetria decorativa. Conteúdo conduz a forma: o tamanho de cada bloco na Home vem da curadoria editorial (`homeVariant`), não de um template fixo.

Isto é deliberadamente diferente da estética genérica de "agência moderna": sem colagens, sem excesso de recortes/adesivos/post-its, sem elementos girados aleatoriamente, sem parallax generalizado, sem linguagem de startup. Essa rejeição está registrada no briefing histórico (§7) e continua válida — é uma das poucas partes do documento histórico que a implementação atual honra ponto a ponto.

## 3. Composição e grid

Existe um grid real, não informal: `editorial-grid` é 4 colunas no mobile, 6 a partir de 768px, 12 a partir de 1024px (`src/styles.css`). As margens e o gutter do grid também respondem em três degraus (1.5rem / 2.5rem / 4rem via `--grid-margin`, `--grid-gutter`).

O que dá o caráter editorial não é o grid em si, mas como ele é ocupado:
- `NarrativeSection` define larguras nomeadas (`column`, `wide`, `split`, `aside`, `full`) que colocam o corpo do texto e o aside em posições assimétricas da grade de 12 colunas — nunca centralizado, quase nunca simétrico.
- Uma coluna estreita e fixa (`index` + `label`, ex. "02 — Quem é a MM") permanece `sticky` à esquerda enquanto o conteúdo do capítulo passa — um comportamento de sumário/legenda de página impressa, não um heading de seção convencional.
- Grandes afirmações (`display-xl`/`display-lg`) e informação editorial pequena (`meta`, rótulos numerados) sempre aparecem juntas na mesma composição — nunca um heading gigante sozinho sem contexto de "capítulo".
- Regras horizontais finas (`border-rule`) separam blocos com regularidade — funcionam como a régua de uma página de publicação, não como divisores decorativos.
- O "fio editorial" é a assinatura visual proprietária: `ThreadRule` (régua com número de capítulo, que se desenha da esquerda para a direita ao entrar na viewport), `ThreadSpine` (segmento vertical com um nó laranja discreto, usado para separar blocos maiores) e `ThreadFrame` (moldura com duas marcas de canto, usada ao redor de mídia). Nenhum desses elementos segue o cursor nem é decorativo em excesso — ver `src/components/editorial/EditorialThread.tsx`.

## 4. Tipografia por função

A tipografia é o principal mecanismo de hierarquia editorial — mais do que cor ou tamanho de bloco. Cinco papéis, cada um com uma função de leitura específica (`src/styles.css`, utilitários `display-xl/lg/md`, `lede`, `body-text`, `meta`):

- **Display** (serifada, Playfair Display) — para afirmações editoriais e títulos de capa/capítulo. É a "manchete": alto contraste, peso pesado, `letter-spacing` negativo, `text-wrap: balance`.
- **Lede** — a abertura de um capítulo ou seção, corpo grotesco mas com peso leve e tamanho maior que o texto corrido — a "linha fina" de uma matéria.
- **Corpo** (`body-text`) — leitura corrida, grotesco leve, `line-height` generoso (1.65).
- **Meta** — monoespaçada, caixa alta, `letter-spacing` largo, sempre em `--brand-muted`. Usada para rótulos de capítulo, datas, tipo de conteúdo (`CASE`, `RELEASE`), navegação. É o "texto de legenda/rodapé de página", nunca corpo de leitura.
- **Navegação** reaproveita `meta` (desktop) e `display-md` (menu mobile) — o menu mobile explicitamente usa a voz de "manchete", não uma lista de links genérica.

O contraste serifada/grotesca é intencional e é a assinatura tipográfica do projeto (mencionado explicitamente no histórico do repositório). Não introduzir uma terceira família ou um mecanismo de ênfase tipográfica adicional (peso variável no hover, por exemplo) sem necessidade editorial concreta — o idioma de interação já usa outro mecanismo para hover (ver seção 10).

## 5. Doutrina de cor

Fonte de verdade: `src/config/brand.ts` + tokens em `src/styles.css`.

O preto é a cor base — texto, estrutura, a maior parte da interface. O laranja oficial (`--brand-primary`, `#FF8300`, amostrado por pixel do arquivo da logo) é **acento pontual**, não cor de fundo extensa: usado em preenchimentos pequenos (selo, marca decorativa) e em elementos puramente decorativos (`aria-hidden`), nunca como grande área de cor. Existe uma segunda variante, `--brand-accent` (laranja escurecido, contraste AA garantido), reservada para texto e estados reais de UI (hover/foco de link) onde o laranja vívido falharia contraste.

O laranja não muda no modo escuro — é o mesmo laranja em qualquer tema; só o fundo/superfície/tinta neutros se invertem (`.dark` em `src/styles.css`). Isso reforça que o laranja é identidade de marca fixa, não um token de UI relativo ao tema.

Regra prática: se uma nova UI está prestes a usar laranja como cor de fundo de um componente inteiro, como cor de múltiplos elementos numa mesma tela, ou como padrão para todo botão/link, isso é o sinal de que o laranja virou "cor de interface indiscriminada" — o oposto da doutrina de marca.

## 6. Forma e superfícies

`--radius` é `0px` globalmente (`src/styles.css`) — decisão deliberada de estética plana/impressa, não um esquecimento. Todo componente shadcn herda esse zero automaticamente via `@theme inline`.

O projeto evita o "componente-card" como unidade padrão. As listagens reais (`cases.tsx`, `clientes.tsx`, home) usam `<article>`/`<li>` simples com uma régua superior/inferior (`border-rule`) e a assinatura de hover `thread-hover`/`thread-hover-row` (um traço laranja fino que "acende" no hover/foco) — não cartões com sombra, borda arredondada ou elevação. A única exceção real é `HeroMedia`, que usa `ThreadFrame` (moldura de régua + marcas de canto) como contêiner, não um card.

Isso é intencional: cantos arredondados, sombras suaves e elevação em camadas são a linguagem visual padrão de biblioteca de componentes (shadcn "out of the box", produtos SaaS) — competem diretamente com a identidade plana e editorial que a marca estabeleceu. Qualquer componente novo, próprio ou de terceiros, deve ser avaliado contra essa regra antes de entrar no site (ver seção 12).

Uma inconsistência real hoje, ainda pendente de correção: ver seção 13 ("Pendências conhecidas").

## 7. Doutrina de motion

Fonte de verdade: `src/config/motion.ts`. Intensidade **moderada por design** — o próprio arquivo declara: "composição acima de animação. Sem scroll hijacking, cursor customizado, parallax generalizado ou loops."

Orçamento real: três durações (`fast: 300ms`, `base: 600ms`, `slow: 900ms`) e uma única curva de easing em todo o projeto (`cubic-bezier(0.16, 1, 0.3, 1)`) — toda transição nova deve usar uma dessas durações e essa curva, não valores inventados.

Duas assinaturas de movimento nomeadas, reaproveitadas em todo o site, não uma por componente:
1. **Reveal** — fade + `translateY(18px)` ao entrar na viewport, 900ms, nunca reverte depois de revelado uma vez (`useInView` desconecta o observer). É hierarquia por sequência (delays pequenos e escalonados, ex. `Math.min(i, 4) * 60`), não espetáculo.
2. **Fio reagindo** — a régua "se desenha" da esquerda para a direita ao entrar na viewport (`ThreadRule`, 700ms) e "acende" um traço laranja fino no hover/foco (`thread-hover`, 500ms). Essas duas variações do mesmo motivo visual (o fio) são a identidade de movimento do site, mais do que fade genérico.

`prefers-reduced-motion: reduce` é respeitado globalmente (durações colapsam a ~0ms) e também de forma pontual: `useInView` retorna `inView: true` imediatamente quando o usuário pede movimento reduzido, e `HeroMedia` não tenta autoplay de vídeo ambiente nesse caso.

Rejeitado explicitamente, tanto pela doutrina quanto pelo briefing histórico ainda válido:
- Scroll hijacking.
- Cursor customizado (mesmo um efeito sutil de "seguir o cursor" em hover cards conta como isso — foi um dos motivos para não adaptar o Link Preview do Originkit tal como vem).
- Parallax decorativo sem função.
- Animações de entrada excessivas ou empilhadas.
- Qualquer movimento que compita com a leitura — a leitura é a prioridade, motion é reforço, não protagonista.

## 8. Imagens e mídia

O padrão de imagem em listas é `object-cover` com proporção fixa por contexto — `4/3` padrão e `16/9` quando o item tem ênfase editorial (`StoryCard`), `3/4` para retrato de pessoa (`PeopleSection`). Carregamento é `lazy` fora da dobra.

O hero (`HeroMedia`) prevê quatro modos (`art`, `image`, `ambient`, `narrative`) na mesma estrutura — trocar de modo não exige mudar o componente, só o dado. Hoje, sem vídeo oficial entregue, o modo ativo é `art`: uma composição tipográfica dentro do `ThreadFrame`, não um placeholder genérico ou uma imagem de banco. Essa é a regra real de mídia do projeto: **quando o asset real não existe, o fallback é editorial (tipografia/composição), nunca decoração genérica.**

Vídeo ambiente (`ambient`) é mudo, em loop, sem controles, decorativo; vídeo narrativo (`narrative`) tem controles e não autoplay — a distinção de modo já existe no modelo de dados (`VideoAsset.mode`) e deve ser respeitada por qualquer componente de vídeo futuro. Poster é obrigatório por design de UX (evita depender do carregamento do vídeo para o hero aparecer), legendas (`track kind="captions"`) são suportadas quando fornecidas.

Não inventar aqui uma política de asset além do que o código já sustenta (grid de imagens, tratamento de compressão, CDN etc.) — isso não está implementado hoje.

## 9. Estados vazios e conteúdo de exemplo

Todo o conteúdo do site vem de dados reais fornecidos pela cliente ou, na ausência deles, de um estado explicitamente marcado como exemplo — nunca de texto/imagem inventado sem sinalização (regra não-negociável, ver `CLAUDE.md`).

O mecanismo para isso é o componente `SampleNotice`: qualquer item de conteúdo (case, release, evento, post, cliente) que hoje é dado mock — porque a MM ainda não entregou o material real — carrega essa marcação visível, discreta o suficiente para não quebrar a composição editorial, mas clara o suficiente para que ninguém confunda um placeholder com conteúdo publicado de verdade.

Regra prática para qualquer nova seção de conteúdo:
- Se o dado é real (veio da cliente e foi aprovado para publicação), renderiza normalmente, sem marcação.
- Se o dado é mock/exemplo de desenvolvimento, usa `SampleNotice`.
- Se não existe nenhum dado ainda (nem real, nem mock relevante) e a seção não teria sentido vazia, a seção **não renderiza** — segue a mesma lógica já usada em `PeopleSection` (ver seção 8: quando não há pessoas cadastradas, a seção fica oculta em vez de mostrar um placeholder genérico "em breve"). Isso vale para qualquer módulo de conteúdo futuro, não só pessoas.

Não criar um segundo mecanismo de "placeholder" ou "em breve" fora do `SampleNotice`/ocultar-seção — manter um padrão único evita inconsistência visual entre módulos.

## 10. Linguagem de interação

O hover em texto/link não muda peso, cor de fundo ou escala — ele "acende" um traço fino em laranja vívido sobre a régua cinza (`thread-hover`/`thread-hover-row`), a mesma assinatura visual do fio editorial em outro contexto. É esse traço, não sublinhado tradicional ou troca de cor de texto, que é o afordance de hover do site (embora sublinhado aconteça em alguns links de corpo/rodapé como reforço adicional, ex. `underline-offset-8 hover:underline`).

Disclosure de conteúdo adicional é feita por dois padrões, ambos recentes e ambos deliberadamente sem biblioteca de animação nova:
- **Prévia de conteúdo relacionado** (`RelatedContentPreview`, sobre `HoverCard` do Radix) — hover/foco revela um painel de texto simples (kind + data + título), sem imagem grande, sem seguir o cursor, sem chamada externa. Só aparece quando existe relação real; não há afordance vazia.
- **Expansão em linha** (`CaseResultsDisclosure`, sobre `Collapsible` do Radix) — clique (não hover) expande métricas/resultados no lugar, sem navegação. Clique foi escolhido deliberadamente sobre hover por acessibilidade de teclado/toque.

Ambos reaproveitam a curva/duração de `motionConfig` via os utilitários `thread-hover-card`/`thread-disclosure` em vez de reintroduzir valores próprios — esse é o padrão a seguir para qualquer disclosure futura.

Navegação ativa (`Header`) marca o item corrente com uma borda inferior na cor de marca — sutil, sem pill, sem fundo destacado.

## 11. Anti-padrões

Diluem a identidade do site (herdados do briefing histórico onde ainda válidos, mais os confirmados pela implementação atual):

- Hero genérico de produto/SaaS (headline + CTA + imagem de banco).
- Grid de cards arredondados intercambiáveis — qualquer card que pareça um catálogo de produto.
- Glassmorphism, sombras difusas em camadas, gradientes decorativos inventados.
- Excesso de "pills"/badges coloridos como decoração de UI.
- Estilo padrão de biblioteca de componentes usado sem adaptação (cantos arredondados default do shadcn, sombra `shadow-md` default, cor de acento aplicada de forma indiscriminada).
- Animação ornamental sem propósito editorial — qualquer motion que exista só porque "parece moderno".
- Cursor customizado ou qualquer elemento que siga o cursor.
- Conteúdo de cliente fabricado — número falso, case falso, depoimento inventado, pessoa fictícia, foto de banco apresentada como equipe ou cliente (ver `CLAUDE.md`, regra não-negociável nº 2).
- "Parede de logos" de clientes — a página de Clientes já rejeita isso explicitamente em sua própria copy ("não uma parede de logos").
- Placeholder genérico ("em breve", ícone de "vazio") fora do padrão já definido na seção 9.

## 12. Estendendo o sistema

Bibliotecas externas (shadcn/ui, Originkit, Cult UI, qualquer outra fonte de componentes) são **recursos de implementação, não autoridades visuais**. Nenhuma delas define como o site deve parecer — as seções 1–11 deste documento definem isso. Um componente deve ser adaptado à linguagem visual da MM Editorial, nunca o contrário.

Antes de adotar um componente externo, avaliar (nesta ordem):
1. Ele resolve um problema real já identificado no projeto, ou é "legal de ter"? Preferir sempre o primeiro.
2. O visual/chrome default dele (cantos arredondados, sombra, gradiente, animação de escala) contraria a seção 6 (forma/superfícies) ou a seção 7 (motion)? Se sim, ele precisa de adaptação real, não só uma prop de cor trocada.
3. Ele traz uma dependência nova (biblioteca de animação, SDK externo) para resolver algo que já é possível com o que o projeto já tem (Radix já instalado, CSS puro via `motionConfig`)?
4. A adaptação necessária é pequena o bastante para valer a pena importar o componente inteiro, ou é mais simples reconstruir só a ideia com as primitivas já usadas no projeto (Radix + utilitários `thread-*`)?

Precedente já registrado no projeto: de seis componentes avaliados de Originkit/Cult UI, nenhum foi adotado como está — dois tiveram só a ideia adaptada (com Radix + CSS já existentes), quatro foram descartados por contrariar exatamente os critérios acima (dependência de motion nova, chrome incompatível com raio zero, ou padrão de interação tipo produto). Esse é o comportamento esperado, não a exceção.

## 13. Pendências conhecidas

Inconsistências identificadas mas ainda não corrigidas. Mantidas aqui, em vez de silenciosamente ignoradas, para que qualquer sessão futura (humana ou Claude Code) saiba que já existe consciência do problema e não precise redescobri-lo do zero.

- **Telas de erro/404 fora do vocabulário editorial.** `src/routes/__root.tsx` (`NotFoundComponent`/`ErrorComponent`) ainda usa classes Tailwind genéricas (`text-xl font-semibold`, botões com `rounded-md`/`bg-primary`) em vez do vocabulário definido neste documento (`display-*`, `meta`, `thread-hover`). O raio zero global neutraliza o arredondamento visualmente, mas a composição — caixa centralizada, botão padrão, título curto — não segue a linguagem do resto do site. Próximo passo sugerido: um prompt objetivo pedindo para aplicar o vocabulário editorial já existente a essas duas telas, sem inventar padrão novo.

Ao resolver um item desta lista, remova-o daqui e, se relevante, incorpore a decisão na seção correspondente acima.

## 14. Fontes de verdade

- `src/config/brand.ts` — contrato de paleta/papéis tipográficos.
- `src/config/motion.ts` — orçamento e doutrina de motion.
- `src/styles.css` — valores reais de token, utilitários de tipo (`display-*`, `lede`, `body-text`, `meta`), utilitários do fio editorial (`thread-*`, `reveal*`), grid (`editorial-grid`, `shell`).
- `src/components/editorial/EditorialThread.tsx` — a assinatura visual proprietária (`ThreadRule`/`ThreadSpine`/`ThreadFrame`).
- `src/components/editorial/NarrativeSection.tsx` — o mecanismo de composição/assimetria da Home.
- `src/components/editorial/HeroMedia.tsx` — os quatro modos de mídia do hero e a regra de fallback editorial.
- `CLAUDE.md` — hierarquia de fontes de verdade do projeto e regras não-negociáveis.

**Manutenção:** este documento só continua útil se acompanhar o código. Sempre que uma decisão de design system mudar (novo token, novo padrão de componente, nova regra de motion), atualize a seção correspondente no mesmo commit da mudança — não depois, como tarefa separada. Um DESIGN.md desatualizado é pior do que nenhum, porque passa confiança falsa.