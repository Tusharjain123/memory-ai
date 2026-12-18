import { test } from "node:test";
import assert from "node:assert/strict";
import { getUseCase, listUseCases, pageTitle } from "../src/lib/use-cases.ts";

const useCases = listUseCases();

test("slugs are unique and URL-safe", () => {
  const slugs = useCases.map((useCase) => useCase.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, slug);
});

test("search snippets fit in results", () => {
  for (const useCase of useCases) {
    assert.ok(pageTitle(useCase).length <= 65, `title too long: ${useCase.slug}`);
    assert.ok(useCase.metaDescription.length <= 160, `description too long: ${useCase.slug}`);
    assert.ok(useCase.metaDescription.length >= 70, `description too short: ${useCase.slug}`);
  }
});

test("titles and descriptions are not duplicated across pages", () => {
  const titles = useCases.map(pageTitle);
  const descriptions = useCases.map((useCase) => useCase.metaDescription);
  assert.equal(new Set(titles).size, titles.length);
  assert.equal(new Set(descriptions).size, descriptions.length);
});

test("every page has enough unique content", () => {
  for (const useCase of useCases) {
    assert.equal(useCase.moments.length, 5, `${useCase.slug} needs five sample conversations`);
    assert.ok(useCase.features.length >= 3, `${useCase.slug} features`);
    assert.ok(useCase.faqs.length >= 3, `${useCase.slug} faqs`);
  }
});

test("each highlight is an exact part of its quote, and moment ids are unique", () => {
  for (const useCase of useCases) {
    const ids = useCase.moments.map((moment) => moment.id);
    assert.equal(new Set(ids).size, ids.length, `${useCase.slug} moment ids`);
    for (const moment of useCase.moments)
      assert.ok(moment.quote.includes(moment.highlight), `${useCase.slug}/${moment.id}`);
  }
});

test("related links point at other existing use cases", () => {
  for (const useCase of useCases) {
    assert.ok(useCase.related.length > 0, `${useCase.slug} has no related pages`);
    for (const slug of useCase.related) {
      assert.notEqual(slug, useCase.slug);
      assert.ok(getUseCase(slug), `${useCase.slug} → missing ${slug}`);
    }
  }
});

test("copy never claims features the apps don't have", () => {
  for (const useCase of useCases) {
    const { faqs, ...rest } = useCase;
    const text = JSON.stringify(rest).toLowerCase();
    assert.ok(!/\b(ios|iphone)\b/.test(text), `${useCase.slug} mentions iOS`);
    assert.ok(!text.includes("audio syncs"), `${useCase.slug} says audio syncs`);
    for (const faq of faqs)
      if (/\b(ios|iphone)\b/i.test(faq.q + faq.a)) assert.match(faq.a, /^Not yet/, `${useCase.slug}: ${faq.q}`);
  }
});

test("blog posts only link to use cases that exist", async () => {
  const { posts } = await import("../src/lib/blog.ts");
  for (const post of posts)
    for (const slug of post.useCases ?? []) assert.ok(getUseCase(slug), `${post.slug} → missing ${slug}`);
});

test("every use case has its share image", async () => {
  const { existsSync } = await import("node:fs");
  const { shareImageFor } = await import("../src/lib/use-cases.ts");
  for (const useCase of useCases) {
    const path = new URL(`../public${shareImageFor(useCase).url}`, import.meta.url);
    assert.ok(existsSync(path), `missing ${path.pathname} (run scripts/og/render.sh)`);
  }
});
