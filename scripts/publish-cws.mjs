import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_ITEM_ID,
  DEFAULT_PUBLISHER_ID,
  fetchItemStatus,
  parseServiceAccountJson,
  publishItem,
  resolveAccessToken,
  uploadPackage,
  waitForUploadCompletion,
} from "./lib/cws-client.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VALID_PUBLISH_TYPES = new Set(["DEFAULT_PUBLISH", "STAGED_PUBLISH"]);

function parseArgs(argv) {
  const args = {
    zipPath: null,
    publishType: "DEFAULT_PUBLISH",
    uploadOnly: false,
    statusOnly: false,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.help = true;
    } else if (token === "--upload-only") {
      args.uploadOnly = true;
    } else if (token === "--status") {
      args.statusOnly = true;
    } else if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--zip" && argv[i + 1]) {
      args.zipPath = argv[++i];
    } else if (token.startsWith("--zip=")) {
      args.zipPath = token.slice("--zip=".length);
    } else if (token === "--publish-type" && argv[i + 1]) {
      args.publishType = argv[++i];
    } else if (token.startsWith("--publish-type=")) {
      args.publishType = token.slice("--publish-type=".length);
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  if (!VALID_PUBLISH_TYPES.has(args.publishType)) {
    throw new Error(
      `Invalid --publish-type "${args.publishType}". Expected DEFAULT_PUBLISH or STAGED_PUBLISH.`,
    );
  }

  return args;
}

function printHelp() {
  console.log(`Usage: node scripts/publish-cws.mjs [options]

Options:
  --zip <path>                          Path to extension .zip archive (defaults to unmumble-subtitles-v<version>.zip)
  --publish-type <DEFAULT|STAGED>       DEFAULT_PUBLISH (default) or STAGED_PUBLISH
  --upload-only                         Upload package to Chrome Web Store draft without submitting for review
  --status                              Fetch and print current Chrome Web Store item status only
  --dry-run                             Validate zip and credentials without calling Chrome Web Store API
  -h, --help                            Show this help

Environment variables:
  CWS_SERVICE_ACCOUNT_JSON              Google Cloud Service Account JSON (raw or base64)
  CWS_SERVICE_ACCOUNT_PATH              Path to local Service Account JSON key file
  CWS_ACCESS_TOKEN                      Pre-minted OAuth2 access token (optional alternative)
  CWS_PUBLISHER_ID                      Chrome Web Store Publisher ID (defaults to Unmumble publisher)
  CWS_ITEM_ID                           Chrome Web Store Extension ID (defaults to Unmumble extension)`);
}

function loadLocalEnvFiles() {
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.join(rootDir, filename);
    if (fs.existsSync(filePath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(filePath);
    }
  }
}

function resolveDefaultZipPath() {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(rootDir, "package.json"), "utf8"),
  );
  const version = pkg.version ?? "0.0.0";
  return path.join(rootDir, `unmumble-subtitles-v${version}.zip`);
}

function writeStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  fs.appendFileSync(summaryPath, `${markdown}\n`);
}

function formatStatusLines(status) {
  const publishedState = status.publishedItemRevisionStatus?.state ?? "NONE";
  const publishedVersion =
    status.publishedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion ??
    "n/a";
  const submittedState = status.submittedItemRevisionStatus?.state ?? "NONE";
  const submittedVersion =
    status.submittedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion ??
    "n/a";

  return [
    `Published revision: ${publishedState} (v${publishedVersion})`,
    `Submitted revision: ${submittedState} (v${submittedVersion})`,
    `Last async upload:  ${status.lastAsyncUploadState ?? "n/a"}`,
    `Taken down:         ${Boolean(status.takenDown)}`,
    `Warned:             ${Boolean(status.warned)}`,
  ];
}

async function main() {
  loadLocalEnvFiles();
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }

  const publisherId =
    process.env.CWS_PUBLISHER_ID?.trim() || DEFAULT_PUBLISHER_ID;
  const itemId = process.env.CWS_ITEM_ID?.trim() || DEFAULT_ITEM_ID;
  const dashboardUrl = `https://chrome.google.com/webstore/devconsole/${publisherId}/${itemId}/edit/package`;

  if (args.dryRun) {
    if (!args.statusOnly) {
      const zipPath = path.resolve(rootDir, args.zipPath || resolveDefaultZipPath());
      if (!fs.existsSync(zipPath)) {
        throw new Error(`Extension archive not found: ${zipPath}. Run \`npm run package\` first.`);
      }
      const sizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
      console.log(`[dry-run] Archive ready: ${path.basename(zipPath)} (${sizeKb} KB)`);
    }

    if (process.env.CWS_SERVICE_ACCOUNT_JSON?.trim()) {
      const sa = parseServiceAccountJson(process.env.CWS_SERVICE_ACCOUNT_JSON);
      console.log(`[dry-run] Service account JSON valid (${sa.client_email})`);
    } else if (process.env.CWS_SERVICE_ACCOUNT_PATH?.trim()) {
      const keyPath = process.env.CWS_SERVICE_ACCOUNT_PATH.trim();
      const sa = parseServiceAccountJson(fs.readFileSync(keyPath, "utf8"));
      console.log(`[dry-run] Service account file valid (${sa.client_email})`);
    } else if (process.env.CWS_ACCESS_TOKEN?.trim()) {
      console.log("[dry-run] CWS_ACCESS_TOKEN is present");
    } else {
      console.log("[dry-run] No CWS credentials set in environment yet.");
    }

    console.log(`[dry-run] Publisher ID: ${publisherId}`);
    console.log(`[dry-run] Item ID:      ${itemId}`);
    console.log(
      `[dry-run] Mode:         ${args.statusOnly ? "status-only" : args.uploadOnly ? "upload-only" : `upload + publish (${args.publishType})`}`,
    );
    return;
  }

  const { accessToken, clientEmail, authSource } = await resolveAccessToken(
    process.env,
  );
  console.log(
    `Authenticated with Chrome Web Store API v2 via ${authSource}${clientEmail ? ` (${clientEmail})` : ""}.`,
  );

  if (args.statusOnly) {
    const status = await fetchItemStatus({ publisherId, itemId, accessToken });
    for (const line of formatStatusLines(status)) {
      console.log(line);
    }
    writeStepSummary(
      [
        "### Chrome Web Store Status",
        "",
        ...formatStatusLines(status).map((line) => `- ${line}`),
        `- [Open in Developer Dashboard](${dashboardUrl})`,
      ].join("\n"),
    );
    return;
  }

  const zipPath = path.resolve(rootDir, args.zipPath || resolveDefaultZipPath());
  if (!fs.existsSync(zipPath)) {
    throw new Error(
      `Extension archive not found: ${zipPath}. Run \`npm run package\` first.`,
    );
  }

  const zipBuffer = fs.readFileSync(zipPath);
  const sizeKb = (zipBuffer.length / 1024).toFixed(1);
  console.log(
    `Uploading ${path.basename(zipPath)} (${sizeKb} KB) to item ${itemId}...`,
  );

  const initialUpload = await uploadPackage({
    publisherId,
    itemId,
    accessToken,
    zipBuffer,
  });

  const finalUpload = await waitForUploadCompletion({
    publisherId,
    itemId,
    accessToken,
    initialResult: initialUpload,
    onPoll: ({ attempt, maxAttempts, state }) => {
      console.log(
        `Waiting for async upload processing (${attempt}/${maxAttempts}): ${state}`,
      );
    },
  });

  const uploadedVersion = finalUpload.crxVersion || "unknown";
  console.log(
    `Upload succeeded (state=${finalUpload.uploadState}, crxVersion=${uploadedVersion}).`,
  );

  if (args.uploadOnly) {
    writeStepSummary(
      [
        "### Chrome Web Store Upload (Draft Only)",
        "",
        `- Archive: \`${path.basename(zipPath)}\` (${sizeKb} KB)`,
        `- Uploaded CRX version: \`${uploadedVersion}\``,
        `- Upload state: \`${finalUpload.uploadState}\``,
        `- Submitted for review: No (\`--upload-only\`)`,
        `- [Open in Developer Dashboard](${dashboardUrl})`,
      ].join("\n"),
    );
    return;
  }

  console.log(`Submitting for review (publishType=${args.publishType})...`);
  const publishResult = await publishItem({
    publisherId,
    itemId,
    accessToken,
    publishType: args.publishType,
  });

  console.log(`Submission complete (state=${publishResult.state}).`);
  if (publishResult.warningInfo) {
    console.warn(
      `Chrome Web Store returned warnings: ${JSON.stringify(publishResult.warningInfo)}`,
    );
  }

  writeStepSummary(
    [
      "### Chrome Web Store Submission",
      "",
      `- Archive: \`${path.basename(zipPath)}\` (${sizeKb} KB)`,
      `- Uploaded CRX version: \`${uploadedVersion}\``,
      `- Publish type: \`${args.publishType}\``,
      `- Submission state: \`${publishResult.state}\``,
      `- [Open in Developer Dashboard](${dashboardUrl})`,
    ].join("\n"),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
