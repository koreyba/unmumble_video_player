/** One initial scan. Later mutations only need discovery in newly added subtrees. */
export function observeVideos(
  onVideo: (video: HTMLVideoElement) => void,
  syncMounted: () => void,
): MutationObserver {
  for (const video of document.querySelectorAll("video")) onVideo(video);

  const observer = new MutationObserver((records) => {
    syncMounted();
    const added = new Set<Element>();
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element && node.isConnected && node.ownerDocument === document) {
          added.add(node);
        }
      }
    }
    for (const node of added) {
      // Frameworks often append parent and children in the same mutation batch.
      if (node.parentElement && added.has(node.parentElement)) continue;
      if (node instanceof HTMLVideoElement) onVideo(node);
      if (node.childElementCount > 0) {
        for (const video of node.querySelectorAll("video")) onVideo(video);
      }
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  return observer;
}
