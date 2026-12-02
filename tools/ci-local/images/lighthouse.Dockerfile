# Lighthouse CI image for tools/ci-local.sh (#767): the workflow's Node version, Google Chrome
# stable (what CI's setup-chrome step provides), and socat (the runner relays localhost:32900 to
# the stack's nginx so lighthouserc.json works unchanged). Built on first use and cached.
ARG NODE_VERSION=26
FROM node:${NODE_VERSION}
RUN apt-get update \
    && apt-get install -y --no-install-recommends socat curl gnupg ca-certificates \
    && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
    && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends google-chrome-stable \
    && rm -rf /var/lib/apt/lists/*
ENV CHROME_PATH=/usr/bin/google-chrome-stable
WORKDIR /repo
# One-shot tool container (a test or audit run), so there is nothing to health-check.
HEALTHCHECK NONE
USER node
