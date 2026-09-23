import type { ReactNode } from "react";
import { Reveal } from "./Reveal";

type HeroCoverProps = {
  kicker?: string;
  /**
   * Manchete principal de abertura — hoje a frase de Marcel ("Comunicação
   * que gera visibilidade, reputação e negócios."), fornecida
   * explicitamente para a ABERTURA. Vence a preservação do antigo conceito
   * Redação/Agência.
   */
  headline: string;
  /**
   * Declaração de marca secundária — hoje a frase de Marta ("Comunicação
   * que transforma informação em reputação."). Não substitui `headline`;
   * aparece como apoio, logo abaixo.
   */
  supportingStatement?: string;
  lede?: string;
  /** Campo de mídia — hoje um placeholder editorial; um `<img>`/vídeo real
   * ocupa exatamente este mesmo espaço quando a fotografia chegar. */
  media?: ReactNode;
};

/**
 * ABERTURA — rodada de feedback ABAV.
 *
 * Substitui inteiramente a antiga composição Redação/Agência (uma palavra
 * cruzando para dentro de um campo preto, com uma coreografia de entrada
 * "sweep" calibrada especificamente para a largura de duas palavras curtas
 * ligadas por um bridge). Essa física de animação não faz sentido para uma
 * frase completa — forçá-la produziria um efeito quebrado ou um recorte
 * arbitrário no meio da frase, exatamente o que a rodada de feedback pede
 * para NÃO fazer. A composição de duas colunas (campo de texto + campo de
 * mídia, costura laranja entre elas) é preservada — é essa divisão, não a
 * coreografia específica de "varredura", que carrega o DNA preto/branco/
 * laranja da publicação. A entrada volta a usar `Reveal`, a mesma
 * assinatura de movimento do resto do site (fade + leve translateY,
 * resolvida inteiramente via CSS, com suporte a `prefers-reduced-motion`
 * já embutido) — não uma coreografia própria e frágil.
 *
 * A antiga máquina de estado (sweep-clip/inversão ambiente) fica dormente
 * em HeroMedia.tsx/motion.ts/styles.css (utilitários hero-sweep-* e
 * hero-inversion-*) — não removida, só sem consumidor aqui; ver o
 * comentário de HeroMedia.tsx.
 *
 * RESPONSIVE HOTFIX — o painel de desktop usava `lg:h-[80vh]` (altura
 * FIXA) com o texto verticalmente centralizado (`justify-center`) dentro
 * dela. Isso é uma armadilha: `display-xl`'s `9vw` ignora a ALTURA da
 * viewport, então em janelas largas-e-baixas (1366×768, 1280×720) a
 * manchete de Marcel (uma frase inteira, não duas palavras curtas) quebra
 * em várias linhas e ultrapassa os 80vh disponíveis — e por estar
 * centralizada, o excesso vaza para CIMA, ficando cortado sob o Header
 * fixo (`sticky`) do site. A correção tem duas partes: (1) `display-hero`
 * (ver styles.css), uma escala tipográfica específica desta manchete que
 * também considera a ALTURA da viewport, não só a largura; (2) o painel
 * trocou de altura fixa + centralização vertical para altura MÍNIMA
 * + alinhamento no topo (`lg:justify-start`) com respiro vertical
 * (`lg:py-16`) — se o conteúdo genuinely precisar de mais espaço, o painel
 * CRESCE para baixo (nunca para cima, nunca sob o Header) em vez de se
 * manter numa caixa fixa que força o texto a vazar.
 *
 * TETO DE ALTURA (polish de monitores grandes) — a altura mínima em `80vh`
 * puro cresce sem limite junto com a altura da JANELA, não só com o
 * conteúdo: numa tela alta/grande, 80vh sozinho já passa de 1000px antes
 * mesmo de qualquer overflow de texto, produzindo um campo de foto gigante
 * que domina a composição — o oposto de uma capa editorial. Uma primeira
 * tentativa (`clamp(560px,80vh,860px)`) só ACRESCENTOU um teto sem trocar
 * `80vh` como principal fator de crescimento — o dono do site revisou
 * screenshots reais e a Capa ainda lia como um bloco vertical grande
 * demais, mesmo abaixo do teto de 860px. `lg:min-h-[clamp(560px,62vh,700px)]`
 * substitui `80vh` por `62vh` como curva principal (bem mais raso) e reduz
 * o teto para 700px — piso 560px inalterado. Resultado: laptop comum fica
 * em torno de 560–620px; desktop 1080p/monitor alto fica perto de 650–700px
 * (nunca mais 860px); monitor muito alto para no teto de 700px. Continua
 * sendo `min-height`, não `height`: se o texto genuinely precisar de mais
 * espaço que isso, o painel ainda cresce normalmente (nada é cortado) — só
 * não é mais a ALTURA DA JANELA, sozinha, que decide o tamanho do campo de
 * mídia.
 *
 * REVISÃO (revisão em monitor real) — uma primeira tentativa deu ao campo
 * de mídia essa MESMA expressão de teto como altura PRÓPRIA (em vez de
 * `lg:h-auto` esticado por `align-items: stretch`), na tentativa de
 * impedir a foto de "perseguir" um texto excepcionalmente alto. Isso
 * quebrou a composição: a linha divisória laranja entre texto e mídia
 * (`lg:w-px lg:bg-brand`, sem altura própria) continua esticando via
 * `align-items: stretch` até a altura REAL da linha — então, sempre que a
 * altura da linha (definida pelo texto, quando ele excede o teto do
 * `min-height`) passava do teto da mídia, a foto parava de crescer mas o
 * separador continuava, sobrando um rabo laranja vazio abaixo da foto —
 * visível em monitor externo grande e, de forma mais severa, no MacBook
 * (onde a foto terminava bem antes do texto). O campo de mídia voltou a
 * `lg:h-auto` (estica junto com a linha, como o separador) — foto e
 * separador sempre terminam juntos, exatamente na altura resolvida da
 * linha, nunca um mais curto que o outro. O teto em si (acima) continua
 * bloqueando a altura MÍNIMA da linha em monitores grandes com texto
 * curto; só deixou de tentar impor um teto independente à foto quando o
 * texto, sozinho, já exige mais altura que isso.
 *
 * MICROFIX DE GUTTER — a linha da Capa não tem `shell`/padding própria (o
 * painel de texto já garante sua própria margem esquerda via
 * `px-[var(--grid-margin)]`); sem nenhum respiro equivalente do lado
 * direito, o painel de mídia ia até a borda física da viewport — em
 * plataformas com barra de rolagem persistente, a barra ficava
 * visualmente sobre/rente à moldura da foto. `lg:mr-[var(--grid-margin)]`
 * reserva o mesmo respiro do grid editorial do lado direito, e
 * `lg:w-[calc(42%-var(--grid-margin))]` reduz a largura efetiva do painel
 * na mesma medida — a soma (largura + margem) ainda ocupa exatamente os
 * 42% originais do espaço, então a proporção com o painel de texto (58%)
 * não muda. Só desktop (`lg:`): abaixo disso a mídia já é full-width
 * empilhada, sem gutter nenhum, como antes.
 *
 * CORREÇÃO ESTRUTURAL (a foto fornecida tem proporção intrínseca própria,
 * 5260×5774 — quase quadrada, mais alta que qualquer aspect-ratio usado
 * no layout) — `lg:h-auto` no campo de mídia resolve o comprimento do
 * DIVISOR corretamente (ele não tem conteúdo próprio, então contribui
 * altura zero na conta do flex), mas a IMAGEM em si, ainda em fluxo normal
 * dentro desse mesmo campo, é um elemento substituído: mesmo sem altura
 * própria imposta, sua proporção intrínseca participa do cálculo de
 * "cross-size" hipotético do item flex durante o dimensionamento da
 * linha. Numa janela real isso bastava para inflar a linha inteira a
 * ~950px (monitor externo) / ~820px (MacBook) — muito além do que o texto
 * ou o `min-height` da linha exigiam — explicando por que só reduzir
 * `62vh`→`min-height` não bastou: a imagem, não a viewport, tinha virado
 * o fator dominante.
 *
 * A correção usa exatamente o mesmo princípio já aprovado na foto "30
 * anos de história" (`src/routes/index.tsx`): a IMAGEM não pode participar
 * do cálculo de altura da linha. `{media}` agora entra num wrapper
 * `absolute inset-0` dentro do campo de mídia (que continua `relative`, e
 * o `transform` do próprio `Reveal` já estabelece um bloco de
 * contenção para posicionamento absoluto, então a foto se move junto com
 * a entrada/fade normalmente). Um elemento `position:absolute` é removido
 * do fluxo normal — não contribui em nada para a altura intrínseca do
 * campo de mídia durante o dimensionamento do flex, então a linha volta a
 * ser determinada só por `min-height`/texto, exatamente como o divisor já
 * fazia. A foto então simplesmente PREENCHE (`inset-0`, mais o
 * `h-full w-full object-cover` que a própria `<img>` já usava) a altura
 * que a linha resolveu ter — nunca o contrário. Como o `<img>` recebido
 * via `media` já é 100% controlado pela Home (nunca por este componente),
 * a classe da `<img>` em si (`h-full w-full object-cover`) não muda — só
 * o wrapper que a envolve aqui dentro. Aplicado em TODOS os breakpoints
 * (não só `lg:`): nas alturas fixas de mobile/tablet (`h-[280px]`,
 * `md:h-[340px]`) o resultado visual é idêntico a antes — a única
 * diferença é que a foto agora preenche essa altura por posicionamento
 * absoluto em vez de fluxo normal, então o mesmo wrapper serve para os
 * três breakpoints sem duplicar classes condicionais.
 */
export function HeroCover({ kicker, headline, supportingStatement, lede, media }: HeroCoverProps) {
  return (
    <header className="relative overflow-hidden bg-background" aria-label={headline}>
      <div className="shell pt-6 md:pt-6">
        <div className="flex items-center gap-6 lg:max-w-[58%]">
          <p className="chapter-marker shrink-0">{kicker ? <span>{kicker}</span> : null}</p>
          <span aria-hidden className="hidden h-px flex-1 bg-rule lg:block" />
        </div>
      </div>

      <div className="relative mt-6 flex flex-col md:mt-8 lg:min-h-[clamp(560px,62vh,700px)] lg:flex-row">
        <Reveal className="relative z-10 flex flex-col justify-center px-[var(--grid-margin)] py-10 lg:w-[58%] lg:justify-start lg:py-16 lg:pr-16">
          <h1 className="display-hero">{headline}</h1>
          {supportingStatement ? (
            <p className="display-md mt-6 text-brand-accent">{supportingStatement}</p>
          ) : null}
          {lede ? (
            // Polish round (Marcel): text-sm read too small next to the
            // headline/supporting statement — text-base is a moderate bump,
            // still clearly the smallest of the three tiers here.
            <p className="mt-6 max-w-sm text-base leading-relaxed text-muted-foreground">{lede}</p>
          ) : null}
        </Reveal>

        <span aria-hidden className="block h-[2px] w-full bg-brand lg:hidden" />
        <span aria-hidden className="hidden lg:block lg:w-px lg:bg-brand" />

        <Reveal
          delay={120}
          className="relative h-[280px] w-full overflow-hidden md:h-[340px] lg:h-auto lg:w-[calc(42%-var(--grid-margin))] lg:mr-[var(--grid-margin)]"
        >
          <div className="absolute inset-0">{media}</div>
        </Reveal>
      </div>
    </header>
  );
}
