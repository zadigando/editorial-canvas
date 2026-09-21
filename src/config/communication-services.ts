/**
 * As 10 frentes de comunicação oficiais da MM Editorial — lista e copy
 * definitivas fornecidas pela cliente, substituindo qualquer lista anterior
 * (a versão de sete itens, incluindo "Projetos especiais", está superada).
 *
 * Fonte única: a Home (CapabilityStrip) e /servicos consomem exatamente
 * este array — nenhum dos dois duplica os nomes/descrições/fotos
 * manualmente.
 *
 * Conteúdo institucional estático, não gerenciado por CMS: `id`/`label`/
 * `description` nunca são inventados nem reescritos em copy genérica de
 * agência — apenas o texto oficial fornecido pela cliente.
 *
 * `image`: as 10 fotografias reais enviadas pela cliente
 * (public/fotos-frentes/*.jpg — arquivos binários originais, nunca
 * recortados/recomprimidos neste repositório). Mapeamento explícito e
 * típado por serviço, nunca inferido do nome do arquivo em runtime.
 * `assesoria-imprensa.jpg` (sem o segundo "s" de "assessoria") e
 * `seo-writing.jpg` (para "SEO Copywriting") são os nomes de arquivo reais
 * já existentes no repositório — mantidos exatamente como estão, nunca
 * renomeados. `dimensions` reflete os pixels reais de cada arquivo
 * (inspecionados diretamente, nunca estimados) para permitir
 * `width`/`height` honestos e evitar layout shift. `orientation` existe
 * porque 9 das 10 fotos são paisagem (proporções entre 3:2 e ~2:1, seguras
 * para o mesmo recorte 8:5 já usado em outras fotos editoriais do site) —
 * `comunicacao-interna.jpg` é a única exceção genuína, um retrato vertical
 * (3648×5472); forçá-la em 8:5 exigiria descartar a maior parte do
 * enquadramento vertical, então ela usa a proporção 4:5 em vez disso (ver
 * uso de `orientation` em routes/servicos.tsx).
 */

export type CommunicationServiceImage = {
  /** Caminho público real do arquivo — nunca um host de imagem remoto/stock. */
  src: string;
  /** Alt factual, descrevendo apenas o que é visível na foto real. */
  alt: string;
  /** Dimensões reais do arquivo original, para width/height honestos. */
  dimensions: { width: number; height: number };
  /** 9 das 10 fotos são paisagem (recorte 8:5); a exceção portrait usa 4:5. */
  orientation: "landscape" | "portrait";
};

export type CommunicationService = {
  /** Slug estável — usado como id de âncora em /servicos (`#${id}`). */
  id: string;
  label: string;
  description: string;
  image: CommunicationServiceImage;
};

export const communicationServices: readonly CommunicationService[] = [
  {
    id: "assessoria-de-imprensa",
    label: "Assessoria de Imprensa",
    description:
      "Aproximamos empresas das mídias de interesse por meio de estratégias assertivas, criativas e proativas! Com apurado “faro jornalístico”, identificamos fatos, projetos, lançamentos, resultados e os transformamos em pautas relevantes para veículos de diferentes perfis. Produzimos releases, sugestões de pauta e conteúdos exclusivos, organizamos coletivas e entrevistas e acompanhamos jornalistas em eventos e visitas. Também monitoramos a repercussão das ações e orientamos executivos para contatos mais eficientes e positivos com a imprensa. O objetivo é ampliar a visibilidade e fortalecer a reputação dos nossos clientes, sempre com credibilidade e relevância editorial.",
    image: {
      src: "/fotos-frentes/assesoria-imprensa.jpg",
      alt: "Porta-voz sendo entrevistada por jornalistas com microfones e câmeras.",
      dimensions: { width: 6000, height: 4000 },
      orientation: "landscape",
    },
  },
  {
    id: "comunicacao-corporativa",
    label: "Comunicação Corporativa",
    description:
      "Desenvolvemos estratégias de comunicação corporativa alinhadas aos objetivos comerciais e ao momento de cada empresa. Planejamos mensagens, conteúdos e ações para diferentes públicos, conectando e harmonizando comunicação institucional, relacionamento com a imprensa, comunicação interna, redes sociais, eventos e outros canais. Também apoiamos empresas em momentos estratégicos, como lançamentos, expansões, mudanças de posicionamento e novos projetos. Nosso trabalho parte da compreensão do negócio para construir uma comunicação consistente, clara e relevante, capaz de fortalecer a reputação da marca e agregar valor, aproximar seus públicos e contribuir para que seus objetivos sejam alcançados.",
    image: {
      src: "/fotos-frentes/comunicacao-corporativa.jpg",
      alt: "Equipe reunida em sala de reuniões corporativa, discutindo documentos sobre a mesa.",
      dimensions: { width: 3800, height: 2138 },
      orientation: "landscape",
    },
  },
  {
    id: "redes-sociais",
    label: "Redes Sociais",
    description:
      "Com criatividade e técnica transformamos os canais digitais das empresas em espaços de relacionamento, informação e posicionamento. Desenvolvemos estratégias e conteúdos para redes sociais, desde o planejamento editorial até a produção de textos, roteiros, peças e conteúdos audiovisuais. Cada publicação é pensada de acordo com a identidade da marca, seus objetivos e o perfil de seus públicos. Também acompanhamos tendências, oportunidades e resultados para aprimorar continuamente a estratégia. Nosso trabalho busca fazer das redes sociais uma parte fundamental da comunicação da empresa, conectada às demais iniciativas de marca, imprensa e comunicação corporativa.",
    image: {
      src: "/fotos-frentes/redes-sociais.jpg",
      alt: "Mão segurando smartphone com ícones de redes sociais na tela.",
      dimensions: { width: 6000, height: 4000 },
      orientation: "landscape",
    },
  },
  {
    id: "eventos",
    label: "Eventos",
    description:
      "Organizamos eventos memoráveis e marcantes com ações fortes antes, durante e depois de sua realização. Atuamos no planejamento da estratégia de comunicação, relacionamento com jornalistas, convite e confirmação humanizados, organização de coletivas funcionais, credenciamento e acompanhamento da imprensa, além da produção de conteúdos para diferentes canais. Temos expertise para realizar eventos no Brasil e no exterior, identificando oportunidades de entrevistas, pautas e conteúdos. Do lançamento de um produto ou serviço a grandes encontros corporativos, estruturamos cada etapa para ampliar a visibilidade da iniciativa e gerar conteúdos de interesse de nossos clientes.",
    image: {
      src: "/fotos-frentes/eventos.jpg",
      alt: "Sala de evento com cadeiras organizadas em fileiras e prancheta com microfone em primeiro plano.",
      dimensions: { width: 5473, height: 3654 },
      orientation: "landscape",
    },
  },
  {
    id: "audiovisual",
    label: "Audiovisual",
    description:
      "Com equipe profissional própria produzimos conteúdos audiovisuais com qualidade de cinema. Contamos com roteiristas, cinegrafista, fotógrafos, editores e diretores de arte capazes de construir vídeos institucionais, jornalísticos, videocast, cobertura de eventos e históricos de maneira artística e marcante para nossos clientes! A partir do objetivo de cada projeto, planejamos a abordagem, a linguagem e o formato mais adequado ao público e ao canal a ser veiculado. Nosso diferencial está em unir olhar jornalístico, conhecimento de cinema, estratégia de comunicação e produção de conteúdo para transformar informações e experiências em narrativas audiovisuais relevantes.",
    image: {
      src: "/fotos-frentes/audiovisual.jpg",
      alt: "Operador de câmera com fone de ouvido acompanhando gravação em monitores de vídeo.",
      dimensions: { width: 3989, height: 2009 },
      orientation: "landscape",
    },
  },
  {
    id: "media-training",
    label: "Media Training",
    description:
      "Executivos são importantes representantes das empresas diante da imprensa. A MM Editorial prepara porta-vozes para entrevistas, coletivas e diferentes situações de contato com jornalistas. O media training combina orientação prática e simulações para desenvolver clareza, objetividade e segurança na transmissão das mensagens da empresa. Trabalhamos aspectos como comportamento diante das câmeras, respostas a perguntas difíceis, comunicação verbal e não verbal e adequação da linguagem aos diferentes veículos. O treinamento é adaptado ao perfil de cada porta-voz e ao contexto da organização, preparando seus executivos para representar a marca de maneira consistente e profissional.",
    image: {
      src: "/fotos-frentes/media-training.jpg",
      alt: "Porta-voz sendo entrevistado por jornalistas com microfones em sala de evento.",
      dimensions: { width: 6720, height: 4402 },
      orientation: "landscape",
    },
  },
  {
    id: "seo-copywriting",
    label: "SEO Copywriting",
    description:
      "Unimos conteúdo de qualidade e avançadas técnicas de SEO para ajudar marcas a serem encontradas por quem procura seus produtos, serviços ou conhecimentos no Google e em outros mecanismos de busca. Produzimos textos pensados para responder às dúvidas e intenções de pesquisa dos usuários, utilizando palavras-chave de forma natural e uma estrutura que favorece a leitura e a indexação. Criamos artigos para blogs, páginas institucionais, conteúdos comerciais e outros formatos digitais. O resultado é um conteúdo que não apenas atende aos critérios dos mecanismos de busca, mas também informa, envolve e conduz o leitor em direção aos objetivos da empresa.",
    image: {
      src: "/fotos-frentes/seo-writing.jpg",
      alt: "Laptop sobre mesa exibindo a página de busca do Google.",
      dimensions: { width: 6016, height: 4000 },
      orientation: "landscape",
    },
  },
  {
    id: "desenvolvimento-de-sites",
    label: "Desenvolvimento de Sites",
    description:
      "Temos equipe qualificada para desenvolver sites institucionais que combinam estratégia, conteúdo, experiência do usuário e posicionamento de marca. Estruturamos a arquitetura das páginas, definimos conteúdos e mensagens e trabalhamos em conjunto com profissionais de design e desenvolvimento para criar plataformas claras, modernas e alinhadas aos objetivos de cada empresa. Também consideramos princípios de SEO desde a construção do projeto, facilitando que o site seja encontrado pelos mecanismos de busca. O resultado é mais do que uma presença digital: é uma ferramenta de comunicação capaz de apresentar a empresa, fortalecer sua imagem e gerar novas oportunidades de relacionamento e negócios.",
    image: {
      src: "/fotos-frentes/desenvolvimento-sites.jpg",
      alt: "Múltiplas telas exibindo código de programação e interfaces de aplicativo.",
      dimensions: { width: 6000, height: 4000 },
      orientation: "landscape",
    },
  },
  {
    id: "relacoes-publicas",
    label: "Relações Públicas",
    description:
      "Temos expertise para apoiar empresas e instituições na construção de relacionamentos mais assertivos com os públicos que influenciam seus negócios e sua reputação. Desenvolvemos ações de relações públicas e comunicação institucional com entidades, associações, parceiros, especialistas, formadores de opinião e outros stakeholders. Identificamos oportunidades de aproximação, criamos conteúdos e iniciativas de relacionamento e apoiamos projetos que ampliem a presença institucional da marca. O trabalho busca construir conexões consistentes e duradouras, fortalecendo a reputação da organização e criando um ambiente favorável para que seus projetos, posicionamentos e iniciativas sejam compreendidos e valorizados.",
    image: {
      src: "/fotos-frentes/relacoes-publicas.jpg",
      alt: "Aperto de mãos entre representantes durante encontro institucional, com bandeiras sobre a mesa.",
      dimensions: { width: 6720, height: 4480 },
      orientation: "landscape",
    },
  },
  {
    id: "comunicacao-interna",
    label: "Comunicação Interna",
    description:
      "Oferecemos serviços eficientes de comunicação interna para aproximar empresas de seus colaboradores e transformar informação em conexão. Criamos conteúdos e canais que ajudam a comunicar objetivos, resultados, mudanças, projetos, conquistas e iniciativas de maneira clara, relevante e alinhada à cultura de cada organização. Podemos atuar na criação de newsletters, campanhas internas, comunicados, conteúdos para canais digitais, cobertura de eventos e outras ações de relacionamento com as equipes. Nosso trabalho busca tornar a comunicação mais próxima, fortalecendo o sentimento de pertencimento e garantindo que os colaboradores estejam informados e conectados aos movimentos da empresa.",
    image: {
      src: "/fotos-frentes/comunicacao-interna.jpg",
      alt: "Profissional em mesa de escritório, consultando informações em um tablet.",
      dimensions: { width: 3648, height: 5472 },
      orientation: "portrait",
    },
  },
] as const;
