import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { locales } from "./config";
import { deepMergeMessages } from "./mergeMessages";

function loadMessages(locale: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(resolve(__dirname, `${locale}.json`), "utf-8")
  ) as Record<string, unknown>;
}

function leafKeyPaths(value: unknown, path: string[] = []): string[][] {
  if (Array.isArray(value) || value === null || typeof value !== "object") {
    return [path];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    leafKeyPaths(child, [...path, key])
  );
}

function valueAtPath(value: Record<string, unknown>, path: string[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    if (current === null || typeof current !== "object" || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

describe("deepMergeMessages", () => {
  it("fills missing keys from the base messages", () => {
    const merged = deepMergeMessages(
      { title: "English title", learn: { summary: "English summary" } },
      { title: "Titre localisé" }
    );

    expect(merged).toMatchObject({
      title: "Titre localisé",
      learn: { summary: "English summary" },
    });
  });

  it("merges nested objects recursively", () => {
    const merged = deepMergeMessages(
      { outer: { translated: "Base translated", fallback: "Base fallback" } },
      { outer: { translated: "Override translated" } }
    );

    expect(merged).toEqual({
      outer: {
        translated: "Override translated",
        fallback: "Base fallback",
      },
    });
  });

  it("uses the base string when the override string is empty", () => {
    const merged = deepMergeMessages(
      { empty: "Base copy", present: "Base present" },
      { empty: "", present: "Override copy" }
    );

    expect(merged).toMatchObject({
      empty: "Base copy",
      present: "Override copy",
    });
  });

  it("takes arrays from the override when present and otherwise from the base", () => {
    const mergedWithOverrideArray = deepMergeMessages(
      { list: ["base"], missingList: ["base missing"] },
      { list: ["override"] }
    );

    expect(mergedWithOverrideArray).toEqual({
      list: ["override"],
      missingList: ["base missing"],
    });
  });

  it("does not mutate its inputs", () => {
    const base = { nested: { copy: "Base copy" } };
    const override = { nested: { other: "Override copy" } };

    deepMergeMessages(base, override);

    expect(base).toEqual({ nested: { copy: "Base copy" } });
    expect(override).toEqual({ nested: { other: "Override copy" } });
  });
});

describe("locale fallback coverage", () => {
  const enMessages = loadMessages("en");
  const enKeyPaths = leafKeyPaths(enMessages);

  for (const locale of locales) {
    it(`${locale}.json merged with en.json contains every en key path`, () => {
      const merged = deepMergeMessages(enMessages, loadMessages(locale)) as Record<string, unknown>;

      for (const path of enKeyPaths) {
        expect(
          valueAtPath(merged, path),
          `${locale} merged messages missing ${path.join(".")}`
        ).not.toBeUndefined();
      }
    });
  }
});
