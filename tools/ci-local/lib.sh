#!/usr/bin/env bash
# Local CI runner library (#767). Sourced by tools/ci-local.sh; tests/unit/ciLocalCli.test.js
# also sources it directly to test cleanup without Docker.
#
# Conventions: RUN_DIR is the run's state directory (git-ignored .ci-local/<run id>/); everything
# the run creates in Docker (compose projects, volumes, networks, images) is registered under
# $RUN_DIR/registry/<kind> so cleanup_run can remove it on exit, success or not.

KEEP="${KEEP:-0}"

usage_error() {
    echo "ci-local: $1" >&2
    echo "Try: tools/ci-local.sh --help" >&2
    exit 2
}

# --- host paths ----------------------------------------------------------------------------------

# The path Docker needs for a bind mount: the Windows form under Git Bash (pwd -W), else as is.
host_path() {
    local dir="$1"
    if (cd "$dir" 2>/dev/null && pwd -W >/dev/null 2>&1); then
        (cd "$dir" && pwd -W)
    else
        (cd "$dir" && pwd)
    fi
}

# --- registry and cleanup ------------------------------------------------------------------------

register() {
    local kind="$1" name="$2"
    mkdir -p "$RUN_DIR/registry"
    echo "$name" >> "$RUN_DIR/registry/$kind"
}
register_project() { register projects "$1"; }
register_volume()  { register volumes "$1"; }
register_network() { register networks "$1"; }
register_image()   { register images "$1"; }

# Removes everything registered, in dependency order (projects, volumes, networks, images). A
# failing removal is reported and does not stop the rest. Idempotent: each registry file is
# consumed, so a second call has nothing to do.
cleanup_run() {
    local reg="${RUN_DIR:-}/registry" total=0 kind name
    if [ -z "${RUN_DIR:-}" ] || [ ! -d "$reg" ]; then
        echo "cleanup: nothing to remove"
        return 0
    fi
    for kind in projects volumes networks images; do
        [ -s "$reg/$kind" ] && total=$((total + $(wc -l < "$reg/$kind")))
    done
    if [ "$total" -eq 0 ]; then
        echo "cleanup: nothing to remove"
        return 0
    fi
    if [ "${KEEP:-0}" = "1" ]; then
        echo "cleanup: --keep, leaving $total resource(s); registry in $reg"
        return 0
    fi
    for kind in projects volumes networks images; do
        [ -s "$reg/$kind" ] || continue
        while IFS= read -r name; do
            [ -n "$name" ] || continue
            case "$kind" in
                projects) docker compose -p "$name" down -v --remove-orphans || echo "cleanup: could not remove project $name" >&2 ;;
                volumes)  docker volume rm "$name" || echo "cleanup: could not remove volume $name" >&2 ;;
                networks) docker network rm "$name" || echo "cleanup: could not remove network $name" >&2 ;;
                images)   docker rmi "$name" || echo "cleanup: could not remove image $name" >&2 ;;
            esac
        done < "$reg/$kind"
        : > "$reg/$kind"
    done
    echo "cleanup: removed $total resource(s)"
}

# --- reading the workflow ------------------------------------------------------------------------

# A value from ci.yml without parsing YAML (used only to pick the tools image's Node version).
ci_first_value() {
    sed -n "s/^[[:space:]]*$1:[[:space:]]*\"\{0,1\}\([^\"[:space:]]*\)\"\{0,1\}.*/\1/p" "$REPO/.github/workflows/ci.yml" | head -n 1
}

TOOLS_IMAGE=""
ensure_tools_image() {
    [ -n "$TOOLS_IMAGE" ] && return 0
    local node_ver js_yaml tag
    node_ver="$(ci_first_value node-version)"; node_ver="${node_ver:-26}"
    js_yaml="$(sed -n 's/.*"js-yaml":[[:space:]]*"\([^"]*\)".*/\1/p' "$REPO/package.json" | head -n 1)"
    [ -n "$js_yaml" ] || { echo "ci-local: js-yaml is not in package.json" >&2; exit 1; }
    tag="ci-local-tools:node${node_ver}-yaml${js_yaml}"
    if ! docker image inspect "$tag" >/dev/null 2>&1; then
        echo "ci-local: building the workflow-reader image $tag (first run only)" >&2
        local ctx
        ctx="$(host_path "$REPO/tools/ci-local/images")"
        docker build -q -t "$tag" --build-arg "NODE_VERSION=$node_ver" --build-arg "JS_YAML_VERSION=$js_yaml" \
            -f "$ctx/tools.Dockerfile" "$ctx" >/dev/null
    fi
    TOOLS_IMAGE="$tag"
}

# parse_workflow ARGS...: runs tools/ci-local/parseWorkflow.cjs against ci.yml. In a container by
# default (the host needs no Node); CI_LOCAL_NODE=node runs it on the local Node instead (used by
# the unit tests and by hosts that already have Node and the dev dependencies).
parse_workflow() {
    if [ -n "${CI_LOCAL_NODE:-}" ]; then
        (cd "$REPO" && "$CI_LOCAL_NODE" tools/ci-local/parseWorkflow.cjs .github/workflows/ci.yml "$@")
    else
        ensure_tools_image
        docker run --rm -v "$(host_path "$REPO"):/repo:ro" -w /repo -e NODE_PATH=/tool/node_modules \
            "$TOOLS_IMAGE" node tools/ci-local/parseWorkflow.cjs .github/workflows/ci.yml "$@"
    fi
}

# emit_job NAME: writes the job's steps under $RUN_DIR/jobs/NAME (see emitJob in parseWorkflow.cjs).
emit_job() {
    local job="$1"
    mkdir -p "$RUN_DIR/jobs/$job"
    if [ -n "${CI_LOCAL_NODE:-}" ]; then
        (cd "$REPO" && "$CI_LOCAL_NODE" tools/ci-local/parseWorkflow.cjs .github/workflows/ci.yml --emit-job "$job" "$RUN_DIR/jobs/$job")
    else
        ensure_tools_image
        docker run --rm -v "$(host_path "$REPO"):/repo:ro" -v "$(host_path "$RUN_DIR"):/run-dir" -w /repo \
            -e NODE_PATH=/tool/node_modules "$TOOLS_IMAGE" \
            node tools/ci-local/parseWorkflow.cjs .github/workflows/ci.yml --emit-job "$job" "/run-dir/jobs/$job"
    fi
}

# --- results -------------------------------------------------------------------------------------

RESULT_JOBS=()
RESULT_STATUS=()
RESULT_SECONDS=()
RESULT_NOTE=()

record_result() { # job status seconds note
    RESULT_JOBS+=("$1"); RESULT_STATUS+=("$2"); RESULT_SECONDS+=("$3"); RESULT_NOTE+=("${4:-}")
}

print_summary() {
    local i total=0
    echo
    echo "Summary"
    printf '%-24s %-26s %7s  %s\n' "job" "result" "seconds" "log / note"
    for i in "${!RESULT_JOBS[@]}"; do
        printf '%-24s %-26s %7s  %s\n' "${RESULT_JOBS[$i]}" "${RESULT_STATUS[$i]}" "${RESULT_SECONDS[$i]}" "${RESULT_NOTE[$i]}"
        total=$((total + RESULT_SECONDS[i]))
    done
    echo "total: ${total}s across ${#RESULT_JOBS[@]} job(s)"
}

# Exit code: 0 when every selected job passed (or was a dry run / skipped with a reason), 1 on any
# FAIL or CANNOT RUN. A job that could not run is never reported as green.
summary_exit_code() {
    local s
    for s in "${RESULT_STATUS[@]}"; do
        case "$s" in
            FAIL*|"CANNOT RUN"*) return 1 ;;
        esac
    done
    return 0
}
