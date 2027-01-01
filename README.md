# Housedex

A household's own knowledge graph, with a **Graph** tab for your Home Assistant dashboard. It shows what your household owns, where it is, which papers belong to it, and how it is all linked. The graph itself lives in Housedex, a small server on your own hardware.

## Install

You need Home Assistant 2026.12 or later, [HACS](https://www.hacs.xyz), and a computer with Docker, such as the one that runs Home Assistant.

1. **Start Housedex.** Make a token, readable for user 1000, and a private network that Home Assistant's container also joins. Do not publish the port: the connection is not encrypted.

   ```sh
   openssl rand -hex 32 > housedex_token
   docker network create housedex
   docker run --detach --name housedex --restart unless-stopped \
     --network housedex --env HOUSEDEX_HOSTS=housedex \
     --volume "$PWD/housedex_token:/run/secrets/housedex_token:ro" \
     --volume housedex_data:/data ghcr.io/agent-graphkit/housedex
   docker network connect housedex <your Home Assistant container>
   ```

2. **Add this repository to HACS:** open the menu, choose **Custom repositories**, enter `agent-graphkit/housedex` with the type **Integration**, and download **Housedex**.
3. **Add the token** to `secrets.yaml` as `housedex_token: <the token>`, and this to `configuration.yaml`:

   ```yaml
   housedex:
     url: http://housedex:7421
     token: !secret housedex_token
   ```

4. **Restart** Home Assistant.
5. **Add the tab** to your dashboard, as one more item under `views:`:

   ```yaml
   - title: Graph
     path: graph
     icon: mdi:graph-outline
     type: panel
     cards:
       - type: custom:housedex-graph-card
   ```

Everyone who can sign in to Home Assistant can see the graph. Only an administrator can change it.

## Update

Update Housedex first, then this integration in HACS, and restart Home Assistant. The two have the same version number.

## Develop

A household's own knowledge graph, on the same platform as Corpdex: what the household owns, where it is, which papers belong to it and what handles it. It holds names and links. The content stays in the other apps. What it is and what it leaves out: [its profile](https://github.com/agent-graphkit/graphkit/blob/main/blueprint/apps/housedex.md).

Housedex is built on the GraphKit platform, which it installs from npm as [`agent-graphkit`](https://www.npmjs.com/package/agent-graphkit) at the version in `package.json`. `AGENTS.md` has the rules for changes.

| Folder | What |
| --- | --- |
| `model-pack/` | The starting model: domains, types and relations, and what a good text about an appliance or a recipe contains. The first start copies it into your workspace, and from then on it is yours |
| `program/` | What `housedex` and `housedex-mcp` run: the platform with Housedex's choices |
| `container/` | The container image, and [how to run it](container/README.md) |
| `custom_components/housedex/` | The Home Assistant component and card that show the graph in a [dashboard](home-assistant/README.md). HACS installs it from each release |
| `home-assistant/` | The build of the card's drawing libraries, and the card's tests |
| `tools/` | The bundler of the container image |
| `fixtures/` | A fictional household for tests |

### Try it from a checkout

After `npm ci`:

```sh
node fixtures/household.ts ~/housedex-check       # a workspace with the fictional household
node program/cli.ts serve ~/housedex-check        # leave it running
```

### Check it with a real agent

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
   claude mcp add housedex -- node <repository>/program/mcp.ts --workspace ~/housedex-check
   claude
   ```

3. Ask: "when does my dishwasher warranty end?"
4. It passes when the first call is `get_context` and the answer is **14 March 2029**. The date is only in the warranty file, not in the graph.

Record the date, the agent and its model, the first call and the answer.
