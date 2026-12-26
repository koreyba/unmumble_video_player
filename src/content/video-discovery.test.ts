import { afterEach, expect, it, vi } from "vitest";
import { observeVideos } from "./video-discovery";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it("scans the document once and discovers dynamic videos without rescanning unrelated DOM", async () => {
  document.body.innerHTML = "<article><p>Text</p></article><video></video>";
  const article = document.querySelector("article");
  if (!article) throw new Error("Missing test article");
  const unrelated = vi.spyOn(article, "querySelectorAll");
  const documentScan = vi.spyOn(document, "querySelectorAll");
  const attach = vi.fn();
  const sync = vi.fn();
  const observer = observeVideos(attach, sync);
  try {
    expect(attach).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 50; i++) {
      article.textContent = String(i);
      await Promise.resolve();
    }
    expect(unrelated).not.toHaveBeenCalled();
    expect(attach).toHaveBeenCalledTimes(1);
    const section = document.createElement("section");
    const wrapper = document.createElement("div");
    const direct = document.createElement("video");
    const gone = document.createElement("video");
    document.body.append(section, direct, gone);
    section.append(wrapper);
    wrapper.append(document.createElement("video"));
    gone.remove();
    await Promise.resolve();
    expect(attach).toHaveBeenCalledTimes(3);
    expect(attach).toHaveBeenCalledWith(section.querySelector("video"));
    expect(attach).toHaveBeenCalledWith(direct);
    expect(documentScan).toHaveBeenCalledTimes(1);
    sync.mockClear();
    section.remove();
    await Promise.resolve();
    expect(sync).toHaveBeenCalledTimes(1);
  } finally {
    observer.disconnect();
  }
});
