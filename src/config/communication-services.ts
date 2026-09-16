/**
 * As 10 frentes de comunicação oficiais da MM Editorial — lista e copy
 * definitivas fornecidas pela cliente, substituindo qualquer lista anterior
 * (a versão de sete itens, incluindo "Projetos especiais", está superada).
 *
 * Fonte única: a Home (CapabilityStrip) e /servicos consomem exatamente
 * este array — nenhum dos dois duplica os nomes/descrições manualmente.
 *
 * Conteúdo institucional estático, não gerenciado por CMS: `id`/`label`/
 * `description` nunca são inventados nem reescritos em copy genérica de
 * agência — apenas o texto oficial fornecido pela cliente.
 */

export type CommunicationService = {
  /** Slug estável — usado como id de âncora em /servicos (`#${id}`). */
  id: string;
  label: string;
  description: string;
};

export const communicationServices: readonly CommunicationService[] = [
  {
    id: "assessoria-de-imprensa",
    label: "Assessoria de Imprensa",
    description:
      "A MM Editorial aproxima empresas, marcas e instituições da imprensa por meio de estratégias de comunicação baseadas em conteúdo relevante e relacionamento com os jornalistas. Identificamos fatos, projetos, lançamentos, resultados e histórias com potencial jornalístico e os transformamos em pautas para veículos de diferentes perfis. Produzimos releases, sugestões de pauta e conteúdos exclusivos, organizamos coletivas e entrevistas e acompanhamos jornalistas em eventos e visitas. Também monitoramos a repercussão das ações e orientamos executivos para seus contatos com a imprensa. O objetivo é ampliar a visibilidade e fortalecer a reputação dos nossos clientes, sempre com credibilidade e relevância editorial.",
  },
  {
    id: "comunicacao-corporativa",
    label: "Comunicação Corporativa",
    description:
      "A MM Editorial desenvolve estratégias de comunicação corporativa alinhadas aos objetivos e ao momento de cada empresa. Planejamos mensagens, conteúdos e ações para diferentes públicos, conectando comunicação institucional, relacionamento com a imprensa, comunicação interna, redes sociais, eventos e outros canais. Também apoiamos empresas em momentos estratégicos, como lançamentos, expansões, mudanças de posicionamento e novos projetos. Nosso trabalho parte da compreensão do negócio para construir uma comunicação consistente, clara e relevante, capaz de fortalecer a reputação da marca, aproximar seus públicos e contribuir para que seus objetivos sejam alcançados.",
  },
  {
    id: "redes-sociais",
    label: "Redes Sociais",
    description:
      "A MM Editorial transforma os canais digitais das empresas em espaços de relacionamento, informação e posicionamento. Desenvolvemos estratégias e conteúdos para redes sociais, desde o planejamento editorial até a produção de textos, roteiros, peças e conteúdos audiovisuais. Cada publicação é pensada de acordo com a identidade da marca, seus objetivos e o perfil de seus públicos. Também acompanhamos tendências, oportunidades e resultados para aprimorar continuamente a estratégia. Nosso trabalho busca fazer das redes sociais uma parte fundamental da comunicação da empresa, conectada às demais iniciativas de marca, imprensa e comunicação corporativa.",
  },
  {
    id: "eventos",
    label: "Eventos",
    description:
      "A MM Editorial transforma eventos em experiências de comunicação antes, durante e depois de sua realização. Atuamos no planejamento da estratégia de comunicação, relacionamento com jornalistas, organização de coletivas, credenciamento e acompanhamento da imprensa, além da produção de conteúdos para diferentes canais. Também podemos acompanhar eventos no Brasil e no exterior, identificando oportunidades de entrevistas, pautas e conteúdos. Do lançamento de um produto a grandes encontros corporativos, estruturamos cada etapa para ampliar a visibilidade da iniciativa e gerar conteúdo que continue produzindo resultados mesmo depois que o evento termina.",
  },
  {
    id: "audiovisual",
    label: "Audiovisual",
    description:
      "A MM Editorial desenvolve conteúdos audiovisuais que ajudam empresas e marcas a contar suas histórias de maneira mais envolvente. Com equipamentos de última geração, produzimos roteiros e conteúdos para vídeos institucionais, redes sociais, eventos, entrevistas, bastidores e cobertura de ações. A partir do objetivo de cada projeto, planejamos a abordagem, a linguagem e o formato mais adequado ao público e ao canal. Nosso diferencial está em unir olhar jornalístico, conhecimento de comunicação e produção de conteúdo para transformar informações e experiências em narrativas audiovisuais relevantes, com qualidade e alinhamento à estratégia de comunicação de cada cliente.",
  },
  {
    id: "media-training",
    label: "Media Training",
    description:
      "Executivos são importantes representantes das empresas diante da imprensa. A MM Editorial prepara porta-vozes para entrevistas, coletivas e diferentes situações de contato com jornalistas. O media training combina orientação prática e simulações para desenvolver clareza, objetividade e segurança na transmissão das mensagens da empresa. Trabalhamos aspectos como comportamento diante das câmeras, respostas a perguntas difíceis, comunicação verbal e não verbal e adequação da linguagem aos diferentes veículos. O treinamento é adaptado ao perfil de cada porta-voz e ao contexto da organização, preparando seus executivos para representar a marca de maneira consistente e profissional.",
  },
  {
    id: "seo-copywriting",
    label: "SEO Copywriting",
    description:
      "A MM Editorial une conteúdo de qualidade e estratégia de SEO para ajudar marcas a serem encontradas por quem procura seus produtos, serviços ou conhecimentos no Google e em outros mecanismos de busca. Produzimos textos pensados para responder às dúvidas e intenções de pesquisa dos usuários, utilizando palavras-chave de forma natural e uma estrutura que favorece a leitura e a indexação. Criamos artigos para blogs, páginas institucionais, conteúdos comerciais e outros formatos digitais. O resultado é um conteúdo que não apenas atende aos critérios dos mecanismos de busca, mas também informa, envolve e conduz o leitor em direção aos objetivos da empresa.",
  },
  {
    id: "desenvolvimento-de-sites",
    label: "Desenvolvimento de Sites",
    description:
      "A MM Editorial desenvolve sites institucionais que combinam estratégia, conteúdo, experiência do usuário e posicionamento de marca. Estruturamos a arquitetura das páginas, definimos conteúdos e mensagens e trabalhamos em conjunto com profissionais de design e desenvolvimento para criar plataformas claras, modernas e alinhadas aos objetivos de cada empresa. Também consideramos princípios de SEO desde a construção do projeto, facilitando que o site seja encontrado pelos mecanismos de busca. O resultado é mais do que uma presença digital: é uma ferramenta de comunicação capaz de apresentar a empresa, fortalecer sua imagem e gerar novas oportunidades de relacionamento e negócios.",
  },
  {
    id: "relacoes-publicas",
    label: "Relações Públicas",
    description:
      "A MM Editorial ajuda empresas e instituições a construir relacionamentos estratégicos com os públicos que influenciam seus negócios e sua reputação. Desenvolvemos ações de relações públicas e comunicação institucional com entidades, associações, parceiros, especialistas, formadores de opinião e outros stakeholders. Identificamos oportunidades de aproximação, criamos conteúdos e iniciativas de relacionamento e apoiamos projetos que ampliem a presença institucional da marca. O trabalho busca construir conexões consistentes e duradouras, fortalecendo a reputação da organização e criando um ambiente favorável para que seus projetos, posicionamentos e iniciativas sejam compreendidos e valorizados.",
  },
  {
    id: "comunicacao-interna",
    label: "Comunicação Interna",
    description:
      "A MM Editorial desenvolve estratégias de comunicação interna para aproximar empresas de seus colaboradores e transformar informação em conexão. Criamos conteúdos e canais que ajudam a comunicar objetivos, resultados, mudanças, projetos, conquistas e iniciativas de maneira clara, relevante e alinhada à cultura de cada organização. Podemos atuar na criação de newsletters, campanhas internas, comunicados, conteúdos para canais digitais, cobertura de eventos e outras ações de relacionamento com as equipes. Nosso trabalho busca tornar a comunicação mais próxima e eficiente, fortalecendo o sentimento de pertencimento e garantindo que os colaboradores estejam informados e conectados aos movimentos da empresa.",
  },
] as const;
