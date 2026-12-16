# Minified copies of the JavaScript and stylesheets (#881). Nothing is bundled: each
# file keeps its name and imports. Output is the same for every platform, so this
# stage runs on the builder's own.
FROM --platform=$BUILDPLATFORM node:24-alpine AS minify
WORKDIR /minify
COPY tools/minify/package.json tools/minify/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tools/minify/minify.mjs ./
COPY src/ /app/src/
COPY styles.css styles-pages.css styles-csp-classes.css guide.css /app/
RUN node minify.mjs /app

FROM nginx:1.31-alpine AS production

# Pick up patched Alpine packages (CVEs get disclosed against the base image's
# packages faster than the nginx:1.29-alpine tag gets rebuilt)
RUN apk update && apk upgrade --no-cache

# Remove default nginx config and content
# Strip the 'user' directive from the main nginx.conf — it causes a warning
# (and will fatal-error on some setups) when the master process is non-root
# Replace pid location with /tmp (writable by non-root) instead of /run or /var/run
RUN rm /etc/nginx/conf.d/default.conf && \
    rm -rf /usr/share/nginx/html/* && \
    sed -i '/^user /d' /etc/nginx/nginx.conf && \
    sed -i 's|pid.*nginx\.pid|pid /tmp/nginx.pid|' /etc/nginx/nginx.conf

# Copy custom nginx config
COPY nginx.conf /etc/nginx/conf.d/myfinances.conf

# Copy application files
COPY index.html guide.html manifest.json sw.js env-config.js /usr/share/nginx/html/
COPY --from=minify /app/ /usr/share/nginx/html/
COPY icons/ /usr/share/nginx/html/icons/

# Optional self-hosted Google Analytics (#131): the base nginx image runs
# every executable script in /docker-entrypoint.d/ before starting nginx,
# which generates /tmp/env-config.js from GA_MEASUREMENT_ID (unset by default).
COPY docker-entrypoint.d/40-ga-env-config.sh /docker-entrypoint.d/40-ga-env-config.sh
RUN chmod +x /docker-entrypoint.d/40-ga-env-config.sh

# Set correct ownership and permissions
RUN chown -R nginx:nginx /usr/share/nginx/html && \
    chmod -R 755 /usr/share/nginx/html

# Pre-create nginx cache and runtime directories with correct ownership
# These are needed for nginx to run as non-root; they'll be mounted as tmpfs at runtime
RUN mkdir -p /var/cache/nginx/client_temp \
             /var/cache/nginx/proxy_temp \
             /var/cache/nginx/fastcgi_temp \
             /var/cache/nginx/uwsgi_temp \
             /var/cache/nginx/scgi_temp \
             /var/run/nginx && \
    chown -R nginx:nginx /var/cache/nginx /var/run/nginx && \
    chmod -R 755 /var/cache/nginx /var/run/nginx

# Run as non-root user
USER nginx

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:80/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
