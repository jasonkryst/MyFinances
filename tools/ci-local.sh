#!/usr/bin/env bash
# Run the repo's CI jobs locally, in containers (#767).
#
#   tools/ci-local.sh                 every gating job (Lighthouse included), isolated from any stack
#   tools/ci-local.sh --quick         Jest, server tests, the static-guards shard and one more shard
#   tools/ci-local.sh --job NAME      one job, or every job whose name starts with NAME (repeatable)
#   tools/ci-local.sh --list          the jobs and their shard files, read from ci.yml
#
# The workflow (.github/workflows/ci.yml) is the only source of truth: this script reads it, it
# keeps no list of shards of its own. See docs/superpowers/specs/2026-11-30-local-ci-runner-design.md.
set -euo pipefail

# Git Bash would rewrite container paths in arguments (/repo becomes C:/Program Files/Git/repo).
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL='*'

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
# shellcheck source=tools/ci-local/lib.sh
source "$HERE/ci-local/lib.sh"

usage() {
    cat <<'EOF'
Usage: tools/ci-local.sh [options]

Runs the CI jobs from .github/workflows/ci.yml in containers on isolated stacks (own compose
project, network and volumes per job, no published ports). Nothing on this machine's running
stacks is touched.

Options:
  --list              list the jobs, whether they gate ci-complete, and their shard files
  --all               every gating job (this is the default; Lighthouse is included)
  --quick             test-unit, test-server, the static-guards shard and one more feature shard
  --job NAME          run NAME (an exact job name, or a prefix such as test-features); repeatable
  --jobs N            at most N stack jobs at a time (default 2); Lighthouse always runs alone, last
  --keep              leave containers, networks, volumes and images in place (debugging)
  --logs DIR          write job logs under DIR (default .ci-local/<run>/logs)
  --dry-run           print what would run, start nothing
  -h, --help          this text

Exit code: 0 when every selected job passed, 1 when any failed or could not run, 2 for a usage error.
EOF
}

LIST=0; QUICK=0; DRY=0; PARALLEL=2; LOGS=""
JOB_NAMES=()
while [ $# -gt 0 ]; do
    case "$1" in
        -h|--help) usage; exit 0 ;;
        --list) LIST=1 ;;
        --all) ;;
        --quick) QUICK=1 ;;
        --dry-run) DRY=1 ;;
        --keep) KEEP=1 ;;
        --job)
            [ $# -ge 2 ] || usage_error "--job needs a value"
            case "$2" in mutation*) usage_error "$2 runs in CI only (it needs CI's artifacts and a pull request base)" ;; esac
            JOB_NAMES+=("$2"); shift ;;
        --jobs)
            { [ $# -ge 2 ] && [[ "$2" =~ ^[1-9][0-9]*$ ]]; } || usage_error "--jobs needs a positive whole number"
            PARALLEL="$2"; shift ;;
        --logs)
            [ $# -ge 2 ] || usage_error "--logs needs a directory"
            LOGS="$2"; shift ;;
        *) usage_error "unknown option: $1" ;;
    esac
    shift
done

if [ "$LIST" = "1" ]; then
    printf '%-24s %-9s %s\n' "job" "kind" "test files"
    parse_workflow --list-text | while IFS=$'\t' read -r name kind files; do
        printf '%-24s %-9s %s\n' "$name" "$kind" "$files"
    done
    exit 0
fi

# Selection (read from ci.yml by the parser). An unknown --job name is a usage error.
SEL_ARGS=()
[ "$QUICK" = "1" ] && SEL_ARGS+=(--quick)
for name in "${JOB_NAMES[@]+"${JOB_NAMES[@]}"}"; do
    SEL_ARGS+=(--job "$name")
    if [ -z "$(parse_workflow --select-text --job "$name")" ]; then
        usage_error "unknown job: $name (see --list)"
    fi
done
SELECTED=()
while IFS= read -r line; do
    [ -n "$line" ] && SELECTED+=("$line")
done < <(parse_workflow --select-text "${SEL_ARGS[@]+"${SEL_ARGS[@]}"}")
[ "${#SELECTED[@]}" -gt 0 ] || usage_error "nothing selected"

STATE_DIR="${CI_LOCAL_STATE_DIR:-$REPO/.ci-local}"
RUN_ID="${CI_LOCAL_RUN_ID:-$(date +%Y%m%d-%H%M%S)-$RANDOM}"
RUN_DIR="$STATE_DIR/$RUN_ID"
LOG_DIR="${LOGS:-$RUN_DIR/logs}"
CI_LOCAL_DB_PASSWORD="ci-${RUN_ID}-pw"
export CI_LOCAL_DB_PASSWORD
validate_run_id "$RUN_ID" || usage_error "invalid run id: $RUN_ID"
init_labels
mkdir -p "$RUN_DIR/jobs" "$LOG_DIR"

on_exit() {
    local code=$?
    trap - EXIT INT TERM
    kill $(jobs -p) 2>/dev/null || true
    wait 2>/dev/null || true
    cleanup_run
    exit "$code"
}
trap on_exit EXIT
trap 'exit 130' INT TERM

echo "ci-local: run $RUN_ID, ${#SELECTED[@]} job(s): ${SELECTED[*]}"
[ "$DRY" = "1" ] && echo "ci-local: dry run, nothing will be started"

# Order: everything but Lighthouse first (at most --jobs at a time), Lighthouse last and alone,
# because CPU load from other jobs skews its performance score.
ORDERED=(); LIGHT=()
for job in "${SELECTED[@]}"; do
    emit_job "$job"
    if [ "$(job_kind "$job")" = "lighthouse" ]; then LIGHT+=("$job"); else ORDERED+=("$job"); fi
done
echo "ci-local: plan: ${ORDERED[*]:-(none)} | then alone: ${LIGHT[*]:-(none)} | up to $PARALLEL at a time"

# run_one JOB MODE: runs the job, writes "<status>|<seconds>" to $RUN_DIR/results/JOB. MODE is
# stream (output also to the terminal) or quiet (log file only, used when jobs overlap).
mkdir -p "$RUN_DIR/results"
run_one() {
    local job="$1" mode="$2" kind status="CANNOT RUN" started=$SECONDS fn log="$LOG_DIR/$1.log"
    kind="$(job_kind "$job")"
    case "$kind" in
        stack) fn=run_stack_job ;;
        build-images) fn=run_build_images_job ;;
        node) fn=run_node_job ;;
        docker-build) fn=run_docker_build_job ;;
        lighthouse) fn=run_lighthouse_job ;;
        *) fn="" ;;
    esac
    if [ -n "$fn" ]; then
        if [ "$mode" = "stream" ]; then
            if "$fn" "$job" > >(tee "$log") 2>&1; then status="PASS"; else status="FAIL"; fi
        else
            if "$fn" "$job" > "$log" 2>&1; then status="PASS"; else status="FAIL"; fi
        fi
        [ "$status" = "PASS" ] && [ "$kind" = "lighthouse" ] && [ "$LIGHTHOUSE_BORDERLINE" = "1" ] && status="PASS (BORDERLINE)"
        # A step the runner had to skip (for example the migration-order check without origin/main)
        # is never reported as a plain pass.
        [ "$status" = "PASS" ] && grep -q 'ci-local: STEP SKIPPED' "$log" && status="PASS (STEP SKIPPED)"
    else
        echo "no runner for this kind of job ($kind)" > "$log"
    fi
    teardown_job "$job"
    echo "$status|$((SECONDS - started))" > "$RUN_DIR/results/$job"
}

if [ "$DRY" = "1" ]; then
    for job in "${ORDERED[@]}" "${LIGHT[@]}"; do
        steps="$(wc -l < "$RUN_DIR/jobs/$job/steps.tsv" | tr -d ' ')"
        echo "== $job: $steps step(s) in $RUN_DIR/jobs/$job"
        record_result "$job" "DRY-RUN" 0 "$steps step(s)"
    done
else
    # Shared, once-per-run setup happens here, before any job is forked, so overlapping jobs
    # reuse the same images and repo volume instead of building them twice.
    for job in "${SELECTED[@]}"; do
        case "$(job_kind "$job")" in
            stack) NEED_STACK=1 ;;
            lighthouse) NEED_STACK=1; NEED_LH=1 ;;
        esac
        [ "$(job_kind "$job")" = "stack" ] && NEED_PY=1
    done
    make_repo_volume
    if [ "${NEED_STACK:-0}" = "1" ]; then build_images_once || exit 1; prepare_tree || exit 1; fi
    if [ "${NEED_PY:-0}" = "1" ]; then ensure_python_image || exit 1; fi
    if [ "${NEED_LH:-0}" = "1" ]; then ensure_lighthouse_image || exit 1; fi

    running=0
    mode=quiet; [ "$PARALLEL" = "1" ] && mode=stream
    for job in "${ORDERED[@]}"; do
        while [ "$running" -ge "$PARALLEL" ]; do wait -n || true; running=$((running - 1)); done
        echo "ci-local: start $job (log: $LOG_DIR/$job.log)"
        run_one "$job" "$mode" &
        running=$((running + 1))
    done
    wait || true
    for job in "${LIGHT[@]}"; do
        echo "ci-local: start $job alone (log: $LOG_DIR/$job.log)"
        run_one "$job" stream
    done
    for job in "${ORDERED[@]}" "${LIGHT[@]}"; do
        IFS='|' read -r status secs < "$RUN_DIR/results/$job" || { status="FAIL"; secs=0; }
        record_result "$job" "$status" "$secs" "$LOG_DIR/$job.log"
    done
fi

print_summary
if summary_exit_code; then exit 0; else exit 1; fi
