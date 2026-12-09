---
name: honeybee-workspaces
description: Operates HoneyBee, the Windows CLI that gives each task or AI agent its own Unity Workspace (a Git worktree on its own branch plus a copy-on-write Unity Library). Use when the user mentions HoneyBee or `honeybee` commands; wants several agents, branches or experiments working on one Unity project at the same time; asks to create, attach, list, check, repair or remove a Workspace, or to prepare or refresh the Library cache; reports HoneyBee errors such as workspace.in-use, repair-required, cleanup-pending or a failing doctor check; or when the current directory is inside a HoneyBee Workspace. Not for plain git worktrees in non-Unity repositories, Unity Hub project lists, or editor/IDE "workspaces".
license: MIT
---

# HoneyBee Workspaces

HoneyBee lets many agents work on one Unity project at once without sharing a `Library`.
Each **Workspace** is an ordinary Git worktree on its own branch, under a Workspace root
outside the source repository. Its `Library` is a junction into a private child disk cloned
from a shared, read-only parent cache. Authored files, commits and Git history stay plain Git.

HoneyBee only manages that lifecycle: register a project, prepare the cache, create or attach,
report status, repair, remove. It does not run agents, Unity, tests, merges, pushes or pull
requests. You do those yourself inside the Workspace with normal tools.

**Core principle: change Workspaces only through `honeybee`.** A Workspace spans a worktree, a
`Library` junction, a storage lease held by a Windows service, and a registry entry. Deleting a
folder, junction or registry line by hand leaves the other parts orphaned, and a recursive
delete can follow the junction into storage. HoneyBee's own commands keep the parts in step and
fail closed.

HoneyBee runs on Windows 11 x64 with Node.js 24 and Git for Windows. In a Linux or macOS
sandbox it cannot work; say so instead of trying.

## Run it through the wrapper

```powershell
node <this-skill-dir>/scripts/hb.mjs <honeybee command...>
```

The wrapper finds the CLI, adds `--json`, and prints exactly one JSON object on stdout:

| Field       | Meaning                                                                        |
| ----------- | ------------------------------------------------------------------------------ |
| `ok`        | `true` only if the command succeeded (for `doctor`: only if `ready` is `true`) |
| `result`    | The CLI's own JSON output                                                      |
| `error`     | `{ code, message }` on failure, else `null`                                    |
| `hint`      | The next step for that error code, with the Workspace name filled in           |
| `attention` | `snapshot` only: problems worth acting on, one line each                       |

Decide on `ok` and `error.code`, never on message wording. If the envelope says
`hb.cli-not-found`, ask the user where the extracted CLI is and pass `--cli <folder>` (or set
`HONEYBEE_CLI`). Run `node <this-skill-dir>/scripts/hb.mjs --help` for its few extra options.

Calling the CLI directly (`honeybee ... --json`, `.\honeybee.cmd` in an extracted ZIP, or
`node apps/cli/dist/cli.js` in a HoneyBee checkout) works too, with three traps the wrapper
handles for you:

- Success is pretty JSON on stdout; failure is one JSON line on **stderr** with exit code 1.
- JSON errors carry only `code` and `message`; the remediation lines are dropped. Use
  [references/troubleshooting.md](references/troubleshooting.md) for them.
- `doctor --json` prints `"ok": true` even when it is not ready, and exits 1. Read `ready`.

## Start with a snapshot

```powershell
node <this-skill-dir>/scripts/hb.mjs snapshot [--project <projectId>]
```

It lists registered projects (with `cacheState`) and every Workspace with `state`,
`available`, `branch`, `checkedOutBranch`, `dirty`, `changedFiles`, `workspacePath` and
`unityProjectPath`, plus `attention` lines. Use it before acting and again to verify after.
Run `doctor` when something looks broken or HoneyBee is new on this machine; it is read-only.

## Commands at a glance

| Command                                                 | Changes things                                    | Ask first |
| ------------------------------------------------------- | ------------------------------------------------- | --------- |
| `snapshot`, `doctor`, `project list`, `cache status`    | No                                                | No        |
| `workspace list`, `status`, `path`, `usage`             | No                                                | No        |
| `workspace create <name> --branch <new> [--base <ref>]` | New worktree, new branch, new child storage       | No¹       |
| `workspace attach <name> --branch <existing>`           | New worktree on an existing branch                | No¹       |
| `workspace repair <name>`                               | Reconnects storage and junction; never deletes    | No        |
| `workspace remove <name>`                               | Deletes the worktree folder and its storage       | **Yes**   |
| `cache prepare`                                         | New parent cache (minutes, GBs); Unity must close | **Yes**   |
| `project init <unity-project> --workspace-root <dir>`   | Registers a project, creates the root folder      | **Yes**   |

¹ When the user asked for Workspaces. Add `--project <projectId>` whenever more than one project
is registered or you are not inside the project's repository or one of its Workspaces.
Exact syntax, options and JSON fields: [references/cli-reference.md](references/cli-reference.md).

## Create a Workspace for a task

1. `snapshot`. The project's `cacheState` must be `ready`; if it is `missing`, see "First-time
   setup" below.
2. Pick a name (letters, digits, `.`, `_`, `-`; starts with a letter or digit; up to 64
   characters) and a branch that does not exist yet, e.g. `agent/<name>`. Without `--base` the
   Workspace starts at the commit checked out in the source repository.
3. `workspace create <name> --branch <branch> [--base <ref>]`. For a branch that already exists
   and is not checked out anywhere, use `workspace attach <name> --branch <branch>` instead.
4. Take `workspacePath` from the result. The Unity project inside it is `unityProjectPath` in
   the snapshot (the worktree root joined with the project's `unityRelativePath`).
5. Work there, or hand the path to the agent or tool that will.

## Work inside a Workspace

- It is a normal Git worktree: edit, build, test and commit on its branch as usual. Stay on
  that branch; HoneyBee records it and preserves it at removal.
- Leave `Library` alone: no deleting, renaming, moving or replacing it, including the usual
  Unity fix of deleting `Library` to force a reimport. It is HoneyBee storage. If it seems
  corrupt, tell the user; a fresh Workspace is the clean reset.
- Avoid Git commands that touch ignored files there: `git clean -x`, `git clean -X`,
  `git stash --all`. Never run `git worktree remove`, `move` or `prune` on a Workspace.
- Open Unity or other tools only while the state is `ready`. In a disconnected Workspace Unity
  creates an ordinary `Library` folder, and repair then refuses to replace it.
- Each Workspace can run its own Unity Editor or batch-mode job in parallel. Point Unity at
  `unityProjectPath`, use the editor version in `ProjectSettings/ProjectVersion.txt`, and pass
  `-logFile` so parallel runs do not share a log.

## Check, and repair after a reboot

`workspace status <name>` or `snapshot`. A `ready` record is reported as `repair-required`
whenever its worktree, Git or Library connection is not usable, which is normal after a reboot.

1. `workspace repair <name>`
2. `workspace status <name>`: continue only when `state` is `ready` and `available` is `true`.

Repair reconnects the same storage, restores HoneyBee's own junction and runs
`git worktree repair`; it does not touch authored files. It refuses a missing worktree, a
`Library` that is a plain folder, or a junction pointing elsewhere. Those are for the user to
investigate: report the error code and stop.

## Remove a Workspace

Removal deletes the worktree folder, including ignored files such as builds, logs and test
results, and the Workspace's Library storage. The branch and its commits are kept. Follow
these steps in order:

1. `snapshot` and note, for each Workspace to remove: name, branch, `dirty`, `changedFiles`.
2. If it is dirty, do not discard anything to make removal pass. Commit work that should be
   kept, or ask the user what to do with it. Copy out any ignored outputs that are needed.
3. Tell the user exactly which Workspaces will be deleted and that their branches stay. Wait
   for a yes that covers those names. "Clean up all Workspaces" still gets this list first.
4. Run removal from outside that Workspace (the source repository is a good place), one
   Workspace per command, with `--project` when needed.
5. On `workspace.in-use`: a process still holds that Library (Unity, an IDE, a terminal, an AI
   CLI, possibly your own shell). Ask the user to close it, then run the same command again.
   HoneyBee never kills processes, and neither should you.
6. On `workspace.cleanup-pending`: run the same remove again; it resumes safely.
7. `snapshot` to confirm the Workspace is gone.

## First-time setup

The storage service needs a one-time elevated installation that the user performs from the
[Windows CLI Beta guide](https://github.com/Kubonsang/HoneyBee/blob/main/docs/operations/windows-cli-beta.md).
Do not run installers, `--replace` service upgrades or anything elevated yourself.

1. `doctor`: fix nothing yet; report failures with their remediation.
2. With the user's paths: `project init "<unity-project>" --workspace-root "<dir outside the repo>"`.
3. The source project must have a `Library`: the user opens it in Unity once, then closes
   Unity. `Library` must be ignored by Git.
4. With the user's go-ahead: `cache prepare`. Running it again later refreshes the parent for
   new Workspaces only; existing Workspaces keep their parent.

## When a command fails

The wrapper's `hint` gives the next step. The ones that come up most:

| `error.code`                       | Do this                                                               |
| ---------------------------------- | --------------------------------------------------------------------- |
| `workspace.in-use`                 | Ask the user to close tools in that Workspace; retry the same command |
| `workspace.repair-required`        | `workspace repair <name>`, then `status`                              |
| `workspace.cleanup-pending`        | Run `workspace remove <name>` again                                   |
| `workspace.dirty`                  | Commit, or ask the user; never discard to get past it                 |
| `git.branch-exists`                | `workspace attach`, or choose a new branch name                       |
| `git.branch-in-use`                | Branch is checked out elsewhere; use another branch                   |
| `cache.not-prepared`               | First-time setup step 4, with the user's go-ahead                     |
| `cache.library-in-use`             | Ask the user to close Unity on the source project                     |
| `project.ambiguous`                | Add `--project <projectId>` from `project list`                       |
| `registry.lock-contended`          | Another HoneyBee command is running; wait a few seconds, retry once   |
| `workspace.library-*`, `storage.*` | Stop, run `doctor`, report to the user                                |

Every code and every `doctor` check: [references/troubleshooting.md](references/troubleshooting.md).

## Stop and ask the user if you are about to

- delete, move or rename anything under a Workspace root, or any `Library` inside a Workspace
  (`Remove-Item -Recurse`, `rm -rf`, `rmdir /s`, Explorer);
- run `git worktree remove|move|prune`, `git clean -x`/`-X` or `git stash --all` there;
- kill Unity, an IDE or another process to get past `workspace.in-use`;
- discard uncommitted changes so that `workspace remove` passes;
- edit `workspace-registry-v2.json`, anything under `%LOCALAPPDATA%\HoneyBee`, or
  `%ProgramData%\UnityWorkspaceStorage`;
- run a storage host install, `--replace`, or any elevated command;
- open Unity in a Workspace whose state is not `ready`.

| Thought                                                       | Reality                                                                                                                          |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| "It is just a worktree, deleting the folder is the same."     | The junction, the storage lease and the registry entry stay behind, and a recursive delete can follow the junction into storage. |
| "Remove is blocked by in-use; ending Unity is quicker."       | Unsaved scenes live in that Editor. Closing it is the user's call.                                                               |
| "Unity is misbehaving, delete Library."                       | In a Workspace, `Library` is HoneyBee storage. A fresh Workspace is the reset.                                                   |
| "The user said clean up everything."                          | List each Workspace with its branch and dirty state, confirm once, remove one by one.                                            |
| "It says repair-required, but I only need to open the scene." | Unity would create a plain `Library`, and repair then refuses to fix the Workspace.                                              |

## Several agents in parallel

Give each agent its own Workspace and branch, split the work so that agents own disjoint files,
and plan who integrates the branches. HoneyBee does not merge; integration is ordinary Git work
done by you or the user. Read [references/parallel-agents.md](references/parallel-agents.md)
before splitting a task across agents.

## Reference files

- [references/cli-reference.md](references/cli-reference.md): read for exact syntax, every
  option, JSON output fields, Workspace states, and how `--project` and names are resolved.
- [references/troubleshooting.md](references/troubleshooting.md): read when a command fails or
  `doctor` reports a warning or failure.
- [references/parallel-agents.md](references/parallel-agents.md): read when one task is split
  across several agents or Workspaces.
