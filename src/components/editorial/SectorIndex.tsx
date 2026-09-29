import type { CSSProperties } from "react";
import { useInView } from "@/hooks/use-in-view";
import { cn } from "@/lib/utils";
import { ThreadRule } from "./EditorialThread";
import { Reveal } from "./Reveal";

type SectorIndexProps = {
  id?: string;
  /** Rótulo do fio editorial (sem número de capítulo). */
  label: string;
  heading: string;
  support: string;
  sectors: readonly string[];
};

/**
 * ÍNDICE DE SETORES — constelações tipográficas cinéticas.
 *
 * Histórico: lista em `display-lg` → grade com ícones → nuvem estática em
 * linhas centralizadas. Nenhuma resolveu o pedido do cliente ("uma graça",
 * setores "aparecendo dinamicamente", algo que não leia como lista); o
 * dono pediu explicitamente mais movimento e mais personalidade.
 *
 * Composição: os 13 setores formam 3 "ilhas" (constelações). Dentro de cada
 * uma, cada palavra tem uma posição FIXA e deliberada (`CONSTELLATIONS`),
 * assimétrica, cujo contorno geral sugere uma elipse horizontal — nunca
 * linhas centralizadas, nunca posição aleatória em tempo de execução.
 * Coordenadas em "unidades de campo": largura sempre 100, altura
 * `FIELD_HEIGHT[preset]`; o campo tem exatamente essa proporção
 * (`aspect-ratio`) e os tamanhos de fonte são em `cqi` (largura do próprio
 * campo), então a composição escala como um todo, sem colisões novas em
 * nenhuma largura. Dois presets: `mobile` (campo mais alto, cascata
 * diagonal — usado empilhado em celular e em zigue-zague no tablet) e
 * `desktop` (campo mais largo, elipse — 3 colunas a partir de `lg`).
 *
 * Órbita: atrás das palavras, uma elipse fina e incompleta (cor de fio)
 * com um pequeno arco laranja (`--brand-primary`, decorativo, como o
 * `thread-hover`) — SVG leve, `aria-hidden`, nunca preenchido.
 *
 * Movimento (CSS puro em styles.css, bloco "Setores atendidos"; só
 * transform/opacity/cor, sem estado React por quadro):
 *   1. entrada — ao entrar na viewport (`useInView`, mesmo mecanismo do
 *      Reveal), a órbita se desenha e cada palavra chega sozinha, da sua
 *      própria direção (`from`), com atraso próprio (`delay`), de
 *      scale 0.96 → 1, passando brevemente pelo laranja antes de assentar
 *      na cor final — "a composição se monta";
 *   2. ambiente — depois de assentar, cada palavra deriva poucos pixels
 *      (`drift`, 2–6px) num ciclo longo e próprio. Exceção deliberada,
 *      pedida pelo dono, à regra "sem loops" de config/motion.ts — como
 *      o LogoMarquee, restrita a este componente;
 *   3. hover (só ponteiro fino) — a palavra sobe 2px, cresce ~5% e
 *      acende em laranja; o arco laranja da órbita desliza em resposta.
 *
 * `prefers-reduced-motion`: sem deslocamento de entrada, sem deriva, sem
 * desenho da órbita — tudo visível de imediato (o `useInView` já marca
 * visível na hora; styles.css zera transform/animação). Hover mantém só
 * a cor.
 *
 * Acessibilidade: cada constelação é uma `<ul role="list">` de `<li>`
 * reais, na ordem original de `config/served-sectors.ts` (a posição
 * visual não altera a ordem de leitura). Palavras não são focáveis de
 * propósito: não levam a lugar nenhum, e 13 paradas de Tab sem ação
 * prejudicariam quem navega por teclado — o hover é puramente visual.
 */

type Tier = "anchor" | "medium" | "supporting";
type Preset = "mobile" | "desktop";
type EntryFrom = "left" | "right" | "above" | "below" | "center";
type FieldPoint = { x: number; y: number };

type SectorPlacement = {
  name: string;
  tier: Tier;
  /** Laranja estático (texto usa `--brand-accent`, contraste AA). */
  accent?: boolean;
  /** Centro da palavra, em unidades de campo, por preset. */
  at: Record<Preset, FieldPoint>;
  /** Direção de chegada na entrada. */
  from: EntryFrom;
  /** Atraso da chegada (ms), dentro da constelação. */
  delay: number;
  /** Deriva ambiente: amplitude em px (2–6) e duração do ciclo (ms). */
  drift: { x: number; y: number; duration: number };
};

type Constellation = {
  /** Inclinação da órbita (graus) e início do arco laranja (0–100). */
  orbit: { tilt: number; accentAt: number };
  words: SectorPlacement[];
};

const FIELD_HEIGHT: Record<Preset, number> = { mobile: 84, desktop: 72 };

/** Tamanho em `cqi` (largura do campo), com piso legível e teto. */
const TIER_FONT: Record<Tier, { cqi: number; min: string; max: string }> = {
  anchor: { cqi: 12, min: "1.75rem", max: "3.5rem" },
  medium: { cqi: 8, min: "1.25rem", max: "2.35rem" },
  supporting: { cqi: 5.75, min: "1rem", max: "1.7rem" },
};

const ENTRY_OFFSET: Record<EntryFrom, { x: number; y: number }> = {
  left: { x: -28, y: 0 },
  right: { x: 28, y: 0 },
  above: { x: 0, y: -20 },
  below: { x: 0, y: 20 },
  center: { x: 0, y: 8 },
};

/** Atraso extra por constelação quando lado a lado (lg+), em ms. */
const CONSTELLATION_STAGGER_MS = 240;

const CONSTELLATIONS: Constellation[] = [
  {
    orbit: { tilt: -4, accentAt: 86 },
    words: [
      {
        name: "Automotivo",
        tier: "anchor",
        at: { mobile: { x: 48, y: 45 }, desktop: { x: 46, y: 40 } },
        from: "center",
        delay: 200,
        drift: { x: 4, y: -3, duration: 13000 },
      },
      {
        name: "Transporte",
        tier: "medium",
        at: { mobile: { x: 33, y: 17 }, desktop: { x: 29, y: 17 } },
        from: "left",
        delay: 420,
        drift: { x: -5, y: 3, duration: 11000 },
      },
      {
        name: "Logístico",
        tier: "supporting",
        accent: true,
        at: { mobile: { x: 78, y: 29 }, desktop: { x: 76, y: 22 } },
        from: "right",
        delay: 600,
        drift: { x: 3, y: 5, duration: 9500 },
      },
      {
        name: "Ferroviário",
        tier: "medium",
        at: { mobile: { x: 66, y: 67 }, desktop: { x: 62, y: 58 } },
        from: "below",
        delay: 780,
        drift: { x: -4, y: -4, duration: 14500 },
      },
    ],
  },
  {
    orbit: { tilt: 3, accentAt: 8 },
    words: [
      {
        name: "Agrícola",
        tier: "medium",
        at: { mobile: { x: 30, y: 18 }, desktop: { x: 28, y: 17 } },
        from: "above",
        delay: 420,
        drift: { x: 4, y: 4, duration: 12000 },
      },
      {
        name: "Tecnologia",
        tier: "anchor",
        at: { mobile: { x: 54, y: 42 }, desktop: { x: 56, y: 35 } },
        from: "center",
        delay: 200,
        drift: { x: -4, y: 3, duration: 15000 },
      },
      {
        name: "Financeiro",
        tier: "supporting",
        accent: true,
        at: { mobile: { x: 76, y: 24 }, desktop: { x: 78, y: 15 } },
        from: "right",
        delay: 600,
        drift: { x: -3, y: -5, duration: 10000 },
      },
      {
        name: "Sustentabilidade",
        tier: "medium",
        at: { mobile: { x: 46, y: 66 }, desktop: { x: 42, y: 57 } },
        from: "left",
        delay: 780,
        drift: { x: 5, y: -2, duration: 13500 },
      },
    ],
  },
  {
    orbit: { tilt: -2, accentAt: 45 },
    words: [
      {
        name: "Turismo",
        tier: "medium",
        at: { mobile: { x: 70, y: 19 }, desktop: { x: 72, y: 16 } },
        from: "right",
        delay: 420,
        drift: { x: -4, y: 4, duration: 11500 },
      },
      {
        name: "Gastronomia",
        tier: "anchor",
        at: { mobile: { x: 46, y: 39 }, desktop: { x: 46, y: 34 } },
        from: "center",
        delay: 200,
        drift: { x: 3, y: -4, duration: 14000 },
      },
      {
        name: "Saúde",
        tier: "medium",
        accent: true,
        at: { mobile: { x: 22, y: 15 }, desktop: { x: 20, y: 18 } },
        from: "above",
        delay: 560,
        drift: { x: 5, y: 3, duration: 10500 },
      },
      {
        name: "Lifestyle",
        tier: "supporting",
        at: { mobile: { x: 74, y: 59 }, desktop: { x: 70, y: 54 } },
        from: "below",
        delay: 700,
        drift: { x: -3, y: -3, duration: 9000 },
      },
      {
        name: "Serviços",
        tier: "medium",
        accent: true,
        at: { mobile: { x: 30, y: 69 }, desktop: { x: 32, y: 57 } },
        from: "left",
        delay: 840,
        drift: { x: 4, y: -5, duration: 12500 },
      },
    ],
  },
];

/** Alternância horizontal das constelações empilhadas no tablet (md–lg). */
const TABLET_ALIGN = ["md:justify-self-start", "md:justify-self-end", "md:justify-self-start"];

function fontSize(tier: Tier) {
  const { cqi, min, max } = TIER_FONT[tier];
  return `clamp(${min}, ${cqi}cqi, ${max})`;
}

function placementStyle(word: SectorPlacement) {
  const pct = (point: FieldPoint, preset: Preset) => ({
    x: `${point.x}%`,
    y: `${((point.y / FIELD_HEIGHT[preset]) * 100).toFixed(2)}%`,
  });
  const mobile = pct(word.at.mobile, "mobile");
  const desktop = pct(word.at.desktop, "desktop");
  const entry = ENTRY_OFFSET[word.from];
  return {
    "--x": mobile.x,
    "--y": mobile.y,
    "--x-lg": desktop.x,
    "--y-lg": desktop.y,
    "--enter-x": `${entry.x}px`,
    "--enter-y": `${entry.y}px`,
    "--enter-delay": `${word.delay}ms`,
    "--drift-x": `${word.drift.x}px`,
    "--drift-y": `${word.drift.y}px`,
    "--drift-duration": `${word.drift.duration}ms`,
    "--word-color": word.accent ? "var(--brand-accent)" : "var(--foreground)",
  } as CSSProperties;
}

function Orbit({ preset, tilt, accentAt }: { preset: Preset; tilt: number; accentAt: number }) {
  const height = FIELD_HEIGHT[preset];
  const cy = height / 2;
  const rx = 48;
  const ry = cy - 4;
  // Elipse como <path> (pathLength é confiável em path em todos os
  // navegadores): começa no extremo direito, duas meias-voltas.
  const d = `M ${50 + rx} ${cy} A ${rx} ${ry} 0 1 1 ${50 - rx} ${cy} A ${rx} ${ry} 0 1 1 ${50 + rx} ${cy}`;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 100 ${height}`}
      className={cn("sector-orbit", preset === "mobile" ? "lg:hidden" : "hidden lg:block")}
      style={{ "--accent-at": accentAt } as CSSProperties}
    >
      <g transform={`rotate(${tilt} 50 ${cy})`}>
        <path d={d} pathLength={100} className="sector-orbit-line" />
        <path d={d} pathLength={100} className="sector-orbit-accent" />
      </g>
    </svg>
  );
}

function SectorConstellation({
  constellation,
  index,
}: {
  constellation: Constellation;
  index: number;
}) {
  const { ref, inView } = useInView<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className={cn(
        "sector-field w-full max-w-[28rem] justify-self-center lg:max-w-[30rem]",
        TABLET_ALIGN[index],
        inView && "sector-field-in",
      )}
      style={{ "--field-delay-lg": `${index * CONSTELLATION_STAGGER_MS}ms` } as CSSProperties}
    >
      <Orbit preset="mobile" {...constellation.orbit} />
      <Orbit preset="desktop" {...constellation.orbit} />
      <ul role="list" className="absolute inset-0">
        {constellation.words.map((word) => (
          <li key={word.name} className="sector-slot" style={placementStyle(word)}>
            <span className="sector-enter">
              <span className="sector-drift">
                <span className="sector-word" style={{ fontSize: fontSize(word.tier) }}>
                  {word.name}
                </span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const PLACED_NAMES = new Set(CONSTELLATIONS.flatMap((c) => c.words.map((w) => w.name)));

export function SectorIndex({ id, label, heading, support, sectors }: SectorIndexProps) {
  const headingId = id ? `${id}-titulo` : undefined;
  // Sempre dirigido pela lista recebida: um setor retirado de
  // served-sectors some da composição; um setor novo, ainda sem posição
  // desenhada, nunca é descartado — cai numa linha simples abaixo.
  const constellations = CONSTELLATIONS.map((c) => ({
    ...c,
    words: c.words.filter((w) => sectors.includes(w.name)),
  })).filter((c) => c.words.length > 0);
  const unplaced = sectors.filter((sector) => !PLACED_NAMES.has(sector));
  return (
    <section id={id} aria-labelledby={headingId} className="shell pt-10 pb-8 md:pt-14 md:pb-12">
      <ThreadRule label={label} />
      <div className="mt-8 editorial-grid md:mt-10">
        <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
          <h2 id={headingId} className="display-md">
            {heading}
          </h2>
        </Reveal>
        <Reveal
          delay={60}
          className="col-span-4 md:col-span-6 lg:col-span-5 lg:col-start-8 lg:self-end"
        >
          <p className="body-text max-w-lg text-muted-foreground">{support}</p>
        </Reveal>
      </div>
      <div className="mt-8 grid gap-y-4 md:mt-12 md:gap-y-2 lg:grid-cols-3 lg:gap-x-8">
        {constellations.map((constellation, index) => (
          <SectorConstellation
            key={constellation.words[0]?.name ?? index}
            constellation={constellation}
            index={index}
          />
        ))}
      </div>
      {unplaced.length > 0 ? (
        <ul role="list" className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
          {unplaced.map((sector) => (
            <li key={sector} className="font-display text-2xl">
              {sector}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
