# The Life Hub in Home Assistant

A **Graph** tab for a Home Assistant dashboard, on a computer or a phone. It shows what the Life Hub knows and how it is linked, and it changes nothing ([FEAT-084](../../../blueprint/features/FEAT-084-life-hub-graph-in-home-assistant.md)).

Home Assistant's server asks the Life Hub, and your browser asks Home Assistant. The Life Hub's token stays on the server. Everyone who can sign in to Home Assistant can see the graph.

## Set it up

You need Home Assistant 2026.12 or later and access to its configuration folder.

1. **Let Home Assistant reach the Life Hub.** Give the Life Hub a token and the name `lifehub`, and put both containers on one private network: [Let another container call it](../container/README.md#let-another-container-call-it). Do not publish the port.
2. **Copy** `custom_components/lifehub` to the `custom_components` folder of your Home Assistant configuration.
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

To update, copy the folder again and restart Home Assistant.

## What you see

- **Your domains**, with the number of things in each. Select one to go there, or a thing to see its links.
- **Not linked yet**: what an import found and nothing links to. Devices are arranged by room, as in Home Assistant. These are not links in the Life Hub.
- **List** shows the same items as text, and **Find anything** searches them.

## When it says that the graph can't be shown

| Message | What to check |
| --- | --- |
| Home Assistant cannot reach the Life Hub | Is it running, on the same network, and with `LIFEHUB_HOSTS` set? |
| The Life Hub refused Home Assistant's token or address | Is the token the same on both sides? Is the name in `url` one of `LIFEHUB_HOSTS`? |
| Home Assistant has not loaded the Life Hub component | Is `lifehub:` in `configuration.yaml`, and was Home Assistant restarted? |

## Working on it

The card is plain JavaScript without a build step. `graph.js` decides what shows and where, and has the tests (`npx vitest run apps/lifehub/home-assistant`). `card.js` draws it. The Python side has no automated test: try a change in a real Home Assistant.
