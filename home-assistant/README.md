# The Life Hub in Home Assistant

A **Graph** tab for a Home Assistant dashboard, on a computer or a phone. It shows what the Life Hub knows and how it is linked, and it changes nothing ([FEAT-084](../../../blueprint/features/FEAT-084-life-hub-graph-in-home-assistant.md), [FEAT-085](../../../blueprint/features/FEAT-085-home-graph-explorer.md)).

Home Assistant's server asks the Life Hub, and your browser asks Home Assistant. The Life Hub's token stays on the server. Everyone who can sign in to Home Assistant can see the graph.

## Set it up

You need Home Assistant 2026.12 or later and access to its configuration folder.

1. **Let Home Assistant reach the Life Hub.** Give the Life Hub a token and the name `lifehub`, and put both containers on one private network: [Let another container call it](../container/README.md#let-another-container-call-it). Do not publish the port.
2. **Build the drawing libraries and copy the component.** In this folder, with Node.js 22.18 or later:

   ```sh
   npm ci && npm run build
   ```

   Then copy `custom_components/lifehub` to the `custom_components` folder of your Home Assistant configuration.
3. **Add the token** to `secrets.yaml`, as `lifehub_token: <the token>`, and this to `configuration.yaml`:

   ```yaml
   lifehub:
     url: http://lifehub:7421
     token: !secret lifehub_token
   ```

4. **Restart** Home Assistant.
5. **Add the tab** to your dashboard, as one more item under `views:`. The type `panel` makes it fill the screen:

   ```yaml
   - title: Graph
     path: graph
     icon: mdi:graph-outline
     type: panel
     cards:
       - type: custom:lifehub-graph-card
   ```

To update, build and copy again, and restart Home Assistant.

## What you see

- **Whole home** shows everything, in 3D, in layers or flat, by room or by domain. Drag to turn or move, scroll or pinch to zoom, and select a thing for its details.
- **One thing** shows one item as a card, with what belongs to it.
- **List** shows the same items as text.
- **Filters** narrow all three. Pick nothing to see everything. The buttons above the drawing are ready-made filters.
- **How is it linked to…**, in the details, shows the way from one thing to another.
- **Not linked yet** is what an import found and nothing links to. Devices are in their room, as in Home Assistant. These are not links in the Life Hub.

## When it says that the graph can't be shown

| Message | What to check |
| --- | --- |
| Home Assistant cannot reach the Life Hub | Is it running, on the same network, and with `LIFEHUB_HOSTS` set? |
| The Life Hub refused Home Assistant's token or address | Is the token the same on both sides? Is the name in `url` one of `LIFEHUB_HOSTS`? |
| Home Assistant has not loaded the Life Hub component | Is `lifehub:` in `configuration.yaml`, and was Home Assistant restarted? |
| The drawing can't start here | Did you build the libraries before copying (step 2)? Does the browser support WebGL? |

## Working on it

The card is plain JavaScript that Home Assistant serves as it is. Only the libraries in `frontend/lib/` are built (`build.ts`), and they are not in Git. About 450 KB loads when the tab first opens and 600 KB more for the cards ([licenses](THIRD-PARTY-NOTICES.md)).

| File in `frontend/` | What |
| --- | --- |
| `graph.js` | Decides what shows: rooms, filters, groups, ways. Has the tests (`npx vitest run apps/lifehub/home-assistant`) |
| `space.js` | The whole home, with 3d-force-graph |
| `cards.js` | One thing, with React Flow and ELK.js |
| `card.js`, `style.js` | The card around them |

The drawing and the Python side have no automated test: try a change in a real Home Assistant.
