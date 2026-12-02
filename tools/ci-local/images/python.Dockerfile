# Playwright test image for tools/ci-local.sh (#767): the Python version from ci.yml, the pinned
# tests/requirements.txt, Chromium with its system libraries, and socat (the runner relays
# localhost:32900 to the stack's nginx so tests see the same address as in CI).
# Built on first use and cached (the tag includes the Python version and a hash of requirements.txt).
ARG PYTHON_VERSION=3.14
FROM python:${PYTHON_VERSION}-slim
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY requirements.txt /tmp/requirements.txt
RUN apt-get update \
    && apt-get install -y --no-install-recommends socat curl ca-certificates git libatomic1 \
    && rm -rf /var/lib/apt/lists/* \
    && pip install -r /tmp/requirements.txt \
    && playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
RUN useradd --create-home --uid 1000 ci
# One-shot tool container (a test or audit run), so there is nothing to health-check.
HEALTHCHECK NONE
USER ci
