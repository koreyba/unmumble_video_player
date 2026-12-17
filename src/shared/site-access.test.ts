import { describe, expect, it } from "vitest";
import {
  extractNormalizedHost,
  isAnyHostDisabled,
  normalizeSiteHost,
  toggleDisabledHost,
} from "./site-access";

describe("site-access helpers", () => {
  it("normalizes hostnames and rejects internal browser URLs", () => {
    expect(normalizeSiteHost("WWW.YouTube.com")).toBe("youtube.com");
    expect(extractNormalizedHost("https://www.youtube.com/watch?v=abc")).toBe("youtube.com");
    expect(extractNormalizedHost("http://localhost:8080/video")).toBe("localhost");
    expect(extractNormalizedHost("chrome://extensions")).toBeNull();
    expect(extractNormalizedHost("about:blank")).toBeNull();
    expect(extractNormalizedHost(undefined)).toBeNull();
  });

  it("toggles and checks disabled hosts cleanly", () => {
    const afterDisable = toggleDisabledHost([], "www.youtube.com");
    expect(afterDisable).toEqual(["youtube.com"]);
    expect(isAnyHostDisabled(afterDisable, ["youtube.com"])).toBe(true);
    expect(isAnyHostDisabled(afterDisable, ["embed.cdn.net", "youtube.com"])).toBe(true);
    expect(isAnyHostDisabled(afterDisable, ["vimeo.com"])).toBe(false);

    const afterReenable = toggleDisabledHost(afterDisable, "youtube.com");
    expect(afterReenable).toEqual([]);
  });
});
