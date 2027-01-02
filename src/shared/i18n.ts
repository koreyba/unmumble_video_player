import english from "../../public/_locales/en/messages.json";

type Catalog = typeof english;
type Parameterized = {
  [K in keyof Catalog]: Catalog[K] extends { placeholders: unknown } ? K : never;
}[keyof Catalog];

export function t(key: Parameterized, value: string | number): string;
export function t(key: Exclude<keyof Catalog, Parameterized>): string;
export function t(key: keyof Catalog, value?: string | number): string {
  const substitution = value?.toString();
  try {
    const message = globalThis.chrome?.i18n?.getMessage(key, substitution);
    if (message) return message;
  } catch {
    // A tab can outlive its extension context after an update.
  }
  return english[key].message.replace("$value$", () => substitution ?? "");
}
