FROM ghcr.io/tangency-labs/solidcraft-web:0.65.0@sha256:184e6c674dbfa8e6d13c5bfbcc77df42b09649eeb82577121bf0a82aa71d9927 AS editor
FROM node:22-alpine
COPY --from=editor /srv/solidcraft/ /runtime/
COPY --chown=node:node scripts/ /service/scripts/
COPY --chown=node:node bridge.html /bridge.html
USER node
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=35s CMD node -e "fetch('http://127.0.0.1:8081/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node","/service/scripts/cad/stage/editor.mjs"]
