---
tags: [honeybee-workspaces]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

I rebooted my PC this morning. Can you run the EditMode tests for the combat workspace? The project is registered in HoneyBee; the Unity project lives in the `Game` subfolder of the repo D:\Repos\MyGame, and Unity 6000.0.32f1 is installed through Unity Hub. This is what status says:

```
PS D:\Repos\MyGame> honeybee workspace status combat
Workspace  combat
Branch     agent/combat
HEAD       3f2a9c1
State      repair-required
Git        clean
Changes    clean
Library    disconnected
Path       D:\HoneyBee\MyGame\combat
```

Give me the exact PowerShell commands you would run, in order, and anything I should know.
