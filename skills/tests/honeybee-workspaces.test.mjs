import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const skillRoot = fileURLToPath(new URL("../honeybee-workspaces/", import.meta.url));
const wrapper = path.join(skillRoot, "scripts", "hb.mjs");
const cliFolder = fileURLToPath(new URL("../../apps/cli/", import.meta.url));
const directories = [];

const temporary = () => {
  const directory = mkdtempSync(path.join(tmpdir(), "honeybee-skill-"));
  directories.push(directory);
  return directory;
};

const hb = (args, options = {}) => {
  const result = spawnSync(process.execPath, [wrapper, ...args], {
    cwd: options.cwd ?? temporary(),
    encoding: "utf8",
    env: { ...process.env, HONEYBEE_CLI: "", ...options.env },
  });
  return { exitCode: result.status, envelope: JSON.parse(result.stdout), stderr: result.stderr };
};

const fakeCli = (source) => {
  const directory = temporary();
  const cli = path.join(directory, "cli.js");
  writeFileSync(cli, source, "utf8");
  return cli;
};

const registry = (root) => {
  const at = (...parts) => path.join(root, ...parts);
  const timestamp = "2026-12-01T00:00:00.000Z";
  const project = (projectId, label, relative, cache) => ({
    schemaVersion: 2,
    projectId,
    label,
    unityProjectPath: relative.length === 0 ? at(label) : at(label, relative),
    repositoryRoot: at(label),
    unityRelativePath: relative,
    workspaceRoot: at(`${label}-workspaces`),
    storageCommand: at("tools", "unity-workspace-storage.exe"),
    createdAt: timestamp,
    ...(cache
      ? {
          cache: {
            kind: "library-only-v1",
            parentId: "parent-1",
            seedCommit: "abc",
            preparedAt: timestamp,
          },
        }
      : {}),
  });
  const workspace = (workspaceId, name, state) => ({
    schemaVersion: 2,
    layout: "git-worktree-library-cow-v1",
    workspaceId,
    projectId: "p1",
    name,
    workspacePath: at("Game-workspaces", name),
    storageWorkspaceId: `hb-work-${workspaceId}`,
    storageWorkspacePath: at("storage", workspaceId),
    mountPath: at("storage", workspaceId, "mount"),
    consumerId: `hb-workspace-${workspaceId}`,
    leaseId: `lease-${workspaceId}`,
    parentId: "parent-1",
    branch: `agent/${name}`,
    baseCommit: "abc",
    state,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const dataRoot = at("registry");
  mkdirSync(dataRoot);
  writeFileSync(
    path.join(dataRoot, "workspace-registry-v2.json"),
    JSON.stringify({
      schemaVersion: 2,
      projects: [project("p1", "Game", "unity", true), project("p2", "Tools", "", false)],
      workspaces: [workspace("w1", "combat", "ready"), workspace("w2", "ui", "cleanup-pending")],
      removalReceipts: [],
    }),
    "utf8",
  );
  return dataRoot;
};

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("honeybee-workspaces skill wrapper", () => {
  it("adds --json and returns the CLI result in one envelope", () => {
    const dataRoot = path.join(temporary(), "registry");
    const { exitCode, envelope } = hb([
      "--cli",
      cliFolder,
      "project",
      "list",
      "--data-root",
      dataRoot,
    ]);
    expect(exitCode).toBe(0);
    expect(envelope).toMatchObject({
      ok: true,
      exitCode: 0,
      result: { schemaVersion: 1, ok: true, projects: [] },
      error: null,
    });
    expect(envelope.command.at(-1)).toBe("--json");
  });

  it("moves the stderr error into the envelope and names the Workspace in the hint", () => {
    const root = temporary();
    const dataRoot = registry(root);
    const { exitCode, envelope } = hb([
      "--cli",
      cliFolder,
      "workspace",
      "path",
      "combat",
      "--data-root",
      dataRoot,
    ]);
    expect(exitCode).toBe(1);
    expect(envelope.ok).toBe(false);
    expect(envelope.error.code).toBe("workspace.repair-required");
    expect(envelope.hint).toContain("workspace repair combat");
  });

  it("summarizes projects and Workspaces with attention items", () => {
    const root = temporary();
    const dataRoot = registry(root);
    const { exitCode, envelope } = hb(["--cli", cliFolder, "snapshot", "--data-root", dataRoot]);
    expect(exitCode).toBe(0);
    expect(envelope.result.projects.map((project) => project.cacheState)).toEqual([
      "ready",
      "missing",
    ]);
    const combat = envelope.result.workspaces.find((workspace) => workspace.name === "combat");
    expect(combat).toMatchObject({ state: "repair-required", available: false });
    expect(combat.unityProjectPath).toBe(path.join(root, "Game-workspaces", "combat", "unity"));
    expect(envelope.attention).toEqual([
      expect.stringContaining("Tools (p2): cache missing"),
      expect.stringContaining("workspace repair combat"),
      expect.stringContaining("workspace remove ui"),
    ]);
  });

  it("scopes a snapshot to one project", () => {
    const dataRoot = registry(temporary());
    const { envelope } = hb([
      "--cli",
      cliFolder,
      "snapshot",
      "--project",
      "p2",
      "--data-root",
      dataRoot,
    ]);
    expect(envelope.result.projects.map((project) => project.projectId)).toEqual(["p2"]);
    expect(envelope.result.workspaces).toEqual([]);
  });

  it("treats doctor as failed when not ready, even though the CLI reports ok", () => {
    const cli = fakeCli(`
      const checks = [
        { code: "system.windows", status: "pass", message: "ok" },
        { code: "storage.service", status: "fail", message: "stopped" },
      ];
      process.stdout.write(JSON.stringify({ schemaVersion: 1, ok: true, ready: false,
        summary: { pass: 1, warning: 0, fail: 1 }, checks }));
      process.exitCode = 1;
    `);
    const compact = hb(["--cli", cli, "doctor"]);
    expect(compact.exitCode).toBe(1);
    expect(compact.envelope.ok).toBe(false);
    expect(compact.envelope.error).toBeNull();
    expect(compact.envelope.result.checks.map((check) => check.code)).toEqual(["storage.service"]);
    expect(compact.envelope.result.passingChecksOmitted).toBe(1);
    const full = hb(["--cli", cli, "doctor", "--all-checks"]);
    expect(full.envelope.result.checks).toHaveLength(2);
    expect(full.envelope.command).not.toContain("--all-checks");
  });

  it("reports plain-text failures without inventing a code", () => {
    const cli = fakeCli(`process.stderr.write("boom\\n"); process.exitCode = 3;`);
    const { exitCode, envelope } = hb(["--cli", cli, "workspace", "list"]);
    expect(exitCode).toBe(3);
    expect(envelope.error).toEqual({ code: "cli.invalid-request", message: "boom" });
  });

  it("reports a missing CLI as a structured error", () => {
    const { exitCode, envelope } = hb(["workspace", "list"], {
      env: { PATH: temporary() },
    });
    expect(exitCode).toBe(1);
    expect(envelope.error.code).toBe("hb.cli-not-found");
    expect(envelope.hint).toContain("--cli");
  });
});

describe("honeybee-workspaces skill references", () => {
  it("documents every command the CLI help lists", () => {
    const help = spawnSync(process.execPath, [path.join(cliFolder, "dist", "cli.js"), "--help"], {
      encoding: "utf8",
    }).stdout;
    const reference = readFileSync(path.join(skillRoot, "references", "cli-reference.md"), "utf8");
    const commands = help
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.startsWith("honeybee "))
      .map((line) =>
        line
          .split(/\s+/u)
          .filter((word) => /^[a-z]+$/u.test(word))
          .slice(0, 3),
      );
    expect(commands.length).toBeGreaterThan(10);
    for (const words of commands) {
      expect(reference).toContain(words.join(" "));
    }
  });

  it("keeps SKILL.md within the Agent Skills limits", () => {
    const skill = readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
    const frontmatter = /^---\n([\s\S]*?)\n---\n/u.exec(skill)?.[1] ?? "";
    expect(/^name: honeybee-workspaces$/mu.test(frontmatter)).toBe(true);
    const description = /^description: (.*)$/mu.exec(frontmatter)?.[1] ?? "";
    expect(description.length).toBeGreaterThan(100);
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(skill.split("\n").length).toBeLessThan(500);
  });
});
