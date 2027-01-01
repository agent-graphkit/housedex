# Housedex in a container

The image holds everything Housedex needs, so it starts without internet. Each Housedex release publishes it as `ghcr.io/agent-graphkit/housedex`, for 64-bit Intel/AMD and 64-bit ARM. `latest` is the newest release, and a version such as `0.4.0` stays the same.

## Run it

```sh
docker run --detach --name housedex --restart unless-stopped --volume housedex_data:/data ghcr.io/agent-graphkit/housedex
```

To build it yourself, run `docker build --file container/Dockerfile --tag housedex .` in the repository root, and use `housedex` as the name of the image below.

The first start creates a workspace from the starting model on the volume. A later start, or a newer image, does not change your model or your settings.

This is all an agent on the same machine needs. For Claude Code, install [the plugin](../plugin/README.md): Claude then looks things up before it answers, and Housedex learns from your conversations.

```
/plugin marketplace add agent-graphkit/housedex
/plugin install housedex@housedex
```

Any other agent connects to the MCP server inside the container with the command `docker exec -i housedex housedex-mcp`.

## Decide what agents propose

Agents propose, and only a person accepts or rejects. The easiest place is the **To approve** tab in [Home Assistant](../home-assistant/README.md#change-it). Without it, this lists what waits:

```sh
docker exec -i housedex node --input-type=module - <<'JS'
import { readFileSync } from "node:fs";
const { port, token } = JSON.parse(readFileSync("/data/.state/graphkitd.json", "utf8"));
const reply = await fetch(`http://127.0.0.1:${port}/proposals`, { headers: { authorization: `Bearer ${token}` } });
for (const { id, kind, title } of (await reply.json()).items) console.log(id, kind, title ?? "");
JS
```

And this decides one item. Set `ID`, and `confirm` or `reject`:

```sh
docker exec -i -e ID=<id> -e DECISION=confirm housedex node --input-type=module - <<'JS'
import { readFileSync } from "node:fs";
const { port, token } = JSON.parse(readFileSync("/data/.state/graphkitd.json", "utf8"));
const reply = await fetch(`http://127.0.0.1:${port}/proposals/${encodeURIComponent(process.env.ID)}/decide`, {
  method: "POST",
  headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  body: JSON.stringify({ decision: process.env.DECISION }),
});
console.log(reply.status, await reply.text());
JS
```

The first run of a connector with a mapping can propose hundreds of items at once. This accepts everything that one connector proposed. Look at the list above first.

```sh
docker exec -i -e CONNECTOR=grocy housedex node --input-type=module - <<'JS'
import { readFileSync } from "node:fs";
const { port, token } = JSON.parse(readFileSync("/data/.state/graphkitd.json", "utf8"));
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const { items } = await (await fetch(`http://127.0.0.1:${port}/proposals?proposer=connector:${process.env.CONNECTOR}`, { headers })).json();
const reply = await fetch(`http://127.0.0.1:${port}/proposals/decide`, { method: "POST", headers, body: JSON.stringify({ decision: "confirm", ids: items.map((i) => i.id) }) });
console.log(reply.status, `${items.length} proposals`);
JS
```

An agent that may run commands on your machine could do the same. The rule steers agents that use the tools they were given; it is no lock.

## Let another container call it

By default nothing outside the container can reach Housedex's HTTP API. To let other containers in, give it the names they may use and a token. [`compose.yaml`](compose.yaml) is a complete example.

- **Keep the network private.** Do not publish the port with `ports:` or `--publish`. The connection is not encrypted and there are no accounts: whoever has the token can do everything a person can.
- **The token** has at least 32 characters and comes from a file, `/run/secrets/housedex_token`. The process in the container runs as user 1000 and must be able to read it. Callers send it as `Authorization: Bearer <token>`.
- **Any other host name is refused**, also with the right token.

| Variable | Meaning | Default |
| --- | --- | --- |
| `HOUSEDEX_HOSTS` | The names other containers may use, separated by commas | None: reachable only inside the container |
| `HOUSEDEX_TOKEN_FILE` | The file with the token | `/run/secrets/housedex_token` |
| `HOUSEDEX_SECRETS_DIR` | The folder with the secret files that connectors name | `/run/secrets` |
| `HOUSEDEX_DATABASE_MEMORY_MB` | The most memory the database uses for its pages, at least 64 | 256 |

All other settings are in `workspace.yaml` on the volume.

## Keep it safe

Everything is on the volume at `/data`: the model and settings, the graph (`.state/`) and the backups (`backups/`). Housedex makes a backup every day. The backups are on the same volume, so copy them elsewhere too.

```sh
docker exec housedex housedex backup                                    # a backup now
docker stop housedex                                                   # a restore needs it stopped
docker run --rm --volume housedex_data:/data ghcr.io/agent-graphkit/housedex housedex restore   # the latest backup, or name one
docker start housedex
```

- **Update:** run `docker pull ghcr.io/agent-graphkit/housedex`, remove the container and run it again with the same volume.
- **One container per volume.** A second one on the same volume does not start.
- **A folder instead of a volume** works when user 1000 can write to it.

## Connect Home Assistant

Housedex can list the areas, devices and automations of Home Assistant, each with its name and a link to its page. It reads no states, sensor values or locations, and it changes nothing there. Version 2026.9 or later is best: it also lists the parts of a device.

1. In Home Assistant, open your profile, then **Security**, and create a **long-lived access token**. The user does not need to be an administrator.
2. Put the token in a file on the host. User 1000 must be able to read it, and nobody else needs to. Mount it when you run the container:

   ```sh
   docker run --detach --name housedex --restart unless-stopped --volume housedex_data:/data \
     --volume "$PWD/home_assistant_token:/run/secrets/home_assistant_token:ro" ghcr.io/agent-graphkit/housedex
   ```

3. Add this to `workspace.yaml` on the volume:

   ```yaml
   connectors:
     home-assistant:
       url: http://192.0.2.10:8123                  # where the container reaches Home Assistant
       link_url: http://homeassistant.local:8123    # where you open it, when that is another address
       secret: home_assistant_token                 # the name of the secret file
   ```

4. Run it: `docker exec housedex housedex ingest run`. After that it runs each time the container starts and each time you give this command. There is no schedule yet.

Each item becomes a source, and nothing enters the review queue. Link one to a thing in your graph, such as the dishwasher, and `get_context` shows its page. With a [mapping](https://github.com/agent-graphkit/graphkit/blob/main/blueprint/features/FEAT-077-connector-interface.md#mapping-syntax) Housedex also proposes entities, for example a place for each area.

When an item is missing in two runs in a row, its source is marked as gone. Nothing is deleted. An automation that you wrote in YAML without an `id` is not listed.

The container needs a network on which it can reach Home Assistant. The one in `compose.yaml` has no way out, so follow the comments there. If your Home Assistant uses `https` with its own certificate authority, mount that certificate and name it in `NODE_EXTRA_CA_CERTS`.

## Writing about your things

The starting model has a template for the text about an appliance and a recipe (`model/templates/`) and guidance for the domains inventory and recipes (`model/domains/`). Agents use them when you ask them to write such a text. They are yours: change them until they describe the texts that you like.

Your workspace keeps the model it started with. To add them to an older workspace, copy both folders from the [starting model](../model-pack/model), and add the two `template` lines to `Appliance` and `Recipe` in `model/types.yaml`.

## Connect Grocy

Housedex can list the recipes, products, locations, stores and equipment of Grocy, each with its name and a link to its page, and which products a recipe uses. It reads no stock, amounts or prices into the graph, and it changes nothing in Grocy. It was checked with Grocy 4.7.1.

1. In Grocy, open **Manage API keys** in the wrench menu and add a key. A key can do everything its user can, so make a separate user without permissions for it if you want to be strict.
2. Put the key in a file on the host, and mount it as `/run/secrets/grocy_api_key`, in the same way as the token of Home Assistant above.
3. Your workspace keeps the model it started with. If its `model/types.yaml` has no `Recipe`, copy `Product` and `Recipe` from the [starting model](../model-pack/model/types.yaml), and copy `USES_INGREDIENT` and the new `from` of `STORED_IN` from its [relations](../model-pack/model/relations.yaml). Housedex makes a backup before it uses a changed model.
4. Add this to `workspace.yaml` on the volume, under `connectors`, and restart the container:

   ```yaml
     grocy:
       url: http://grocy.local             # where the container reaches Grocy
       # link_url: https://grocy.example   # where you open it, when that is another address
       secret: grocy_api_key               # the name of the secret file
       mapping:                            # what it proposes to add; without this it only lists
         items:
           recipe: { type: Recipe }
           product: { type: Product }      # not the brands under a parent product
           location: { type: Place }
         links:
           ingredient: { relation: USES_INGREDIENT }
           included_recipe: { relation: USES_INGREDIENT }
           location: { relation: STORED_IN }
   ```

5. The restart runs it. After that it runs at each start and with `docker exec housedex housedex ingest run`.

What it proposes waits until you [decide](#decide-what-agents-propose). Stores and equipment stay links only, because a device can already be in your graph. So do brands: a product with a parent product in Grocy, such as "Alpro oat milk" under "Oat milk", is listed with its link, and a recipe that uses it uses the parent.

## Connect Firefly III

Housedex can list the accounts, budgets, categories and subscriptions in Firefly III, and the payments that you tag, each with its name and a link to its page. The graph gets no amount and no balance, and nothing changes in Firefly III. It was checked with version 6.7.9.

1. In Firefly III, open `/profile/oauth` (**Remote access and tokens**) and create a **personal access token**. It is shown once and is valid for a year. It can do everything that you can in Firefly III, so keep it as you would keep your password.
2. Put the token in a file on the host that user 1000 can read, and mount it as `/run/secrets/firefly_token`, as for Home Assistant above.
3. Add this to `workspace.yaml` on the volume, under `connectors`:

   ```yaml
     firefly-iii:
       url: https://firefly.example.com   # where the container reaches Firefly III, and you too
       # link_url: https://...            # where you open it, when that is another address
       secret: firefly_token              # the name of the secret file
       mapping:
         items:
           payment: { type: Purchase }    # propose a purchase for each tagged payment
   ```

4. Run it: `docker exec housedex housedex ingest run`.

**Tag a payment** with `hub` in Firefly III. Its description and notes come along, so write there what you bought, for example `Kitchen dishwasher`. Of a split payment, only the parts with the tag come along. A rule in Firefly III can add the tag for you, and `payment_tag` chooses another one. When you remove the tag, the source is marked as gone after two runs.

The names that you gave your accounts are in the graph, so an account number in a name is too.

## Connect Google Drive

Housedex can list the files and folders that you share with it, each with its name and a link. Google does not let it read what is in a file, and it changes nothing. It gets its own Google account, a *service account*, which sees nothing until you share something with it.

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate), create a project, for example `housedex`. It needs no billing.
2. In that project, turn on the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com).
3. Under **IAM & Admin**, **[Service accounts](https://console.cloud.google.com/iam-admin/serviceaccounts)**, create a service account. Give it no roles.
4. Open it, go to **Keys**, **Add key**, **Create new key**, and choose **JSON**. Your browser downloads the key file. Anyone who has this file sees the names of what you share, so do not paste it into a chat or a repository. If Google blocks this because of an organization policy, create the project without an organization.
5. Give the container that file as `/run/secrets/google_drive_key`, readable for user 1000. With Docker, add `--volume "$PWD/google_drive_key:/run/secrets/google_drive_key:ro"` as for Home Assistant. In Coolify, add a **file** under **Persistent Storage** with that destination path and paste the content there. Then delete the download.
6. In Google Drive, share a folder or a file with the address of the service account, as **Viewer**. The address ends in `.iam.gserviceaccount.com`.
7. Add this to `workspace.yaml` on the volume:

   ```yaml
   connectors:
     google-drive:
       owners: [you@example.com]     # the Google accounts that share; anything from others is left out
       secret: google_drive_key      # the name of the secret file
   ```

8. Run it: `docker exec housedex housedex ingest run`.

Everything below a shared folder is listed, also what you add later. Start with a folder of papers and not with your photos. Each item becomes a source. A file such as `Dishwasher warranty.pdf` gets a [suggested link](#suggested-links) to your dishwasher. Link the others yourself, or ask an agent to propose it. An agent needs its own access to Drive to read the file.

A file that you delete or stop sharing is marked as gone after two runs. The container needs a way out to `oauth2.googleapis.com` and `www.googleapis.com`.

## Connect Notion

Housedex can list the Notion pages, databases and rows that you share with it, each with its title and a link. It keeps no page text and no other properties, and it changes nothing in Notion. This connection needs the internet.

1. In Notion's [developer portal](https://app.notion.com/developers/connections), under **Internal connections**, create a connection for your workspace. You must be an owner of the workspace. On its **Configuration** tab, let it read content and nothing else, and copy the token.
2. On its **Content access** tab, choose the pages and databases to share. A page brings everything inside it.
3. Put the token in a file on the host that user 1000 can read, and mount it as `/run/secrets/notion_token`, in the same way as for [Home Assistant](#connect-home-assistant).
4. Add this to `workspace.yaml` on the volume:

   ```yaml
   connectors:
     notion:
       secret: notion_token        # the name of the secret file
   ```

5. Run it: `docker exec housedex housedex ingest run`.

Each item becomes a source, and nothing enters the review queue. To have entities proposed, add a [mapping](https://github.com/agent-graphkit/graphkit/blob/main/blueprint/features/FEAT-077-connector-interface.md#mapping-syntax). A row goes by the title of its database, and a relation by its name in Notion:

```yaml
    notion:
      secret: notion_token
      mapping:
        items:
          Contracts: { type: Document }      # each row of the database Contracts
          Renovations: { type: Project }
        links:
          Paperwork: { relation: DOCUMENTED_BY }   # a relation from Renovations to Contracts
```

A page that you delete or no longer share is marked as gone after the next run. Nothing is deleted from the graph.

The container needs a way to the internet. The network in `compose.yaml` has none, so follow the comments there.

## Suggested links

After each ingest Housedex looks for items that name something in your graph, in any connected app. A payment called `Kitchen dishwasher` gets a proposed link to your dishwasher. It compares whole names, so give a thing the other names that you use for it as aliases, such as `Vaatwasser`. Nothing counts until you accept it, as [above](#decide-what-agents-propose), and a link that you reject does not come back. At most 30 wait at one time.

An item can only be linked to something that is in your graph. Start with the things that matter, or let a mapping propose them.

## Markdown exports

Housedex can read a folder with Markdown files, for example an export from Notion or Drive. Put the folder on the volume and set `connectors.vault.root` in `workspace.yaml`. Unlike the other connectors, this one keeps the words of each file in the graph, sorted and without their order, so that search finds them. Leave it off for text that you do not want there.

## Measured

`node container/measure.ts` measures an image, with the container limited to 2 processor cores and 2 GB of memory.

| | Target | Measured on December 24, 2026 |
| --- | --- | --- |
| First start, on an empty volume | None | 0.51 s |
| Later start, opening the database included | Under 2 s for the database alone | 0.30 s |
| Memory when idle, after the start | Under 300 MB | 112 MiB |
| Memory when idle, after 100 contexts | Under 300 MB | 149 MiB |

The machine was a cloud server with an Intel Xeon at 2.30 GHz. The graph was the fictional household, with 19 nodes and 17 links. That is much smaller than a real household's graph, and an old laptop or a small ARM board is slower, so measure again on your own device.

## Test the image

```sh
HOUSEDEX_IMAGE=housedex npx vitest run container
```

CI builds the image and runs these tests on both processor types. A tag `housedex-v<version>` does the same and then publishes it.
