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

it.each(["en", "uk", "ru"])("keeps all UI messages and substitutions in sync for %s", locale => {
  const english = read("_locales/en/messages.json");
  const messages = read(`_locales/${locale}/messages.json`);
  expect(messages.uiLanguage.message).toBe(locale);
  expect(Object.keys(messages).sort()).toEqual(Object.keys(english).sort());
  for (const [key, { message, placeholders }] of Object.entries(messages)) {
    expect(message, key).toMatch(/\S/);
    expect(placeholders, key).toEqual(english[key].placeholders);
    expect(message.match(/\$\w+\$/g) ?? [], key).toEqual(
      Object.keys(placeholders ?? {}).map(name => `$${name}$`),
    );
  }
});
