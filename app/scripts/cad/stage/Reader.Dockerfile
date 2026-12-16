FROM node:22-alpine
COPY --chown=node:node scripts/ /service/scripts/
USER node
EXPOSE 8082
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:8082/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node","/service/scripts/cad/reader.mjs"]
