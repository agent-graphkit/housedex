# Housedex

A household's own knowledge graph, on the same platform as Corpdex: what the household owns, where it is, which papers belong to it and what handles it. It holds names and links. The content stays in the other apps. What it is and what it leaves out: [its profile](../../blueprint/apps/housedex.md).

You ask an agent "when does my dishwasher warranty end?", the graph says which paper to read, and the agent reads it.

> **Status:** early. It can list what is in Home Assistant ([how to connect it](container/README.md#connect-home-assistant)), in Grocy ([how](container/README.md#connect-grocy)), in Notion ([how](container/README.md#connect-notion)), in Firefly III ([how](container/README.md#connect-firefly-iii)) and in Google Drive ([how](container/README.md#connect-google-drive)). Its graph shows in a Home Assistant dashboard ([how to set it up](home-assistant/README.md)). Each release publishes [its image](container/README.md#run-it) and its Home Assistant integration.

| Folder | What |
| --- | --- |
| `model-pack/` | The starting model: domains, types and relations. The first start copies it into your workspace, and from then on it is yours |
| `program/` | What `housedex` and `housedex-mcp` run: the platform with Housedex's choices |
| `container/` | The container image, and [how to run it](container/README.md) |
| `home-assistant/` | The component and card that show the graph in a [Home Assistant dashboard](home-assistant/README.md) |
| `fixtures/` | A fictional household for tests |

## Try it from a checkout

After `npm install` in the repository root:

```sh
node apps/housedex/fixtures/household.ts ~/housedex-check       # a workspace with the fictional household
node apps/housedex/program/cli.ts serve ~/housedex-check        # leave it running
```

## Check it with a real agent

*Result: passed on December 25, 2026.* This is AC-082.16. It needs a real agent, so it does not run in CI.

| | |
| --- | --- |
| Run by | Claude, at the product owner's request, on the product owner's home server |
| Agent | Claude Code 2.1.358, in a new session with only Housedex's tools and read access to files |
| First call | `get_context`, with the task "Find the dishwasher and its warranty end date" |
| Answer | "Your dishwasher warranty ends on **14 March 2029**", naming the warranty certificate it read |

That server runs Ubuntu 20.04, which has no OpenSSL 3, and the database needs it. So `serve` and `housedex-mcp` ran from the checkout in a temporary `node:26-bookworm` container, and the agent ran on the server itself. To run the check again:

1. Create the fictional household as above, and leave `serve` running.
2. Connect a new agent that has no other tools for the household. With Claude Code:

   ```sh
   cd ~/housedex-check
   claude mcp add housedex -- node <repository>/apps/housedex/program/mcp.ts --workspace ~/housedex-check
   claude
   ```

3. Ask: "when does my dishwasher warranty end?"
4. It passes when the first call is `get_context` and the answer is **14 March 2029**. The date is only in the warranty file, not in the graph.

Record the date, the agent and its model, the first call and the answer.
