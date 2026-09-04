import assert from "node:assert/strict";
import { test } from "node:test";
import {
  websiteJsonLd,
  organizationJsonLd,
  organizationRef,
  globalOgImageRef,
} from "../src/seo/structured-data.ts";

const CPF_PATTERN = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;

test("WebSite JSON-LD is valid, minimal and uses only verified facts", () => {
  const node = websiteJsonLd();
  assert.equal(node["@context"], "https://schema.org");
  assert.equal(node["@type"], "WebSite");
  assert.equal(node["name"], "MM Editorial");
  assert.equal(node["url"], "https://mmeditorial.com.br/");
  // No alternateName: no verified alternate site name exists.
  assert.equal("alternateName" in node, false);
  assert.doesNotMatch(JSON.stringify(node), CPF_PATTERN);
});

test("Organization JSON-LD carries only verified identity fields", () => {
  const node = organizationJsonLd();
  assert.equal(node["@context"], "https://schema.org");
  assert.equal(node["@type"], "Organization");
  assert.equal(node["name"], "MM Editorial");
  assert.equal(node["legalName"], "Araújo e Cassane Editores Associados Ltda. – ME");
  assert.equal(node["taxID"], "07.242.273/0001-91");
  assert.equal(node["url"], "https://mmeditorial.com.br/");
  assert.ok(node["description"]);
});

test("Organization JSON-LD never includes unverified contact/social/location fields", () => {
  const node = organizationJsonLd();
  for (const forbidden of [
    "address",
    "telephone",
    "email",
    "sameAs",
    "founder",
    "employee",
    "geo",
    "openingHours",
  ]) {
    assert.equal(forbidden in node, false, `unexpected fabricated field: ${forbidden}`);
  }
});

test("no CPF ever appears in serialized structured data — CNPJ only", () => {
  const serialized = JSON.stringify([websiteJsonLd(), organizationJsonLd()]);
  assert.doesNotMatch(serialized, CPF_PATTERN);
  assert.match(serialized, /07\.242\.273\/0001-91/);
});

test("Organization logo is a real ImageObject with verified pixel dimensions", () => {
  const logo = organizationRef()["logo"] as Record<string, unknown>;
  assert.equal(logo["@type"], "ImageObject");
  assert.equal(logo["url"], "https://mmeditorial.com.br/logo-mm.png");
  // Verified via pixel inspection of public/logo-mm.png.
  assert.equal(logo["width"], 1397);
  assert.equal(logo["height"], 226);
});

test("both JSON-LD nodes are JSON-serializable with no circular/undefined leakage", () => {
  for (const node of [websiteJsonLd(), organizationJsonLd(), globalOgImageRef()]) {
    const roundTripped = JSON.parse(JSON.stringify(node));
    assert.deepEqual(roundTripped, node);
  }
});
