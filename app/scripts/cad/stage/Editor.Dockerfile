FROM ghcr.io/tangency-labs/solidcraft-web:0.80.0@sha256:d595d7035b1f49e2d85953b07e36bb12ba9162f4318f7514998d950db1f78148 AS editor
FROM node:22-alpine
COPY --from=editor /srv/solidcraft/ /runtime/
COPY --chown=node:node scripts/ /service/scripts/
COPY --chown=node:node bridge.html /bridge.html
USER node
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=35s CMD node -e "fetch('http://127.0.0.1:8081/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node","/service/scripts/cad/stage/editor.mjs"]
