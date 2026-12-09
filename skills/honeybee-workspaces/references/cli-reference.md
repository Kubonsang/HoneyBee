# HoneyBee CLI reference

Written for HoneyBee `0.1.0-beta.11` (`honeybee version`). If the installed version differs and a
command behaves differently, trust `honeybee --help` and the error codes it returns.

## Contents

- [Invocation](#invocation)
- [Options shared by commands](#options-shared-by-commands)
- [How projects and Workspaces are resolved](#how-projects-and-workspaces-are-resolved)
- [Commands](#commands)
- [JSON objects](#json-objects)
- [Workspace states](#workspace-states)
- [Exit codes and output streams](#exit-codes-and-output-streams)
- [Files and environment variables](#files-and-environment-variables)

## Invocation

| Installation               | Command                                              |
| -------------------------- | ---------------------------------------------------- |
| Folder on `PATH`           | `honeybee <command>`                                 |
| Extracted CLI ZIP          | `.\honeybee.cmd <command>` (runs `node dist\cli.js`) |
| HoneyBee source checkout   | `node apps/cli/dist/cli.js <command>` after a build  |
| Agent wrapper (this skill) | `node <skill-dir>/scripts/hb.mjs <command>`          |

`honeybee.cmd` and `dist\` must stay together: the CLI finds the storage executables in `dist\`.

## Options shared by commands

| Option                     | Applies to                    | Meaning                                                                                                |
| -------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| `--json`                   | all except `version`, `help`  | Machine-readable output (the wrapper adds it)                                                          |
| `--project <ref>`          | `cache`, `workspace` commands | A `projectId`, the registered Unity project path, or the repository root                               |
| `--data-root <dir>`        | all                           | Registry folder; default `%LOCALAPPDATA%\HoneyBee\workspace-core`. For tests and isolated trials only. |
| `--storage-command <path>` | `project init`, `doctor`      | Absolute path to `unity-workspace-storage.exe`; also `HONEYBEE_WORKSPACE_STORAGE`                      |
| `--label <text>`           | `project init`                | Display label for the project; defaults to the folder name                                             |

Options must come before a `--` argument; anything after `--` is ignored by HoneyBee.

## How projects and Workspaces are resolved

Without `--project`, a command picks the project like this:

1. the project whose repository root, or one of whose Workspaces, contains the current
   directory, if exactly one does;
2. otherwise the only registered project, if there is exactly one;
3. otherwise it fails with `project.ambiguous`.

A Workspace reference is its `name` or its `workspaceId`. Names are unique within a project but
may repeat across projects; then pass `--project` or use the `workspaceId`.

Workspace names match `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`. Branch names must pass
`git check-ref-format --branch`. A Workspace is created at `<workspaceRoot>\<name>`.

## Commands

### honeybee project init

```text
honeybee project init <unity-project> --workspace-root <path> [--label <text>] [--storage-command <path>] [--json]
```

Registers a Unity project. Checks that the path contains `Assets`, `Packages` and
`ProjectSettings`, that it is inside a Git repository, and that the Workspace root is outside
that repository (the root is created if needed). Running it again for a registered project, for
example from a newly extracted CLI folder, updates the recorded storage tool path and keeps the
parent cache and Workspaces.

Result: `{ "project": Project }`.

### honeybee project list

```text
honeybee project list [--json]
```

Result: `{ "projects": [Project] }`, sorted by label.

### honeybee cache prepare

```text
honeybee cache prepare [--project <ref>] [--json]
```

Copies the source project's `Library` into a new immutable parent that future Workspaces clone.
Requirements: Unity is closed on the source project (no `Temp\UnityLockfile`), `Library` exists
and is ignored by Git, and the repository has no submodules. Every call prepares a new parent;
there is no separate refresh command. Existing Workspaces keep their original parent. If the new
parent cannot be verified, published or given capacity, the previous cache stays registered.

Result: `Cache` (below).

### honeybee cache status

```text
honeybee cache status [--project <ref>] [--json]
```

Result: `Cache`. `state` is `missing` or `ready`.

### honeybee workspace create

```text
honeybee workspace create <name> --branch <new-branch> [--base <ref>] [--project <ref>] [--json]
```

Creates branch `<new-branch>` at `<ref>` (default: `HEAD` of the source repository, which is the
commit checked out there), adds a worktree for it, and connects a new child `Library`. The branch
must not exist (`git.branch-exists`). `<ref>` may be a branch, tag or commit that exists locally;
HoneyBee does not fetch. If creation fails part-way, HoneyBee rolls back; if rollback itself
cannot finish it reports `workspace.create-cleanup-pending`.

Result: `{ "workspace": Workspace }`.

### honeybee workspace attach

```text
honeybee workspace attach <name> --branch <existing-branch> [--project <ref>] [--json]
```

Like `create`, for a branch that already exists and is not checked out in any worktree (including
the source checkout and other Workspaces). The Workspace starts at the branch tip.

Result: `{ "workspace": Workspace }`.

### honeybee workspace list

```text
honeybee workspace list [--project <ref>] [--json]
```

Result: `{ "workspaces": [Workspace] }`, sorted by name. Each entry runs `git status` and a storage
check, so the list takes a moment with many Workspaces.

### honeybee workspace status

```text
honeybee workspace status <name-or-id> [--project <ref>] [--json]
```

Result: `{ "workspace": Workspace }`.

### honeybee workspace path

```text
honeybee workspace path <name-or-id> [--project <ref>] [--json]
```

Result: `{ "workspaceId", "name", "workspacePath" }`. Fails with `workspace.repair-required` or
`workspace.cleanup-pending` when the Workspace is not usable, so it doubles as a readiness gate
before you `cd` into it.

### honeybee workspace usage

```text
honeybee workspace usage [name-or-id] [--project <ref>] [--json]
```

Read-only disk measurement. Result: `{ "usage": Usage }` where `Usage` is
`{ schemaVersion, measuredAt, entries[], knownAllocatedBytes, complete }` and each entry is
`{ id, kind, scope, workspaceId?, logicalBytes, allocatedBytes, fileCount, omittedLinks, complete, errors[] }`.
`kind` is one of `files`, `testplay-local`, `child-vhdx`, `parent-vhdx`, `external-bee`,
`bee-seed`, `testplay-shared`. Shared stores are counted once. The total is not space that
removal would free.

### honeybee workspace repair

```text
honeybee workspace repair <name-or-id> [--project <ref>] [--json]
```

Reattaches the retained Library storage, restores HoneyBee's own `Library` junction, runs
`git worktree repair` and sets the state to `ready`. Works on dirty worktrees. Refuses
`cleanup-pending`/`removing` Workspaces, a missing worktree, a `Library` that is not a junction,
and a junction that targets something else.

Result: `{ "workspace": Workspace }`.

### honeybee workspace remove

```text
honeybee workspace remove <name-or-id> [--project <ref>] [--json]
```

Refuses a worktree with tracked or untracked changes (`workspace.dirty`). Then asks the storage
service to lock the exact Library volume; if any process holds it, fails with `workspace.in-use`
before anything changes. Then removes the junction, runs `git worktree remove` (ignored files in
the worktree are deleted with it), releases the storage, and records a removal receipt. The
branch is never deleted. An interrupted removal leaves `cleanup-pending`; run the same command
again. Removing an already removed Workspace by name succeeds again.

Result: `{ "removed": { "workspaceId", "name", "branch" }, "branchPreserved": true }`.

### honeybee doctor

```text
honeybee doctor [--storage-command <path>] [--json]
```

Read-only readiness report: Windows, Node.js, Git, packaged storage tools and their hashes,
storage service, install receipt, registry, each project, its cache prerequisites, and each
Workspace. It never installs, starts, repairs or removes anything.

Result: `{ "ready", "summary": { "pass", "warning", "fail" }, "checks": [Check] }` with
`Check = { code, status: "pass"|"warning"|"fail", message, subject?, remediation?[] }`.
Exit code 1 when any check fails; warnings do not fail it. See
[troubleshooting.md](troubleshooting.md#doctor-checks).

### honeybee version

```text
honeybee version
honeybee --version
honeybee --help
```

Plain text, no JSON.

## JSON objects

Every successful `--json` result also has `"schemaVersion": 1` and `"ok": true`.

**Project**

| Field               | Notes                                                |
| ------------------- | ---------------------------------------------------- |
| `projectId`         | Use with `--project`                                 |
| `label`             |                                                      |
| `unityProjectPath`  | Source Unity project                                 |
| `repositoryRoot`    | Source Git repository                                |
| `unityRelativePath` | Unity project folder relative to the repository root |
| `workspaceRoot`     | Parent folder of this project's Workspaces           |
| `cacheState`        | `missing` or `ready`                                 |
| `createdAt`         | ISO timestamp                                        |

**Cache**: `{ projectId, state: "missing"|"ready", cache: null | { kind, parentId, seedCommit, preparedAt, allocatedBytes? } }`.

**Workspace**

| Field                    | Notes                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| `workspaceId`            | Stable id                                                                                        |
| `projectId`              |                                                                                                  |
| `name`                   |                                                                                                  |
| `workspacePath`          | Worktree root. The Unity project is `workspacePath` + `unityRelativePath`.                       |
| `layout`                 | `git-worktree-library-cow-v1`                                                                    |
| `state`                  | See below; computed live                                                                         |
| `available`              | `true` when Git is readable and the Library is connected                                         |
| `branch`                 | Branch the Workspace was created for                                                             |
| `baseCommit`             | Commit it started from                                                                           |
| `createdAt`, `updatedAt` | ISO timestamps                                                                                   |
| `git`                    | `null`, or `{ branch, head, dirty, changes[] }`; `changes` are `git status --porcelain=v1` lines |

Storage paths, lease ids and broker internals are deliberately not part of the JSON.

## Workspace states

| State             | Meaning                                                                          | Next step                             |
| ----------------- | -------------------------------------------------------------------------------- | ------------------------------------- |
| `ready`           | Worktree and Library connected                                                   | Use it                                |
| `provisioning`    | Creation is running, or stopped before it finished                               | Wait; if it stays, report to the user |
| `repair-required` | Worktree missing, Git unreadable, or Library not connected (e.g. after a reboot) | `workspace repair`, then `status`     |
| `removing`        | Removal in progress or interrupted                                               | `workspace remove` again              |
| `cleanup-pending` | Removal or failed creation left cleanup to finish                                | `workspace remove` again              |

The reported state is computed when you ask: a record stored as `ready` is shown as
`repair-required` while its worktree or Library is not usable.

## Exit codes and output streams

| Situation           | Exit | stdout                                   | stderr                                                      |
| ------------------- | ---- | ---------------------------------------- | ----------------------------------------------------------- |
| Success             | 0    | Pretty JSON result                       | empty                                                       |
| Failure             | 1    | empty                                    | One line: `{"schemaVersion":1,"ok":false,"code","message"}` |
| `doctor`, not ready | 1    | JSON with `"ok": true`, `"ready": false` | empty                                                       |

Without `--json`, failures print `Error [<code>]`, the message and remediation lines on stderr.

## Files and environment variables

| Item                                                                | Purpose                                                                 |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `%LOCALAPPDATA%\HoneyBee\workspace-core\workspace-registry-v2.json` | Registry. Written atomically under a cross-process lock; never edit it. |
| `%ProgramData%\UnityWorkspaceStorage\install-receipt.json`          | Storage service identity, written by the elevated install               |
| `HONEYBEE_WORKSPACE_STORAGE`                                        | Absolute path to `unity-workspace-storage.exe`                          |
| `HONEYBEE_WORKSPACE_STORAGE_CONTROL`                                | Absolute path to `honeybee-workspace-storage-host.exe`                  |
| `HONEYBEE_CLI`                                                      | Read by this skill's wrapper only: where the CLI is                     |
