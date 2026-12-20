import crypto from "node:crypto";
import fs from "node:fs";

export const CWS_SCOPE = "https://www.googleapis.com/auth/chromewebstore";
export const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
export const CWS_API_BASE = "https://chromewebstore.googleapis.com/v2";
export const CWS_UPLOAD_BASE = "https://chromewebstore.googleapis.com/upload/v2";

export const DEFAULT_PUBLISHER_ID = "f53f43c5-5838-4674-9651-16dd64ab67e6";
export const DEFAULT_ITEM_ID = "bmchgagajcocljcdiebhffambdbcalnj";

const PENDING_UPLOAD_STATES = new Set(["IN_PROGRESS", "UPLOAD_IN_PROGRESS"]);

function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64url");
}

/**
 * Parse a Google Cloud Service Account JSON payload from raw JSON or base64-encoded JSON.
 */
export function parseServiceAccountJson(raw) {
  if (!raw || typeof raw !== "string") {
    throw new Error("Service account JSON is empty.");
  }

  const trimmed = raw.trim();
  let parsed;

  if (trimmed.startsWith("{")) {
    parsed = JSON.parse(trimmed);
  } else {
    const decoded = Buffer.from(trimmed, "base64").toString("utf8").trim();
    if (!decoded.startsWith("{")) {
      throw new Error(
        "CWS_SERVICE_ACCOUNT_JSON must be valid JSON or base64-encoded JSON.",
      );
    }
    parsed = JSON.parse(decoded);
  }

  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(
      "Service account JSON must contain `client_email` and `private_key`.",
    );
  }

  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key.replace(/\\n/g, "\n"),
    token_uri: parsed.token_uri || DEFAULT_TOKEN_URI,
  };
}

/**
 * Create a signed RS256 JWT assertion for Google OAuth2 service-account token exchange.
 */
export function createServiceAccountJwt(
  serviceAccount,
  {
    scope = CWS_SCOPE,
    nowSeconds = Math.floor(Date.now() / 1000),
    lifetimeSeconds = 3600,
  } = {},
) {
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: serviceAccount.client_email,
    scope,
    aud: serviceAccount.token_uri || DEFAULT_TOKEN_URI,
    iat: nowSeconds,
    exp: nowSeconds + lifetimeSeconds,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(serviceAccount.private_key, "base64url");

  return `${signingInput}.${signature}`;
}

/**
 * Exchange a service account credential for a short-lived Google OAuth2 access token.
 */
export async function fetchServiceAccountAccessToken(
  serviceAccount,
  { fetchImpl = fetch, scope = CWS_SCOPE } = {},
) {
  const assertion = createServiceAccountJwt(serviceAccount, { scope });
  const tokenUri = serviceAccount.token_uri || DEFAULT_TOKEN_URI;

  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const response = await fetchImpl(tokenUri, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok || !data.access_token) {
    const detail = data.error_description || data.error || text || response.statusText;
    throw new Error(
      `Failed to obtain Google OAuth access token (${response.status}): ${detail}`,
    );
  }

  return data.access_token;
}

/**
 * Resolve an access token from environment variables or a local key file.
 */
export async function resolveAccessToken(env = process.env, { fetchImpl = fetch } = {}) {
  if (env.CWS_ACCESS_TOKEN?.trim()) {
    return {
      accessToken: env.CWS_ACCESS_TOKEN.trim(),
      authSource: "CWS_ACCESS_TOKEN",
    };
  }

  let rawJson = env.CWS_SERVICE_ACCOUNT_JSON?.trim() || "";
  let authSource = "CWS_SERVICE_ACCOUNT_JSON";

  if (!rawJson && env.CWS_SERVICE_ACCOUNT_PATH?.trim()) {
    const keyPath = env.CWS_SERVICE_ACCOUNT_PATH.trim();
    if (!fs.existsSync(keyPath)) {
      throw new Error(`Service account file not found at CWS_SERVICE_ACCOUNT_PATH: ${keyPath}`);
    }
    rawJson = fs.readFileSync(keyPath, "utf8");
    authSource = `CWS_SERVICE_ACCOUNT_PATH (${keyPath})`;
  }

  if (!rawJson) {
    throw new Error(
      "Missing Chrome Web Store credentials. Set CWS_SERVICE_ACCOUNT_JSON, CWS_SERVICE_ACCOUNT_PATH, or CWS_ACCESS_TOKEN.",
    );
  }

  const serviceAccount = parseServiceAccountJson(rawJson);
  const accessToken = await fetchServiceAccountAccessToken(serviceAccount, {
    fetchImpl,
  });

  return {
    accessToken,
    authSource,
    clientEmail: serviceAccount.client_email,
  };
}

async function parseJsonResponse(response, actionLabel) {
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.message ||
      text ||
      response.statusText;
    const error = new Error(
      `Chrome Web Store ${actionLabel} failed (${response.status}): ${message}`,
    );
    error.status = response.status;
    error.responseBody = data;
    throw error;
  }

  return data;
}

export function buildItemResource(publisherId, itemId) {
  return `publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}`;
}

export async function fetchItemStatus({
  publisherId,
  itemId,
  accessToken,
  fetchImpl = fetch,
}) {
  const url = `${CWS_API_BASE}/${buildItemResource(publisherId, itemId)}:fetchStatus`;
  const response = await fetchImpl(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  return parseJsonResponse(response, "fetchStatus");
}

export async function uploadPackage({
  publisherId,
  itemId,
  accessToken,
  zipBuffer,
  fetchImpl = fetch,
}) {
  const url = `${CWS_UPLOAD_BASE}/${buildItemResource(publisherId, itemId)}:upload`;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/zip",
    },
    body: zipBuffer,
  });

  return parseJsonResponse(response, "upload");
}

export async function waitForUploadCompletion({
  publisherId,
  itemId,
  accessToken,
  initialResult,
  pollIntervalMs = 3000,
  maxAttempts = 40,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onPoll = () => {},
}) {
  let state = initialResult.uploadState;

  if (state === "SUCCEEDED") {
    return initialResult;
  }

  if (!PENDING_UPLOAD_STATES.has(state)) {
    throw new Error(
      `Chrome Web Store upload ended with unexpected state "${state}": ${JSON.stringify(initialResult)}`,
    );
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await sleepImpl(pollIntervalMs);
    const status = await fetchItemStatus({
      publisherId,
      itemId,
      accessToken,
      fetchImpl,
    });
    state = status.lastAsyncUploadState;
    onPoll({ attempt, maxAttempts, state });

    if (state === "SUCCEEDED") {
      return {
        ...initialResult,
        uploadState: state,
        status,
      };
    }

    if (!PENDING_UPLOAD_STATES.has(state)) {
      throw new Error(
        `Async Chrome Web Store upload failed with state "${state}": ${JSON.stringify(status)}`,
      );
    }
  }

  throw new Error(
    `Timed out waiting for Chrome Web Store upload processing after ${maxAttempts} checks.`,
  );
}

export async function publishItem({
  publisherId,
  itemId,
  accessToken,
  publishType = "DEFAULT_PUBLISH",
  skipReview = false,
  blockOnWarnings = false,
  fetchImpl = fetch,
}) {
  const url = `${CWS_API_BASE}/${buildItemResource(publisherId, itemId)}:publish`;
  const body = {
    publishType,
    skipReview,
    blockOnWarnings,
  };

  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  return parseJsonResponse(response, "publish");
}
