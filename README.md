# Life Hub

A household's own knowledge graph, on the same platform as CAI: what the household owns, where it is, which papers belong to it and what handles it. It holds names and links. The content stays in the other apps.

You ask an agent "when does my dishwasher warranty end?", the graph says which paper to read, and the agent reads it.

> **Status:** a scaffold. It can list what is in Home Assistant ([how to connect it](container/README.md#connect-home-assistant)), in Grocy ([how](container/README.md#connect-grocy)), in Notion ([how](container/README.md#connect-notion)), in Firefly III ([how](container/README.md#connect-firefly-iii)) and in Google Drive ([how](container/README.md#connect-google-drive)). Its graph shows in a Home Assistant dashboard ([how to set it up](home-assistant/README.md)). There is no published image yet.

| Folder | What |
| --- | --- |
| `blueprint/` | The product documents, starting with the [product core](blueprint/00-product-core.md) |
| `model-pack/` | The starting model: domains, types and relations. The first start copies it into your workspace, and from then on it is yours |
| `program/` | What `lifehub` and `lifehub-mcp` run: the platform with the Life Hub's choices |
| `container/` | The container image, and [how to run it](container/README.md) |
| `home-assistant/` | The component and card that show the graph in a [Home Assistant dashboard](home-assistant/README.md) |
| `fixtures/` | A fictional household for tests |
| `docs/` | The original design documents |

## Try it from a checkout

After `npm install` in the repository root:

```sh
node apps/lifehub/fixtures/household.ts ~/lifehub-check       # a workspace with the fictional household
node apps/lifehub/program/cli.ts serve ~/lifehub-check        # leave it running
```

## Check it with a real agent

*Result: passed on December 25, 2026.* This is AC-082.16. It needs a real agent, so it does not run in CI.

| | |
| --- | --- |
| Run by | Claude, at the product owner's request, on the product owner's home server |
| Agent | Claude Code 2.1.358, in a new session with only the Life Hub's tools and read access to files |
| First call | `get_context`, with the task "Find the dishwasher and its warranty end date" |
| Answer | "Your dishwasher warranty ends on **14 March 2029**", naming the warranty certificate it read |

That server runs Ubuntu 20.04, which has no OpenSSL 3, and the database needs it. So `serve` and `lifehub-mcp` ran from the checkout in a temporary `node:26-bookworm` container, and the agent ran on the server itself. To run the check again:

1. Create the fictional household as above, and leave `serve` running.
2. Connect a new agent that has no other tools for the household. With Claude Code:

   ```sh
   cd ~/lifehub-check
   claude mcp add lifehub -- node <repository>/apps/lifehub/program/mcp.ts --workspace ~/lifehub-check
   claude
   ```

3. Ask: "when does my dishwasher warranty end?"
4. It passes when the first call is `get_context` and the answer is **14 March 2029**. The date is only in the warranty file, not in the graph.

Record the date, the agent and its model, the first call and the answer.
