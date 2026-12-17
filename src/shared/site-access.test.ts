import { describe, expect, it } from "vitest";
import {
  extractSiteOriginPattern,
  filterGrantedSiteOrigins,
  hasAllSitesAccess,
} from "./site-access";

describe("site-access helpers", () => {
  it("extracts valid http/https match patterns and rejects internal browser URLs", () => {
    expect(extractSiteOriginPattern("https://www.youtube.com/watch?v=abc")).toEqual({
      originPattern: "https://www.youtube.com/*",
      hostname: "www.youtube.com",
    });
    expect(extractSiteOriginPattern("http://localhost:8080/video")).toEqual({
      originPattern: "http://localhost:8080/*",
      hostname: "localhost",
    });

    expect(extractSiteOriginPattern("chrome://extensions")).toBeNull();
    expect(extractSiteOriginPattern("about:blank")).toBeNull();
    expect(extractSiteOriginPattern("file:///tmp/video.mp4")).toBeNull();
    expect(extractSiteOriginPattern(undefined)).toBeNull();
  });

  it("filters out built-in API host permissions and detects all-sites access", () => {
    const origins = [
      "https://unmumble.online/*",
      "https://api-free.deepl.com/*",
      "https://api.deepl.com/*",
      "https://www.coursera.org/*",
      "https://www.coursera.org/*",
    ];

    expect(filterGrantedSiteOrigins(origins)).toEqual(["https://www.coursera.org/*"]);
    expect(hasAllSitesAccess(origins)).toBe(false);
    expect(hasAllSitesAccess([...origins, "https://*/*"])).toBe(true);
  });
});
