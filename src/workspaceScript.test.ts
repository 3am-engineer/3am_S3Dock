import { describe, expect, it } from "vitest";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  statSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { parseWorkspace } from "./workspaceConfig";
describe.skipIf(process.platform === "win32")("POSIX private workspace export", () => {
  it("creates a usable mode-0600 file without logging secrets or replacing a file", () => {
    const dir = mkdtempSync(join(tmpdir(), "dock-export-test-"));
    try {
      writeFileSync(
        join(dir, "aws"),
        '#!/bin/sh\nprintf \'%s\\n\' \'{"AccessKeyId":"synthetic-access","SecretAccessKey":"synthetic-secret","SessionToken":"synthetic-token","Expiration":"2099-01-01T00:00:00Z"}\'\n',
        { mode: 0o700 },
      );
      const target = join(dir, "workspace.3am");
      const run = () =>
        spawnSync("bash", [resolve("scripts/create-workspace.sh"), target, "example-assets", "eu-central-1", "test-profile"], {
          encoding: "utf8",
          env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
        });
      const result = run();
      expect(result.status).toBe(0);
      expect(result.stdout + result.stderr).not.toContain("synthetic-secret");
      const source = readFileSync(target, "utf8");
      const w = parseWorkspace(source);
      expect(w.connections[0].buckets).toEqual(["example-assets"]);
      expect(w.connections[0].sessionToken).toBe("synthetic-token");
      expect(statSync(target).mode & 0o777).toBe(0o600);
      expect(run().status).not.toBe(0);
      expect(readFileSync(target, "utf8")).toBe(source);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
