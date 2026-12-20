// @vitest-environment node
import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  CWS_API_BASE,
  CWS_SCOPE,
  CWS_UPLOAD_BASE,
  createServiceAccountJwt,
  fetchItemStatus,
  fetchServiceAccountAccessToken,
  parseServiceAccountJson,
  publishItem,
  uploadPackage,
  waitForUploadCompletion,
} from "./cws-client.mjs";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const sampleServiceAccount = {
  client_email: "cws-publisher@test-project.iam.gserviceaccount.com",
  private_key: privateKey,
  token_uri: "https://oauth2.googleapis.com/token",
};

describe("cws-client", () => {
  it("parses raw and base64-encoded service account JSON", () => {
    const raw = JSON.stringify(sampleServiceAccount);
    expect(parseServiceAccountJson(raw).client_email).toBe(
      sampleServiceAccount.client_email,
    );

    const encoded = Buffer.from(raw, "utf8").toString("base64");
    expect(parseServiceAccountJson(encoded).client_email).toBe(
      sampleServiceAccount.client_email,
    );
  });

  it("rejects invalid service account JSON", () => {
    expect(() => parseServiceAccountJson("{}")).toThrow(/client_email/);
    expect(() => parseServiceAccountJson("not-json-or-base64")).toThrow();
  });

  it("signs a verifiable RS256 JWT assertion", () => {
    const jwt = createServiceAccountJwt(sampleServiceAccount, {
      nowSeconds: 1_700_000_000,
      lifetimeSeconds: 600,
    });

    const [encodedHeader, encodedPayload, encodedSig] = jwt.split(".");
    const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));

    expect(header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(payload).toEqual({
      iss: sampleServiceAccount.client_email,
      scope: CWS_SCOPE,
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_700_000_000,
      exp: 1_700_000_600,
    });

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${encodedHeader}.${encodedPayload}`);
    verifier.end();
    expect(verifier.verify(publicKey, encodedSig, "base64url")).toBe(true);
  });

  it("exchanges a service account JWT for an OAuth access token", async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      expect(url).toBe("https://oauth2.googleapis.com/token");
      expect(init.method).toBe("POST");
      expect(init.body).toContain("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer");
      return new Response(JSON.stringify({ access_token: "ya29.test-token" }), {
        status: 200,
      });
    });

    const token = await fetchServiceAccountAccessToken(sampleServiceAccount, {
      fetchImpl,
    });
    expect(token).toBe("ya29.test-token");
  });

  it("uploads a zip package to the v2 upload endpoint", async () => {
    const zipBuffer = Buffer.from("PK\x03\x04fake-zip");
    const fetchImpl = vi.fn(async (url, init) => {
      expect(url).toBe(
        `${CWS_UPLOAD_BASE}/publishers/pub-1/items/item-1:upload`,
      );
      expect(init.method).toBe("POST");
      expect(init.headers).toEqual({
        Authorization: "Bearer token-123",
        "Content-Type": "application/zip",
      });
      expect(init.body).toBe(zipBuffer);
      return new Response(
        JSON.stringify({
          name: "publishers/pub-1/items/item-1",
          itemId: "item-1",
          crxVersion: "0.2.0",
          uploadState: "SUCCEEDED",
        }),
        { status: 200 },
      );
    });

    const result = await uploadPackage({
      publisherId: "pub-1",
      itemId: "item-1",
      accessToken: "token-123",
      zipBuffer,
      fetchImpl,
    });

    expect(result.uploadState).toBe("SUCCEEDED");
    expect(result.crxVersion).toBe("0.2.0");
  });

  it("polls fetchStatus until async upload finishes", async () => {
    const statuses = [
      { lastAsyncUploadState: "IN_PROGRESS" },
      { lastAsyncUploadState: "SUCCEEDED" },
    ];
    const fetchImpl = vi.fn(async (url) => {
      expect(url).toBe(
        `${CWS_API_BASE}/publishers/pub-1/items/item-1:fetchStatus`,
      );
      return new Response(JSON.stringify(statuses.shift()), { status: 200 });
    });

    const result = await waitForUploadCompletion({
      publisherId: "pub-1",
      itemId: "item-1",
      accessToken: "token-123",
      initialResult: { uploadState: "IN_PROGRESS" },
      pollIntervalMs: 1,
      maxAttempts: 5,
      fetchImpl,
      sleepImpl: async () => {},
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.uploadState).toBe("SUCCEEDED");
  });

  it("throws when async upload transitions to FAILED", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ lastAsyncUploadState: "FAILED" }), {
        status: 200,
      });
    });

    await expect(
      waitForUploadCompletion({
        publisherId: "pub-1",
        itemId: "item-1",
        accessToken: "token-123",
        initialResult: { uploadState: "IN_PROGRESS" },
        pollIntervalMs: 1,
        maxAttempts: 3,
        fetchImpl,
        sleepImpl: async () => {},
      }),
    ).rejects.toThrow(/FAILED/);
  });

  it("publishes with DEFAULT_PUBLISH by default and surfaces API errors", async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      expect(url).toBe(`${CWS_API_BASE}/publishers/pub-1/items/item-1:publish`);
      expect(init.method).toBe("POST");
      expect(JSON.parse(init.body)).toEqual({
        publishType: "DEFAULT_PUBLISH",
        skipReview: false,
        blockOnWarnings: false,
      });
      return new Response(
        JSON.stringify({
          name: "publishers/pub-1/items/item-1",
          itemId: "item-1",
          state: "PENDING_REVIEW",
        }),
        { status: 200 },
      );
    });

    const result = await publishItem({
      publisherId: "pub-1",
      itemId: "item-1",
      accessToken: "token-123",
      fetchImpl,
    });
    expect(result.state).toBe("PENDING_REVIEW");

    const errorFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: { message: "Item already has a pending submission" } }),
        { status: 400 },
      );
    });

    await expect(
      fetchItemStatus({
        publisherId: "pub-1",
        itemId: "item-1",
        accessToken: "token-123",
        fetchImpl: errorFetch,
      }),
    ).rejects.toThrow(/Item already has a pending submission/);
  });
});
