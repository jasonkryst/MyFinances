#!/usr/bin/env bash
# Runtime check for the CSP's Google Analytics hosts (#758), run by CI's
# docker-build job against the image it just built. The static tests simulate
# nginx's variables and sub_filter; this runs the real image both ways:
#   GA_MEASUREMENT_ID unset -> neither the header nor the <meta> CSP names a Google host
#   GA_MEASUREMENT_ID set   -> both name exactly the two GA hosts, and agree
# Usage: tools/check-csp-ga.sh [image]   (default myfinances:ci)
set -euo pipefail

IMAGE="${1:-myfinances:ci}"
PREFIX="csp-ga-check-$$"
SCRIPT_HOST="https://www.googletagmanager.com"
CONNECT_HOST="https://www.google-analytics.com"

cleanup() { docker rm -f "${PREFIX}-off" "${PREFIX}-on" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() {
    echo "::error::CSP GA check failed: $1"
    docker logs --tail 30 "${PREFIX}-off" 2>&1 || true
    docker logs --tail 30 "${PREFIX}-on" 2>&1 || true
    exit 1
}

# Same container settings as docker-compose.yml's myfinances service.
start() {
    local name="$1" ga="$2"
    docker run -d --name "$name" -P --read-only \
        --tmpfs /tmp --tmpfs /var/cache/nginx:uid=101,gid=101 --tmpfs /var/run:uid=101,gid=101 \
        --cap-drop ALL --cap-add CHOWN --cap-add SETUID --cap-add SETGID --cap-add NET_BIND_SERVICE \
        --security-opt no-new-privileges:true \
        -e "GA_MEASUREMENT_ID=$ga" "$IMAGE" >/dev/null
}

port_of() { docker port "$1" 80/tcp | head -n1 | sed 's/.*://'; }

wait_ready() {
    local url="$1" i
    for i in $(seq 1 30); do
        curl -fs "$url" >/dev/null && return 0
        sleep 1
    done
    fail "$url did not come up"
}

# $1 = base url, $2 = expected ("absent" | "present")
check() {
    local base="$1" want="$2" path headers body meta
    for path in / /index.html /some/deep/link /guide.html /env-config.js; do
        headers=$(curl -fsS -D - "$base$path" | tr -d '\r' | grep -i '^content-security-policy:') \
            || fail "no CSP header on $path"
        if [ "$want" = absent ]; then
            if grep -qi google <<< "$headers"; then fail "header on $path names a Google host with GA off: $headers"; fi
        else
            grep -q "script-src [^;]*$SCRIPT_HOST" <<< "$headers" || fail "header on $path lacks $SCRIPT_HOST"
            grep -q "connect-src [^;]*$CONNECT_HOST" <<< "$headers" || fail "header on $path lacks $CONNECT_HOST"
        fi
    done
    for path in / /some/deep/link; do
        body=$(curl -fsS "$base$path")
        meta=$(echo "$body" | grep -o '<meta http-equiv="Content-Security-Policy"[^>]*>') || fail "no CSP meta on $path"
        if [ "$want" = absent ]; then
            if grep -qi google <<< "$meta"; then fail "meta on $path names a Google host with GA off: $meta"; fi
        else
            grep -q "script-src [^;]*$SCRIPT_HOST" <<< "$meta" || fail "meta on $path lacks $SCRIPT_HOST"
            grep -q "connect-src [^;]*$CONNECT_HOST" <<< "$meta" || fail "meta on $path lacks $CONNECT_HOST"
        fi
    done
}

start "${PREFIX}-off" ""
start "${PREFIX}-on" "G-CSPCHECK1"
OFF="http://127.0.0.1:$(port_of "${PREFIX}-off")"
ON="http://127.0.0.1:$(port_of "${PREFIX}-on")"
wait_ready "$OFF/"
wait_ready "$ON/"

check "$OFF" absent
check "$ON" present
# A malformed id must not widen the policy either.
cleanup
start "${PREFIX}-off" 'G-1";x'
BAD="http://127.0.0.1:$(port_of "${PREFIX}-off")"
wait_ready "$BAD/"
check "$BAD" absent

echo "CSP GA check passed: Google hosts absent with GA off or an invalid id, present with GA on."
