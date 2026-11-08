import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pageMetadata, SITE_NAME, SITE_URL, structuredData } from "../src/seoMetadata.js";

const clientRoot = new URL("..", import.meta.url);
const distRoot = new URL("./dist/", clientRoot);
const template = await readFile(new URL("index.html", distRoot), "utf8");

const escapeHtml = (value) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const metadataHead = (page) => {
  const metadata = pageMetadata[page];
  const canonical = `${SITE_URL}${metadata.path === "/" ? "/" : metadata.path}`;
  const robots = metadata.indexable ? "index, follow" : "noindex, follow";
  const jsonLd = metadata.structuredData
    ? `<script id="kyros-journal-structured-data" type="application/ld+json">${JSON.stringify(structuredData).replaceAll("<", "\\u003c")}</script>`
    : "";

  return `
    <meta name="description" content="${escapeHtml(metadata.description)}" />
    <meta name="robots" content="${robots}" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:title" content="${escapeHtml(metadata.title)}" />
    <meta property="og:description" content="${escapeHtml(metadata.description)}" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${escapeHtml(metadata.title)}" />
    <meta name="twitter:description" content="${escapeHtml(metadata.description)}" />
    <title>${escapeHtml(metadata.title)}</title>
    ${jsonLd}
  `;
};

const removeExistingMetadata = (head) =>
  head
    .replace(/<meta[^>]+name="description"[^>]*>\s*/gi, "")
    .replace(/<meta[^>]+name="robots"[^>]*>\s*/gi, "")
    .replace(/<meta[^>]+property="og:[^"]+"[^>]*>\s*/gi, "")
    .replace(/<meta[^>]+name="twitter:[^"]+"[^>]*>\s*/gi, "")
    .replace(/<link[^>]+rel="canonical"[^>]*>\s*/gi, "")
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, "")
    .replace(/<script[^>]+type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>\s*/gi, "");

const renderPage = (page) =>
  template.replace(/<head>([\s\S]*?)<\/head>/i, (_match, head) => (
    `<head>${removeExistingMetadata(head)}${metadataHead(page)}</head>`
  ));

for (const page of ["home", "features", "pricing", "contact", "login", "register"]) {
  const route = pageMetadata[page].path;
  const outputDirectory = route === "/" ? distRoot : new URL(`.${route}/`, distRoot);
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(new URL("index.html", outputDirectory), renderPage(page));
}
