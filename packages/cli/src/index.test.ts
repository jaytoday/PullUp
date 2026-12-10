import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXIT_OK } from "@askwithai/cli-kit";
import { pullupCli } from "./index";

describe("@pullup/cli", () => {
  it("initializes and validates .pullup/config.json from detected workflows", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pullup-cli-init-"));
    try {
      mkdirSync(join(dir, ".github", "workflows"), { recursive: true });
      writeFileSync(join(dir, ".github", "workflows", "ci.yml"), "name: Build and Test\non: [push]\n", "utf8");

      const out: string[] = [];
      const code = await pullupCli.run(["init", "--claude-md", "--json"], {
        cwd: dir,
        io: { stdout: (l) => out.push(l), stderr: () => {} },
      });
      expect(code).toBe(EXIT_OK);
      const res = JSON.parse(out.join("\n"));
      expect(res.ok).toBe(true);
      expect(res.data.config.requiredWorkflows).toEqual(["Build and Test"]);
      expect(readFileSync(join(dir, "CLAUDE.md"), "utf8")).toContain("## PullUp CI");

      const valOut: string[] = [];
      const valCode = await pullupCli.run(["config", "validate", "--json"], {
        cwd: dir,
        io: { stdout: (l) => valOut.push(l), stderr: () => {} },
      });
      expect(valCode).toBe(EXIT_OK);
      expect(JSON.parse(valOut.join("\n")).ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("updates local .pullup/config.json via conversational config set flags", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pullup-cli-set-"));
    try {
      const out: string[] = [];
      const code = await pullupCli.run(
        [
          "config",
          "set",
          "--target",
          "local",
          "--depth",
          "deep",
          "--add-trusted-author",
          "@alice",
          "--add-sensitive-glob",
          "src/billing/**",
          "--add-flaky-test",
          "auth.spec.ts",
          "--json",
        ],
        { cwd: dir, io: { stdout: (l) => out.push(l), stderr: () => {} } },
      );
      expect(code).toBe(EXIT_OK);
      const written = JSON.parse(readFileSync(join(dir, ".pullup", "config.json"), "utf8"));
      expect(written.reviewDepth).toBe("deep");
      expect(written.trustedAuthors).toEqual(["alice"]);
      expect(written.sensitivePaths.extraGlobs).toEqual(["src/billing/**"]);
      expect(written.flaky.knownTests).toEqual(["auth.spec.ts"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exposes machine-readable schema including check, watch, init, and config commands", async () => {
    const out: string[] = [];
    const code = await pullupCli.run(["help", "--json"], {
      io: { stdout: (l) => out.push(l), stderr: () => {} },
    });
    expect(code).toBe(EXIT_OK);
    const catalog = JSON.parse(out.join("\n"));
    const names = (catalog.commands as Array<{ name: string }>).map((c) => c.name);
    expect(names).toEqual(
      expect.arrayContaining(["status", "auth exchange", "init", "config get", "config set", "config validate", "check", "watch", "runs list", "reviews list", "quality"]),
    );
  });
});
