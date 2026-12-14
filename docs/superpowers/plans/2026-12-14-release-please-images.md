# Release-please releases and published images: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Releases come from release-please's release PR, CI publishes the three app images under the release version before that PR merges, and `docker-compose.yml` pulls the pinned images instead of building them.

**Architecture:** release-please (`simple` release type) bumps every version string through `x-release-please-version` markers, including the three image tags in `docker-compose.yml`. A `pull_request` workflow on the release-please branch publishes `X.Y.Z` images; the push-to-`main` workflow creates the release and points `latest` at them. Build sections move to `docker-compose.build.yml`, which CI, ci-local and developers add.

**Tech Stack:** GitHub Actions (`googleapis/release-please-action`, `docker/build-push-action`, `docker/login-action`), Docker Compose, pytest static guards, bash (`tools/ci-local`).

**Spec:** `docs/superpowers/specs/2026-12-14-release-please-images-design.md`

## Global Constraints

- Image names: `jasonkryst/myfinances` (`Dockerfile`), `jasonkryst/myfinances-server` (`server/Dockerfile`), `jasonkryst/myfinances-backup` (`server/backup.Dockerfile`); also `ghcr.io/jasonkryst/<same name>`. Tags `X.Y.Z` and `latest`.
- Starting version: `8.27.0` (manifest `{".": "8.27.0"}`); tag format `vX.Y.Z`.
- Local build names (unchanged): `myfinances:latest`, `myfinances-server:latest`, `myfinances-backup:latest`.
- release-please token: repository secret `RELEASE_PLEASE_TOKEN` (fine-grained PAT: Contents, Pull requests read/write on this repo). Docker Hub: existing `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN`.
- Every action pinned by full commit SHA with a `# vX.Y.Z` comment, like the existing workflows.
- No feature PR edits `APP_VERSION`, `CACHE_NAME`, the image tags or the manifest; only the release PR does.
- `latest` never decides what production runs: `docker-compose.yml` names `X.Y.Z`.

## Review Focus

1. A fork PR whose branch is named `release-please--...` must never receive registry credentials or push. (Task 3 guard: the publish job's `if:` checks `github.event.pull_request.head.repo.full_name == github.repository`.)
2. A push to `main` that creates no release must not move `latest`. (Task 3 guard: retag steps gated on `steps.release.outputs.release_created`.)
3. New commits on `main` rebase the release PR; its images must be rebuilt, not left from the older head. (Task 3 guard: trigger types include `synchronize`.)
4. A developer running `docker compose up -d` in a checkout gets published images, not their edits. (Task 4: docs and `.env.example` give `COMPOSE_FILE=docker-compose.yml:docker-compose.build.yml`; guard in Task 2 that `.env.example` mentions it.)
5. The version strings drift (someone hand-edits one). (Task 1 guard: all six equal the manifest.)

---

### Task 1: release-please config and version guards

**Files:**
- Create: `release-please-config.json`, `.release-please-manifest.json`, `tests/features/test_release_pipeline.py`
- Modify: `src/utils.js:6`, `sw.js:6`, `tests/features/test_versioning.py:21`, `.github/workflows/ci.yml` (shard listing `test_versioning.py`, line ~285: add `test_release_pipeline.py` next to it)

**Interfaces:**
- Produces: `test_release_pipeline.py` helpers `manifest_version() -> str`, `marked_versions(path) -> list[str]` (semver on each line carrying `x-release-please-version`); Task 2 and 3 add tests to this file.

- [ ] **Step 1: Write failing tests** in `test_release_pipeline.py`:
  - `test_manifest_is_the_version_source`: `.release-please-manifest.json` is `{".": <semver>}`.
  - `test_config_bumps_every_version_file`: config `packages["."]` has `release-type == "simple"`, `changelog-path == "CHANGELOG.md"`, and `extra-files` generic entries for exactly `src/utils.js`, `sw.js`, `docker-compose.yml`.
  - `test_marked_versions_match_manifest`: `marked_versions` of `src/utils.js` and `sw.js` each equal `[manifest_version()]` (compose joins in Task 2).
  - `test_negative_unmarked_line_is_not_counted`: a string `"const V = '1.2.3';"` yields `[]`; `"const V = '1.2.3'; // x-release-please-version"` yields `['1.2.3']`.
- In `test_versioning.py` add `test_release_please_heading_is_accepted`: `CHANGELOG_HEADING_RE` finds `8.28.0` in `"## [8.28.0](https://github.com/jasonkryst/MyFinances/compare/v8.27.0...v8.28.0) (2026-12-20)"` and still finds `8.27.0` in `"## [8.27.0] — 2026-12-13"`.
- [ ] **Step 2: Run** `pytest tests/features/test_release_pipeline.py tests/features/test_versioning.py -q`. Expected: FAIL (files missing, regex rejects the new heading).
- [ ] **Step 3: Implement.** Manifest `{".": "8.27.0"}`. Config: the three fields above plus `"include-v-in-tag": true`, `"$schema"` of release-please. Append `// x-release-please-version` to the `APP_VERSION` line and the `CACHE_NAME` line. Widen `CHANGELOG_HEADING_RE` to `^## \[(\d+\.\d+\.\d+)\](?: — \d{4}-\d{2}-\d{2}|\(\S+\) \(\d{4}-\d{2}-\d{2}\))`.
- [ ] **Step 4: Run** the two files plus `tests/features/test_pwa.py -k cache` and `tests/features/test_ci_shard_coverage.py`. Expected: PASS.
- [ ] **Step 4b (added for auto-release):** in `test_whats_new.py`, `test_whats_new_entries_descending_and_not_ahead_of_app` allows the newest entry to be at most the next minor (`(major, minor+1, 0)`); add a negative test that an entry two minors ahead fails the same comparison.
- [ ] **Step 5: Commit** `feat: release-please config and version guards`.

### Task 2: deployed compose pulls pinned images; builds move to an override

**Files:**
- Create: `docker-compose.build.yml`
- Modify: `docker-compose.yml` (three services), `.github/workflows/ci.yml` (top-level `env: COMPOSE_FILE`, and line ~660 mailpit `COMPOSE_FILE`), `tools/ci-local/lib.sh:255-257` (`build_images` adds `-f "$repo/docker-compose.build.yml"` before the override), `setup.sh:120`, `setup.ps1:107` (`up -d --build` → `up -d`), `.env.example`, `tests/features/test_backup_service.py`, `tests/features/test_release_pipeline.py`

**Interfaces:**
- Consumes: `marked_versions`, `manifest_version` (Task 1).
- Produces: `docker-compose.build.yml` services `myfinances`, `server`, `backup` each with `build: {context: ., dockerfile: <Dockerfile>}` and `image: <local name>:latest`.

- [ ] **Step 1: Write failing tests** in `test_release_pipeline.py`:
  - `test_deployed_compose_builds_nothing`: no `^    build:` in `docker-compose.yml`.
  - `test_compose_pins_published_images`: services `myfinances`, `server`, `backup` have `image: jasonkryst/<name>:<manifest_version()>` on a line marked `x-release-please-version`; `marked_versions('docker-compose.yml')` is three copies of the manifest version.
  - `test_build_override_builds_the_three_images`: `docker-compose.build.yml` maps each service to its Dockerfile and local `:latest` name (Global Constraints).
  - `test_ci_compose_file_includes_the_build_override`: `ci.yml` top-level `env.COMPOSE_FILE == "docker-compose.yml:docker-compose.build.yml"` and the mailpit job's value is `docker-compose.yml:docker-compose.build.yml:docker-compose.mailpit.yml`.
  - `test_env_example_documents_building_from_a_checkout`: `.env.example` contains `COMPOSE_FILE=docker-compose.yml:docker-compose.build.yml` (commented).
- In `test_backup_service.py`, the tests that read the backup `build:`/`dockerfile` from `docker-compose.yml` read it from `docker-compose.build.yml`; add `docker-compose.build.yml` to `COMPOSE_FILES` (block-scalar and chmod checks), not to `DEPLOYED_COMPOSE_FILES`.
- [ ] **Step 2: Run** `pytest tests/features/test_release_pipeline.py tests/features/test_backup_service.py -q`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the compose split (keep every other service key unchanged; keep the comments that explain the backup image, moved to the override where they describe the build), the CI env, ci-local's build command, setup scripts and `.env.example` (comment: "Build the app images from this checkout instead of pulling the release").
- [ ] **Step 4: Verify.** `POSTGRES_PASSWORD=x docker compose config -q` and `POSTGRES_PASSWORD=x docker compose -f docker-compose.yml -f docker-compose.build.yml config -q` succeed; `docker compose -f docker-compose.yml -f docker-compose.build.yml build` builds the three `:latest` images; the guard files pass; `npm run test:unit -- ciLocal` passes (Docker Jest recipe in memory).
- [ ] **Step 5: Commit** `feat: deployed compose pulls pinned release images; builds move to docker-compose.build.yml`.

### Task 3: release and publish workflows

**Files:**
- Create: `.github/workflows/release-please.yml`, `.github/workflows/release-images.yml`
- Delete: `.github/workflows/docker-image.yml`
- Modify: `README.md:6` (badge points at `release-please.yml`), `tests/features/test_release_pipeline.py`, `tests/features/test_ci_shard_coverage.py` (only if it lists workflows that never gate PRs: `release-please.yml` runs on push only)

**Interfaces:**
- `release-images.yml` job `publish` (matrix `image` × the three Dockerfiles), inputs: version (from `.release-please-manifest.json` at PR head, or `workflow_dispatch` input `tag` with `v` stripped) and checkout ref (PR head SHA, or the tag).
- `release-please.yml` step id `release` exposes `release_created`, `version`.

- [ ] **Step 1: Write failing tests** in `test_release_pipeline.py` (parse YAML with `yaml.safe_load`; PyYAML is in `tests/requirements.txt`, else add it):
  - `test_publish_runs_only_for_same_repo_release_prs`: `on.pull_request.types` ⊇ `{opened, synchronize, reopened}`; `publish.if` contains `startsWith(github.head_ref, 'release-please--')` and `github.event.pull_request.head.repo.full_name == github.repository` (or the `workflow_dispatch` event).
  - `test_publish_builds_each_image_with_its_dockerfile`: the matrix maps `myfinances→Dockerfile`, `myfinances-server→server/Dockerfile`, `myfinances-backup→server/backup.Dockerfile`; tags name both registries with the version and never `latest`; the frontend passes `APP_VERSION` build arg.
  - `test_release_uses_the_release_token`: the release-please step's `token` is `${{ secrets.RELEASE_PLEASE_TOKEN }}`; config/manifest files are named.
  - `test_latest_moves_only_after_a_release`: every step after the release-please step has an `if` containing `steps.release.outputs.release_created`; those steps use `docker buildx imagetools create` (no build).
  - `test_old_release_workflow_is_gone`: `docker-image.yml` does not exist.
  - `test_actions_are_sha_pinned`: every `uses:` in both files matches `@[0-9a-f]{40} # v`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- Also `test_publish_enables_auto_merge_only_after_pushing`: the job's first step runs `gh pr merge --disable-auto` and its last step runs `gh pr merge --auto --merge`, both with `GH_TOKEN: ${{ secrets.RELEASE_PLEASE_TOKEN }}` and skipped for `workflow_dispatch`.
- [ ] **Step 3: Implement.** `release-please.yml`: `on: push: branches [main]`, `permissions: contents: write, pull-requests: write, packages: write`, `concurrency: release-please`. After a release: log in to both registries, `imagetools inspect` each `X.Y.Z` (fail if missing), then `imagetools create -t <name>:latest <name>:X.Y.Z` for the six refs. `release-images.yml`: triggers as tested plus `workflow_dispatch: inputs.tag (required)`; `permissions: contents: read, packages: write`; `concurrency` per head ref with cancel-in-progress. Reuse the login and build-push pins from the deleted `docker-image.yml`.
- [ ] **Step 4: Run** the guard file and `actionlint` (Docker: `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`). Expected: PASS, no actionlint errors.
- [ ] **Step 5: Commit** `feat: release-please workflow and pre-merge image publishing`.

### Task 4: docs and contributor rules

**Files:** `CLAUDE.md` (Commands "Run the app locally", Versioning), `AGENTS.md`, `CONTRIBUTING.md` ("Versions and the changelog", local run), `.github/pull_request_template.md:22`, `.github/copilot-instructions.md`, `DEPLOYMENT.md` (Quick start, Portainer GitOps, "Updating After Initial Setup", line ~618 `--build`), `README.md` (lines 20, 106), `server/README.md:245`, `tests/README.md` (local stack, line 722 build-images), `docs/architecture/features.md` (new entry "Releases and published images"), `docs/architecture/testing.md` if it describes `build-images`; memory `version-bump-checklist.md`.

- [ ] **Step 1:** Rules: PRs never bump versions; a release is merging the release PR; for a minor release add What's New and edit the drafted CHANGELOG in that PR; conventional commit prefixes decide the bump (`feat:` minor, `fix:`/`perf:` patch, `!` major). Local dev: `COMPOSE_FILE=docker-compose.yml:docker-compose.build.yml` (or `-f`) to run your checkout; the dev override still applies on top. Deployment: images are pulled; Portainer redeploys on its poll when a release PR merges; rollback = pin the previous tag; *Re-pull image* not needed.
- [ ] **Step 2: Run** `pytest tests/features/test_community_files.py -q`. Expected: PASS (no broken paths or anchors).
- [ ] **Step 3: Commit** `docs: releases come from release-please; deployments pull published images`.

### Task 5: cut-over, PR and handoff

- [ ] **Step 1:** Run `tools/ci-local.sh --quick`. Expected: all jobs pass (rerun Lighthouse alone if it flakes; slow machine).
- [ ] **Step 2:** Add temporary `.github/workflows/bootstrap-images.yml`: `on: pull_request` for head ref `feat/release-please`, same-repo only; checks out tag `v8.27.0`; builds and pushes the three images as `8.27.0` and `latest` to both registries (same steps as `release-images.yml`). Commit `ci: one-off publish of 8.27.0 images (removed before merge)`, push, open a draft PR (`feat: release-please releases and published images`; body: spec link, the owner's setup steps below, closes nothing).
- [ ] **Step 3:** Verify the six tags exist: `docker buildx imagetools inspect jasonkryst/myfinances-backup:8.27.0` (and the other five). Expected: manifests listed.
- [ ] **Step 4:** Delete `bootstrap-images.yml`, commit `ci: remove the one-off 8.27.0 publish`, push. Wait for CI green; mark ready. Do not merge.
- [ ] **Step 5:** Close PR #860 with a comment linking the new PR. Tell the owner the setup they must do before merging: create the fine-grained PAT and store it as `RELEASE_PLEASE_TOKEN`; in Portainer nothing changes (keep the 15-minute poll; Re-pull optional).
