# Historical Brief

> [!NOTE]
> This is the **original build prompt** used to bootstrap this project in its original AI-assisted development environment. It is preserved here as historical/project context — the reasoning, constraints, and ambition behind the first generation of the site.
>
> **It is not the current source of truth.** Some technical and design decisions documented here have since changed or been superseded by the actual implementation (for example: routing runs on TanStack Router, not React Router as section 50/51 below specify; the brand palette referenced as "pending" in section 9 has since been delivered and implemented). Where this document and the current codebase disagree, the codebase wins.
>
> For current guidance, see the root [`README.md`](../README.md), [`CLAUDE.md`](../CLAUDE.md), and [`DESIGN.md`](../DESIGN.md).
>
> The content below is preserved as originally written, aside from neutralizing references to the original scaffold platform; it has not otherwise been edited to reflect what was actually built.

---

MM EDITORIAL — WEBSITE EDITORIAL EXPERIENCE

MASTER BUILD PROMPT

Crie e implemente o novo website da MM Editorial.

Não entregue apenas wireframe, plano, análise ou uma homepage isolada.

Construa a fundação completa do projeto, incluindo:

arquitetura;

páginas;

rotas;

design system;

estrutura editorial;

animações fundamentais;

integração abstrata com CMS headless;

conteúdo dinâmico;

SEO técnico;

responsividade;

acessibilidade;

documentação;

preparação para publicação em Cloudflare Pages ou Vercel.

Este não é um site institucional convencional.

Este projeto deve ser tratado como uma EXPERIÊNCIA DIGITAL EDITORIAL.

A cliente definiu explicitamente a ambição como:

"Isso é arte."

Essa frase é uma DIRETRIZ DE DIREÇÃO DE ARTE, não uma frase necessariamente destinada à interface.

O resultado precisa transmitir personalidade própria e ser claramente diferente dos sites tradicionais de:

assessorias de imprensa;

agências de comunicação;

relações públicas;

comunicação corporativa.

A página precisa parecer ter sido cuidadosamente dirigida por um diretor de arte e um editor, e não montada através de um template.

================================================== 0. HIERARQUIA DAS INFORMAÇÕES

Utilizar esta ordem sempre que houver conflito:

Briefing definitivo.

Anotações da reunião com a proprietária.

Materiais oficiais que forem fornecidos.

Referências aprovadas.

Decisões técnicas necessárias.

Defaults do framework.

Nunca permitir que uma referência visual ou uma decisão automática da IA contradiga o briefing.

Existem dois conflitos já conhecidos:

CONFLITO 1 — BLOG

As anotações antigas dizem: "Futuramente um blog." O briefing definitivo posterior estabelece que o blog institucional FAZ PARTE DA ENTREGA ATUAL. Portanto: BLOG É OBRIGATÓRIO NESTA VERSÃO.

CONFLITO 2 — PALETA

Durante a reunião foram mencionados verbalmente laranja e preto. Porém, o briefing definitivo estabelece que a paleta oficial ainda será fornecida. Portanto: não assumir laranja e preto como paleta final; não criar identidade cromática definitiva; não inventar hexadecimais; criar tokens preparados para substituição; usar somente paleta neutra de desenvolvimento enquanto as cores oficiais não forem fornecidas.

==================================================

SOBRE A MM EDITORIAL ==================================================

Nome: MM Editorial Razão social: Araújo e Cassane Editores Associados Ltda - ME (não usar como nome de marca principal)

A MM Editorial é: uma agência boutique de comunicação corporativa e assessoria de imprensa; uma estrutura pequena e próxima; uma empresa com mais de uma década de atuação; acostumada a atender empresas grandes; em fase de crescimento e prospecção.

Principal patrimônio de experiência: SETOR AUTOMOTIVO / TRANSPORTE.

Clientes citados no briefing: Iveco, ZF, TRW, Foton, Librelato. Esses nomes podem existir na estrutura de desenvolvimento, mas logos e exposições públicas precisam de aprovação antes da publicação definitiva.

A MM deseja ampliar atuação para: turismo, gastronomia, saúde.

IMPORTANTE: não afirmar que a MM já possui autoridade consolidada nesses novos setores. Não escrever "Especialistas em turismo, gastronomia e saúde." A narrativa correta é: autoridade consolidada no automotivo, repertório acumulado, momento de expansão, abertura para novas histórias e mercados.

================================================== 2. POSICIONAMENTO

Percepção principal: "Agência boutique com clientes grandes." A MM não deve parecer pequena por limitação, e sim boutique por proximidade, profundidade, cuidado, senioridade, relacionamento, atenção, envolvimento.

Paradoxo orientador (princípio estratégico, não slogan): pequena em estrutura, grande no nível das histórias e empresas com que trabalha.

A MM nunca foi uma agência de grande volume de clientes — não comunicar isso de forma depreciativa, e sim como relacionamento próximo, atenção, estrutura enxuta, menor distância entre atendimento e decisão, profundidade.

Público principal: empresas médias e grandes. A linguagem não deve parecer voltada a microempreendedores, creators, infoprodutores, pequenos e-commerces ou público consumidor final.

================================================== 3. PRINCIPAL OBJETIVO DO SITE

O site é ferramenta de: posicionamento, reputação, autoridade, prospecção, apresentação institucional, demonstração de repertório.

O visitante deve terminar a experiência pensando: "Se eles conseguem contar a própria história dessa forma, quero essa equipe contando a história da minha empresa."

O site deve apresentar: quem é a MM, as pessoas, a trajetória, os clientes, as histórias, os trabalhos, os cases, os acontecimentos, os releases, o pensamento da agência.

SERVIÇOS NÃO DEVEM SER O PROTAGONISTA ABSOLUTO DA HOME. Primeiro plano: a MM. Segundo plano: o que a MM produz e movimenta.

================================================== 4. CONCEITO DIGITAL CENTRAL

Criar o site como uma PUBLICAÇÃO EDITORIAL VIVA. A homepage não deve parecer uma sequência tradicional de Hero → Sobre → Serviços → Clientes → Cases → Blog → Footer. Mesmo que o código utilize componentes separados, visualmente a página deve parecer um único fluxo editorial.

Conceito estrutural: UM FIO EDITORIAL ATRAVESSA TODO O SITE, conectando história, pessoas, clientes, cases, releases, eventos, artigos, imagens e pensamentos. O visitante deve descobrir conteúdos enquanto percorre a narrativa — um case pode interromper uma história, uma notícia pode aparecer entre duas partes institucionais, uma fotografia da equipe pode dividir um conteúdo sobre clientes. Não construir blocos isolados que pareçam páginas diferentes empilhadas.

================================================== 5. ASSINATURA VISUAL — O FIO EDITORIAL

Criar um elemento visual proprietário denominado internamente EditorialThread. Ele pode assumir formas como linha editorial, borda, frame, regra tipográfica, conexão ou caminho visual, atravessando diferentes momentos da página de forma sutil: no hero delimita o quadro do vídeo; ao sair do hero transforma-se em linha do grid; mais abaixo torna-se borda de um case; depois se transforma em divisor editorial; finalmente conduz ao CTA ou footer.

Não usar linha animada gigante seguindo o mouse. Não criar timeline literal. A intenção é continuidade visual, com comportamento elegante, preciso, lento e editorial — nunca futurista, tecnológico, neon ou gamificado.

================================================== 6. REFERÊNCIAS

BURSON (bursonglobal.com) e FSB (fsb.com.br): usar somente como referência de ambição, acabamento, percepção institucional. Não tentar reproduzir produção, efeitos, orçamento ou escala.

AGÊNCIA MÁQUINA (agenciamaquina.com): referência realista de estrutura — vídeo no header, páginas individuais de cases, conteúdo editorial, insights. O novo site da MM deve parecer claramente mais autoral, refinado e contemporâneo que esta referência.

GRUPO PRINTER (grupoprinter.com.br): concorrente direto. Usar como benchmark competitivo, não copiar.

CASA REX (casarex.com/projetos): referência visual aprovada pela cliente. Absorver composição em blocos, quadros, proporções variadas, disciplina editorial, respiro, imagens como parte da arquitetura — sem transformar a homepage em collage wall.

================================================== 7. NÃO FAZER

Rejeitar explicitamente: template tradicional de agência, hero genérico, seção com quatro cards de serviços, colagem caótica, excesso de recortes, adesivos, post-its decorativos, elementos girados aleatoriamente, scrapbook, tape, excesso de overlapping, movimento constante, parallax em todas as imagens, cursor customizado invasivo, partículas, WebGL sem função, neon, glassmorphism, grids de logos enormes, cards com ícones genéricos, gradientes inventados, animações só porque parecem modernas, linguagem de startup ou agência de tráfego, números falsos, cases falsos, quotes inventadas, depoimentos inventados, pessoas fictícias, fotos de banco apresentadas como equipe.

A cliente rejeitou explicitamente o padrão "várias colagens e muito dinamismo". Superar esse padrão através de direção, composição, silêncio, ritmo, escala, fotografia, tipografia, narrativa.

================================================== 8. SISTEMA DE GRID

Estrutura editorial disciplinada: desktop 12 colunas, tablet 6 colunas, mobile 4 colunas. Gutters generosos, margens externas claras, alinhamentos consistentes, bastante espaço negativo. Blocos podem ocupar 3, 4, 5, 6, 7, 8, 9 ou 12 colunas — não distribuir tamanhos aleatoriamente, a composição deve ter ritmo.

Criar componentes com variantes curadas e previsíveis: standard, wide, tall, full, text, media, quote. Não permitir valores CSS arbitrários vindos do CMS.

================================================== 9. CORES

Paleta oficial pendente. Criar tokens (CSS variables): --brand-primary, --brand-secondary, --brand-accent, --brand-background, --brand-surface, --brand-ink, --brand-muted, --brand-border, centralizados em um único arquivo de estilos.

Durante desenvolvimento, usar somente paleta neutra temporária (preto, branco, cinzas neutros), marcada claramente como "DEV PALETTE — MUST BE REPLACED". Não utilizar a menção verbal a laranja/preto como decisão final. Sinalizar no projeto (comentário ou constante) que a paleta de marca ainda não está configurada.

================================================== 10. TIPOGRAFIA

Tipografia oficial ainda não fornecida — não inventar fonte proprietária. Criar sistema por função: fonte de destaque (display), fonte de corpo (body), fonte de metadata. Enquanto não houver tipografia aprovada, usar fallback do sistema/fontes já disponíveis no ambiente de desenvolvimento original (ex: Inter ou equivalente).

Títulos devem depender mais de escala, proporção, composição, quebras de linha e contraste de peso do que de fonte extravagante. Diretriz da cliente: fontes grossas/bold apenas pontualmente — títulos-chave podem ser fortes (peso 700+), mas não usar peso 800/900 em tudo; corpo permanece leve; metadata discreta; criar contraste entre silêncio e impacto.

================================================== 11. HERO — A CAPA DA PUBLICAÇÃO

O hero é a prioridade visual máxima — deve parecer a CAPA DA EDIÇÃO ATUAL DA MM, reservando espaço central para o vídeo institucional (material fornecido pela cliente; roteiro, filmagem e edição não são responsabilidade do desenvolvedor).

Implementar suporte a diferentes modos de mídia no hero: modo "art" (experiência tipográfica/editorial sem mídia final — usar este como padrão enquanto não há vídeo), modo "imagem estática", modo "vídeo ambiente" (autoplay, muted, playsinline, loop, poster, sem som obrigatório) e modo "vídeo narrativo" (poster, botão play, reprodução iniciada pelo visitante, com áudio).

O objetivo declarado pela cliente é "o vídeo precisa dizer algo" — não tratar vídeo apenas como background decorativo. No desktop, o vídeo pode ocupar um grande quadro editorial que se reposiciona discretamente ao rolar a página. No mobile, não replicar animação complexa do desktop — priorizar enquadramento, legibilidade e performance. Caso não exista vídeo, nunca mostrar "vídeo em breve" em produção — usar o modo "art" até o arquivo estar disponível.

================================================== 12. COPY INICIAL SEGURA

A cliente fornecerá os conteúdos-base — não redigir o site inteiro do zero. É permitido criar copy estrutural provisória baseada apenas no briefing, mas nunca inventar métricas, prêmios, datas, resultados, falas, cargos, clientes, serviços ou credenciais.

Copy provisória segura pode usar ideias já confirmadas, como: "Agência boutique de comunicação corporativa e assessoria de imprensa", "Mais de uma década de mercado", "Uma estrutura próxima de grandes histórias", "A experiência no automotivo faz parte da nossa história — o próximo capítulo amplia os caminhos." Tratar todo texto provisório como rascunho, claramente sinalizado para revisão futura.

================================================== 13. HOME — ARQUITETURA NARRATIVA

A Home deve priorizar, nesta ordem: MM, história, pessoas, clientes, repertório. Não criar headings visíveis para cada seção apenas por convenção — estruturar internamente em capítulos narrativos:

Capítulo 1 — Capa (hero + vídeo) Capítulo 2 — Quem é a MM (introdução curta: boutique, década de mercado, proximidade) Capítulo 3 — História em movimento (misturar texto, imagem, cliente, trecho de case, release, memória, bastidor) Capítulo 4 — Escala sem volume (estrutura boutique + empresas de grande porte, sem virar wall of logos) Capítulo 5 — Automotivo como experiência (força histórica do setor, sem prender a identidade inteira a ele) Capítulo 6 — Novos capítulos (intenção de expansão, somente com conteúdo aprovado) Capítulo 7 — Pessoas (equipe, proximidade, experiência) Capítulo 8 — Editorial Stream (mistura de case, release, evento, artigo recentes) Capítulo 9 — Contato / próxima conversa (sem formulário complexo — não especificado no escopo; usar meios de contato reais quando fornecidos)

================================================== 14. EDITORIAL STREAM

Criar componente central EditorialStream, agregando conteúdos de cases, releases, eventos e posts num mesmo fluxo. Cada item deve mostrar claramente sua natureza através de metadata (CASE / RELEASE / EVENTO / ARTIGO) — nunca fazer todos os tipos parecerem o mesmo card, cada tipo pode ter pequenas diferenças de tratamento visual.

Compor usando grid editorial com tamanhos variados, imagem, tipografia e metadata. Não usar masonry caótico nem grid estilo Pinterest — criar sensação de publicação editorial.

================================================== 15. CURADORIA DA HOME PELO CMS

A equipe da MM deve poder decidir quais conteúdos entram na Home através de campos simples: destacar na home (sim/não), ordem de exibição, e variante de exibição (padrão, larga, alta, texto, mídia). A interface de gestão de conteúdo deve permanecer simples — a equipe escolhe apenas entre variantes aprovadas, nunca pixels, CSS ou margens arbitrárias.

================================================== 16. CLIENTES

Rota: /clientes. Objetivo: mostrar histórico, reputação e escala dos clientes — não criar apenas logo wall, criar experiência mais editorial. Informações possíveis por cliente: nome, logo, setor, contexto curto, status da relação, conteúdos relacionados (cases, releases). Nenhum desses campos é obrigatório além de nome e logo.

Clientes confirmados no briefing: Iveco, ZF, TRW, Foton, Librelato. Não considerar automaticamente que logos estão autorizados para publicação, que a relação está ativa, ou que existem cases publicados — tratar como pendente de aprovação por padrão.

================================================== 17. MODELO DE DADOS — CLIENTE

Campos: id, nome, slug, logo (variações clara/escura), setor, resumo, rótulo da relação, data de início/fim da relação, se é cliente atual, destaque, ordem, aprovação de publicação, cases relacionados, releases relacionados, eventos relacionados, título e descrição de SEO. Campos opcionais devem poder ficar vazios sem quebrar o layout — nunca mostrar campo vazio visualmente.

================================================== 18. CASES

Rotas: /cases (listagem) e /cases/:slug (individual). Cases precisam ser uma das experiências mais artísticas do site. Listagem: grid editorial com grandes imagens, variação de proporção, metadata (cliente, título, ano se disponível) — não criar cards pequenos repetitivos.

Cada case individual deve parecer uma pequena publicação própria, com estrutura possível de: hero, cliente, título, introdução, contexto, desafio, estratégia, desenvolvimento, imagens, resultados, destaques, créditos, conteúdo relacionado. Nenhum campo obrigatório além de título, slug e conteúdo principal — não obrigar preenchimento de "resultado" se não existir.

================================================== 19. MODELO DE DADOS — CASE

Campos: id, título, slug, cliente relacionado, setor, ano, data de publicação/atualização, resumo, imagem/vídeo de capa, corpo do texto, desafio, abordagem, resultados, métricas, galeria, créditos, destaque (geral e na home, com ordem e variante), aprovação de publicação, SEO (título, descrição, imagem), status (rascunho/publicado/arquivado).

================================================== 20. RELEASES

Rotas: /releases (listagem) e /releases/:slug (individual). Seção CRÍTICA — a MM historicamente usa releases/notícias para movimentar o site diariamente, então a publicação precisa ser muito simples para a equipe: abrir o sistema de conteúdo, criar nova release (título, data, imagem, cliente, texto), publicar — sem depender de código, terminal ou desenvolvedor.

Releases aparecem mais recentes primeiro. A Home pode puxar automaticamente os conteúdos publicados marcados como destaque.

================================================== 21. MODELO DE DADOS — RELEASE

Campos: id, título, slug, datas de publicação/atualização, cliente relacionado (opcional — algumas releases são institucionais), categoria, resumo, imagem de capa, corpo, destaque (geral e home, com ordem e variante), aprovação de publicação, SEO, status.

================================================== 22. EVENTOS

Rota: /eventos, com estrutura preparada para /eventos/:slug quando um evento precisar de página individual. Campos por evento: título, slug, data de início/fim, localização, resumo, imagem de capa, corpo, galeria, link externo opcional, clientes/cases relacionados, destaque, aprovação, status, SEO.

Não implementar: ticketing, inscrições, calendário complexo, mapa interativo ou checkout — fora do escopo.

================================================== 23. BLOG

Rotas: /blog (listagem) e /blog/:slug (individual). O blog FAZ PARTE DO PROJETO ATUAL — não é feature futura. Preparar estrutura editorial para artigos, análises, opinião, comunicação, imprensa, reputação, mercado, tendências e conteúdo institucional. Não criar posts fictícios para preencher a página — usar dados mock claramente identificados como exemplo durante o desenvolvimento.

================================================== 24. MODELO DE DADOS — POST DE BLOG

Campos: id, título, slug, datas de publicação/atualização, autor, categoria, tags, resumo, imagem de capa, corpo, destaque (geral e home, com ordem e variante), aprovação de publicação, SEO, status.

================================================== 25. PESSOAS

A Home deve valorizar pessoas e equipe. Campos por pessoa: id, nome, cargo, bio curta/completa, retrato (com texto alternativo), link do LinkedIn, ordem, aprovação, habilitado. Não inventar nomes nem usar fotos de banco como se fossem a equipe real. Se a equipe não estiver configurada, a seção deve permanecer oculta em produção, não mostrar placeholder genérico.

================================================== 26. RELAÇÕES ENTRE CONTEÚDOS

Conteúdos precisam se conectar: cliente → cases/releases/eventos relacionados; case → cliente e releases relacionadas; release → cliente e case relacionado; post de blog → case e cliente relacionados. Criar um padrão reutilizável de "conteúdo relacionado" para mostrar essas conexões sem depender de edição manual espalhada. A ideia de "histórias dentro de cases, cases dentro de notícias" deve aparecer também na arquitetura de dados, não só no texto.

================================================== 27. CONTEÚDO RICO

Criar um renderizador para conteúdo rico (corpo de cases, releases, posts) suportando: parágrafo, subtítulos (H2/H3), citação, citação em destaque, imagem, galeria, vídeo, lista, divisor, embed, link, legenda. Nunca permitir HTML arbitrário não sanitizado ou JavaScript vindo do conteúdo. O visual de cada tipo de bloco deve seguir o design system do projeto.

================================================== 28. CMS — ARQUITETURA (BASE PARA ETAPA FUTURA)

O briefing determina um CMS headless leve (exemplo citado: Notion), ainda não definido como escolha final — não prender a arquitetura a um único provedor. Estruturar uma camada de acesso a dados simples e desacoplada (funções como getClients, getCases, getCaseBySlug, getReleases, getReleaseBySlug, getEvents, getEventBySlug, getPosts, getPostBySlug, getPeople), inicialmente alimentada por dados mock organizados exatamente como os modelos descritos acima.

Esta camada deve ser fácil de substituir depois por uma integração real (ex: Notion), sem precisar reescrever os componentes visuais que a consomem.

================================================== 29. INTEGRAÇÃO COM CMS EXTERNO (NÃO IMPLEMENTAR AGORA)

Esta seção documenta a intenção para uma etapa futura, feita em prompt separado — não implementar nesta fundação. Quando a integração real (ex: Notion) for feita: nunca expor tokens/chaves de API no código do navegador; buscar conteúdo em build-time ou via função de backend segura; normalizar os dados para os mesmos modelos já definidos nas seções 17, 19, 21, 24 e 25.

================================================== 30. IMAGENS DE CMS EXTERNO (ETAPA FUTURA)

Quando o CMS real for integrado, prever estratégia para não depender de URLs temporárias de imagem (download/cache, otimização, formatos modernos). Documentar como próximo passo — não implementar agora.

================================================== 31. PUBLICAÇÃO DE CONTEÚDO (DOCUMENTAÇÃO)

Criar dois documentos em markdown na raiz do projeto:

CMS_SETUP.md — explicando a estrutura de dados prevista, propriedades de cada modelo e o fluxo de publicação pretendido, para uso quando o CMS real for integrado.

EDITOR_GUIDE.md — escrito para uma pessoa não técnica, explicando (de forma antecipada/preparatória) como publicar cada tipo de conteúdo assim que o sistema estiver ativo: release, case, evento, artigo, como destacar na home, como remover conteúdo, como trocar imagem.

================================================== 32. AGREGADOR DE CONTEÚDO DA HOME

Criar uma função que monta o fluxo editorial da Home: busca os conteúdos marcados como destaque, combina os diferentes tipos, respeita a ordem definida, exclui rascunhos e conteúdos não aprovados, normaliza os metadados e retorna um único conjunto ordenado (usando a ordem definida manualmente, com a data como critério de desempate quando a ordem não for especificada).

================================================== 33. DOCUMENTO DE DESIGN (HANDOFF)

Gerar na raiz do projeto um arquivo DESIGN.md, documentando: o conceito de "publicação editorial viva", o fio editorial, o grid, o ritmo, o whitespace, o comportamento de mídia, a escala, a tipografia por função, o motion, as variantes de componente, as regras da Home, as regras de cases, as regras de mobile e os anti-padrões a evitar. Este documento será usado depois por outra ferramenta (Claude Code) para refinamento adicional — não deve inventar a paleta final, apenas marcar "paleta pendente de entrega do cliente".

================================================== 34. DOCUMENTO DE HANDOFF TÉCNICO

Criar um arquivo CLAUDE.md na raiz, listando a ordem de prioridade do projeto (briefing, DESIGN.md, materiais oficiais, conteúdo aprovado, acessibilidade, performance, movimento, conveniência técnica) e duas regras centrais: nunca sacrificar a direção de arte editorial por padrões genéricos de biblioteca de componentes; nunca inventar conteúdo de cliente para preencher áreas vazias.

================================================== 35. MOTION

O movimento é importante, mas o briefing rejeita "muito dinamismo" — usar intensidade de movimento MODERADA, priorizando composição sobre animação. Usar Framer Motion, transições CSS e IntersectionObserver para revelar elementos ao entrar na tela.

Assinaturas de movimento possíveis: o quadro de vídeo do hero se reposicionando suavemente ao rolar a página; o EditorialThread acompanhando transições sutis entre seções; imagens reveladas com fade/mask simples; texto entrando com fade ou slide discreto; cases emergindo suavemente do fluxo editorial ao entrar na viewport.

Não fazer: scroll hijacking, scroll artificial, cursor customizado seguindo o mouse, animação contínua em todas as seções, rolagem horizontal obrigatória, texto correndo constantemente.

================================================== 36. MOVIMENTO REDUZIDO

Respeitar a preferência do sistema por movimento reduzido: nesse modo, remover transformações complexas e autoplay decorativo, mostrar o estado final imediatamente, preservando hierarquia e conteúdo. O site deve continuar excelente sem animações.

================================================== 37. HOME NO MOBILE

Mobile não pode ser o desktop simplesmente empilhado — criar composição própria: menos elementos simultâneos, grids transformados em fluxo vertical, fio editorial simplificado, imagem e texto alternados, nenhuma interação dependente de hover, hero de vídeo adaptado, sem sticky longo, sem rolagem horizontal, sem tipografia cortada, sem animações pesadas. O site precisa continuar parecendo dirigido artisticamente, não uma versão simplificada de template.

================================================== 38. PÁGINA DE CLIENTES — DIREÇÃO VISUAL

Não criar uma grade uniforme e apertada de logos. Criar uma página que pareça um arquivo/histórico editorial: nomes grandes, logos com contexto, setores, conteúdo relacionado. Um cliente marcado como destaque pode ocupar mais área visual — isso deve depender do campo de destaque configurado, nunca ser assumido automaticamente por importância percebida.

================================================== 39. PÁGINA DE CASE — DIREÇÃO VISUAL

Cada case pode ter uma variante de layout (editorial, cinematográfico, guiado por texto, guiado por imagem), mantendo o mesmo sistema base — não criar templates completamente diferentes entre si. O hero do case pode alternar entre imagem, vídeo ou tipografia. Criar subcomponentes claros para metadata, hero, narrativa, galeria, métricas e conteúdo relacionado do case. Nunca renderizar seções vazias.

================================================== 40. PÁGINA DE RELEASE — DIREÇÃO VISUAL

Releases precisam priorizar leitura, credibilidade, velocidade e SEO — não tentar transformar cada uma em espetáculo visual. Boa tipografia, coluna de leitura confortável, imagem, cliente, data, metadata e conteúdo relacionado. Este template deve ser robusto e simples, pois é o conteúdo de maior frequência de publicação.

================================================== 41. PÁGINA DE BLOG — DIREÇÃO VISUAL

Leitura editorial premium, largura de texto confortável, suporte a subtítulos, citações, citações em destaque, mídia, legendas, links e listas. Evitar sidebar gigante, banners promocionais, popups, newsletter não especificada ou anúncios.

================================================== 42. PÁGINA DE EVENTOS

Listagem cronológica, separando "próximos" e "passados" quando houver datas reais disponíveis. Evento individual: título, data, localização, imagem, descrição, galeria, link externo opcional.

================================================== 43. CABEÇALHO (HEADER)

Discreto. Links: MM, Clientes, Cases, Eventos, Releases, Blog. Contato pode aparecer apenas quando um meio de contato oficial for fornecido — não inventar CTA comercial. Navegação horizontal no desktop, menu simples no mobile. Não usar glassmorphism pesado.

================================================== 44. RODAPÉ (FOOTER)

Editorial, com apenas informações reais: logo, nome, contato, redes sociais, direitos autorais, links de política. Não inventar endereço, telefone, e-mail ou redes sociais que não foram fornecidos. A razão social pode ser usada para fins legais quando necessário.

================================================== 45. CONTATO

O briefing não especifica formulário de contato — NÃO implementar formulário de captação de leads. Não adicionar CRM, newsletter, agenda ou integração de WhatsApp sem dados ou aprovação explícita. Criar apenas uma estrutura simples de links de contato, baseada em configuração central (fácil de editar depois).

================================================== 46. SEO TÉCNICO

Implementar: título e meta description únicos por página, canonical, Open Graph, Twitter card, sitemap, robots.txt, HTML semântico, idioma português do Brasil, hierarquia de headings correta (um H1 por página), URLs legíveis, texto alternativo em imagens. Dados estruturados quando apropriado: Organization na Home, Article em blog/release, CreativeWork em case, Event em evento (apenas quando os dados suportarem corretamente). Não inventar propriedades de dados estruturados.

================================================== 47. SEO EDITORIAL

Prever, na camada de dados, campos de título e descrição de SEO e imagem de compartilhamento por item de conteúdo, com fallback automático para título/resumo/imagem de capa quando não preenchidos. Gerar sitemap incluindo páginas, cases, releases, eventos e posts de blog publicados — excluindo rascunhos, arquivados e conteúdo não aprovado.

================================================== 48. PERFORMANCE

O site é artístico, mas precisa ser rápido: metas de referência LCP abaixo de 2.5s, CLS abaixo de 0.1, INP abaixo de 200ms. O hero não pode depender do carregamento do vídeo para aparecer — layout, tipografia e imagem de capa/poster devem carregar independentemente do vídeo. Vídeo: usar poster, playsinline, compressão adequada, sem bloquear a métrica de carregamento principal. Imagens: formatos modernos, carregamento tardio (lazy loading) abaixo da dobra, dimensões definidas para evitar layout shift.

================================================== 49. ACESSIBILIDADE

Seguir diretrizes WCAG nível AA: link de pular para o conteúdo, navegação completa por teclado, foco visível, HTML semântico, labels em formulários, texto alternativo em imagens, contraste de cores adequado, respeito a movimento reduzido, controles de pausa para mídia com autoplay, landmarks de navegação, hierarquia de headings correta. Nenhum conteúdo pode depender exclusivamente de hover, animação, imagem ou cor para ser compreendido.

================================================== 50. STACK TÉCNICA

Usar o stack padrão do ambiente de desenvolvimento original: React com TypeScript, Vite, Tailwind CSS, componentes shadcn/ui nomeados especificamente conforme a necessidade (Card, Separator, Badge, Sheet para o menu mobile — nunca componentes genéricos sem propósito), React Router para as rotas, Framer Motion para animações.

Não utilizar: WordPress, Elementor, temas prontos, Webflow, Framer Sites, Wix, jQuery, Bootstrap. Não tentar migrar o projeto para outro framework ou meta-framework de servidor — a base é uma aplicação Vite, com a camada de dados já preparada (seção 28) para evoluir futuramente sem quebrar os componentes visuais.

================================================== 51. ROTAS

Implementar com React Router:

/ /clientes /cases /cases/:slug /eventos /eventos/:slug /releases /releases/:slug /blog /blog/:slug

(página 404)

Usar o processo de build padrão já configurado neste ambiente. Pré-renderização estática completa de cada rota de conteúdo é uma otimização a ser avaliada em etapa futura de refinamento — não é bloqueante para esta fundação.

================================================== 52. PUBLICAÇÃO (DEPLOY)

Preparar o projeto para publicação em Cloudflare Pages ou Vercel a partir do build padrão gerado neste ambiente — sem fixar o provedor definitivo agora. Documentar as duas opções em um arquivo DEPLOY.md na raiz do projeto.

================================================== 53. DNS — CRÍTICO

O domínio atual da MM possui e-mail corporativo ativo. Criar um arquivo DNS_CUTOVER.md destacando: NUNCA ALTERAR OS REGISTROS MX PARA PUBLICAR O SITE. Antes de qualquer mudança de DNS: exportar a configuração atual, identificando e registrando MX, SPF, DKIM, DMARC e registros de verificação existentes. Alterar apenas os registros A ou CNAME necessários para apontar o site. Depois da mudança: testar o domínio, o www, o HTTPS, e confirmar que o recebimento e envio de e-mail continuam funcionando normalmente.

================================================== 54. FLUXO DE PUBLICAÇÃO VIA CMS (DOCUMENTAÇÃO PARA ETAPA FUTURA)

Documentar (sem implementar agora) o fluxo pretendido: publicação no CMS → automação/webhook → disparo de novo build → site atualizado. Uma chave de disparo de build (deploy hook) nunca deve ficar exposta no código do frontend.

================================================== 55. PENDÊNCIAS DE CONTEÚDO

Criar um arquivo PENDING_CONTENT.md na raiz, listando o que ainda falta receber da cliente: paleta oficial, tipografia oficial, logo e variações, vídeo institucional, poster do vídeo, fotografias, informações da equipe e bios, contatos oficiais, redes sociais, lista de clientes autorizados para publicação e suas logos, cases reais, releases para migração, eventos, artigos, copy final revisado, políticas do site, e a escolha definitiva do CMS. Nunca preencher esses itens pendentes com conteúdo inventado.

================================================== 56. RESILIÊNCIA EM PRODUÇÃO

O site deve continuar funcional mesmo com conteúdo ausente: a falta de vídeo, cases, eventos, posts de blog, releases ou pessoas cadastradas não pode quebrar a página — apenas o módulo vazio correspondente deve ficar oculto, sem gerar erro visual ou de execução.

================================================== 57. PROIBIÇÃO DE CONTEÚDO FALSO

Proibido criar, em qualquer momento visível em produção: texto de preenchimento genérico (lorem ipsum), depoimentos falsos, citações de imprensa falsas, premiações, números, resultados, datas, métricas, nomes, clientes, artigos, releases, eventos ou cases fictícios. Durante o desenvolvimento, um placeholder visual pode existir, mas deve estar claramente identificado como conteúdo de exemplo/desenvolvimento.

================================================== 58. COMPONENTES ESTRUTURAIS

Criar como componentes reutilizáveis: Header, navegação mobile, EditorialThread, capa do hero, mídia do hero (imagem/vídeo), seção narrativa, grid editorial, EditorialStream, card de história (com metadata de tipo), arquivo de clientes, entrada de cliente, grid de cases, hero de case, narrativa de case, galeria de case, listagem de releases, artigo de release, listagem de eventos, artigo de evento, listagem de blog, artigo de blog, seção de pessoas, retrato de pessoa, renderizador de conteúdo rico, conteúdo relacionado, links de contato, Footer.

================================================== 59. ESTRUTURA DE ARQUIVOS

Organizar o projeto em: componentes (components), camada de dados/CMS (cms ou data), configuração (config), conteúdo mock (content ou mock), utilitários (lib), páginas/rotas (pages ou routes), estilos (styles).

Na configuração, prever arquivos separados para: configuração geral do site, configuração de marca (cores, tipografia — com os valores neutros temporários), configuração de motion/animação.

Na camada de dados, prever separação clara entre tipos/modelos, normalização e uma pasta de "providers" (com um provider "local" ativo agora, alimentado por mock, e espaço reservado para um futuro provider de Notion).

Documentação na raiz do projeto: DESIGN.md, CLAUDE.md, CMS_SETUP.md, EDITOR_GUIDE.md, DEPLOY.md, DNS_CUTOVER.md, PENDING_CONTENT.md.

================================================== 60. VALIDAÇÃO DE CONTEÚDO (ETAPA FUTURA)

Prever validação de dados (por exemplo, com Zod) para slug, status, datas, referências entre conteúdos, URLs e campos obrigatórios, como próxima etapa de robustez do projeto — não é bloqueante para esta fundação inicial.

================================================== 61. QUALIDADE EM DIFERENTES TAMANHOS DE TELA

Testar visualmente nas larguras: 360, 390, 430, 768, 1024, 1280, 1440 e 1920 pixels. Validar em cada uma: ausência de rolagem horizontal indesejada, quebras de título intencionais, imagens não cortadas de forma incorreta, grids coerentes, hero funcionando corretamente, menu funcional, bom tratamento de conteúdo longo.

================================================== 62. TESTE DE DIREÇÃO DE ARTE

Antes de considerar qualquer entrega finalizada, aplicar estas perguntas:

"Se removêssemos a logo da MM, este site ainda teria personalidade própria?" — se a resposta for "pareceria qualquer site de agência genérico", o trabalho não está concluído.

"O impacto visual vem da direção de arte ou só das animações?" — se vier só das animações, reduzir o movimento e melhorar a composição.

"A narrativa parece um site dividido em seções separadas?" — se sim, melhorar as transições e a integração do EditorialStream.

================================================== 63. TESTE CASAREX

A inspiração em casarex.com/projetos deve se perceber através de disciplina, blocos, escala e composição — nunca através de cópia literal, proporções idênticas ou layout reproduzido.

================================================== 64. TESTE MÁQUINA / GRUPO PRINTER

Comparar conceitualmente o resultado com Agência Máquina e Grupo Printer. O site da MM deve parecer mais autoral, mais editorial, mais contemporâneo e mais intencional que essas referências — isso não significa ter mais animações, mais páginas ou mais efeitos. Significa ter melhor direção.

================================================== 65. TESTE BURSON / FSB

Não tentar parecer artificialmente uma multinacional. A força real da MM é ser boutique — não esconder isso atrás de linguagem corporativa genérica e inflada.

================================================== 66. TOM DE VOZ

Português do Brasil. Tom: maduro, editorial, humano, confiante, inteligente, sóbrio, próximo, articulado.

Evitar: "somos apaixonados por comunicação", "soluções 360 graus", "levamos sua marca ao próximo nível", "comunicação que gera resultados" sem contexto, "agência full service", jargão vazio, inglês desnecessário, superlativos sem sustentação.

================================================== 67. EXPERIÊNCIA FINAL DESEJADA

O visitante deve perceber, progressivamente: que existe uma personalidade ali; que a agência tem história; que existem pessoas reais por trás dela; que ela trabalha com empresas grandes; que o setor automotivo construiu sua autoridade; que a agência está entrando em um novo momento de expansão; que cases e notícias recentes provam que ela está ativa; que existe repertório real; que existe proximidade; e que vale a pena conversar com essas pessoas.

================================================== 68. ORDEM DE PRIORIDADES

Nesta ordem: personalidade, direção de arte, narrativa, pessoas, experiência editorial, conteúdo, experiência de uso, autonomia de publicação da equipe, responsividade, performance, acessibilidade, SEO.

IMPORTANTE: a direção de arte nunca tem permissão para prejudicar a experiência de uso, a performance ou a acessibilidade — essas são inegociáveis mesmo quando em tensão com a ambição visual.

================================================== 69. RESULTADO FINAL PRETENDIDO

O objetivo não é construir "mais um site institucional da MM Editorial". O objetivo é construir A EXPERIÊNCIA DIGITAL DA MM EDITORIAL — funcionando ao mesmo tempo como apresentação da agência, publicação, arquivo de histórias, portfólio, newsroom, hub editorial e ferramenta de prospecção comercial.

A experiência precisa crescer por anos sem exigir reconstrução: novas releases continuam movimentando o site, novos cases enriquecem a narrativa, eventos entram na história, novos artigos ampliam o pensamento da agência, clientes se conectam aos conteúdos, e a Home permanece viva. Quando o CMS estiver integrado, a equipe da MM deve conseguir fazer tudo isso sozinha, sem precisar editar código.

Construir uma base técnica rigorosa o suficiente para sustentar uma direção de arte incomum — e uma direção de arte forte o suficiente para que a MM nunca seja confundida com qualquer outra agência do setor.

================================================== NOTA FINAL PARA ESTA PRIMEIRA GERAÇÃO

Nesta primeira geração, construa a fundação completa: Header e Footer compartilhados, a Home com todos os capítulos narrativos descritos na seção 13, e as páginas de Clientes, Cases (listagem + individual), Eventos, Releases (listagem + individual) e Blog (listagem + individual) — todas usando dados mock estruturados exatamente como os modelos de dados descritos nas seções 17, 19, 21, 24 e 25.

A integração real com Notion (seção 29), a validação formal de dados (seção 60), a pré-renderização estática avançada e os testes automatizados são etapas seguintes, que serão pedidas em prompts focados e específicos depois que esta fundação estiver aprovada — não tente implementar tudo de uma vez nesta primeira geração.
