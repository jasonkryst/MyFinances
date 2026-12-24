FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY --chown=node:node server/. .
# server/src/sanitizers/index.js re-exports the frontend's sanitizers.js
# and utils.js by relative path (../../../src/...) rather than duplicating
# validation logic. The build context is the repo root specifically so
# this directory is available to copy -- it must land at /src to match
# that relative path from /app/src/sanitizers/index.js.
COPY --chown=node:node src /src
COPY server/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
# Credentials arrive as environment variables (POSTGRES_PASSWORD, SMTP_PASSWORD; 8.0.0).
# #934: the attachments volume's mount point. A new named volume copies this
# directory's owner, so the server (node) can write to it.
RUN mkdir -p /data/attachments && chown node:node /data/attachments && chmod 700 /data/attachments
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:4000/health || exit 1
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "src/index.js"]