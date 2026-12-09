# Agent skills

This folder holds [Agent Skills](https://github.com/anthropics/skills) that teach AI coding agents
to operate HoneyBee. A skill is a folder with a `SKILL.md`; the agent reads its description at
startup and loads the rest only when a task needs it.

| Skill                                         | Use                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| [`honeybee-workspaces`](honeybee-workspaces/) | Create, inspect, repair and safely remove Unity Workspaces with the `honeybee` CLI; split Unity work across agents |

## Install

The skill is used from the Unity game repository, not from this repository. Copy the whole
`honeybee-workspaces` folder to one of:

- `%USERPROFILE%\.claude\skills\honeybee-workspaces\` for every project on the machine (Claude Code);
- `<unity-repository>\.claude\skills\honeybee-workspaces\` to share it with a team through Git;
- the skills folder of any other agent that reads `SKILL.md` skills.

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\skills" | Out-Null
Copy-Item -Recurse -Force skills\honeybee-workspaces "$env:USERPROFILE\.claude\skills\"
```

`evals/` is only for testing the skill and may be deleted from the copy.

The bundled `scripts/hb.mjs` needs only Node.js, which the HoneyBee CLI already requires. It looks
for the CLI on `PATH`; set `HONEYBEE_CLI` to the extracted CLI folder if it is elsewhere.

## Maintain

`skills/tests/honeybee-workspaces.test.mjs` runs with `corepack pnpm test:run`. It exercises the
wrapper against the built CLI and fails when `honeybee --help` lists a command that
`references/cli-reference.md` does not document. When the CLI changes, update the reference, the
error-code tables in `SKILL.md` and `references/troubleshooting.md`, and the `HINTS` map in
`scripts/hb.mjs` together.

`honeybee-workspaces/evals/` holds behaviour tests in the `claude plugin eval` layout: a user
prompt per case and one assertion per grader file.
