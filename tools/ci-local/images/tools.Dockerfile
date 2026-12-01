# Workflow-reader image for tools/ci-local.sh (#767): Node plus js-yaml, so the host needs no Node.
# Built on first use and cached (the tag includes the Node and js-yaml versions and a Dockerfile hash).
ARG NODE_VERSION=26
FROM node:${NODE_VERSION}-slim
ARG JS_YAML_VERSION
WORKDIR /tool
RUN npm install --no-save --no-audit --no-fund js-yaml@${JS_YAML_VERSION}
ENV NODE_PATH=/tool/node_modules
# One-shot tool container: it reads files and exits, so there is nothing to health-check.
HEALTHCHECK NONE
USER node
