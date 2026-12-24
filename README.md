# Life Hub

A household's own knowledge graph, on the same platform as CAI: what the household owns, where it is, which papers belong to it and what handles it. It holds names and links. The content stays in the other apps.

You ask an agent "when does my dishwasher warranty end?", the graph says which paper to read, and the agent reads it.

> **Status:** a scaffold. It can list what is in Home Assistant ([how to connect it](container/README.md#connect-home-assistant)). There is no user interface and no published image yet.

| Folder | What |
| --- | --- |
| `blueprint/` | The product documents, starting with the [product core](blueprint/00-product-core.md) |
| `model-pack/` | The starting model: domains, types and relations. The first start copies it into your workspace, and from then on it is yours |
| `program/` | What `lifehub` and `lifehub-mcp` run: the platform with the Life Hub's choices |
| `container/` | The container image, and [how to run it](container/README.md) |
| `fixtures/` | A fictional household for tests |
| `docs/` | The original design documents |

## Try it from a checkout

After `npm install` in the repository root:

```sh
node apps/lifehub/fixtures/household.ts ~/lifehub-check       # a workspace with the fictional household
node apps/lifehub/program/cli.ts serve ~/lifehub-check        # leave it running
```

## Check it with a real agent

*Result: not run yet.* This is AC-082.16. It needs a real agent, so a person runs it and records the result here.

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
