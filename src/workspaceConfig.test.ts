import { describe, it, expect } from "vitest";
import { stringify } from "yaml";
import exportedWorkspace from "../tests/fixtures/exported-workspace.3am?raw";
import {
  parseWorkspace,
  assertFresh,
  WORKSPACE_LIMIT,
} from "./workspaceConfig";
const valid = () => ({
  kind: "3am.dock.workspace",
  version: 1,
  name: "QA workspace",
  connections: [
    {
      id: "qa",
      name: "QA storage",
      provider: "AWS S3",
      endpoint: "https://s3.eu-central-1.amazonaws.com",
      region: "eu-central-1",
      buckets: ["one", "two"],
      credentials: {
        accessKey: "test-access",
        secretKey: "never-echo-this-secret",
        sessionToken: "temporary-token",
        expiresAt: "2099-01-01T00:00:00Z",
      },
    },
  ],
});
describe("3am workspace configuration", () => {
  it("imports the native exporter contract including expiring credentials", () => {
    const workspace = parseWorkspace(exportedWorkspace);
    expect(workspace.name).toBe("Workspace");
    expect(workspace.connections[0]).toMatchObject({
      id: "connection-1",
      name: "Sample",
      provider: "AWS S3",
      buckets: ["sample"],
      accessKey: "test-access",
      secretKey: "test-secret",
      sessionToken: "test-token",
      expiresAt: "2099-01-01T00:00:00Z",
      pathStyle: true,
      allowInsecure: false,
    });
  });
  it.each(["json", "yaml"])(
    "accepts %s, explicit buckets, and temporary credentials",
    (format) => {
      const w = parseWorkspace(
        format === "json" ? JSON.stringify(valid()) : stringify(valid()),
      );
      expect(w.connections[0].buckets).toEqual(["one", "two"]);
      expect(w.connections[0].sessionToken).toBe("temporary-token");
      expect(w.connections[0].expiresAt).toBe("2099-01-01T00:00:00Z");
    },
  );
  it.each([{}, [], null, "text", 42])(
    "rejects incomplete or non-object documents",
    (v) => expect(() => parseWorkspace(JSON.stringify(v))).toThrow(),
  );
  it.each([
    { kind: "other" },
    { version: 2 },
    { version: "1" },
    { connections: [] },
    { name: "" },
    { refreshCommand: "run-this" },
  ])("rejects unsupported workspace structure", (patch) =>
    expect(() =>
      parseWorkspace(JSON.stringify({ ...valid(), ...patch })),
    ).toThrow(),
  );
  it.each([
    { id: "bad id" },
    { buckets: [] },
    { buckets: ["one", "one"] },
    { buckets: ["s3://one"] },
    { buckets: ["one/two"] },
    { buckets: [42] },
    { provider: "Azure" },
    { endpoint: "https://user:password@example.com" },
    { pathStyle: "true" },
    { credentials: { accessKey: "x", secretKey: "x", execute: "script" } },
  ])("rejects invalid connection fields", (patch) => {
    const v = valid();
    Object.assign(v.connections[0], patch);
    expect(() => parseWorkspace(JSON.stringify(v))).toThrow();
  });
  it("rejects duplicate connection IDs", () => {
    const v = valid();
    v.connections.push({ ...v.connections[0] });
    expect(() => parseWorkspace(JSON.stringify(v))).toThrow("unique");
  });
  it("rejects duplicate JSON and YAML fields", () => {
    expect(() => parseWorkspace('{"kind":"first","kind":"second"}')).toThrow(
      "unique",
    );
    expect(() => parseWorkspace("kind: first\nkind: second")).toThrow("unique");
  });
  it("rejects aliases, tags, and multiple documents", () => {
    for (const s of [
      "a: &a [1]\nb: *a",
      "a: !custom secret",
      "a: 1\n---\nb: 2",
    ])
      expect(() => parseWorkspace(s)).toThrow("Invalid JSON or YAML");
  });
  it("never includes malformed document credentials in parse errors", () => {
    try {
      parseWorkspace("credentials: {secretKey: never-echo-this-secret");
    } catch (e) {
      expect(String(e)).not.toContain("never-echo-this-secret");
    }
  });
  it("bounds bytes rather than character count", () =>
    expect(() => parseWorkspace("界".repeat(WORKSPACE_LIMIT / 2))).toThrow(
      "256 KB",
    ));
  it("rechecks expiry immediately before connecting", () => {
    const c = parseWorkspace(JSON.stringify(valid())).connections[0];
    c.expiresAt = "2000-01-01T00:00:00Z";
    expect(() => assertFresh(c)).toThrow("expired");
  });
  it("rejects expired credentials at import", () => {
    const v = valid();
    v.connections[0].credentials.expiresAt = "2000-01-01T00:00:00Z";
    expect(() => parseWorkspace(stringify(v))).toThrow("expired");
  });
  it("requires explicit HTTP consent for storage endpoints", () => {
    const v = valid();
    v.connections[0].endpoint = "http://localhost:9000";
    expect(() => parseWorkspace(stringify(v))).toThrow("HTTPS");
    expect(
      parseWorkspace(
        stringify({
          ...v,
          connections: [{ ...v.connections[0], allowInsecure: true }],
        }),
      ).connections[0].allowInsecure,
    ).toBe(true);
  });
  it("limits total connections and buckets", () => {
    const v = valid();
    expect(() =>
      parseWorkspace(
        JSON.stringify({
          ...v,
          connections: Array.from({ length: 21 }, (_, i) => ({
            ...v.connections[0],
            id: `id${i}`,
          })),
        }),
      ),
    ).toThrow("20");
    expect(() =>
      parseWorkspace(
        JSON.stringify({
          ...v,
          connections: Array.from({ length: 3 }, (_, i) => ({
            ...v.connections[0],
            id: `id${i}`,
            buckets: Array.from({ length: 40 }, (_, n) => `bucket-${n}`),
          })),
        }),
      ),
    ).toThrow("100");
  });
});
