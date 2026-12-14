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
