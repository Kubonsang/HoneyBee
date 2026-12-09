# Splitting Unity work across agents with HoneyBee

HoneyBee removes the Library bottleneck: every Workspace can import, compile, test and build in its
own Unity Editor at the same time. It does not make a split task correct. Partitioning and
integration are your job.

## What the project's own benchmark showed

In HoneyBee's frozen Ashen Crossing trial (`docs/benchmarks/ashen-crossing-2026-08-30` in the
HoneyBee repository), one warm run of the HoneyBee path finished implementation in 10m 48s and
passed 39/39 tests, while a single direct agent hit its 27-minute cap without finishing. In the
same study's controlled lane, a three-builder plus final-owner split took 9m 18s and **failed to
compile**, while a single owner took 5m 39s and passed 41/41 tests. The authors' conclusion:
parallel Workspaces save waiting time on a large, well-partitioned task under human supervision;
they do not improve quality by themselves. Plan the split and the integration accordingly.

## When to split

Split when the task has parts that touch **disjoint files** and can be verified separately, for
example gameplay systems, presentation, and tooling. Keep it in one Workspace when the parts share
scenes, prefabs or one public API that is still changing, or when the task is small.

## Plan

1. **Write down ownership.** For each agent: the paths it may edit (globs), the paths it must not
   touch, and the test it must pass. Unity conflict hotspots need a single owner or a freeze:
   - scenes (`*.unity`) and prefabs: YAML that merges badly;
   - `.meta` files: two branches that create the same asset get different GUIDs;
   - `Packages/manifest.json`, `ProjectSettings/`, assembly definitions (`*.asmdef`).
2. **Freeze shared contracts first.** Commit the interfaces, data formats or spec that agents
   share on one branch, then start every Workspace from it with `--base <that-branch>`.
3. **Name consistently.** Workspace `<task>-<role>` on branch `agent/<task>/<role>`, for example
   `quest-systems` on `agent/quest/systems`.

## Run

1. `snapshot`; the project cache must be `ready`.
2. One `workspace create <task>-<role> --branch agent/<task>/<role> --base <ref>` per agent.
3. Start each agent with its current directory set to its `workspacePath`. HoneyBee does not
   launch or watch agents. Give each one, in its prompt:
   - its Workspace path and branch, its owned paths and forbidden paths;
   - the test or build command that defines done;
   - "commit on your branch; do not merge, rebase, push or switch branches; do not touch
     `Library`".
4. Verify each branch in its own Workspace, in parallel. For Unity tests in batch mode:

   ```powershell
   $unity = "C:\Program Files\Unity\Hub\Editor\<m_EditorVersion>\Editor\Unity.exe"
   $out = Join-Path $env:TEMP "honeybee-runs\<workspace-name>"
   New-Item -ItemType Directory -Force $out | Out-Null
   & $unity -batchmode -nographics -projectPath "<unityProjectPath>" `
       -runTests -testPlatform EditMode `
       -testResults "$out\editmode.xml" -logFile "$out\editor.log"
   ```

   Take `<m_EditorVersion>` from `ProjectSettings/ProjectVersion.txt` (Unity Hub installs editors
   under that path by default; ask the user if it is elsewhere). Do not add `-quit` to a
   `-runTests` run; Unity exits when the run ends. Writing results and logs outside the worktree
   keeps `dirty` meaningful and keeps them when the Workspace is later removed.

## Integrate

All Workspaces share one Git repository, so every agent branch is visible from every Workspace.

1. Create an integration Workspace from the same base, e.g.
   `workspace create <task>-integrate --branch agent/<task>/integrate --base <ref>`.
2. In it, merge the agent branches by name, the most foundational first
   (`git merge --no-ff agent/<task>/systems`, ...). Resolve conflicts there, never in an agent's
   Workspace.
3. Run the full test suite and a build in the integration Workspace.
4. Report the result branch to the user. Merging into the main branch, pushing and opening pull
   requests happen only if the user asks; HoneyBee does none of them.

## Clean up

When the user has accepted the integrated result, list the agent Workspaces with their branches
and dirty state, get a yes, and remove them one by one (see "Remove a Workspace" in SKILL.md).
Their branches stay, so nothing committed is lost.
