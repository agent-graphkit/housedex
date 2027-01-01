# Housedex in Home Assistant

A **Graph** tab for a Home Assistant dashboard, on a computer or a phone. It shows what Housedex knows and how it is linked. A Home Assistant administrator can also add and link things there, and accept or reject suggestions ([FEAT-084](https://github.com/agent-graphkit/graphkit/blob/main/blueprint/features/FEAT-084-housedex-graph-in-home-assistant.md), [FEAT-085](https://github.com/agent-graphkit/graphkit/blob/main/blueprint/features/FEAT-085-home-graph-explorer.md), [FEAT-091](https://github.com/agent-graphkit/graphkit/blob/main/blueprint/features/FEAT-091-change-and-approve-in-home-assistant.md)).

Home Assistant's server asks Housedex, and your browser asks Home Assistant. Housedex's token stays on the server. Everyone who can sign in to Home Assistant can see the graph.

## Set it up

You need Home Assistant 2026.12 or later and access to its configuration folder.

1. **Let Home Assistant reach Housedex.** Give Housedex a token and the name `housedex`, and put both containers on one private network: [Let another container call it](../container/README.md#let-another-container-call-it). Do not publish the port.
2. **Copy the component.** Unpack `housedex.zip` from the newest Housedex [release](https://github.com/agent-graphkit/housedex/releases) into `custom_components/housedex` in your Home Assistant configuration folder.

   From a checkout, build the drawing libraries first: run `npm ci && npm run build` in this folder, with Node.js 22.18 or later. Then copy `custom_components/housedex` from the repository root.
3. **Add the token** to `secrets.yaml`, as `housedex_token: <the token>`, and this to `configuration.yaml`:

   ```yaml
   housedex:
     url: http://housedex:7421
     token: !secret housedex_token
   ```

4. **Restart** Home Assistant.
5. **Add the tab** to your dashboard, as one more item under `views:`. The type `panel` makes it fill the screen:

   ```yaml
   - title: Graph
     path: graph
     icon: mdi:graph-outline
     type: panel
     cards:
       - type: custom:housedex-graph-card
   ```

To update, replace that folder with the new one, and restart Home Assistant. Update Housedex first: this version needs a Housedex that uses GraphKit 0.3.0 or later.

## What you see

- **Whole home** shows everything, in 3D, in layers or flat, by room or by domain. Drag to turn or move, scroll or pinch to zoom, and select a thing for its details.
- **One thing** shows one item as a card, with what belongs to it.
- **List** shows the same items as text.
- **Filters** narrow all three. Pick nothing to see everything. The buttons above the drawing are ready-made filters.
- **How is it linked to…**, in the details, shows the way from one thing to another.
- **Not linked yet** is what an import found and nothing links to. Devices are in their room, as in Home Assistant. These are not links in Housedex.

## Change it

You need to be an administrator of Home Assistant, and signed in. A long-lived access token can only read.

- **Make this a thing:** open an imported item, such as a manual, and give it a name, a kind and a room.
- **Add** starts with nothing but a name.
- **Link to…** links two items. The cross next to a link removes it.
- **Rename** and **Remove** are at the bottom of the details. Remove takes a thing out of the graph. The file, page or device stays where it is.
- **To approve** holds what your assistant and your connected apps suggest. Nothing there counts until you accept it. A change to a text, such as the page about an appliance, shows the text now and the new text with the changed words marked. For a page in another app, an agent makes the change after you accept it.

What you do yourself counts at once. There is no undo, but you can link and add again.

## When it says that the graph can't be shown

| Message | What to check |
| --- | --- |
| Home Assistant cannot reach Housedex | Is it running, on the same network, and with `HOUSEDEX_HOSTS` set? |
| Housedex refused Home Assistant's token or address | Is the token the same on both sides? Is the name in `url` one of `HOUSEDEX_HOSTS`? |
| Home Assistant has not loaded the Housedex component | Is `housedex:` in `configuration.yaml`, and was Home Assistant restarted? |
| The drawing can't start here | Did you build the libraries, if you copied from a checkout (step 2)? Does the browser support WebGL? |

## Working on it

The card is plain JavaScript that Home Assistant serves as it is. Only the libraries in `frontend/lib/` are built (`build.ts`), and they are not in Git. About 450 KB loads when the tab first opens and 600 KB more for the cards ([licenses](THIRD-PARTY-NOTICES.md)).

| File in `frontend/` | What |
| --- | --- |
| `graph.js` | Decides what shows: rooms, filters, groups, ways. Has the tests (`npx vitest run home-assistant`) |
| `space.js` | The whole home, with 3d-force-graph |
| `cards.js` | One thing, with React Flow and ELK.js |
| `edit.js` | Decides what can be added and linked, and says what waits. Has tests too |
| `words.js` | Finds the words that differ between an old and a new text |
| `card.js`, `style.js` | The card around them |

The drawing and the Python side have no automated test: try a change in a real Home Assistant.
