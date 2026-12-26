import { createRoot, type Root } from "react-dom/client";
import { ContentApp } from "./components/ContentApp";
import { listenForPageSelections } from "./page-selection";
import { createShadowOverlayMount, type ShadowMountHandle } from "./shadow-mount";
import { observeVideos } from "./video-discovery";
import { VideoSubtitleBridge } from "./video-subtitle-bridge";

interface MountedVideoOverlay {
  readonly bridge: VideoSubtitleBridge;
  readonly shadow: ShadowMountHandle;
  readonly root: Root;
}

const contentWindow = window as Window & { __unmumbleContentMounted?: boolean };

function startContentOverlay(): void {
  if (contentWindow.__unmumbleContentMounted) return;
  contentWindow.__unmumbleContentMounted = true;

  const mountedVideos = new Map<HTMLVideoElement, MountedVideoOverlay>();

  function attachOverlayToVideo(video: HTMLVideoElement): void {
    if (mountedVideos.has(video)) return;

    const bridge = new VideoSubtitleBridge(video);
    const shadow = createShadowOverlayMount(video);
    const root = createRoot(shadow.mountPoint);
    root.render(<ContentApp bridge={bridge} />);

    mountedVideos.set(video, { bridge, shadow, root });
  }

  function cleanupDetachedVideos(): void {
    for (const [video, entry] of mountedVideos.entries()) {
      if (!video.isConnected) {
        entry.root.unmount();
        entry.bridge.destroy();
        entry.shadow.destroy();
        mountedVideos.delete(video);
      } else {
        entry.bridge.syncPlayerContainer();
        entry.shadow.syncParent();
      }
    }
  }

  listenForPageSelections();
  observeVideos(attachOverlayToVideo, cleanupDetachedVideos);
}

startContentOverlay();
