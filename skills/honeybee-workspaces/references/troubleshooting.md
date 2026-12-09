# HoneyBee troubleshooting

Look up `error.code` (or a `doctor` check code) and do what the row says. The wrapper's `hint`
field is a one-line form of the same advice. In JSON mode the CLI omits its remediation lines;
they are reproduced here.

General rules for every row:

- Never get past an error by deleting folders, junctions or registry entries by hand, by killing
  processes, or by discarding changes. Those are the user's decisions.
- Retry only where a row says so. A lost response is safe to retry for `repair` and `remove`.
- When a row says "report", give the user the code, the message and what you ran.

## Contents

- [Common situations](#common-situations)
- [Command usage](#command-usage)
- [Projects](#projects)
- [Cache](#cache)
- [Creating and attaching](#creating-and-attaching)
- [Status, repair and removal](#status-repair-and-removal)
- [Storage](#storage)
- [Registry](#registry)
- [Doctor checks](#doctor-checks)

## Common situations

**After a Windows reboot every Workspace says `repair-required`.** Expected. For each one you
need: `workspace repair <name>`, then `workspace status <name>`. Do not open Unity or other tools
in a Workspace until it is `ready`.

**`workspace remove` keeps failing with `workspace.in-use`.** Something still has a handle on that
Library: a Unity Editor or batch job, Unity's asset import worker, an IDE, a terminal or AI CLI
whose current directory is inside the Workspace (your own shell included). Change your own shell
to a directory outside the Workspace, ask the user to close the rest, and run the same command
again. Nothing was changed by the failed attempt.

**A Workspace is stuck in `cleanup-pending` or `removing`.** A removal (or a failed creation) was
interrupted. Run `workspace remove <name>` again until it succeeds.

**`cache prepare` failed for lack of space.** The previous cache is still registered. Tell the
user; removing Workspaces that are no longer needed (with their agreement) or freeing disk space
is the fix, then retry.

**Unity behaves as if `Library` were empty or broken in a Workspace.** Check `workspace status`
first; if it is not `ready`, repair. If it is `ready`, do not delete `Library`. Tell the user; a
new Workspace on the same branch (remove, then `attach`) starts from a clean copy of the parent.

## Command usage

| Code                   | Meaning                                    | Action                                   |
| ---------------------- | ------------------------------------------ | ---------------------------------------- |
| `cli.missing-argument` | A required argument is missing             | Fix the command (see cli-reference.md)   |
| `cli.missing-option`   | An option was given without a value        | Fix the command                          |
| `cli.unknown-command`  | No such command                            | Fix the command                          |
| `cli.invalid-request`  | Unexpected failure inside the CLI          | Report; do not retry in a loop           |
| `path.not-absolute`    | A path argument was relative               | Pass an absolute path                    |
| `hb.cli-not-found`     | Wrapper only: no CLI found                 | Ask the user for the CLI folder; `--cli` |
| `hb.spawn-failed`      | Wrapper only: Node could not start the CLI | Report the message                       |

## Projects

| Code                                 | Meaning                                               | Action                                                                 |
| ------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `project.not-found`                  | No project registered, or `--project` matched none    | `project list`; `--project` takes an id, Unity path or repository root |
| `project.ambiguous`                  | Several projects and the current directory picks none | Add `--project <projectId>`                                            |
| `project.invalid-unity`              | `Assets`, `Packages` or `ProjectSettings` missing     | Check the path with the user                                           |
| `project.outside-repository`         | The Unity project is not inside a Git repository      | Report; the project must be in Git                                     |
| `project.submodules-unsupported`     | The repository uses submodules                        | Report; not supported                                                  |
| `workspace-root.overlaps-repository` | The Workspace root is inside the source repository    | Ask the user for a root outside the repository                         |
| `workspace-root.inaccessible`        | The Workspace root could not be created               | Check the path and permissions with the user                           |

## Cache

| Code                        | Meaning                                                | Action                                                                                         |
| --------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `cache.not-prepared`        | No parent cache yet                                    | `cache prepare`, with the user's go-ahead                                                      |
| `cache.library-in-use`      | Unity has the source project open, or a file is locked | Ask the user to close every Unity Editor on the source project; retry                          |
| `cache.library-missing`     | The source project has no `Library` yet                | The user opens the project once in Unity and closes it; retry                                  |
| `cache.library-not-ignored` | `Library` is not ignored by Git                        | Propose adding `Library/` to the source repository's `.gitignore`; retry after it is committed |
| `cache.layout-incompatible` | The parent predates Library-only Workspaces            | `cache prepare` again                                                                          |

## Creating and attaching

| Code                               | Meaning                                                           | Action                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `workspace.invalid-name`           | Name has other characters or is over 64 characters                | Use letters, digits, `.`, `_`, `-`; start with a letter or digit                         |
| `workspace.exists`                 | The name is taken in this project                                 | Reuse that Workspace or choose another name                                              |
| `workspace.path-exists`            | A folder with that name already exists in the Workspace root      | Choose another name; do not delete the folder                                            |
| `workspace.path-invalid`           | The name resolves outside the root                                | Choose a plain name                                                                      |
| `git.branch-exists`                | `create` was given an existing branch                             | `workspace attach`, or a new branch name                                                 |
| `git.branch-in-use`                | `attach` branch is checked out in another worktree                | Use another branch; or ask the user to switch the other checkout                         |
| `git.command-failed`               | Git refused; the message is Git's own                             | "Needed a single revision": the `--base` ref does not exist locally. Otherwise report.   |
| `git.registration-invalid`         | The new worktree did not match its branch and commit; rolled back | Report                                                                                   |
| `workspace.create-cleanup-pending` | Creation failed and its rollback could not finish                 | `workspace remove <name>`; if that says not found, report the preserved path to the user |

## Status, repair and removal

| Code                               | Meaning                                                   | Action                                                                          |
| ---------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `workspace.not-found`              | No Workspace with that name or id                         | `snapshot`; check the name and `--project`                                      |
| `workspace.ambiguous`              | The name exists in several projects                       | Add `--project` or use the `workspaceId`                                        |
| `workspace.repair-required`        | Not usable now (also from `path` and `remove`)            | `workspace repair <name>`, then `status`                                        |
| `workspace.cleanup-pending`        | A removal is unfinished                                   | `workspace remove <name>` again                                                 |
| `workspace.dirty`                  | Tracked or untracked changes                              | Commit, or ask the user; never discard to get past it                           |
| `workspace.in-use`                 | A process holds the Library volume; nothing was changed   | Leave the Workspace in your own shell; ask the user to close tools there; retry |
| `workspace.worktree-missing`       | The worktree folder is gone; HoneyBee will not rebuild it | Report; do not recreate the folder by hand                                      |
| `workspace.library-not-junction`   | `Library` is a plain folder, not HoneyBee's junction      | Stop. Report. Do not delete or replace it.                                      |
| `workspace.library-target-invalid` | `Library` points to something HoneyBee does not own       | Stop. Report. Do not delete or replace it.                                      |
| `workspace.library-path-invalid`   | The Library path escapes the worktree                     | Stop. Report.                                                                   |
| `workspace.layout-unsupported`     | A pre-0.7 full-project Workspace                          | Report; it must be handled by the HoneyBee version that created it              |

## Storage

All `storage.*` codes: run `doctor`, report the failing checks and their remediation, and do not
retry mutating commands in a loop.

| Code                              | Meaning                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| `storage.command-not-found`       | `unity-workspace-storage.exe` not found beside the CLI, in `PATH` or `HONEYBEE_WORKSPACE_STORAGE` |
| `storage.control-command-missing` | `honeybee-workspace-storage-host.exe` missing beside it; re-extract the complete CLI ZIP          |
| `storage.operation-failed`        | The storage service failed an operation                                                           |
| `storage.invalid-response`        | The storage service answered something unexpected                                                 |
| `storage.retained-not-found`      | The service no longer has this Workspace's storage                                                |
| `storage.mount-identity-mismatch` | The mounted volume is not the expected one                                                        |
| `storage.install-receipt-invalid` | The install receipt is missing or unreadable                                                      |
| `storage.workspace-root-invalid`  | The storage root is not a real folder                                                             |

## Registry

| Code                          | Meaning                                        | Action                               |
| ----------------------------- | ---------------------------------------------- | ------------------------------------ |
| `registry.lock-contended`     | Another HoneyBee process is writing            | Wait a few seconds; retry once       |
| `registry.lock-failed`        | The lock could not be taken or released        | Retry once; then `doctor` and report |
| `registry.invalid`            | The registry file is not valid                 | Report; never edit the file by hand  |
| `registry.layout-unsupported` | The registry holds a record from an old layout | Report (see the v0.7 migration note) |

`usage.*` codes come from the read-only `workspace usage` measurement; report what was measured.

## Doctor checks

`doctor` is read-only. Report failures with their `remediation`; fixing installation problems is
the user's job.

| Check code                  | On failure or warning                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| `system.windows`            | Not Windows 11 x64: HoneyBee cannot run here                                                       |
| `runtime.node`              | Install Node.js 24 or newer                                                                        |
| `git.executable`            | Install Git for Windows with `git.exe` on `PATH`                                                   |
| `registry.read`             | Registry unreadable: report                                                                        |
| `storage.command`           | Storage executable missing: extract the complete CLI ZIP                                           |
| `storage.control-command`   | Control companion missing: extract the complete CLI ZIP                                            |
| `storage.package-integrity` | Fail: tools do not match the manifest; get a fresh archive. Warning: no manifest to check against  |
| `storage.service`           | Service not installed or not running: the user follows the elevated installation guide             |
| `storage.install-receipt`   | Receipt missing, invalid, or for another package or user: the user follows the installation guide  |
| `storage.workspace-root`    | Storage root not accessible: report                                                                |
| `storage.status`            | Storage reports that manual recovery is required: report, change nothing                           |
| `projects.registered`       | Warning: no project yet; `project init` with the user's paths                                      |
| `project.storage-tools`     | Registered tools missing or from another package: `project init` again from the current CLI folder |
| `project.unity-layout`      | `Assets`, `Packages` or `ProjectSettings` missing: report                                          |
| `project.workspace-root`    | Workspace root not accessible: report                                                              |
| `cache.source-library`      | Warning: open the source project once in Unity, then close it                                      |
| `cache.library-ignored`     | Warning: `Library` is not ignored by Git                                                           |
| `cache.prepared`            | Warning: `cache prepare` (with the user's go-ahead)                                                |
| `workspace.repair-required` | `workspace repair <name>`                                                                          |
| `workspace.cleanup-pending` | `workspace remove <name>` again                                                                    |
| `workspace.removing`        | `workspace remove <name>` again (doctor's remediation says repair, but repair refuses this state)  |
| `workspace.ready`           | Pass only                                                                                          |

Workspace checks carry the Workspace as `subject`, e.g. `combat (8b0c…)`.
