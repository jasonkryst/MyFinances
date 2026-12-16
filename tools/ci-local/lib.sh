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
register_container() { register containers "$1"; }
register_project() { register projects "$1"; }
register_volume()  { register volumes "$1"; }
register_network() { register networks "$1"; }
register_image()   { register images "$1"; }

# Removes everything registered, in dependency order (projects, volumes, networks, images). A
# failing removal is reported and does not stop the rest. Idempotent: each registry file is
# consumed, so a second call has nothing to do.
cleanup_run() {
    local reg="${RUN_DIR:-}/registry" total=0 kind name stray
    if [ -z "${RUN_DIR:-}" ] || [ ! -d "$reg" ]; then
        echo "cleanup: nothing to remove"
        return 0
    fi
    # Step containers are anonymous (docker run --rm): sweep everything this run labelled, so a
    # Ctrl-C or kill cannot leave one behind that the registry does not know.
    if [ "${KEEP:-0}" != "1" ] && [ -n "${RUN_ID:-}" ]; then
        for stray in $(docker ps -aq --filter "label=ci-local.run=$RUN_ID"); do
            docker rm -f "$stray" >/dev/null || echo "cleanup: could not remove container $stray" >&2
        done
    fi
    for kind in containers projects volumes networks images; do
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
    for kind in containers projects volumes networks images; do
        [ -s "$reg/$kind" ] || continue
        while IFS= read -r name; do
            [ -n "$name" ] || continue
            case "$kind" in
                # A job removes its own resources when it finishes (teardown_job), so most are
                # already gone by now: only remove what still exists, and stay quiet about the rest.
                containers) ! docker container inspect "$name" >/dev/null 2>&1 || docker rm -f "$name" || echo "cleanup: could not remove container $name" >&2 ;;
                projects) docker compose -p "$name" down -v --remove-orphans || echo "cleanup: could not remove project $name" >&2 ;;
                volumes)  ! docker volume inspect "$name" >/dev/null 2>&1 || docker volume rm "$name" || echo "cleanup: could not remove volume $name" >&2 ;;
                networks) ! docker network inspect "$name" >/dev/null 2>&1 || docker network rm "$name" || echo "cleanup: could not remove network $name" >&2 ;;
                images)   ! docker image inspect "$name" >/dev/null 2>&1 || docker rmi "$name" || echo "cleanup: could not remove image $name" >&2 ;;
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
    tag="ci-local-tools:node${node_ver}-yaml${js_yaml}-$(sha256sum "$REPO/tools/ci-local/images/tools.Dockerfile" | cut -c1-8)"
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

# --- images, override and repo copy (Task 4) ------------------------------------------------------

# gen_override [--mailpit]: writes the run's compose override into $RUN_DIR/override.yml (and with
# --mailpit also $RUN_DIR/override-mailpit.yml). Generated by genOverride.cjs in the tools image.
validate_run_id() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,60}$ ]]; }

# gen_override [--mailpit]: fails (and leaves no file) when the override cannot be generated or
# lacks the reset markers. An empty override would let `docker compose build` retag the
# developer's own myfinances images and publish their ports, so it is never accepted.
gen_override() {
    local flag="${1:-}" out="$RUN_DIR/override.yml" tmp
    [ "$flag" = "--mailpit" ] && out="$RUN_DIR/override-mailpit.yml"
    tmp="$out.tmp"
    rm -f "$out" "$tmp"
    validate_run_id "$RUN_ID" || { echo "ci-local: invalid run id: $RUN_ID" >&2; return 1; }
    if [ -n "${CI_LOCAL_NODE:-}" ]; then
        (cd "$REPO" && "$CI_LOCAL_NODE" tools/ci-local/genOverride.cjs "$RUN_ID" $flag > "$tmp") || true
    else
        ensure_tools_image
        docker run --rm -v "$(host_path "$REPO"):/repo:ro" -w /repo "$TOOLS_IMAGE" \
            node tools/ci-local/genOverride.cjs "$RUN_ID" $flag > "$tmp" || true
    fi
    if [ ! -s "$tmp" ] || ! grep -q '!reset' "$tmp"; then
        rm -f "$tmp"
        echo "ci-local: could not generate the compose override" >&2
        return 1
    fi
    mv "$tmp" "$out"
}

# compose_files [--mailpit]: the -f arguments for this run, as a list on stdout (one per line).
compose_file_args() {
    local tree; tree="$(host_path "$RUN_DIR/tree")"
    printf '%s\n' -f "$tree/docker-compose.yml"
    if [ "${1:-}" = "--mailpit" ]; then
        printf '%s\n' -f "$tree/docker-compose.mailpit.yml" -f "$(host_path "$RUN_DIR")/override-mailpit.yml"
    else
        printf '%s\n' -f "$(host_path "$RUN_DIR")/override.yml"
    fi
}

# Labels every container, volume and network this run creates, so cleanup can find strays.
LABEL=()
init_labels() { LABEL=(--label "ci-local.run=$RUN_ID"); }

# write_stack_env: the stack's variables, in the run tree's .env. Compose reads only this file, so
# the developer's own .env (SMTP credentials, analytics id, ...) can never reach a test stack: CI
# writes a .env holding just the database password, and the start-stack action adds its two settings.
write_stack_env() {
    mkdir -p "$RUN_DIR/tree"
    { echo "POSTGRES_PASSWORD=$CI_LOCAL_DB_PASSWORD"; env_cjs --stack; } > "$RUN_DIR/tree/.env"
}

# prepare_tree: an LF copy of the compose files (and server/scripts, which the backup image
# copies in at build time), taken from the repo volume.
prepare_tree() {
    [ -f "$RUN_DIR/tree/.prepared" ] && return 0
    make_repo_volume
    mkdir -p "$RUN_DIR/tree"
    docker run --rm "${LABEL[@]+"${LABEL[@]}"}" -v "$REPO_VOLUME:/repo:ro" alpine:3 \
        tar -C /repo -cf - docker-compose.yml docker-compose.mailpit.yml server/scripts \
        | tar -xf - -C "$RUN_DIR/tree" || { echo "ci-local: could not prepare the compose tree" >&2; return 1; }
    write_stack_env
    : > "$RUN_DIR/tree/.prepared"
}

# build_images: builds the nginx, server and backup images once per run, tagged
# ci-local-<run>-web, -server and -backup (the override renames the repo's myfinances:latest /
# myfinances-server:latest / myfinances-backup:latest, so the developer's own images are never
# touched). The tags are registered for cleanup.
build_images() {
    local repo tags_web tags_server tags_backup
    repo="$(host_path "$REPO")"
    tags_web="ci-local-$(echo "$RUN_ID" | tr 'A-Z' 'a-z')-web"
    tags_server="ci-local-$(echo "$RUN_ID" | tr 'A-Z' 'a-z')-server"
    tags_backup="ci-local-$(echo "$RUN_ID" | tr 'A-Z' 'a-z')-backup"
    gen_override || return 1
    write_stack_env
    register_image "$tags_web"; register_image "$tags_server"; register_image "$tags_backup"
    echo "ci-local: building images $tags_web, $tags_server and $tags_backup"
    docker compose -p "cil-build-$(echo "$RUN_ID" | tr 'A-Z' 'a-z')" --env-file "$(host_path "$RUN_DIR/tree")/.env" \
        --project-directory "$repo" -f "$repo/docker-compose.yml" -f "$repo/docker-compose.build.yml" -f "$(host_path "$RUN_DIR")/override.yml" \
        build myfinances server backup
}

# job_volume JOB: this job's own writable copy of the repo volume. Jobs that overlap must not share
# one (npm ci rewrites node_modules, tar would read a changing tree); a copy also starts each job
# from a clean tree, like a fresh CI checkout. Sets JOB_VOLUME.
JOB_VOLUME=""
job_volume() {
    local v="ci-local-$(_slug "$RUN_ID")-$(_slug "$1")-work"
    register_volume "$v"
    docker volume create "${LABEL[@]+"${LABEL[@]}"}" "$v" >/dev/null || return 1
    docker run --rm "${LABEL[@]+"${LABEL[@]}"}" -v "$REPO_VOLUME:/from:ro" -v "$v:/to" alpine:3 sh -c 'cp -a /from/. /to/ && chown -R 1000:1000 /to' >/dev/null \
        || { echo "ci-local: could not copy the repo into $v" >&2; return 1; }
    JOB_VOLUME="$v"
}

# make_repo_volume: copies the working tree (tracked and untracked, not ignored: git ls-files -co
# --exclude-standard) into a run-scoped volume, with text files normalised to LF, so containers run
# against the files as CI would check them out. No bind mount of the host path (Windows file
# sharing is slow and CRLF would leak into container scripts). Files .gitattributes marks `-text`
# keep their bytes, and the git index comes along (no history), so a test can ask git for a file's
# mode: on a Windows checkout the index is the only place that has it (#876).
REPO_VOLUME=""
make_repo_volume() {
    [ -n "$REPO_VOLUME" ] && return 0
    REPO_VOLUME="ci-local-$(echo "$RUN_ID" | tr 'A-Z' 'a-z')-repo"
    register_volume "$REPO_VOLUME"
    docker volume create "${LABEL[@]+"${LABEL[@]}"}" "$REPO_VOLUME" >/dev/null
    echo "ci-local: copying the working tree into volume $REPO_VOLUME"
    (cd "$REPO" && git ls-files -co --exclude-standard -z | tar --null -T - -cf -) \
        | docker run --rm -i "${LABEL[@]+"${LABEL[@]}"}" -v "$REPO_VOLUME:/repo" alpine:3 sh -c \
            'tar -xf - -C /repo && find /repo -type f -exec sh -c "for f; do grep -Iq . \"\$f\" 2>/dev/null && sed -i \"s/\r\$//\" \"\$f\"; done" _ {} +' || return 1
    (cd "$REPO" && git ls-files -z -- ':(attr:-text)' | tar --null -T - -cf -) \
        | docker run --rm -i "${LABEL[@]+"${LABEL[@]}"}" -v "$REPO_VOLUME:/repo" alpine:3 tar -xf - -C /repo || return 1
    (cd "$REPO" && cat "$(git rev-parse --git-path index)") \
        | docker run --rm -i "${LABEL[@]+"${LABEL[@]}"}" -v "$REPO_VOLUME:/repo" alpine:3 sh -c \
            'mkdir -p /repo/.git/objects /repo/.git/refs && echo "ref: refs/heads/ci-local" > /repo/.git/HEAD && cat > /repo/.git/index'
}

# --- names and step conditions (Task 5) -----------------------------------------------------------

_slug() {
    local s
    s="$(printf '%s' "$1" | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9_-][^a-z0-9_-]*/-/g; s/^-*//; s/-*$//')"
    printf '%s' "${s:-x}"
}

# project_name RUN JOB: must equal projectName() in genOverride.cjs (a test compares them).
project_name() {
    local p
    p="cil-$(_slug "$1")-$(_slug "$2")"
    p="${p:0:63}"
    printf '%s' "$p" | sed 's/[-_]*$//'
}

# eval_condition COND: the step's `if:`. Local runs behave like a pull_request run. Returns 0 to
# run the step, 1 to skip it, 2 when the expression is not one the runner understands (the caller
# reports CANNOT RUN rather than guessing).
eval_condition() {
    local c="$1"
    [ -z "$c" ] || [ "$c" = "-" ] && return 0
    c="${c#\$\{\{}"; c="${c%\}\}}"
    c="$(printf '%s' "$c" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
    case "$c" in
        '!cancelled()'|'always()'|'success()'|'true') return 0 ;;
        'failure()'|'cancelled()'|'false') return 1 ;;
    esac
    if [[ "$c" =~ ^github\.event_name[[:space:]]*==[[:space:]]*\'([a-z_]+)\'$ ]]; then
        [ "${BASH_REMATCH[1]}" = "pull_request" ] && return 0 || return 1
    fi
    return 2
}

# --- stack jobs (Task 5) --------------------------------------------------------------------------

# env_cjs ARGS...: tools/ci-local/env.cjs (the exported test environment, read from start-stack).
env_cjs() {
    if [ -n "${CI_LOCAL_NODE:-}" ]; then
        (cd "$REPO" && "$CI_LOCAL_NODE" tools/ci-local/env.cjs "$@")
    else
        ensure_tools_image
        docker run --rm -v "$(host_path "$REPO"):/repo:ro" -w /repo "$TOOLS_IMAGE" node tools/ci-local/env.cjs "$@"
    fi
}

PYTHON_IMAGE=""
ensure_python_image() {
    [ -n "$PYTHON_IMAGE" ] && return 0
    local ver hash tag ctx
    ver="$(ci_first_value python-version)"; ver="${ver:-3.14}"
    hash="$(sha256sum "$REPO/tests/requirements.txt" | cut -c1-12)"
    tag="ci-local-python:py${ver}-${hash}-$(sha256sum "$REPO/tools/ci-local/images/python.Dockerfile" | cut -c1-8)"
    if ! docker image inspect "$tag" >/dev/null 2>&1; then
        echo "ci-local: building the Playwright image $tag (first run, or requirements changed; a few minutes)" >&2
        ctx="$RUN_DIR/ctx-python"
        mkdir -p "$ctx"
        tr -d '\r' < "$REPO/tools/ci-local/images/python.Dockerfile" > "$ctx/Dockerfile"
        tr -d '\r' < "$REPO/tests/requirements.txt" > "$ctx/requirements.txt"
        docker build -q -t "$tag" --build-arg "PYTHON_VERSION=$ver" "$(host_path "$ctx")" >/dev/null || { echo "ci-local: the Playwright image build failed" >&2; return 1; }
    fi
    PYTHON_IMAGE="$tag"
}

# job_compose JOB [--mailpit] ARGS...: docker compose against the job's own project.
job_compose() {
    local job="$1"; shift
    local flag=""
    if [ "${1:-}" = "--mailpit" ]; then flag="--mailpit"; shift; fi
    local args=() line
    while IFS= read -r line; do args+=("$line"); done < <(compose_file_args $flag)
    # The project directory is the run's tree (an LF copy of the compose files plus a .env holding
    # only the stack's own variables), never the checkout, so the developer's .env is not read.
    docker compose -p "$(project_name "$RUN_ID" "$job")" --project-directory "$(host_path "$RUN_DIR/tree")" "${args[@]}" "$@"
}

# The steps that drive the job's own compose stack from the host: the backup service check and the
# restore drill (which wipes and restores the job stack's database).
BACKUP_STEP_RE='tools/(check-backup-service|backup-drill)\.sh'

# step_runs_on_host STEP_FILE: the step is one of those (it runs through run_backup_check).
step_runs_on_host() { grep -Eqs "$BACKUP_STEP_RE" "$1"; }

# job_needs_backup JOB: the job checks the backup compose service, so its stack starts it.
job_needs_backup() { grep -Eqs "$BACKUP_STEP_RE" "$RUN_DIR/jobs/$1"/step-*.sh; }

# run_backup_check JOB SCRIPT: runs a backup step on the host, pointed at this job's own
# project. The scripts call `docker compose` with no -p, so the project and compose files go in
# through COMPOSE_* variables; without them they would act on the developer's stack.
run_backup_check() {
    local job="$1" script="$2" project backup files="" line sep=""
    project="$(project_name "$RUN_ID" "$job")"
    backup="$(job_compose "$job" ps -q backup)"
    [ -n "$backup" ] || { echo "ci-local: [$job] the backup container is not running" >&2; return 1; }
    while IFS= read -r line; do
        [ "$line" = "-f" ] && continue
        files="$files$sep$line"; sep=";"
    done < <(compose_file_args)
    sed -E "s#(^|[ \"'])(tools/(check-backup-service|backup-drill)\.sh)#\\1$REPO/\\2#g" "$RUN_DIR/jobs/$job/$script" > "$RUN_DIR/jobs/$job/$script.host"
    (cd "$RUN_DIR/tree" && BACKUP_CONTAINER="$backup" COMPOSE_PROJECT_NAME="$project" COMPOSE_FILE="$files" \
        COMPOSE_PATH_SEPARATOR=';' bash -e "$RUN_DIR/jobs/$job/$script.host")
}

# start_stack JOB [--mailpit]: up, wait until nginx answers and the server is healthy, create the
# test user. Mirrors .github/actions/start-stack; returns 1 (after printing diagnostics) on failure.
start_stack() {
    local job="$1" flag="${2:-}" project i web
    project="$(project_name "$RUN_ID" "$job")"
    register_project "$project"
    prepare_tree || return 1
    if [ -n "$flag" ]; then gen_override --mailpit || return 1; fi
    local services=(postgres server myfinances)
    [ -n "$flag" ] && services+=(mailpit)
    job_needs_backup "$job" && services+=(backup)
    if ! job_compose "$job" $flag up -d --no-build "${services[@]}"; then
        job_compose "$job" $flag ps -a; return 1
    fi
    for i in $(seq 1 60); do
        job_compose "$job" $flag exec -T myfinances wget -qO /dev/null http://127.0.0.1/ 2>/dev/null && break
        sleep 2
    done
    job_compose "$job" $flag exec -T myfinances wget -qO /dev/null http://127.0.0.1/ 2>/dev/null \
        || { echo "ci-local: nginx did not answer within 120 s" >&2; job_compose "$job" $flag logs --no-color --tail 100; return 1; }
    for i in $(seq 1 60); do
        web="$(docker inspect --format='{{.State.Health.Status}}' "$(job_compose "$job" $flag ps -q server)" 2>/dev/null || true)"
        [ "$web" = "healthy" ] && break
        sleep 2
    done
    [ "$web" = "healthy" ] || { echo "ci-local: the server did not become healthy within 120 s" >&2; job_compose "$job" $flag logs --no-color --tail 100; return 1; }
    if ! env_cjs --user | job_compose "$job" $flag run --rm -T server node scripts/create-user.js; then
        echo "ci-local: create-user.js failed" >&2; job_compose "$job" $flag logs --no-color --tail 100 server; return 1
    fi
}

# run_stack_job JOB: one Playwright shard (or the postgres/integration/ui job) on its own stack.
# The test container shares the nginx container's network namespace and relays localhost:32900 to
# nginx, so the tests see exactly the address CI gives them and Chromium treats it as a secure origin.
run_stack_job() {
    local job="$1" dir="$RUN_DIR/jobs/$1" flag="" nginx n kind name wd cond script extra status=0
    [ "$job" = "test-postgres" ] && flag="--mailpit"
    ensure_python_image || return 1
    make_repo_volume
    build_images_once || return 1
    job_volume "$job" || return 1
    echo "ci-local: [$job] starting its stack"
    if ! start_stack "$job" $flag; then return 1; fi
    nginx="$(job_compose "$job" $flag ps -q myfinances)"
    env_cjs --test "http://localhost:32900/" > "$dir/test.env"
    [ -n "$flag" ] && echo "MAILPIT_URL=http://mailpit:8025" >> "$dir/test.env"
    while IFS=$'\t' read -r n kind name wd cond script extra; do
        case "$kind" in
            run) ;;
            checkout|setup-python|setup-node|cache|artifact|composite) continue ;;
            *) echo "ci-local: [$job] step $n ($kind) is not supported" >&2; return 1 ;;
        esac
        rc=0; eval_condition "$cond" || rc=$?
        [ "$rc" = 1 ] && continue
        [ "$rc" = 2 ] && { echo "ci-local: [$job] step $n has an unsupported condition: $cond" >&2; return 1; }
        # The step's own env wins over the job's (as on GitHub), and both over the shared test env.
        cat "$dir/test.env" > "$dir/step-$n.runenv"
        [ -s "$dir/job-env.tsv" ] && tr '\t' '=' < "$dir/job-env.tsv" >> "$dir/step-$n.runenv"
        [ -f "$dir/step-$n.env" ] && cat "$dir/step-$n.env" >> "$dir/step-$n.runenv"
        echo "ci-local: [$job] step $n: ${name/#-/run}"
        if step_runs_on_host "$dir/$script"; then
            run_backup_check "$job" "$script" || { echo "ci-local: [$job] step $n failed" >&2; return 1; }
            continue
        fi
        docker run --rm "${LABEL[@]+"${LABEL[@]}"}" --network "container:$nginx" -v "$JOB_VOLUME:/repo" -v "$(host_path "$dir"):/steps:ro" \
            --env-file "$(host_path "$dir")/step-$n.runenv" -w /repo "$PYTHON_IMAGE" \
            bash -c 'socat TCP-LISTEN:32900,fork,reuseaddr TCP:127.0.0.1:80 >/dev/null 2>&1 & exec bash -eo pipefail "/steps/$0"' "$script" \
            || { status=$?; echo "ci-local: [$job] step $n failed (exit $status)" >&2; return 1; }
    done < "$dir/steps.tsv"
    return 0
}

# build_images_once: the images are built a single time per run, whichever job needs them first.
IMAGES_BUILT=0
build_images_once() {
    [ "$IMAGES_BUILT" = "1" ] && return 0
    build_images || return 1
    IMAGES_BUILT=1
}

# job_kind JOB: stack (starts the compose stack), docker-build, lighthouse, node (setup-node, runs
# in a Node container) or unknown. Read from the emitted steps.
job_kind() {
    local f="$RUN_DIR/jobs/$1/steps.tsv" d="$RUN_DIR/jobs/$1"
    if grep -qs 'lhci' "$d"/step-*.sh; then echo lighthouse
    elif grep -q '"action":"start-stack"' "$f"; then echo stack
    elif grep -qs '^docker compose build' "$d"/step-*.sh; then echo build-images
    elif grep -qs '^docker build' "$d"/step-*.sh; then echo docker-build
    elif grep -q "setup-node" "$f"; then echo node
    else echo unknown; fi
}

# --- Node jobs and docker-build (Task 6) ----------------------------------------------------------

# run_node_job JOB: the job's `run` steps in a node:<version> container on the repo volume (an LF
# copy of the working tree). A job with a Postgres service container gets one on a run network and
# the Node container shares its network namespace, so DATABASE_URL (localhost:5432) works as in CI.
# Steps that need the git remote (github.base_ref) run on the host against the real checkout.
run_node_job() {
    local job="$1" dir="$RUN_DIR/jobs/$1" ver img wd net pg="" n kind name swd cond script extra rc status
    ver="$(sed -n 's/.*"version":"\([^"]*\)".*/\1/p' "$dir/steps.tsv" | head -n 1)"; ver="${ver:-26}"
    img="node:${ver}"
    wd="$(sed -n 's/.*"workingDirectory": *"\([^"]*\)".*/\1/p' "$dir/job.json")"
    make_repo_volume
    job_volume "$job" || return 1
    local netarg=()
    if grep -q '"image"' "$dir/services.json"; then
        net="cil-$(_slug "$RUN_ID")-$(_slug "$job")-net"
        register_network "$net"
        docker network create "${LABEL[@]+"${LABEL[@]}"}" "$net" >/dev/null || return 1
        pg="cil-$(_slug "$RUN_ID")-$(_slug "$job")-pg"
        local pgenv=() k v
        while IFS='=' read -r k v; do pgenv+=(-e "$k=$v"); done < <(sed -n '/"env"/,/}/p' "$dir/services.json" | sed -n 's/^ *"\([A-Z_]*\)": *"\([^"]*\)".*/\1=\2/p')
        register_container "$pg"
        docker run -d --name "$pg" "${LABEL[@]+"${LABEL[@]}"}" --network "$net" "${pgenv[@]}" \
            --health-cmd 'pg_isready -U myfinances_test' --health-interval 2s --health-retries 30 \
            "$(sed -n 's/.*"image": *"\([^"]*\)".*/\1/p' "$dir/services.json" | head -n 1)" >/dev/null || return 1
        for n in $(seq 1 60); do
            [ "$(docker inspect --format='{{.State.Health.Status}}' "$pg")" = "healthy" ] && break
            sleep 1
        done
        netarg=(--network "container:$pg")
    fi
    while IFS=$'\t' read -r n kind name swd cond script extra; do
        [ "$kind" = "run" ] || { case "$kind" in checkout|setup-node|cache|artifact) continue ;; *) echo "ci-local: [$job] step $n ($kind) is not supported" >&2; return 1 ;; esac; }
        rc=0; eval_condition "$cond" || rc=$?
        [ "$rc" = 1 ] && continue
        [ "$rc" = 2 ] && { echo "ci-local: [$job] step $n has an unsupported condition: $cond" >&2; return 1; }
        echo "ci-local: [$job] step $n: ${name/#-/run}"
        if grep -q 'github.base_ref' "$dir/$script"; then
            run_migration_order_step "$job" "$n" "$dir/$script" || return 1
            continue
        fi
        { echo "CI=true"; [ -s "$dir/job-env.tsv" ] && tr '\t' '=' < "$dir/job-env.tsv"; [ -f "$dir/step-$n.env" ] && cat "$dir/step-$n.env"; } > "$dir/step-$n.runenv"
        local workdir="/repo"; [ -n "$wd" ] && workdir="/repo/$wd"
        [ "$swd" != "-" ] && workdir="/repo/$wd/$swd" && workdir="${workdir//\/\//\/}" && workdir="${workdir%/.}"
        docker run --rm "${LABEL[@]+"${LABEL[@]}"}" "${netarg[@]+"${netarg[@]}"}" -v "$JOB_VOLUME:/repo" -v "$(host_path "$dir"):/steps:ro" \
            --env-file "$(host_path "$dir")/step-$n.runenv" -w "$workdir" "$img" \
            bash -eo pipefail "/steps/$script" || { echo "ci-local: [$job] step $n failed" >&2; return 1; }
    done < "$dir/steps.tsv"
}

# run_docker_build_job JOB: builds the production image from an LF copy of the tree (a tar of the
# repo volume as the build context, like CI's fresh checkout) under a run-scoped tag, then runs the
# job's check scripts against that tag.
run_docker_build_job() {
    local job="$1" dir="$RUN_DIR/jobs/$1" tag n kind name swd cond script extra rc
    tag="ci-local-$(_slug "$RUN_ID")-ci"
    make_repo_volume
    register_image "$tag"
    while IFS=$'\t' read -r n kind name swd cond script extra; do
        [ "$kind" = "run" ] || continue
        rc=0; eval_condition "$cond" || rc=$?
        [ "$rc" = 1 ] && continue
        [ "$rc" = 2 ] && { echo "ci-local: [$job] step $n has an unsupported condition: $cond" >&2; return 1; }
        echo "ci-local: [$job] step $n: ${name/#-/run}"
        if grep -q '^docker build' "$dir/$script"; then
            docker run --rm "${LABEL[@]+"${LABEL[@]}"}" -v "$REPO_VOLUME:/repo:ro" alpine:3 tar -C /repo -cf - . | docker build -t "$tag" - || return 1
        else
            sed "s/myfinances:ci/$tag/g" "$dir/$script" > "$dir/$script.host"
            (cd "$REPO" && bash -e "$dir/$script.host") || { echo "ci-local: [$job] step $n failed" >&2; return 1; }
        fi
    done < "$dir/steps.tsv"
}

# --- Lighthouse (Task 7) --------------------------------------------------------------------------

LIGHTHOUSE_IMAGE=""
ensure_lighthouse_image() {
    [ -n "$LIGHTHOUSE_IMAGE" ] && return 0
    local ver tag ctx
    ver="$(ci_first_value node-version)"; ver="${ver:-26}"
    tag="ci-local-lighthouse:node${ver}-$(sha256sum "$REPO/tools/ci-local/images/lighthouse.Dockerfile" | cut -c1-8)"
    if ! docker image inspect "$tag" >/dev/null 2>&1; then
        echo "ci-local: building the Lighthouse image $tag (first run; Chrome download, a few minutes)" >&2
        ctx="$RUN_DIR/ctx-lighthouse"
        mkdir -p "$ctx"
        tr -d '\r' < "$REPO/tools/ci-local/images/lighthouse.Dockerfile" > "$ctx/Dockerfile"
        docker build -q -t "$tag" --build-arg "NODE_VERSION=$ver" "$(host_path "$ctx")" >/dev/null \
            || { echo "ci-local: the Lighthouse image build failed (Chrome is amd64 only)" >&2; return 1; }
    fi
    LIGHTHOUSE_IMAGE="$tag"
}

# classify_lighthouse EXIT < output -> pass|borderline|fail (tools/ci-local/lighthouse.cjs)
classify_lighthouse() {
    if [ -n "${CI_LOCAL_NODE:-}" ]; then
        (cd "$REPO" && "$CI_LOCAL_NODE" tools/ci-local/lighthouse.cjs "$1")
    else
        ensure_tools_image
        docker run --rm -i -v "$(host_path "$REPO"):/repo:ro" -w /repo "$TOOLS_IMAGE" node tools/ci-local/lighthouse.cjs "$1"
    fi
}

# run_lighthouse_job JOB: the workflow's Lighthouse steps in a Chrome container that shares the
# stack's nginx network namespace (localhost:32900 relayed to nginx), same config and thresholds
# as CI. A run whose only failures are borderline performance scores is retried once.
LIGHTHOUSE_BORDERLINE=0
run_lighthouse_job() {
    local job="$1" dir="$RUN_DIR/jobs/$1" nginx n kind name swd cond script extra rc ncpu out code verdict
    ensure_lighthouse_image || return 1
    make_repo_volume
    build_images_once || return 1
    job_volume "$job" || return 1
    ncpu="$(docker info --format '{{.NCPU}}' 2>/dev/null || echo 0)"
    [ "${ncpu:-0}" -lt 4 ] && echo "ci-local: warning: Docker has $ncpu CPU(s); the Lighthouse performance score needs about 4 and may read low" >&2
    echo "ci-local: [$job] starting its stack"
    start_stack "$job" || return 1
    nginx="$(job_compose "$job" ps -q myfinances)"
    env_cjs --test "http://localhost:32900/" > "$dir/test.env"
    echo "CI=true" >> "$dir/test.env"
    # Reports stay on this machine: CI's config uploads them to Google's public storage. The
    # environment setting is the primary guard (it does not depend on how the command line reads).
    echo "LHCI_UPLOAD__TARGET=filesystem" >> "$dir/test.env"
    lh_run() { # script file -> runs it in the Chrome container; output to stdout
        docker run --rm "${LABEL[@]+"${LABEL[@]}"}" --network "container:$nginx" -v "$JOB_VOLUME:/repo" -v "$(host_path "$dir"):/steps:ro" \
            --env-file "$(host_path "$dir")/test.env" -w /repo "$LIGHTHOUSE_IMAGE" \
            bash -c 'socat TCP-LISTEN:32900,fork,reuseaddr TCP:127.0.0.1:80 >/dev/null 2>&1 & exec bash -eo pipefail "/steps/$0"' "$1"
    }
    while IFS=$'\t' read -r n kind name swd cond script extra; do
        [ "$kind" = "run" ] || continue
        rc=0; eval_condition "$cond" || rc=$?
        [ "$rc" = 1 ] && continue
        [ "$rc" = 2 ] && { echo "ci-local: [$job] step $n has an unsupported condition: $cond" >&2; return 1; }
        echo "ci-local: [$job] step $n: ${name/#-/run}"
        if grep -q 'lhci' "$dir/$script"; then
            # Reports stay on this machine: CI's config uploads them to Google's public storage,
            # which a local run must not do by default.
            sed -i 's|autorun --config=\(.*\)$|autorun --config=\1 --upload.target=filesystem --upload.outputDir=/tmp/lhci-reports|' "$dir/$script"
            grep -q 'upload.target=filesystem' "$dir/$script" \
                || { echo "ci-local: [$job] could not force local report storage; refusing to run Lighthouse" >&2; return 1; }
            out="$dir/lhci-output.txt"
            code=0; lh_run "$script" 2>&1 | tee "$out"; code=${PIPESTATUS[0]}
            verdict="$(classify_lighthouse "$code" < "$out")"
            if [ "$verdict" = "borderline" ]; then
                echo "ci-local: [$job] only borderline performance scores failed; retrying once" >&2
                code=0; lh_run "$script" 2>&1 | tee "$out"; code=${PIPESTATUS[0]}
                [ "$code" = 0 ] && LIGHTHOUSE_BORDERLINE=1
            fi
            [ "$code" = 0 ] || { echo "ci-local: [$job] Lighthouse assertions failed" >&2; return 1; }
        else
            lh_run "$script" || { echo "ci-local: [$job] step $n failed" >&2; return 1; }
        fi
    done < "$dir/steps.tsv"
}

# --- helpers added by the whole-branch review ------------------------------------------------------

# safe_base_ref REF: a branch name safe to put in a sed replacement and a git ref.
safe_base_ref() { [[ "$1" =~ ^[A-Za-z0-9._/-]+$ ]]; }

# drop_fetch FILE: removes the `git fetch` lines (a local run must not move the developer's refs).
drop_fetch() { sed -i '/^git fetch/d' "$1"; }

# run_migration_order_step JOB N SCRIPT: CI's "new migrations must sort after the base branch's
# newest" check, run on the host in the checkout against the existing origin/<base> ref, with no
# fetch. When that ref is missing the step is skipped LOUDLY (the job is reported as
# PASS (STEP SKIPPED), never plain PASS). Base branch: main, or CI_LOCAL_BASE_REF.
run_migration_order_step() {
    local job="$1" n="$2" script="$3" base="${CI_LOCAL_BASE_REF:-main}"
    safe_base_ref "$base" || { echo "ci-local: CI_LOCAL_BASE_REF is not a plain branch name: $base" >&2; return 1; }
    if ! (cd "$REPO" && git rev-parse --verify -q "refs/remotes/origin/$base" >/dev/null); then
        echo "ci-local: STEP SKIPPED: [$job] step $n needs origin/$base locally (run: git fetch origin $base)" >&2
        return 0
    fi
    sed "s|\${{ github.base_ref }}|$base|g" "$script" > "$script.host"
    drop_fetch "$script.host"
    grep -q "origin/$base" "$script.host" || { echo "ci-local: [$job] step $n: could not prepare the migration check" >&2; return 1; }
    (cd "$REPO" && bash -e "$script.host") || { echo "ci-local: [$job] step $n failed" >&2; return 1; }
}

# run_build_images_job JOB: CI's build-images job builds the images and saves them for later jobs;
# the runner builds them once per run for every job that needs them (build_images_once).
run_build_images_job() {
    build_images_once
}

# teardown_job JOB: removes what one job created, as soon as it finishes. Docker has only a few
# dozen address pools, and a full run creates a network per stack job, so leaving them all until
# the end of the run exhausts the pools ("all predefined address pools have been fully subnetted").
# Shared resources (the repo volume, the images) stay until the end of the run. --keep leaves all.
teardown_job() {
    local job="$1" slug
    [ "${KEEP:-0}" = "1" ] && return 0
    slug="$(_slug "$RUN_ID")-$(_slug "$job")"
    docker compose -p "$(project_name "$RUN_ID" "$job")" down -v --remove-orphans >/dev/null 2>&1 || true
    docker rm -f "cil-$slug-pg" >/dev/null 2>&1 || true
    docker network rm "cil-$slug-net" >/dev/null 2>&1 || true
    docker volume rm "ci-local-$slug-work" >/dev/null 2>&1 || true
}
