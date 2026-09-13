import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// __root.tsx is genuine JSX (.tsx); mirrors the existing source-string
// convention already used for this exact file (tests/seo-routes.test.ts,
// tests/article-review.test.ts) rather than a live render.
const root = readFileSync(new URL("../src/routes/__root.tsx", import.meta.url), "utf8");

// src/lib/error-page.ts is a second, independent "generic public error
// state" — a raw HTML string (no React/TanStack Router) served by
// src/server.ts as the absolute last resort when SSR catastrophically
// fails before __root.tsx's own ErrorComponent can even render. It used to
// carry the exact same English copy this task names, so it is genuinely
// part of "the public generic error state," not a scope widening.
const errorPage = readFileSync(new URL("../src/lib/error-page.ts", import.meta.url), "utf8");

const OLD_ENGLISH_STRINGS = [
  "Page not found",
  "The page you're looking for doesn't exist or has been moved.",
  "Go home",
  "This page didn't load",
  "Something went wrong on our end",
  "Try again",
];

test("the 404 UI is in Portuguese", () => {
  assert.match(root, /Página não encontrada/);
  assert.match(root, /A página que você procura não existe ou foi movida\./);
  assert.match(root, /Voltar ao início/);
});

test("the 404 UI no longer contains the old English public-facing strings", () => {
  const notFoundComponent = root.slice(
    root.indexOf("function NotFoundComponent"),
    root.indexOf("function ErrorComponent"),
  );
  for (const english of OLD_ENGLISH_STRINGS)
    assert.doesNotMatch(notFoundComponent, new RegExp(escapeRegExp(english)));
});

test("the generic error UI is in Portuguese and no longer contains the old English strings", () => {
  const errorComponent = root.slice(
    root.indexOf("function ErrorComponent"),
    root.indexOf("export const Route"),
  );
  assert.match(errorComponent, /Não foi possível carregar esta página/);
  assert.match(errorComponent, /Tente novamente ou volte ao início\./);
  assert.match(errorComponent, /Tentar novamente/);
  assert.match(errorComponent, /Voltar ao início/);
  for (const english of OLD_ENGLISH_STRINGS)
    assert.doesNotMatch(errorComponent, new RegExp(escapeRegExp(english)));
});

test("no old English public-facing error/404 string remains anywhere in the root route", () => {
  for (const english of OLD_ENGLISH_STRINGS) {
    assert.doesNotMatch(root, new RegExp(escapeRegExp(english)), english);
  }
});

test("the catastrophic-SSR-failure fallback page (src/lib/error-page.ts) is also localized to Portuguese", () => {
  assert.match(errorPage, /Não foi possível carregar esta página/);
  assert.match(
    errorPage,
    /Ocorreu um erro ao carregar esta página\. Tente novamente ou volte ao início\./,
  );
  assert.match(errorPage, /Tentar novamente/);
  assert.match(errorPage, /Voltar ao início/);
  assert.match(errorPage, /<html lang="pt-BR">/);
  for (const english of OLD_ENGLISH_STRINGS) {
    assert.doesNotMatch(errorPage, new RegExp(escapeRegExp(english)), english);
  }
});

test("the catastrophic-SSR-failure fallback page keeps its reload/home behavior and visual system (plain HTML, no React, unchanged CSS)", () => {
  assert.match(errorPage, /onclick="location\.reload\(\)"/);
  assert.match(errorPage, /<a class="secondary" href="\/">/);
  assert.match(errorPage, /\.primary \{ background: #111; color: #fff; \}/);
  assert.match(
    errorPage,
    /\.secondary \{ background: #fff; color: #111; border-color: #d1d5db; \}/,
  );
});

test("retry behavior remains wired: the error boundary still calls router.invalidate() and reset()", () => {
  const errorComponent = root.slice(
    root.indexOf("function ErrorComponent"),
    root.indexOf("export const Route"),
  );
  assert.match(errorComponent, /router\.invalidate\(\)/);
  assert.match(errorComponent, /reset\(\)/);
});

test('home links remain wired: the 404 page uses a router Link to "/" and the error page an anchor to "/"', () => {
  const notFoundComponent = root.slice(
    root.indexOf("function NotFoundComponent"),
    root.indexOf("function ErrorComponent"),
  );
  const errorComponent = root.slice(
    root.indexOf("function ErrorComponent"),
    root.indexOf("export const Route"),
  );
  assert.match(notFoundComponent, /<Link\s+to="\/"/);
  assert.match(errorComponent, /<a\s+href="\/"/);
});

test("404/noindex/status semantics are unchanged: robots computation and notFound detection are intact", () => {
  assert.match(root, /globalNotFound|status === "notFound"/);
  assert.match(root, /noindex, follow/);
  assert.match(root, /index, follow, max-image-preview:large/);
  assert.match(root, /notFoundComponent: NotFoundComponent/);
  assert.match(root, /errorComponent: ErrorComponent/);
});

test("no redesign: the visual system (className tokens) on both components is unchanged", () => {
  assert.match(root, /text-7xl font-bold text-foreground/);
  assert.match(
    root,
    /inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-brand-accent/,
  );
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
