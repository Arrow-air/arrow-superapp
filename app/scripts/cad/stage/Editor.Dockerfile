FROM ghcr.io/tangency-labs/solidcraft-web:0.68.0@sha256:d9e1fa197ea1da5ef1bbb76598c9d0dd9864e89859f250e0fd0a39738fd0f862 AS editor
FROM node:22-alpine
COPY --from=editor /srv/solidcraft/ /runtime/
COPY --chown=node:node scripts/ /service/scripts/
COPY --chown=node:node bridge.html /bridge.html
USER node
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=35s CMD node -e "fetch('http://127.0.0.1:8081/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node","/service/scripts/cad/stage/editor.mjs"]
