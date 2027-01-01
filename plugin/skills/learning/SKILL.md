---
name: learning
description: Choose where Housedex learns from conversations, or pause it.
argument-hint: "status | here | off | default | pause | resume"
disable-model-invocation: true
---

The user typed this command to see or change where Housedex learns from their conversations. What they asked for: $ARGUMENTS

Run this once, as it is, with the one word below that fits, and tell the user in one sentence what it answers. Without a word, use `status`. Change nothing else.

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/plugin.mjs" learning <word> '--workspace=${user_config.workspace}' '--container=${user_config.container}'
```

| Word | What it does |
| --- | --- |
| `status` | Say who learns in this project |
| `here` | Only Housedex learns in this project, also when another app's plugin is on |
| `off` | No app learns in this project |
| `default` | Forget the choice for this project |
| `pause` | Housedex stores no conversation in any project, until `resume` |
| `resume` | Housedex stores conversations again |

For another folder than this project, put its full path in quotes right after `here`, `off`, `default` or `status`. A choice also holds for the folders inside it. Looking things up keeps working in every case.
