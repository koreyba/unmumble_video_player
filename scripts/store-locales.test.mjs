import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = file =>
  JSON.parse(readFileSync(new URL("../public/" + file, import.meta.url), "utf8"));
const manifest = read("manifest.json");

it.each(["en", "uk", "ru"])("resolves the store metadata for %s", locale => {
  const messages = read(`_locales/${locale}/messages.json`);
  expect(manifest.default_locale).toBe("en");
  for (const [field, limit] of [
    [manifest.name, 75],
    [manifest.short_name, 12],
    [manifest.description, 132],
    [manifest.action.default_title, undefined],
  ]) {
    const key = /^__MSG_(\w+)__$/.exec(field)?.[1];
    const value = messages[key]?.message;
    expect(value).toMatch(/\S/);
    if (limit) expect(value.length).toBeLessThanOrEqual(limit);
  }
});
