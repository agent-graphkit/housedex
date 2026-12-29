# Housedex for Home Assistant

A **Graph** tab for your dashboard. It shows what your household owns, where it is, which papers belong to it, and how it is all linked. The graph itself lives in Housedex, a small server on your own hardware.

Each release fills this repository, so changes made here are overwritten.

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

2. **Add this repository to HACS:** open the menu, choose **Custom repositories**, enter `agent-graphkit/housedex-home-assistant` with the type **Integration**, and download **Housedex**.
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
