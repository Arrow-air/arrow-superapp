FROM ghcr.io/tangency-labs/solidcraft-web:0.75.0@sha256:c01441fa15622c89c0df1818a43a975d22fd15758fbc17f8aca77cd9af98bf7f AS editor
FROM node:22-alpine
COPY --from=editor /srv/solidcraft/ /runtime/
COPY --chown=node:node scripts/ /service/scripts/
COPY --chown=node:node bridge.html /bridge.html
USER node
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=35s CMD node -e "fetch('http://127.0.0.1:8081/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node","/service/scripts/cad/stage/editor.mjs"]
