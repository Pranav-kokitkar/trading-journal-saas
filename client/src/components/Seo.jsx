import { useEffect } from "react";
import {
  pageMetadata,
  SITE_NAME,
  SITE_URL,
  structuredData,
} from "../seoMetadata";

const upsertMeta = (attribute, key, content) => {
  let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute("content", content);
};

const upsertCanonical = (url) => {
  let element = document.head.querySelector('link[rel="canonical"]');
  if (!element) {
    element = document.createElement("link");
    element.setAttribute("rel", "canonical");
    document.head.appendChild(element);
  }
  element.setAttribute("href", url);
};

const upsertStructuredData = () => {
  const id = "kyros-journal-structured-data";
  let element = document.getElementById(id);
  if (!element) {
    element = document.createElement("script");
    element.id = id;
    element.type = "application/ld+json";
    document.head.appendChild(element);
  }

  element.textContent = JSON.stringify(structuredData);
};

export const Seo = ({ page }) => {
  useEffect(() => {
    const metadata = pageMetadata[page];
    if (!metadata) {
      throw new Error(`Unknown SEO page: ${page}`);
    }

    const canonical = `${SITE_URL}${metadata.path === "/" ? "/" : metadata.path}`;
    document.title = metadata.title;
    upsertMeta("name", "description", metadata.description);
    upsertMeta(
      "name",
      "robots",
      metadata.indexable ? "index, follow" : "noindex, follow",
    );
    upsertMeta("property", "og:type", "website");
    upsertMeta("property", "og:url", canonical);
    upsertMeta("property", "og:site_name", SITE_NAME);
    upsertMeta("property", "og:title", metadata.title);
    upsertMeta("property", "og:description", metadata.description);
    upsertMeta("name", "twitter:card", "summary");
    upsertMeta("name", "twitter:title", metadata.title);
    upsertMeta("name", "twitter:description", metadata.description);
    upsertCanonical(canonical);

    if (metadata.structuredData) {
      upsertStructuredData();
    } else {
      document.getElementById("kyros-journal-structured-data")?.remove();
    }
  }, [page]);

  return null;
};
