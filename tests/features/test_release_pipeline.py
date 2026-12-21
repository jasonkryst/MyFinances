#!/usr/bin/env python3
"""
Static guards for the release pipeline (release-please, published images).

Releases come from release-please's release PR: it bumps every version string
through `x-release-please-version` markers, and CI publishes the three app
images under that version before the PR can merge. Production (a Portainer
stack polling `main`) pulls the images `docker-compose.yml` pins. Spec:
docs/superpowers/specs/2026-12-14-release-please-images-design.md.
"""

import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST = REPO_ROOT / '.release-please-manifest.json'
CONFIG = REPO_ROOT / 'release-please-config.json'
MARKER = 'x-release-please-version'
SEMVER = r'\d+\.\d+\.\d+'


def _read(path):
    return path.read_text(encoding='utf-8')


def manifest_version():
    return json.loads(_read(MANIFEST))['.']


def marked_versions(text):
    """The version on each line that carries the release-please marker."""
    found = []
    for line in text.splitlines():
        if MARKER in line:
            m = re.search(SEMVER, line)
            found.append(m.group(0) if m else None)
    return found


# ------------------------------------------------------------- config ---

def test_manifest_is_the_version_source():
    data = json.loads(_read(MANIFEST))
    assert list(data) == ['.']
    assert re.fullmatch(SEMVER, data['.'])


def test_config_bumps_every_version_file():
    pkg = json.loads(_read(CONFIG))['packages']['.']
    assert pkg['release-type'] == 'simple'
    assert pkg['changelog-path'] == 'CHANGELOG.md'
    extra = {(e['type'], e['path']) for e in pkg['extra-files']}
    assert extra == {('generic', 'src/utils.js'), ('generic', 'sw.js'), ('generic', 'docker-compose.yml')}


def test_marked_versions_match_manifest():
    version = manifest_version()
    for rel in ('src/utils.js', 'sw.js'):
        assert marked_versions(_read(REPO_ROOT / rel)) == [version], rel


def test_negative_unmarked_line_is_not_counted():
    assert marked_versions("const V = '1.2.3';") == []
    assert marked_versions("const V = '1.2.3'; // x-release-please-version") == ['1.2.3']


# ------------------------------------------------------------ compose ---

COMPOSE = REPO_ROOT / 'docker-compose.yml'
BUILD_COMPOSE = REPO_ROOT / 'docker-compose.build.yml'
CI_YML = REPO_ROOT / '.github' / 'workflows' / 'ci.yml'
# service -> (published image, Dockerfile, local build name)
APP_IMAGES = {
    'myfinances': ('jasonkryst/myfinances', 'Dockerfile', 'myfinances:latest'),
    'server': ('jasonkryst/myfinances-server', 'server/Dockerfile', 'myfinances-server:latest'),
    'backup': ('jasonkryst/myfinances-backup', 'server/backup.Dockerfile', 'myfinances-backup:latest'),
}


def service_block(text, name):
    m = re.search(rf'^  {re.escape(name)}:\n((?:    .*\n|\s*\n)+)', text, re.M)
    return m.group(1) if m else ''


def test_deployed_compose_builds_nothing():
    assert not re.search(r'^    build:', _read(COMPOSE), re.M)


def test_compose_pins_published_images():
    text, version = _read(COMPOSE), manifest_version()
    for service, (image, _, _) in APP_IMAGES.items():
        line = re.search(r'^    image: (\S+)(.*)$', service_block(text, service), re.M)
        assert line, service
        assert line.group(1) == f'{image}:${{MYFINANCES_VERSION:-{version}}}', service
        assert MARKER in line.group(2), service
    # The fourth is pre-update-backup, which runs the backup image (#897).
    assert marked_versions(text) == [version] * 4


def test_build_override_builds_the_three_images():
    text = _read(BUILD_COMPOSE)
    for service, (_, dockerfile, local) in APP_IMAGES.items():
        block = service_block(text, service)
        assert re.search(r'^    build:\n      context: \.\n      dockerfile: ' + re.escape(dockerfile) + r'\s*$', block, re.M), service
        assert re.search(r'^    image: ' + re.escape(local) + r'\s*$', block, re.M), service


def test_ci_compose_file_includes_the_build_override():
    """CI tests the checkout, so every compose call there adds the build override:
    workflow-wide `env:`, and any job that sets its own COMPOSE_FILE."""
    ci = _read(CI_YML)
    top_env = re.search(r'^env:\n((?:  .*\n)+)', ci, re.M)
    assert top_env and re.search(r'^  COMPOSE_FILE: docker-compose\.yml:docker-compose\.build\.yml\s*$',
                                 top_env.group(1), re.M)
    values = re.findall(r'^\s+COMPOSE_FILE:\s*(\S+)\s*$', ci, re.M)
    assert 'docker-compose.yml:docker-compose.build.yml:docker-compose.mailpit.yml' in values
    assert all('docker-compose.build.yml' in v for v in values), values


def test_env_example_documents_building_from_a_checkout():
    assert re.search(r'^#\s*COMPOSE_FILE=docker-compose\.yml:docker-compose\.build\.yml\s*$',
                     _read(REPO_ROOT / '.env.example'), re.M)


# ---------------------------------------------------------- workflows ---

WORKFLOWS = REPO_ROOT / '.github' / 'workflows'
RELEASE_WF = WORKFLOWS / 'release-please.yml'
PUBLISH_WF = WORKFLOWS / 'release-images.yml'


def test_publish_runs_only_for_same_repo_release_prs():
    """Registry credentials reach only release-please's own branch in this repo:
    a fork PR, even one named release-please--..., never pushes an image."""
    wf = _read(PUBLISH_WF)
    types = re.search(r'^  pull_request:\n    branches: \[main\]\n    types: \[([^\]]+)\]', wf, re.M)
    assert types and {'opened', 'synchronize', 'reopened'} <= {t.strip() for t in types.group(1).split(',')}
    assert re.search(r'^  workflow_dispatch:\n    inputs:\n      tag:', wf, re.M)
    cond = re.search(r'^    if: (.+)$', wf, re.M).group(1)
    assert "startsWith(github.head_ref, 'release-please--')" in cond
    assert 'github.event.pull_request.head.repo.full_name == github.repository' in cond
    assert "github.event_name == 'workflow_dispatch'" in cond


def test_publish_builds_each_image_with_its_dockerfile():
    wf = _read(PUBLISH_WF)
    for _, (image, dockerfile, _) in APP_IMAGES.items():
        name = image.split('/')[1]
        assert re.search(rf'- name: {re.escape(name)}\n\s+file: {re.escape(dockerfile)}\n', wf), name
    block = re.search(r'^( +)tags: \|\n((?:\1  .+\n)+)', wf, re.M).group(2)
    tags = [line.strip() for line in block.splitlines()]
    assert sorted(tags) == sorted([
        'docker.io/jasonkryst/${{ matrix.image.name }}:${{ steps.version.outputs.version }}',
        'ghcr.io/jasonkryst/${{ matrix.image.name }}:${{ steps.version.outputs.version }}'])
    assert 'latest' not in wf.split('jobs:', 1)[1].replace('ubuntu-latest', '')
    assert re.search(r'^\s+APP_VERSION=\$\{\{ steps\.version\.outputs\.version \}\}', wf, re.M)


def test_release_uses_the_release_token():
    wf = _read(RELEASE_WF)
    assert 'googleapis/release-please-action@' in wf
    assert re.search(r'^\s+token: \$\{\{ secrets\.RELEASE_PLEASE_TOKEN \}\}\s*$', wf, re.M)
    assert re.search(r'^\s+config-file: release-please-config\.json\s*$', wf, re.M)
    assert re.search(r'^\s+manifest-file: \.release-please-manifest\.json\s*$', wf, re.M)


def test_latest_moves_only_after_a_release():
    """A push to main that releases nothing must not move `latest`; a release only
    retags the images the release PR already published (no rebuild)."""
    wf = _read(RELEASE_WF)
    assert re.search(r'^\s+id: release\s*$', wf, re.M)
    after = wf.split('id: release', 1)[1]
    steps = re.split(r'\n      - ', after)[1:]
    assert steps
    for step in steps:
        assert "steps.release.outputs.release_created == 'true'" in step, step[:80]
    assert 'imagetools inspect' in after and 'imagetools create' in after
    assert 'build-push-action' not in wf


def test_old_release_workflow_is_gone():
    assert not (WORKFLOWS / 'docker-image.yml').exists()


def test_actions_are_sha_pinned():
    for wf in (RELEASE_WF, PUBLISH_WF):
        for ref in re.findall(r'uses: (\S+.*)$', _read(wf), re.M):
            assert re.fullmatch(r'[\w./-]+@[0-9a-f]{40} # v[\d.]+', ref.strip()), (wf.name, ref)


def test_publish_enables_auto_merge_only_after_pushing():
    """Every merge releases: the release PR merges itself, but never before its images exist.
    Auto-merge goes off first (a new push must not merge on the old images) and on last."""
    wf = _read(PUBLISH_WF)
    steps = re.split(r'\n      - ', wf.split('steps:', 1)[1])[1:]
    first, last = steps[0], steps[-1]
    assert re.search(r'gh pr merge .+ --disable-auto', first)
    assert re.search(r'gh pr merge .+ --auto --merge', last)
    for step in (first, last):
        assert 'GH_TOKEN: ${{ secrets.RELEASE_PLEASE_TOKEN }}' in step
        assert "github.event_name == 'pull_request'" in step


# ------------------------------------------------- review fixes (final) ---

def test_release_pr_follows_main_after_any_merge():
    """Without always-update a docs:/chore: merge leaves the release PR behind main, and
    strict up-to-date merging then blocks its auto-merge until the next feat:/fix:."""
    assert json.loads(_read(CONFIG)).get('always-update') is True


def test_compose_version_can_be_overridden_for_rollback():
    """Rollback is a stack variable (MYFINANCES_VERSION), not a PR that breaks the pins."""
    text, version = _read(COMPOSE), manifest_version()
    for service, (image, _, _) in APP_IMAGES.items():
        assert re.search(r'^    image: ' + re.escape(image) + r':\$\{MYFINANCES_VERSION:-' + re.escape(version)
                         + r'\} # ' + MARKER + r'\s*$', service_block(text, service), re.M), service


def test_publish_never_overwrites_a_released_version():
    """A pull_request run whose version is already tagged (a stray release-please--* branch,
    or a rebuilt old head) must fail instead of overwriting images production runs."""
    wf = _read(PUBLISH_WF)
    assert re.search(r'git ls-remote --exit-code --tags origin "refs/tags/v\$version"', wf)


def test_disarm_fails_loudly():
    """If auto-merge cannot be turned off (expired token), stop: a stale arm would merge
    the new head with images built from the old one."""
    wf = _read(PUBLISH_WF)
    disarm = wf.split('  disarm:', 1)[1].split('\n  publish:', 1)[0]
    assert '|| true' not in disarm
    assert 'autoMergeRequest' in disarm


def test_documented_dev_override_commands_build_the_checkout():
    """docker-compose.dev.yml mounts the branch's frontend; without the build override it
    would sit on the release's server image, hiding server changes."""
    for rel in ('CLAUDE.md', 'CONTRIBUTING.md', 'DEPLOYMENT.md', 'tests/README.md'):
        for line in _read(REPO_ROOT / rel).splitlines():
            if re.search(r'docker compose .*-f docker-compose\.dev\.yml', line):
                assert 'docker-compose.build.yml' in line, (rel, line)


DEPENDABOT = REPO_ROOT / '.github' / 'dependabot.yml'
# What ends up in a published image releases (fix: = patch); tooling stays chore:.
SHIPPED_UPDATES = {('npm', '/server'), ('npm', '/tools/minify'), ('docker', '/'), ('docker', '/server')}


def dependabot_updates(text):
    """{(ecosystem, directory): block text} for each entry under `updates:`."""
    updates = {}
    for block in text.split('  - package-ecosystem: ')[1:]:
        eco = block.split('\n', 1)[0].strip().strip('"')
        directory = re.search(r'directory: "([^"]+)"', block).group(1)
        updates[(eco, directory)] = block
    return updates


def commit_prefix(block):
    m = re.search(r'commit-message:\s*\n\s+prefix: "([^"]+)"', block)
    return m.group(1) if m else None


def test_shipped_dependency_bumps_release_as_fixes():
    """release-please releases nothing for chore:, so a bump that changes a published image
    must be titled fix(deps): or it waits, unreleased, for the next unrelated fix; everything
    else is pinned to chore(deps): so a tooling bump never cuts a release on its own."""
    updates = dependabot_updates(_read(DEPENDABOT))
    assert SHIPPED_UPDATES <= set(updates)
    for key, block in updates.items():
        # Tooling needs an explicit chore: with none, Dependabot copies recent fix(deps): titles.
        expected = 'fix' if key in SHIPPED_UPDATES else 'chore'
        assert commit_prefix(block) == expected, key
        if key == ('npm', '/server'):
            assert re.search(r'prefix-development: "chore"', block), 'server devDependencies ship nothing'


def test_negative_commit_prefix_reads_only_the_commit_message_key():
    block = '"npm"\n    directory: "/x"\n    commit-message:\n      prefix: "fix"\n'
    assert commit_prefix(block) == 'fix'
    assert commit_prefix('"npm"\n    directory: "/x"\n    labels:\n      - "fix"\n') is None
