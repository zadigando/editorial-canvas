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
 * (`lg:min-h-[max(80vh,560px)]`) + alinhamento no topo (`lg:justify-start`)
 * com respiro vertical (`lg:py-16`) — se o conteúdo genuinely precisar de
 * mais espaço, o painel CRESCE para baixo (nunca para cima, nunca sob o
 * Header) em vez de se manter numa caixa fixa que força o texto a vazar.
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

      <div className="relative mt-6 flex flex-col md:mt-8 lg:min-h-[max(80vh,560px)] lg:flex-row">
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
          className="relative h-[280px] w-full md:h-[340px] lg:h-auto lg:w-[calc(42%-var(--grid-margin))] lg:mr-[var(--grid-margin)]"
        >
          {media}
        </Reveal>
      </div>
    </header>
  );
}
