FROM ghcr.io/tangency-labs/solidcraft-web:0.78.0@sha256:4be0b520f0210d21ba3abc1e35ba4df01ba588caf3b50d2874efe28535eb10c5 AS editor
FROM node:22-alpine
COPY --from=editor /srv/solidcraft/ /runtime/
COPY --chown=node:node scripts/ /service/scripts/
COPY --chown=node:node bridge.html /bridge.html
USER node
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=35s CMD node -e "fetch('http://127.0.0.1:8081/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node","/service/scripts/cad/stage/editor.mjs"]
