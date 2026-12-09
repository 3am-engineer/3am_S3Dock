import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  connectionTemplate,
  connectionSnippet,
  parseConnectionJson,
  providers,
  type SnippetKind,
} from "./connectionConfig";
const valid = () => ({
  ...connectionTemplate("AWS S3"),
  accessKey: "test-access",
  secretKey: "test-secret",
});
describe("Connection JSON", () => {
  it("accepts canonical JSON and keeps temporary tokens", () => {
    expect(
      parseConnectionJson(
        JSON.stringify({
          ...valid(),
          sessionToken: "test-token",
          expiresAt: "2099-01-01T00:00:00Z",
        }),
      ).sessionToken,
    ).toBe("test-token");
  });
  it("rejects malformed JSON without echoing the pasted secrets", () => {
    expect(() => parseConnectionJson('{"secretKey":"do-not-echo",')).toThrow(
      "Invalid JSON",
    );
  });
  it.each([[], null, 42])("rejects non-object input %s", (v) => {
    expect(() => parseConnectionJson(JSON.stringify(v))).toThrow();
  });
  it.each([
    { pathStyle: "false" },
    { allowInsecure: "true" },
    { secretKey: 123 },
    { provider: "Azure Blob" },
    { secret_key: "wrong-field" },
    { accessKey: "" },
  ])("rejects invalid field types or schema", (patch) => {
    expect(() =>
      parseConnectionJson(JSON.stringify({ ...valid(), ...patch })),
    ).toThrow();
  });
  it("rejects expired credentials", () => {
    expect(() =>
      parseConnectionJson(
        JSON.stringify({ ...valid(), expiresAt: "2000-01-01T00:00:00Z" }),
      ),
    ).toThrow("expired");
  });
  it("does not silently enable HTTP", () => {
    expect(() =>
      parseConnectionJson(
        JSON.stringify({ ...valid(), endpoint: "http://localhost:9000" }),
      ),
    ).toThrow("HTTPS");
    expect(
      parseConnectionJson(
        JSON.stringify({
          ...valid(),
          endpoint: "http://localhost:9000",
          allowInsecure: true,
        }),
      ).allowInsecure,
    ).toBe(true);
  });
  it.each([
    "file:///etc/passwd",
    "https://name:secret@example.com",
    "https://example.com?token=secret",
  ])("rejects unsafe endpoints", (endpoint) => {
    expect(() =>
      parseConnectionJson(JSON.stringify({ ...valid(), endpoint })),
    ).toThrow();
  });
  it("rejects unfilled templates and excessive input", () => {
    expect(() =>
      parseConnectionJson(JSON.stringify(connectionTemplate("Cloudflare R2"))),
    ).toThrow("placeholders");
    expect(() => parseConnectionJson(" ".repeat(65537))).toThrow("64 KB");
  });
});
describe("Copyable snippets generate importable JSON", () => {
  for (const provider of providers)
    for (const kind of ["cli", "environment", "python"] as SnippetKind[]) {
      it.skipIf(process.platform === "win32" && kind !== "python")(`${provider}: ${kind}`, () => {
        const dir = mkdtempSync(join(tmpdir(), "s3dock-snippet-"));
        try {
          // Isolated fake AWS executable and boto3 module; no profiles or cloud APIs are read.
          writeFileSync(
            join(dir, "aws"),
            "#!/bin/sh\nprintf '%s' \"$S3DOCK_TEST_CREDENTIALS\"\n",
            { mode: 0o700 },
          );
          writeFileSync(
            join(dir, "boto3.py"),
            'class Frozen:\n    access_key="test-access"\n    secret_key="test-secret"\n    token="test-token"\nclass Credentials:\n    def get_frozen_credentials(self): return Frozen()\nclass Session:\n    def __init__(self, **kwargs): pass\n    def get_credentials(self): return Credentials()\n',
          );
          const env = {
            ...process.env,
            PATH: [dir, process.env.PATH].join(process.platform === "win32" ? ";" : ":"),
            PYTHONPATH: dir,
            AWS_ACCESS_KEY_ID: "test-access",
            AWS_SECRET_ACCESS_KEY: "test-secret",
            AWS_SESSION_TOKEN: "test-token",
            S3DOCK_TEST_CREDENTIALS: JSON.stringify({
              AccessKeyId: "test-access",
              SecretAccessKey: "test-secret",
              SessionToken: "test-token",
              Expiration: "2099-01-01T00:00:00Z",
            }),
          };
          const snippet = connectionSnippet(provider, kind).replaceAll(
            "YOUR_ACCOUNT_ID",
            "local-test-account",
          );
          const result = spawnSync(
            kind === "python" ? (process.platform === "win32" ? "python" : "python3") : "/bin/sh",
            kind === "python" ? ["-c", snippet] : ["-c", snippet],
            { env, encoding: "utf8", timeout: 5000 },
          );
          expect(result.status, result.stderr).toBe(0);
          const parsed = parseConnectionJson(result.stdout);
          expect(parsed.provider).toBe(provider);
          expect(parsed.accessKey).toBe("test-access");
          expect(parsed.sessionToken).toBe("test-token");
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      });
    }
});
