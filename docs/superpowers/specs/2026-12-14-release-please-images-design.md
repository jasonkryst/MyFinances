# Release-please releases and published images

Date: 2026-12-14. Replaces PR #860 (`pull_policy: build`), which is closed unmerged.

## Why

Production is a Portainer Repository stack that polls `main` every 15 minutes and
builds the three app images (`myfinances`, `myfinances-server`, `myfinances-backup`)
on the server at each deploy. That is slow, runs code no CI job built, cannot roll back
by tag, and fails outright when *Re-pull image* is on ("pull access denied for
myfinances-backup": the images exist only under local names). The owner wants the
standard pipeline instead: CI builds each image once, publishes it with a version tag,
and production pulls exactly that tag.

Versioning moves to release-please at the same time. Today every PR hand-edits
`APP_VERSION`, `sw.js` `CACHE_NAME` and the top of `CHANGELOG.md`, so open PRs always
conflict, and with strict up-to-date merges each merge forces the others to update.

## Goals

- Every merge to `main` that carries a `feat:`/`fix:`/`perf:` or breaking commit ships on its
  own (owner's decision, 2026-12-14, replacing the earlier ship-button design):
  release-please's release PR bumps every version string, writes the changelog, and merges
  itself once its images are published and CI is green; the merge tags `vX.Y.Z`, creates
  the GitHub release, and production runs that version within one Portainer poll.
- Feature and fix PRs never touch version strings.
- Production pulls published images; nothing builds on the server.
- Every published image was built from the exact tree that was released, and exists
  before any commit that points production at it lands on `main`.

## Non-goals

- Changing how the app computes or shows its version (`APP_VERSION` stays the source the
  app reads; What's New stays hand-written).
- Canary or staged rollouts; a Portainer webhook (the host is not reachable from GitHub).
- Moving the existing CHANGELOG to a new format; old entries stay as they are.

## Anti-goals

- Production pulling a tag that does not exist yet (a failed deploy that waits for the next
  commit to retry).
- `latest` deciding what production runs.
- A release whose images differ from what CI tested.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| release-please (release PR built from conventional commits) | No per-PR work, since commits already use `feat:`/`fix:`; changelog drafted from commit titles, edited in the release PR | **Chosen by the owner** |
| Changesets (a note file per PR) | Better changelog prose, but an extra file in every PR; built for JS monorepos | Rejected |
| semantic-release (release on every merge) | No human ship step; every `fix:` merge becomes a release | Rejected: the owner wants a ship button |
| Keep building on the server, `pull_policy: build` (#860) | Smallest change; keeps the slow, untested-image deploy | Rejected for the standard pipeline |

How a release reaches production (the owner picked this): the compose file pins the
version in git, so Portainer's git poll is the deploy trigger.

## Design

### Images and registries

- Three published images, built from the existing Dockerfiles:
  `jasonkryst/myfinances` (`Dockerfile`), `jasonkryst/myfinances-server`
  (`server/Dockerfile`), `jasonkryst/myfinances-backup` (`server/backup.Dockerfile`).
  Each is pushed to Docker Hub and to `ghcr.io/jasonkryst/<same name>`, with tags `X.Y.Z`
  and `latest`. The frontend keeps its `APP_VERSION` build arg.
- Docker Hub creates the two new repositories on first push (public, the account default).

### Compose files

- `docker-compose.yml` (what deployments run) loses its `build:` sections. Each app service
  names its published image with the version pinned and annotated for release-please:
  `image: jasonkryst/myfinances-server:8.27.0 # x-release-please-version`. No
  `pull_policy`: the default (`missing`) pulls a tag the host does not have, so a new pin
  is pulled without *Re-pull image*.
- New `docker-compose.build.yml` override puts the `build:` sections back and tags the
  results with the local names CI already uses (`myfinances:latest`,
  `myfinances-server:latest`, `myfinances-backup:latest`), so `build-images`, Trivy and
  the docs that name them keep working. CI, `tools/ci-local`, `setup.sh`/`setup.ps1` users who build
  from a checkout, and the dev override documentation use it. `test_backup_service.py`'s
  "deployed compose files bind-mount nothing" list is unchanged; `docker-compose.build.yml`
  is not deployed.

### Release flow

1. Feature PRs merge to `main` with conventional commit titles. `feat:` = minor,
   `fix:`/`perf:` = patch, `!` or `BREAKING CHANGE:` = major; `chore:`, `docs:`, `test:`,
   `ci:`, `refactor:` release nothing on their own.
2. Workflow `release-please.yml` (on push to `main`) runs `googleapis/release-please-action`
   with release type `simple`, keeping one open PR `chore(main): release X.Y.Z`. That PR
   updates `.release-please-manifest.json`, `CHANGELOG.md`, and through `extra-files`
   (generic updater, `x-release-please-version` markers): `src/utils.js` `APP_VERSION`,
   `sw.js` `CACHE_NAME`, the three image tags in `docker-compose.yml`, and any other file
   that hard-codes the version (the builder lists them with a grep).
3. The release PR runs normal CI (needs the token below). Nobody edits it: the CHANGELOG
   comes from commit titles, and a `feat:` PR carries its own What's New entry under the
   next minor version (see guards).
4. **Pre-merge publish**: a workflow on `pull_request` for the release-please branch
   (`release-please--branches--main`, same-repo only) reads the version from the PR's
   manifest, builds the three images from the PR head and pushes the `X.Y.Z` tags
   (not `latest`). Each new push to the PR rebuilds and overwrites them. Because merges
   require the branch to be up to date, the merged tree equals the PR head. The job first
   turns auto-merge off, and turns it on again (`gh pr merge --auto --merge`, release token)
   only after all three images are pushed, so the PR can never merge ahead of its images.
   Requires the repository setting *Allow auto-merge*.
5. Merging the release PR: `release-please.yml` tags `vX.Y.Z` and creates the GitHub
   release; the same run checks the three `X.Y.Z` images exist and points `latest` at them
   (`docker buildx imagetools create`, no rebuild). `docker-image.yml` is removed; its
   steps move here.
6. Portainer's next poll sees the merge commit, whose compose file names `X.Y.Z`, and pulls
   images that already exist. Commits between releases leave the pin alone, so their
   redeploys change nothing.

Rollback: set the stack variable `MYFINANCES_VERSION` to the old version (the image lines
read `${MYFINANCES_VERSION:-X.Y.Z}`, and release-please bumps the default); the old
images are still published.

### Token

A PR or tag created with the default `GITHUB_TOKEN` does not trigger other workflows, so
the release PR would get no CI and could never pass the required `ci-complete` check. The
release-please step uses a separate token (owner's choice, see Open questions), stored as
a repository secret.

### Version-string files and guards

- `test_versioning.py`: the changelog heading regex also accepts release-please's form
  `## [X.Y.Z](compare-url) (YYYY-MM-DD)`. The APP_VERSION = newest heading check stays.
- New guard: the three image tags in `docker-compose.yml`, `APP_VERSION`, `CACHE_NAME` and
  the manifest all name the same version, and each image line carries the
  `x-release-please-version` marker.
- The What's New check for a minor version stays; a release PR whose minor has no entry
  fails CI and does not merge. The "newest entry not ahead of APP_VERSION" guard allows
  one minor ahead, because a `feat:` PR adds the entry for the release it will cause.
- CI keeps building from source (with `docker-compose.build.yml`) and testing those images;
  `build-images` saves the same local tags as today. Trivy keeps scanning its own build.

### Docs and rules

`CLAUDE.md` "Versioning", `AGENTS.md`, `CONTRIBUTING.md` "Versions and the changelog",
the PR template checkbox, `DEPLOYMENT.md` (Portainer setup, "Updating After Initial
Setup", building from a checkout), `README` install steps that build, and the memory note
on version bumps: PRs no longer bump versions; releases go through the release PR.

### First release and cut-over

- Manifest starts at `8.27.0` (current `main`). The first release PR will be 8.28.0 (this
  work is a `feat:`).
- Until that release merges, production keeps building, since main's compose file still
  builds. Merging this PR switches the compose file to pins of 8.27.0 images, which must
  exist first. `workflow_dispatch` only runs workflows already on `main`, so (Claude's
  call) this PR carries a temporary `bootstrap-images.yml`, triggered by this PR's own
  `pull_request` event, that checks out tag `v8.27.0`, builds the three images and pushes
  `8.27.0` and `latest` (the frontend tags are overwritten with the same tree). Once the
  six tags are on Docker Hub and GHCR, a last commit deletes the workflow, so it never
  reaches `main`. The PR is not marked ready before that. The publish workflow still gets
  a `workflow_dispatch` input `tag` for republishing later releases.
- Containers keep their names and volumes; the switch from built to pulled images is a
  normal recreate.

## Left to the builder

- Exact workflow layout (one file or two), action pins (SHA-pinned like the rest), job
  permissions, and concurrency groups.
- How CI and `ci-local` include `docker-compose.build.yml` (`COMPOSE_FILE` or `-f`).
- Handling the existing `CHANGELOG.md` preamble with release-please's insertion.
- Whether `server/README.md` and other docs mention building; update any that do.

## Open questions for the owner

1. Token for release-please: a fine-grained personal access token (5 minutes to set up,
   expires, acts as you) or a small GitHub App (more setup, no expiry, acts as a bot).
