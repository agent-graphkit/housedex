# syntax=docker/dockerfile:1
# The Life Hub's container image (FEAT-082). Build it from the repository root:
#   docker build --file apps/lifehub/container/Dockerfile --tag lifehub .
# It builds on 64-bit Intel/AMD and 64-bit ARM, each on its own kind of machine.

# The full image, because it has the certificates for downloads and the OpenSSL that the database needs.
FROM node:26-bookworm AS build
WORKDIR /repo
COPY . .
# Behind a proxy that signs traffic itself, pass its certificates: --secret id=ca_bundle,src=<file>.
RUN --mount=type=secret,id=ca_bundle \
    if [ -f /run/secrets/ca_bundle ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca_bundle SSL_CERT_FILE=/run/secrets/ca_bundle; fi; \
    npm ci --no-audit --no-fund && node apps/lifehub/container/build.ts /app
RUN mkdir /openssl && cp /usr/lib/*-linux-gnu/libssl.so.3 /usr/lib/*-linux-gnu/libcrypto.so.3 /openssl/

FROM node:26-bookworm-slim
LABEL org.opencontainers.image.title="Life Hub" \
      org.opencontainers.image.source="https://github.com/agent-graphkit/graphkit" \
      org.opencontainers.image.licenses="MIT"
ENV NODE_ENV=production \
    CAI_WORKSPACE=/data \
    CAI_LBUG_EXTENSION_DIR=/app/extensions
COPY --from=build /app /app
COPY --from=build /openssl /usr/local/lib/
RUN ldconfig \
 && chmod 755 /app/dist/*.js \
 && ln -s /app/dist/lifehub.js /usr/local/bin/lifehub \
 && ln -s /app/dist/lifehub-mcp.js /usr/local/bin/lifehub-mcp \
 && install --directory --owner=node --group=node /data
USER node
WORKDIR /data
VOLUME /data
EXPOSE 7421
HEALTHCHECK --interval=60s --timeout=10s --start-period=60s --start-interval=1s CMD ["node", "/app/dist/healthcheck.js"]
CMD ["node", "/app/dist/lifehub.js", "serve"]
