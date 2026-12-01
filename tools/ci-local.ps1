# Run the repo's CI jobs locally, in containers (#767). A thin wrapper: it finds Git Bash and runs
# tools/ci-local.sh with the same arguments, so Windows users type
#
#     .\tools\ci-local.ps1 --quick
#
# Requirements: Docker Desktop and Git for Windows (https://git-scm.com/download/win). Run
# `.\tools\ci-local.ps1 --help` for the options.

$ErrorActionPreference = 'Stop'

function Find-GitBash {
    $roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, (Join-Path $env:LOCALAPPDATA 'Programs')) |
        Where-Object { $_ }
    foreach ($root in $roots) {
        foreach ($rel in @('Git\bin\bash.exe', 'Git\usr\bin\bash.exe')) {
            $candidate = Join-Path $root $rel
            if (Test-Path -LiteralPath $candidate) { return $candidate }
        }
    }
    # A bash.exe on PATH counts too, except WSL's launcher in System32 (it runs a different Linux).
    $onPath = Get-Command bash.exe -ErrorAction SilentlyContinue |
        Where-Object { $_.Source -notmatch '\\System32\\' } | Select-Object -First 1
    if ($onPath) { return $onPath.Source }
    return $null
}

$bash = Find-GitBash
if (-not $bash) {
    [Console]::Error.WriteLine('ci-local: Git Bash was not found.')
    [Console]::Error.WriteLine('Install Git for Windows (https://git-scm.com/download/win), then run this again.')
    exit 2
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    [Console]::Error.WriteLine('ci-local: docker was not found on PATH. Start Docker Desktop and try again.')
    exit 2
}

# Git Bash would rewrite container paths in arguments (/repo becomes C:/Program Files/Git/repo).
$env:MSYS_NO_PATHCONV = '1'
$env:MSYS2_ARG_CONV_EXCL = '*'

$script = Join-Path $PSScriptRoot 'ci-local.sh'
& $bash $script @args
exit $LASTEXITCODE
