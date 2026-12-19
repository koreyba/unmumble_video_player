import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.resolve(rootDir, "dist");
const publicDir = path.resolve(rootDir, "public");

fs.rmSync(distDir, { recursive: true, force: true });

// 1. Build popup HTML + CSS + React bundle (also copies public/ -> dist/)
await build({
  root: path.resolve(rootDir, "src/popup"),
  publicDir,
  base: "./",
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(rootDir, "src") },
  },
  build: {
    outDir: path.resolve(distDir, "popup"),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(rootDir, "src/popup/popup.html"),
    },
  },
});

// Move public assets (manifest.json, icons/) copied into dist/popup -> dist/
// and sync manifest version from package.json as the single source of truth.
const pkg = JSON.parse(
  fs.readFileSync(path.resolve(rootDir, "package.json"), "utf8"),
);
const copiedManifest = path.resolve(distDir, "popup/manifest.json");
if (fs.existsSync(copiedManifest)) {
  const manifest = JSON.parse(fs.readFileSync(copiedManifest, "utf8"));
  manifest.version = pkg.version;
  fs.writeFileSync(
    path.resolve(distDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  fs.rmSync(copiedManifest);
}
const copiedIcons = path.resolve(distDir, "popup/icons");
if (fs.existsSync(copiedIcons)) {
  fs.renameSync(copiedIcons, path.resolve(distDir, "icons"));
}

// 2. Build stateless MV3 background service worker as a single ES module
await build({
  root: rootDir,
  publicDir: false,
  resolve: {
    alias: { "@": path.resolve(rootDir, "src") },
  },
  build: {
    outDir: distDir,
    emptyOutDir: false,
    lib: {
      entry: path.resolve(rootDir, "src/background/index.ts"),
      formats: ["es"],
      fileName: () => "background.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

// 3. Build content script as a self-contained IIFE (safe in about:blank & cross-origin iframes)
await build({
  root: rootDir,
  publicDir: false,
  plugins: [react()],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  resolve: {
    alias: { "@": path.resolve(rootDir, "src") },
  },
  build: {
    outDir: distDir,
    emptyOutDir: false,
    lib: {
      entry: path.resolve(rootDir, "src/content/index.tsx"),
      name: "UnmumbleSubtitleOverlay",
      formats: ["iife"],
      fileName: () => "content.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

console.log("MV3 extension built cleanly in dist/");
