import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(rootDir, "dist");
const manifestPath = path.join(distDir, "manifest.json");

if (!fs.existsSync(manifestPath)) {
  throw new Error("dist/manifest.json not found. Run `npm run build` first.");
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const version = manifest.version ?? "0.0.0";
const archiveName = `unmumble-subtitle-companion-v${version}.zip`;
const outputPath = path.join(rootDir, archiveName);

if (fs.existsSync(outputPath)) {
  fs.rmSync(outputPath);
}

execFileSync(
  "zip",
  [
    "-r",
    "-q",
    outputPath,
    ".",
    "-x",
    "*.DS_Store",
    "-x",
    "Thumbs.db",
    "-x",
    "*.map",
  ],
  { cwd: distDir, stdio: "inherit" },
);

const stat = fs.statSync(outputPath);
const sizeKb = (stat.size / 1024).toFixed(1);
console.log(`Packaged Chrome Web Store archive: ${archiveName} (${sizeKb} KB)`);
