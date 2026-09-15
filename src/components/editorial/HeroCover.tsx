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

      <div className="relative mt-6 flex flex-col md:mt-8 lg:h-[80vh] lg:min-h-[560px] lg:flex-row">
        <Reveal className="relative z-10 flex flex-col justify-center px-[var(--grid-margin)] py-10 lg:w-[58%] lg:py-0 lg:pr-16">
          <h1 className="display-xl">{headline}</h1>
          {supportingStatement ? (
            <p className="display-md mt-6 text-brand-accent">{supportingStatement}</p>
          ) : null}
          {lede ? (
            <p className="mt-6 max-w-sm text-sm leading-relaxed text-muted-foreground">{lede}</p>
          ) : null}
        </Reveal>

        <span aria-hidden className="block h-[2px] w-full bg-brand lg:hidden" />
        <span aria-hidden className="hidden lg:block lg:w-px lg:bg-brand" />

        <Reveal delay={120} className="relative h-[280px] w-full md:h-[340px] lg:h-auto lg:w-[42%]">
          {media}
        </Reveal>
      </div>
    </header>
  );
}
