#!/usr/bin/env node
// Agent-facing wrapper for the HoneyBee CLI.
//
// It finds the CLI, always requests JSON, and prints exactly one JSON envelope
// on stdout, whatever the CLI wrote to stdout or stderr. The exit code mirrors
// the CLI. It never retries, and it adds no behaviour of its own to mutating
// commands.

import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const USAGE = `Usage:
  node hb.mjs [--cli <path>] <honeybee command...>   Run one command; --json is added for you.
  node hb.mjs [--cli <path>] snapshot [--project <id>] Compact view of projects and Workspaces.
  node hb.mjs [--cli <path>] doctor [--all-checks]     Readiness; lists only non-passing checks
                                                     unless --all-checks is given.
  node hb.mjs [--cli <path>] locate                    Show which CLI would be used.

Output: one JSON object on stdout:
  { ok, exitCode, command, result, error, hint?, attention?, stderr? }
ok is true only when the command succeeded (for doctor: when ready is true).

CLI lookup order: --cli <path>, HONEYBEE_CLI, honeybee.cmd or honeybee on PATH,
then apps/cli/dist/cli.js in a HoneyBee source checkout above the current
directory. <path> may be honeybee.cmd, cli.js, or the extracted CLI folder.
`;

// Short next steps for error codes. In JSON mode the CLI prints only code and
// message, without the remediation lines its human output carries, so these
// fill that gap. references/troubleshooting.md explains each one in full.
const HINTS = {
  "hb.cli-not-found":
    "HoneyBee CLI not found. Ask the user where the extracted CLI folder is, then pass --cli <folder> or set HONEYBEE_CLI.",
  "cli.missing-argument": "Required argument missing. Check references/cli-reference.md.",
  "cli.missing-option": "An option was given without a value. Check references/cli-reference.md.",
  "cli.unknown-command": "Unknown command. Check references/cli-reference.md.",
  "cli.invalid-request":
    "Unexpected failure. Report the message to the user; do not retry blindly.",
  "path.not-absolute": "Pass absolute paths.",
  "project.not-found":
    "No matching registered project. Run `project list`; --project takes a projectId, the Unity project path or the repository root.",
  "project.ambiguous":
    "The current directory identifies no single project. Pass --project <projectId>.",
  "project.invalid-unity": "The path must contain Assets, Packages and ProjectSettings.",
  "project.outside-repository": "The Unity project must be inside a Git repository.",
  "project.submodules-unsupported": "Repositories with Git submodules are not supported.",
  "workspace-root.overlaps-repository": "Choose a --workspace-root outside the source repository.",
  "workspace-root.inaccessible": "The Workspace root could not be created. Check the path.",
  "storage.command-not-found":
    "unity-workspace-storage.exe not found. Use the complete CLI folder, or set HONEYBEE_WORKSPACE_STORAGE. Run doctor.",
  "storage.control-command-missing":
    "honeybee-workspace-storage-host.exe is missing beside the storage client. Re-extract the complete CLI ZIP. Run doctor.",
  "cache.not-prepared":
    "The project has no Library parent yet. Ask the user before running `cache prepare` (Unity must be closed).",
  "cache.library-in-use":
    "Unity has the source project open. Ask the user to close it, then retry `cache prepare`.",
  "cache.library-missing":
    "The source project has no Library. The user opens it once in Unity and closes Unity, then retry.",
  "cache.library-not-ignored":
    "Library is not ignored by Git in the source repository. Propose adding Library/ to .gitignore; retry after it is committed.",
  "cache.layout-incompatible":
    "The parent predates Library-only Workspaces. Run `cache prepare` again.",
  "workspace.invalid-name":
    "Names start with a letter or digit, then letters, digits, '.', '_' or '-', at most 64 characters.",
  "workspace.exists":
    "That name is already a Workspace in this project. Reuse it or choose another name.",
  "workspace.path-exists":
    "A directory with that name already exists under the Workspace root. Choose another name; do not delete the directory.",
  "workspace.path-invalid": "The name resolves outside the Workspace root. Choose a plain name.",
  "git.branch-exists":
    "The branch already exists. Use `workspace attach <name> --branch <branch>`, or choose a new branch name.",
  "git.branch-in-use":
    "The branch is checked out in another worktree (the source checkout or another Workspace). Use another branch.",
  "git.command-failed":
    "Git failed; read the message. 'Needed a single revision' means the --base ref does not exist locally.",
  "git.registration-invalid":
    "The new worktree did not match its branch and commit; HoneyBee rolled it back. Report to the user.",
  "workspace.not-found":
    "Run `workspace list`. Refer to a Workspace by name or workspaceId; add --project if names repeat.",
  "workspace.ambiguous":
    "The name matches several Workspaces. Pass --project or use the workspaceId.",
  "workspace.repair-required":
    "Run `workspace repair <name>`, then `workspace status <name>`. Open no tools there until it is ready.",
  "workspace.cleanup-pending":
    "A removal was interrupted. Run `workspace remove <name>` again; it resumes safely.",
  "workspace.create-cleanup-pending":
    "Creation failed and cleanup is pending. Run `workspace remove <name>`; if it is not found, report the preserved path to the user.",
  "workspace.dirty":
    "The worktree has uncommitted or untracked changes. Commit them, or ask the user before discarding anything, then retry.",
  "workspace.in-use":
    "A process still holds this Workspace's Library (Unity, IDE, terminal, AI CLI). Ask the user to close it, then retry. Do not kill processes.",
  "workspace.worktree-missing":
    "The worktree directory is gone and HoneyBee will not rebuild it. Report to the user; do not recreate it by hand.",
  "workspace.library-not-junction":
    "Library is not HoneyBee's junction. Stop: do not delete or replace Library. Report to the user.",
  "workspace.library-target-invalid":
    "Library points somewhere HoneyBee does not own. Stop: do not delete or replace Library. Report to the user.",
  "workspace.library-path-invalid":
    "Library path escaped its worktree. Stop and report to the user.",
  "workspace.layout-unsupported":
    "A pre-0.7 full-project Workspace. It must be handled by the HoneyBee version that created it. Report to the user.",
  "registry.lock-contended":
    "Another HoneyBee command is writing the registry. Wait a few seconds and retry once.",
};

const PREFIX_HINTS = [
  [
    "storage.",
    "Storage service problem. Run doctor and report the result; do not retry mutating commands in a loop.",
  ],
  [
    "registry.",
    "Registry problem. Run doctor and report; never edit workspace-registry-v2.json by hand.",
  ],
  ["usage.", "Usage measurement failed. It is read-only; report what was measured."],
];

const hintFor = (code) => {
  if (typeof code !== "string") return undefined;
  if (HINTS[code] !== undefined) return HINTS[code];
  return PREFIX_HINTS.find(([prefix]) => code.startsWith(prefix))?.[1];
};

const isFile = (target) => {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
};

const isDirectory = (target) => {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
};

// Turns a user-supplied location into the cli.js that honeybee.cmd would run.
const cliScriptFrom = (candidate) => {
  const resolved = path.resolve(candidate);
  if (isDirectory(resolved)) {
    for (const inner of [
      path.join(resolved, "dist", "cli.js"),
      path.join(resolved, "cli.js"),
      path.join(resolved, "apps", "cli", "dist", "cli.js"),
    ]) {
      if (isFile(inner)) return inner;
    }
    return undefined;
  }
  if (!isFile(resolved)) return undefined;
  if (/\.(?:cmd|bat)$/iu.test(resolved)) {
    const sibling = path.join(path.dirname(resolved), "dist", "cli.js");
    return isFile(sibling) ? sibling : undefined;
  }
  const real = realpathSync(resolved);
  return /\.(?:c|m)?js$/iu.test(real) ? real : undefined;
};

const fromPath = () => {
  const names = process.platform === "win32" ? ["honeybee.cmd"] : ["honeybee", "honeybee.cmd"];
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (directory.length === 0) continue;
    for (const name of names) {
      const found = cliScriptFrom(path.join(directory, name));
      if (found !== undefined) return found;
    }
  }
  return undefined;
};

const fromSourceCheckout = () => {
  let directory = process.cwd();
  for (;;) {
    const candidate = path.join(directory, "apps", "cli", "dist", "cli.js");
    if (isFile(candidate) && existsSync(path.join(directory, "packages", "core"))) {
      return candidate;
    }
    const parent = path.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
};

const locate = (explicit) => {
  if (explicit !== undefined) return { cli: cliScriptFrom(explicit), source: "--cli" };
  if (process.env.HONEYBEE_CLI !== undefined && process.env.HONEYBEE_CLI.length > 0) {
    return { cli: cliScriptFrom(process.env.HONEYBEE_CLI), source: "HONEYBEE_CLI" };
  }
  const onPath = fromPath();
  if (onPath !== undefined) return { cli: onPath, source: "PATH" };
  return { cli: fromSourceCheckout(), source: "source-checkout" };
};

const emit = (envelope) => {
  process.stdout.write(`${JSON.stringify(envelope, null, 2)}\n`);
  process.exitCode = envelope.exitCode;
};

const parseJson = (text) => {
  const trimmed = text.trim();
  if (trimmed.length === 0) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
};

// Runs the CLI once and returns the normalized envelope. Never throws.
const run = (cli, args) => {
  const separator = args.indexOf("--");
  const own = separator < 0 ? args : args.slice(0, separator);
  const plain = own[0] === "version" || own.includes("--version") || own.includes("--help");
  const withJson =
    plain || own.includes("--json")
      ? [...args]
      : separator < 0
        ? [...args, "--json"]
        : [...args.slice(0, separator), "--json", ...args.slice(separator)];
  const child = spawnSync(process.execPath, [cli, ...withJson], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    shell: false,
    windowsHide: true,
  });
  const command = ["honeybee", ...withJson];
  if (child.error !== undefined) {
    return {
      ok: false,
      exitCode: 1,
      command,
      result: null,
      error: { code: "hb.spawn-failed", message: child.error.message },
    };
  }
  const exitCode = child.status ?? 1;
  const stdout = parseJson(child.stdout);
  const stderr = parseJson(child.stderr);
  // doctor answers ok:true with exit code 1 when it is not ready: that is a
  // report, not an error, so a successful stdout envelope wins over the code.
  const error =
    stderr !== undefined && stderr.ok === false
      ? { code: stderr.code, message: stderr.message }
      : exitCode === 0 || stdout?.ok === true
        ? null
        : { code: "cli.invalid-request", message: child.stderr.trim() || "No diagnostic." };
  const envelope = {
    ok: exitCode === 0 && error === null,
    exitCode,
    command,
    result: stdout ?? (child.stdout.trim().length > 0 ? { text: child.stdout.trim() } : null),
    error,
  };
  const hint = hintFor(error?.code);
  if (hint !== undefined) {
    // Name the Workspace the command was about, so the hint is a ready command.
    const reference = own[0] === "workspace" && own[2]?.startsWith("--") === false ? own[2] : "";
    envelope.hint = reference.length > 0 ? hint.replaceAll("<name>", reference) : hint;
  }
  if (
    stderr === undefined &&
    child.stderr.trim().length > 0 &&
    error?.code !== "cli.invalid-request"
  ) {
    envelope.stderr = child.stderr.trim().slice(0, 4000);
  }
  return envelope;
};

const takeOption = (args, name) => {
  const index = args.indexOf(name);
  if (index < 0) return { args, value: undefined };
  return { args: [...args.slice(0, index), ...args.slice(index + 2)], value: args[index + 1] };
};

const doctor = (cli, args) => {
  const allChecks = args.includes("--all-checks");
  const envelope = run(
    cli,
    args.filter((value) => value !== "--all-checks"),
  );
  const report = envelope.result;
  if (report === null || !Array.isArray(report.checks)) return envelope;
  envelope.ok = envelope.error === null && report.ready === true;
  if (!allChecks) {
    envelope.result = {
      ...report,
      checks: report.checks.filter((check) => check.status !== "pass"),
      passingChecksOmitted: report.checks.filter((check) => check.status === "pass").length,
    };
  }
  return envelope;
};

const shortHead = (git) => (typeof git?.head === "string" ? git.head.slice(0, 12) : null);

const samePath = (left, right) => {
  const normalize = (value) =>
    process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value);
  return normalize(left) === normalize(right);
};

const snapshot = (cli, args) => {
  // Other options (for example --data-root) are passed to both commands.
  const { value: project, args: passthrough } = takeOption(args, "--project");
  const scope = project === undefined ? [] : ["--project", project];
  const projects = run(cli, ["project", "list", ...passthrough]);
  if (!projects.ok) return projects;
  const workspaces = run(cli, ["workspace", "list", ...scope, ...passthrough]);
  if (!workspaces.ok) return workspaces;
  const projectRecords = (projects.result.projects ?? []).filter(
    (record) =>
      project === undefined ||
      record.projectId === project ||
      samePath(record.unityProjectPath, project) ||
      samePath(record.repositoryRoot, project),
  );
  const byId = new Map(projectRecords.map((record) => [record.projectId, record]));
  const attention = [];
  for (const record of projectRecords) {
    if (record.cacheState !== "ready") {
      attention.push(
        `project ${record.label} (${record.projectId}): cache ${record.cacheState}; Workspaces cannot be created until \`cache prepare\` succeeds (ask the user first).`,
      );
    }
  }
  const rows = (workspaces.result.workspaces ?? []).map((workspace) => {
    const owner = byId.get(workspace.projectId);
    const relative = owner?.unityRelativePath ?? "";
    const row = {
      name: workspace.name,
      workspaceId: workspace.workspaceId,
      projectId: workspace.projectId,
      state: workspace.state,
      available: workspace.available,
      branch: workspace.branch,
      checkedOutBranch: workspace.git?.branch ?? null,
      head: shortHead(workspace.git),
      dirty: workspace.git?.dirty ?? null,
      changedFiles: workspace.git?.changes?.length ?? null,
      workspacePath: workspace.workspacePath,
      unityProjectPath:
        relative.length === 0
          ? workspace.workspacePath
          : path.join(workspace.workspacePath, relative),
    };
    const label = `Workspace ${workspace.name}`;
    if (workspace.state === "cleanup-pending" || workspace.state === "removing") {
      attention.push(
        `${label}: ${workspace.state}; run \`workspace remove ${workspace.name}\` again.`,
      );
    } else if (workspace.state === "repair-required" || workspace.available !== true) {
      attention.push(
        `${label}: not ready; run \`workspace repair ${workspace.name}\` before opening any tool there.`,
      );
    } else if (workspace.state === "provisioning") {
      attention.push(`${label}: provisioning; creation is running or was interrupted.`);
    }
    if (row.checkedOutBranch !== null && row.checkedOutBranch !== workspace.branch) {
      attention.push(
        `${label}: checked out ${row.checkedOutBranch || "(detached HEAD)"} but registered for ${workspace.branch}.`,
      );
    }
    return row;
  });
  return {
    ok: true,
    exitCode: 0,
    command: ["snapshot", ...scope],
    result: {
      projects: projectRecords.map((record) => ({
        projectId: record.projectId,
        label: record.label,
        unityProjectPath: record.unityProjectPath,
        unityRelativePath: record.unityRelativePath,
        workspaceRoot: record.workspaceRoot,
        cacheState: record.cacheState,
      })),
      workspaces: rows,
    },
    error: null,
    attention,
  };
};

const main = () => {
  let args = process.argv.slice(2);
  const explicit = takeOption(args, "--cli");
  if (
    args.indexOf("--cli") >= 0 &&
    (explicit.value === undefined || explicit.value.startsWith("--"))
  ) {
    emit({
      ok: false,
      exitCode: 1,
      command: args,
      result: null,
      error: { code: "hb.invalid-arguments", message: "--cli requires a path." },
    });
    return;
  }
  args = explicit.args;
  if (
    args.length === 0 ||
    args[0] === "help" ||
    args[0] === "-h" ||
    (args[0] === "--help" && args.length === 1)
  ) {
    process.stdout.write(USAGE);
    return;
  }
  const found = locate(explicit.value);
  if (args[0] === "locate") {
    emit({
      ok: found.cli !== undefined,
      exitCode: found.cli === undefined ? 1 : 0,
      command: ["locate"],
      result:
        found.cli === undefined
          ? null
          : { cli: found.cli, source: found.source, node: process.version },
      error:
        found.cli === undefined
          ? { code: "hb.cli-not-found", message: "HoneyBee CLI not found." }
          : null,
      ...(found.cli === undefined ? { hint: HINTS["hb.cli-not-found"] } : {}),
    });
    return;
  }
  if (found.cli === undefined) {
    emit({
      ok: false,
      exitCode: 1,
      command: args,
      result: null,
      error: {
        code: "hb.cli-not-found",
        message:
          found.source === "source-checkout"
            ? "HoneyBee CLI not found."
            : `${found.source} does not point to honeybee.cmd, cli.js or an extracted CLI folder.`,
      },
      hint: HINTS["hb.cli-not-found"],
    });
    return;
  }
  if (args[0] === "snapshot") {
    emit(snapshot(found.cli, args.slice(1)));
    return;
  }
  if (args[0] === "doctor") {
    emit(doctor(found.cli, args));
    return;
  }
  emit(run(found.cli, args));
};

main();
