#!/usr/bin/env python3
"""
Static Security Analysis
Runs static security checks on the codebase.
"""

import pytest
import os
import re
import json
import subprocess

# Get project root
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@pytest.mark.security
def test_no_unsafe_inline_in_html():
    """Verify no 'unsafe-inline' in HTML inline scripts."""
    index_path = os.path.join(PROJECT_ROOT, 'index.html')
    
    with open(index_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    # Check for dangerous patterns
    dangerous_patterns = [
        'style="',  # Inline styles
        'onclick=',  # Inline event handlers
        'onerror=',
        'onload=',
        'onchange=',
    ]
    
    issues = []
    for pattern in dangerous_patterns:
        if pattern in content:
            issues.append(f"Found inline pattern: {pattern}")
    
    assert len(issues) == 0, f"HTML security issues found: {issues}"


@pytest.mark.security
def test_csp_in_html():
    """Verify CSP meta tag is present in HTML."""
    index_path = os.path.join(PROJECT_ROOT, 'index.html')
    
    with open(index_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    assert 'Content-Security-Policy' in content, "CSP meta tag not found in HTML"
    assert "script-src 'self'" in content, "CSP missing strict script-src"
    assert "unsafe-inline" not in content, "CSP contains unsafe-inline directive"


@pytest.mark.security
def test_security_headers_in_html():
    """Verify security headers are in HTML."""
    index_path = os.path.join(PROJECT_ROOT, 'index.html')

    with open(index_path, 'r', encoding='utf-8') as f:
        content = f.read()

    assert 'X-Content-Type-Options' in content, "Security header X-Content-Type-Options not found in HTML"


@pytest.mark.security
def test_xframe_options_in_nginx_config():
    """Verify X-Frame-Options is sent as a real HTTP header by the server.

    Browsers ignore X-Frame-Options set via a <meta> tag, so clickjacking
    protection must come from the server config used for deployment.
    """
    nginx_path = os.path.join(PROJECT_ROOT, 'nginx.conf')

    with open(nginx_path, 'r', encoding='utf-8') as f:
        content = f.read()

    assert 'X-Frame-Options' in content, "X-Frame-Options header not found in nginx.conf"


@pytest.mark.security
def test_csp_meta_and_nginx_header_stay_in_sync():
    """index.html's CSP <meta> tag and nginx.conf's CSP header must grant
    the same origins, or production (served by nginx) and local dev
    (served by python -m http.server, which only sees the meta tag) will
    enforce different policies -- exactly the class of bug that caused
    the Chart.js sourcemap connect-src violation fixed in this repo.
    """
    index_path = os.path.join(PROJECT_ROOT, 'index.html')
    nginx_path = os.path.join(PROJECT_ROOT, 'nginx.conf')

    with open(index_path, 'r', encoding='utf-8') as f:
        index_content = f.read()
    with open(nginx_path, 'r', encoding='utf-8') as f:
        nginx_content = f.read()

    meta_match = re.search(
        r'<meta http-equiv="Content-Security-Policy" content="([^"]+)"', index_content
    )
    # #758: the Google hosts are nginx variables ($csp_ga_script/$csp_ga_connect,
    # empty unless GA is on), and /index.html's sub_filter adds them to the meta.
    # Compare the default (GA off) policy; test_csp_ga_hosts.py covers GA on.
    header_match = re.search(
        r'add_header Content-Security-Policy "([^"]+)"',
        re.sub(r'\$csp_ga_(script|connect)', '', nginx_content),
    )
    assert meta_match, "Could not find CSP meta tag in index.html"
    assert header_match, "Could not find CSP header directive in nginx.conf"

    def directive_map(policy):
        directives = {}
        for part in policy.split(';'):
            part = part.strip()
            if not part:
                continue
            name, *values = part.split()
            directives[name] = set(values)
        return directives

    meta_directives = directive_map(meta_match.group(1))
    header_directives = directive_map(header_match.group(1))

    # nginx.conf is allowed extra server-only directives (e.g. frame-ancestors,
    # which browsers ignore in a <meta> tag), but every directive present in
    # BOTH must grant the same origins.
    shared = set(meta_directives) & set(header_directives)
    mismatches = {
        name: (meta_directives[name], header_directives[name])
        for name in shared
        if meta_directives[name] != header_directives[name]
    }
    assert not mismatches, f"CSP directives differ between index.html and nginx.conf: {mismatches}"

    # Every directive in the meta tag must also exist server-side.
    missing_in_nginx = set(meta_directives) - set(header_directives)
    assert not missing_in_nginx, f"Directives in index.html meta CSP missing from nginx.conf: {missing_in_nginx}"


@pytest.mark.security
def test_guide_html_has_no_inline_script_or_style():
    """guide.html has no CSP <meta> tag of its own, but nginx.conf applies
    the site CSP via HTTP header to every response in production, so any
    inline <script>/<style> in guide.html would be silently blocked there
    even though it works fine under the dev server. See the externalized
    src/guideTheme.js fix for the script case.
    """
    guide_path = os.path.join(PROJECT_ROOT, 'guide.html')

    with open(guide_path, 'r', encoding='utf-8') as f:
        content = f.read()

    assert re.search(r'<script>', content) is None, \
        "guide.html has an inline <script> block -- blocked by nginx's CSP in production"
    assert re.search(r'<style>', content) is None, \
        "guide.html has an inline <style> block -- blocked by nginx's CSP in production"
    assert 'style="' not in content, "guide.html has an inline style attribute"


@pytest.mark.security
def test_no_hardcoded_secrets():
    """Verify no hardcoded API keys or secrets in source files."""
    src_dir = os.path.join(PROJECT_ROOT, 'src')
    
    suspicious_patterns = [
        'api_key',
        'api-key',
        'apikey',
        'secret_key',
        'secret-key',
        'password',
        'token',
    ]
    
    issues = []

    for filename in os.listdir(src_dir):
        if not filename.endswith('.js'):
            continue
        filepath = os.path.join(src_dir, filename)
        with open(filepath, 'r', encoding='utf-8') as f:
            lines = f.readlines()

        for i, line in enumerate(lines):
            stripped = line.strip()
            # Skip full-line comments
            if stripped.startswith('//') or stripped.startswith('*'):
                continue
            lower = stripped.lower()
            for pattern in suspicious_patterns:
                # Only flag when the pattern appears as a string literal value
                if f'"{pattern}"' in lower or f"'{pattern}'" in lower:
                    # Skip known-safe usages: sanitize helpers, localStorage key names
                    if any(safe in lower for safe in ['sanitize', 'localstorage', 'storagekey']):
                        continue
                    issues.append(f"{filename}:{i+1}: {stripped}")

    assert len(issues) == 0, f"Potential hardcoded secrets found: {issues}"


@pytest.mark.security
def test_local_storage_usage():
    """Verify localStorage is used safely (client-side only)."""
    src_dir = os.path.join(PROJECT_ROOT, 'src')
    
    for filename in os.listdir(src_dir):
        if filename.endswith('.js'):
            filepath = os.path.join(src_dir, filename)
            with open(filepath, 'r', encoding='utf-8') as f:
                content = f.read()
            
            # Check that localStorage is used, but no sensitive data is exposed in logs
            if 'localStorage' in content:
                assert 'console.log(localStorage' not in content, \
                    f"localStorage data logged in {filename}"
                assert 'console.log(app.data' not in content, \
                    f"Application data logged in {filename}"


@pytest.mark.security
def test_fetch_requests_use_https():
    """Verify all fetch requests would use HTTPS in production."""
    src_dir = os.path.join(PROJECT_ROOT, 'src')
    
    issues = []
    
    for filename in os.listdir(src_dir):
        if filename.endswith('.js'):
            filepath = os.path.join(src_dir, filename)
            with open(filepath, 'r', encoding='utf-8') as f:
                content = f.read()
            
            # Check for hardcoded HTTP URLs (non-localhost)
            if 'fetch(' in content or 'http://' in content:
                lines = content.split('\n')
                for i, line in enumerate(lines):
                    if 'http://' in line and 'localhost' not in line and 'fetch' in content:
                        issues.append(f"{filename}:{i+1} - hardcoded HTTP URL")
    
    assert len(issues) == 0, f"Insecure HTTP URLs found: {issues}"


@pytest.mark.security
def test_dependency_check():
    """Verify no obviously vulnerable dependency patterns."""
    # This is a simple check - in production use snyk or similar
    
    # Check package files if they exist
    package_files = ['package.json', 'requirements.txt', 'Pipfile']
    
    for pkg_file in package_files:
        path = os.path.join(PROJECT_ROOT, pkg_file)
        if os.path.exists(path):
            with open(path, 'r', encoding='utf-8') as f:
                content = f.read()
            
            # Check for known vulnerable versions
            # This is a very basic check
            assert 'express' not in content or '4.' in content, \
                "Express version may be vulnerable"


@pytest.mark.security
def test_form_submission_security():
    """Verify forms use proper security attributes."""
    index_path = os.path.join(PROJECT_ROOT, 'index.html')
    
    with open(index_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    # Check for forms
    if '<form' in content:
        # CSP should prevent dangerous form actions
        assert 'Content-Security-Policy' in content, "Forms present but no CSP found"


@pytest.mark.security
def test_no_debug_statements():
    """Verify no debug statements remain in production source code."""
    src_dir = os.path.join(PROJECT_ROOT, 'src')

    debugger_hits = []
    console_log_hits = []

    for filename in os.listdir(src_dir):
        if not filename.endswith('.js'):
            continue
        filepath = os.path.join(src_dir, filename)
        with open(filepath, 'r', encoding='utf-8') as f:
            lines = f.readlines()

        for i, line in enumerate(lines):
            stripped = line.strip()
            if stripped.startswith('//'):
                continue
            if 'debugger;' in line:
                debugger_hits.append(f"{filename}:{i+1}: {stripped}")
            elif 'console.log(' in line:
                console_log_hits.append(f"{filename}:{i+1}: {stripped}")

    assert len(debugger_hits) == 0, \
        f"debugger statements found in production code: {debugger_hits}"
    assert len(console_log_hits) == 0, (
        f"console.log statements found in production source — "
        f"use console.warn/error for intentional messages: {console_log_hits}"
    )


@pytest.mark.security
def test_reports_nav_has_no_inline_styles():
    """Reports tab bar HTML must use CSS classes, never inline style= attributes (CSP requirement)."""
    index_path = os.path.join(PROJECT_ROOT, 'index.html')
    with open(index_path, encoding='utf-8') as f:
        content = f.read()

    # Isolate just the tab-bar section between the rpt-tab-bar div and the first panel
    # Anchor on the full opening tag so inline styles on the container div itself are caught
    start = content.find('<div class="rpt-tab-bar"')
    end   = content.find('class="rpt-tab-panel', start)
    assert start != -1, "Could not find .rpt-tab-bar in index.html"
    nav_html = content[start:end]

    assert 'style="' not in nav_html, (
        "Reports nav contains inline style= attributes — use CSS classes instead (CSP blocks unsafe-inline)"
    )


@pytest.mark.security
def test_main_nav_has_no_inline_styles():
    """Main nav HTML must use CSS classes, never inline style= attributes (CSP requirement)."""
    index_path = os.path.join(PROJECT_ROOT, 'index.html')
    with open(index_path, encoding='utf-8') as f:
        content = f.read()

    # Anchor on the full opening tag so inline styles on the <nav> itself are caught
    start = content.find('<nav class="top-nav"')
    end   = content.find('</nav>', start)
    assert start != -1, "Could not find <nav class=\"top-nav\"> in index.html"
    nav_html = content[start:end]

    assert 'style="' not in nav_html, (
        "Main nav contains inline style= attributes — use CSS classes instead (CSP blocks unsafe-inline)"
    )


# Every external origin the CSP is allowed to grant, project-wide. Anything
# else showing up in the policy is an unreviewed new external dependency.
# The shipped policy trusts no Google origin (#758): the optional self-hosted
# Google Analytics hosts (GA_MEASUREMENT_ID env var, #131) are added at container
# start, only when that id is set (tests/security/test_csp_ga_hosts.py).
CHART_JS_URL = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js'
ALLOWED_CSP_ORIGINS = {
    "'self'",
    "'none'",
    'data:',
    # #934: attachment previews are blob: URLs made from same-origin thumbnail
    # responses; allowed in img-src only (test_blob_is_only_an_image_source).
    'blob:',
    # #914: the one Chart.js file, never the whole CDN host (jsDelivr serves any
    # npm package or GitHub file, so trusting the host trusts anyone's script).
    CHART_JS_URL,
}


@pytest.mark.security
def test_no_new_external_origins_introduced():
    """The CSP's allowlist must only ever reference known, reviewed origins —
    catches any unreviewed new external dependency (a PDF/image library, a
    new CDN, etc.) sneaking into the policy."""
    index_path = os.path.join(PROJECT_ROOT, 'index.html')
    with open(index_path, 'r', encoding='utf-8') as f:
        html = f.read()
    csp_match = re.search(r'Content-Security-Policy" content="([^"]+)"', html)
    assert csp_match, "Expected a CSP meta tag in index.html"
    csp = csp_match.group(1)
    assert "cdn.jsdelivr.net" in csp
    assert "'self'" in csp

    origins = set()
    for directive in csp.split(';'):
        parts = directive.strip().split()
        if not parts:
            continue
        origins.update(parts[1:])

    unexpected = origins - ALLOWED_CSP_ORIGINS
    assert not unexpected, f"Unreviewed new external origin(s) in CSP: {unexpected}"


@pytest.mark.security
def test_blob_is_only_an_image_source():
    """#934: blob: may show an attachment preview, never run or frame anything:
    a blob: script or frame source would let any page-made blob execute."""
    with open(os.path.join(PROJECT_ROOT, 'index.html'), 'r', encoding='utf-8') as f:
        csp = re.search(r'Content-Security-Policy" content="([^"]+)"', f.read()).group(1)
    with open(os.path.join(PROJECT_ROOT, 'nginx.conf'), 'r', encoding='utf-8') as f:
        nginx = f.read()
    policies = [csp] + re.findall(r'Content-Security-Policy "([^"]+)"', nginx)
    assert len(policies) > 1, 'expected the nginx CSP headers too'
    for policy in policies:
        with_blob = {d.strip().split()[0] for d in policy.split(';') if 'blob:' in d.strip().split()[1:]}
        assert with_blob <= {'img-src'}, f'blob: is allowed outside img-src: {with_blob}'


def _csp_sources(policy):
    return {src for directive in policy.split(';') for src in directive.strip().split()[1:]}


@pytest.mark.security
def test_csp_trusts_the_chart_js_file_not_the_cdn_host():
    """#914: every CSP copy (the index.html meta tag, each nginx add_header and the
    sub_filter rewrite patterns) names the exact Chart.js file the app loads, and
    never the bare CDN host. A Chart.js version bump must change all of them
    together, or the CSP would block the new file."""
    with open(os.path.join(PROJECT_ROOT, 'src', 'lazyModules.js'), encoding='utf-8') as f:
        loaded = re.search(r"script\.src = '([^']+)'", f.read())
    assert loaded, 'lazyModules.js no longer sets the Chart.js script.src'
    assert loaded.group(1) == CHART_JS_URL, 'Chart.js URL changed: update CHART_JS_URL and every CSP copy'

    with open(os.path.join(PROJECT_ROOT, 'index.html'), encoding='utf-8') as f:
        meta = re.search(r'Content-Security-Policy" content="([^"]+)"', f.read()).group(1)
    with open(os.path.join(PROJECT_ROOT, 'nginx.conf'), encoding='utf-8') as f:
        nginx = f.read()
    headers = re.findall(r'add_header Content-Security-Policy "([^"]+)"', nginx)
    assert len(headers) >= 2, 'expected the CSP header in the server block and its locations'
    # The GA variables are empty unless GA is on; drop them to compare sources.
    policies = [meta] + [re.sub(r'\$csp_ga_\w+', '', h) for h in headers]
    for policy in policies:
        sources = _csp_sources(policy)
        assert 'https://cdn.jsdelivr.net' not in sources, f'bare CDN host trusted: {policy}'
        assert not any(s.startswith('https://cdn.jsdelivr.net') and s != CHART_JS_URL for s in sources), policy
        for directive in ('script-src', 'connect-src'):
            part = next(d for d in policy.split(';') if d.strip().startswith(directive))
            assert CHART_JS_URL in part.split(), f'{directive} must allow {CHART_JS_URL}: {policy}'

    # The rewrite patterns must still match the meta tag's text, or GA hosts are never added.
    for pattern in re.findall(r'sub_filter "([^"]+)"', nginx):
        assert pattern in meta, f'sub_filter pattern no longer matches index.html: {pattern}'


@pytest.mark.security
def test_dockerfile_copies_pwa_assets():
    """The production Docker image must ship manifest.json, sw.js, and icons/ or the deployed app
    404s on them (nginx's 'root' serves exactly what's COPYed into the image)."""
    dockerfile_path = os.path.join(PROJECT_ROOT, 'Dockerfile')
    with open(dockerfile_path, 'r', encoding='utf-8') as f:
        content = f.read()

    copy_lines = [line for line in content.splitlines() if line.strip().startswith('COPY')]
    assert any('manifest.json' in line and 'sw.js' in line for line in copy_lines), (
        "Dockerfile must COPY manifest.json and sw.js into the image"
    )
    assert any('icons/' in line for line in copy_lines), (
        "Dockerfile must COPY the icons/ directory into the image"
    )


@pytest.mark.security
def test_copy_line_detection_catches_missing_pwa_assets():
    """The same COPY-line check must correctly flag a Dockerfile that forgot the PWA assets, not
    just pass everything it's handed."""
    fake_dockerfile = (
        "FROM nginx:1.29-alpine\n"
        "COPY index.html styles.css /usr/share/nginx/html/\n"
        "COPY src/ /usr/share/nginx/html/src/\n"
    )
    copy_lines = [line for line in fake_dockerfile.splitlines() if line.strip().startswith('COPY')]
    assert not any('manifest.json' in line and 'sw.js' in line for line in copy_lines)
    assert not any('icons/' in line for line in copy_lines)


@pytest.mark.security
def test_nginx_serves_service_worker_with_no_cache():
    """sw.js must not be served with the same 1-year-immutable rule as other static assets, or
    browsers won't pick up new app versions and the update-prompt flow can never fire."""
    nginx_path = os.path.join(PROJECT_ROOT, 'nginx.conf')
    with open(nginx_path, 'r', encoding='utf-8') as f:
        content = f.read()

    sw_block_match = re.search(r'location\s*=\s*/sw\.js\s*\{([^}]*)\}', content)
    assert sw_block_match, "nginx.conf must define a dedicated 'location = /sw.js' block"
    assert 'no-cache' in sw_block_match.group(1), "sw.js location block must set Cache-Control: no-cache"


@pytest.mark.security
def test_nginx_revalidates_stable_app_shell_assets():
    """Unhashed HTML, CSS, JS, and manifest URLs must not be cached immutable for a year."""
    nginx_path = os.path.join(PROJECT_ROOT, 'nginx.conf')
    with open(nginx_path, 'r', encoding='utf-8') as f:
        content = f.read()

    for path in ('/index.html', '/manifest.json', '/sw.js'):
        block_match = re.search(rf'location\s*=\s*{re.escape(path)}\s*\{{([^}}]*)\}}', content)
        assert block_match, f"nginx.conf must define a dedicated '{path}' block"
        assert 'no-cache' in block_match.group(1), f"{path} must revalidate before use"

    app_assets_match = re.search(r'location\s+~\*\s+\\\.\(css\|js\)\$\s*\{([^}]*)\}', content)
    assert app_assets_match, "nginx.conf must define a CSS/JS cache policy"
    assert 'no-cache' in app_assets_match.group(1), "CSS and JS must revalidate before use"
    assert 'immutable' not in app_assets_match.group(1), "CSS and JS with stable URLs cannot be immutable"


@pytest.mark.security
def test_stable_app_shell_cache_check_rejects_immutable_javascript():
    """The policy check must reject the former year-long immutable JavaScript rule."""
    stale_nginx = (
        'location ~* \\.(css|js)$ {\n'
        '    expires 1y;\n'
        '    add_header Cache-Control "public, immutable";\n'
        '}\n'
    )
    app_assets_match = re.search(r'location\s+~\*\s+\\\.\(css\|js\)\$\s*\{([^}]*)\}', stale_nginx)
    assert app_assets_match
    assert 'no-cache' not in app_assets_match.group(1)
    assert 'immutable' in app_assets_match.group(1)


@pytest.mark.security
def test_sw_no_cache_detection_catches_missing_block():
    """The same no-cache detection must correctly flag an nginx.conf with no dedicated sw.js block."""
    fake_nginx = "server {\n    location ~* \\.(css|js)$ {\n        expires 1y;\n    }\n}\n"
    match = re.search(r'location\s*=\s*/sw\.js\s*\{([^}]*)\}', fake_nginx)
    assert match is None


# --- optional self-hosted Google Analytics (#131) ---

@pytest.mark.security
def test_dockerfile_installs_ga_entrypoint_script():
    """The Docker image must install the GA env-config generator into
    /docker-entrypoint.d/ (the base nginx image already runs every executable
    script there before starting nginx) and make it executable, or
    GA_MEASUREMENT_ID will never reach the browser in a real deployment."""
    dockerfile_path = os.path.join(PROJECT_ROOT, 'Dockerfile')
    with open(dockerfile_path, 'r', encoding='utf-8') as f:
        content = f.read()

    assert '/docker-entrypoint.d/' in content, (
        "Dockerfile must COPY the GA env-config script into /docker-entrypoint.d/"
    )
    assert re.search(r'chmod\s+\+?x\S*\s+.*docker-entrypoint\.d', content) or \
        re.search(r'RUN\s+chmod[^\n]*docker-entrypoint\.d[^\n]*\.sh', content), (
        "The GA env-config script must be made executable or nginx's entrypoint will skip it"
    )


@pytest.mark.security
def test_nginx_serves_env_config_js_with_no_cache():
    """/env-config.js is regenerated every container start from GA_MEASUREMENT_ID
    -- it must never be cached, or a browser could keep an old (or a since-disabled)
    analytics id."""
    nginx_path = os.path.join(PROJECT_ROOT, 'nginx.conf')
    with open(nginx_path, 'r', encoding='utf-8') as f:
        content = f.read()

    block_match = re.search(r'location\s*=\s*/env-config\.js\s*\{([^}]*)\}', content)
    assert block_match, "nginx.conf must define a dedicated 'location = /env-config.js' block"
    assert 'no-cache' in block_match.group(1), "/env-config.js must not be cached"


@pytest.mark.security
def test_docker_compose_passes_ga_measurement_id_env_var():
    """docker-compose.yml must forward GA_MEASUREMENT_ID to the frontend
    (nginx) service, following the same optional-env-var pattern already
    used for SMTP_* on the server service."""
    compose_path = os.path.join(PROJECT_ROOT, 'docker-compose.yml')
    with open(compose_path, 'r', encoding='utf-8') as f:
        content = f.read()

    assert 'GA_MEASUREMENT_ID' in content, (
        "docker-compose.yml must pass GA_MEASUREMENT_ID through to the myfinances service"
    )


@pytest.mark.security
def test_codeql_action_version_consistent():
    """codeql.yml and trivy.yml must pin the same codeql-action major version.

    Both workflows write to the GitHub Security tab via the same underlying
    action. Pinning different majors means a breaking codeql-action release
    could surface in one workflow but not the other, making failures hard to
    diagnose. This test catches drift before it reaches CI.
    """
    workflows_dir = os.path.join(PROJECT_ROOT, '.github', 'workflows')
    reference_pattern = re.compile(
        r'^\s*(?:-\s*)?uses:\s*github/codeql-action/[^\s@#]+(.*)$', re.MULTILINE
    )
    version_pattern = re.compile(
        r'@(?:v(?P<tag>\d+)(?:\.\d+)*\s*(?:#.*)?'
        r'|[0-9a-fA-F]{40}\s+#\s*v(?P<pin>\d+)(?:\.\d+)*\s*)'
    )

    versions_by_file = {}
    for filename in ('codeql.yml', 'trivy.yml'):
        path = os.path.join(workflows_dir, filename)
        with open(path, encoding='utf-8') as f:
            content = f.read()
        references = reference_pattern.findall(content)
        assert references, f"{filename} must contain at least one github/codeql-action reference"
        found = []
        for reference in references:
            match = version_pattern.fullmatch(reference)
            assert match, (
                f"{filename}: invalid github/codeql-action reference {reference!r}; "
                "expected @vN or a 40-character hexadecimal SHA with an adjacent # vN version comment"
            )
            found.append('v' + (match.group('tag') or match.group('pin')))
        versions_by_file[filename] = found

    all_majors = {v for versions in versions_by_file.values() for v in versions}
    assert len(all_majors) == 1, (
        "github/codeql-action must use the same major version across codeql.yml and trivy.yml; "
        f"found: {dict((k, sorted(set(v))) for k, v in versions_by_file.items())}"
    )


@pytest.mark.security
@pytest.mark.parametrize('references', [
    ('@v4', '@v4'),
    ('@v4.39.5', '@v4'),
    ('@' + 'a' * 40 + ' # v4.39.5', '@' + 'B' * 40 + ' # v4.40.0'),
    ('@v4', '@' + 'a' * 40 + ' # v4.39.5'),
])
def test_codeql_action_version_check_accepts_valid_references(tmp_path, monkeypatch, references):
    """Exercise the workflow guard with both legacy tags and immutable pins."""
    workflows = tmp_path / '.github' / 'workflows'
    workflows.mkdir(parents=True)
    for filename, reference in zip(('codeql.yml', 'trivy.yml'), references):
        (workflows / filename).write_text(
            f'      - uses: github/codeql-action/analyze{reference}\n', encoding='utf-8'
        )
    monkeypatch.setitem(globals(), 'PROJECT_ROOT', str(tmp_path))
    test_codeql_action_version_consistent()


@pytest.mark.security
@pytest.mark.parametrize('content, error', [
    ('# v4.39.5\n', 'must contain at least one'),
    ('# uses: github/codeql-action/analyze@v4\n', 'must contain at least one'),
    *[(f'- uses: github/codeql-action/analyze{reference}\n', 'invalid') for reference in (
        '@' + 'a' * 39 + ' # v4.39.5',
        '@' + 'a' * 41 + ' # v4.39.5',
        '@' + 'g' * 40 + ' # v4.39.5',
        '@main # v4.39.5',
        '@ # v4.39.5',
        '@' + 'a' * 40,
        '@' + 'a' * 40 + '\n# v4.39.5',
        '@' + 'a' * 40 + ' # no version',
        '@' + 'a' * 40 + ' # v4garbage',
    )],
    ('- uses: github/codeql-action/analyze@v3\n', 'same major version'),
    ('- uses: github/codeql-action/analyze@' + 'a' * 40 + ' # v3.39.5\n', 'same major version'),
    ('- uses: github/codeql-action/init@v4\n'
     '- uses: github/codeql-action/analyze@v3\n', 'same major version'),
    ('- uses: github/codeql-action/init@v4\n'
     '- uses: github/codeql-action/analyze@bad # v4.39.5\n', 'invalid'),
])
def test_codeql_action_version_check_rejects_invalid_references(tmp_path, monkeypatch, content, error):
    """Comments and valid sibling steps cannot hide malformed or conflicting refs."""
    workflows = tmp_path / '.github' / 'workflows'
    workflows.mkdir(parents=True)
    (workflows / 'codeql.yml').write_text(content, encoding='utf-8')
    (workflows / 'trivy.yml').write_text(
        '- uses: github/codeql-action/upload-sarif@v4\n', encoding='utf-8'
    )
    monkeypatch.setitem(globals(), 'PROJECT_ROOT', str(tmp_path))
    with pytest.raises(AssertionError, match=error):
        test_codeql_action_version_consistent()


def main():
    """Run all static security checks."""
    print("\n" + "="*60)
    print("STATIC SECURITY ANALYSIS")
    print("="*60 + "\n")

    pytest.main([__file__, '-v', '-m', 'security'])


if __name__ == '__main__':
    main()
