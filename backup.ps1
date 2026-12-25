#Requires -Version 5.1
# Back up the Postgres data volume used by the optional self-hosted backend.
# Writes a pg_dump custom-format archive (restorable with restore.ps1) to
# BackupDir (default .\backups). Safe to run against a live stack -- pg_dump
# takes a consistent snapshot without blocking normal reads/writes.
#
# Dumps to a temp path inside the postgres container first, then copies it
# out with `docker compose cp` -- piping pg_dump's binary output straight
# through a shell redirect is not reliably byte-safe on every platform
# (notably PowerShell), so both backup.ps1 and backup.sh use this same
# two-step approach.
param(
    [string]$BackupDir = "backups"
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
# The app version the data belongs to (#897); "unknown" before 8.33.0. Windows
# PowerShell turns a native command's stderr into an error under "Stop".
$ErrorActionPreference = "Continue"
$version = "$(docker compose exec -T postgres psql -U myfinances -d myfinances -XtAc "SELECT version FROM app_versions ORDER BY id DESC LIMIT 1" 2>$null)".Trim()
$ErrorActionPreference = "Stop"
$label = if ($version -match '^\d+\.\d+\.\d+$') { "v$version" } else { "unknown" }
$file = Join-Path $BackupDir "myfinances-$timestamp-$label.dump"
$containerTmp = "/tmp/myfinances-backup-$timestamp.dump"

New-Item -ItemType Directory -Force $BackupDir | Out-Null

Write-Host "Backing up myfinances-postgres -> $file"
docker compose exec -T postgres pg_dump -U myfinances -d myfinances -Fc -f $containerTmp
docker compose cp "postgres:${containerTmp}" $file
docker compose exec -T postgres rm -f $containerTmp

# #934: the attachments' files, in a tar beside the dump (after it, so the tar
# holds every file the dump names). The running server has the volume; the tar
# streams straight out of it (its /tmp is a small in-memory mount). Windows
# PowerShell re-encodes a native command's redirected output, so cmd does the
# redirect (the path through an environment variable, never quoted into it);
# elsewhere sh does. A .part file is renamed once complete.
$tar = $file -replace '\.dump$', '.attachments.tar'
$tarPart = "$tar.part"
$restoreArgs = "-Path `"$file`""
$serverRunning = docker compose ps --status running -q server
$tarOk = $false
if ($serverRunning) {
    $env:MF_TAR_PART = $tarPart
    try {
        if ($env:OS -eq 'Windows_NT') {
            cmd /c 'docker compose exec -T server tar -cf - -C /data/attachments --exclude=./.tmp --exclude=./.orphaned . > "%MF_TAR_PART%"'
        }
        else {
            sh -c 'docker compose exec -T server tar -cf - -C /data/attachments --exclude=./.tmp --exclude=./.orphaned . > "$MF_TAR_PART"'
        }
        if ($LASTEXITCODE -eq 0) {
            Move-Item -LiteralPath $tarPart -Destination $tar -Force
            $tarOk = $true
        }
    }
    finally {
        Remove-Item Env:MF_TAR_PART -ErrorAction SilentlyContinue
        if (-not $tarOk) { Remove-Item -LiteralPath $tarPart -Force -ErrorAction SilentlyContinue }
    }
}
if ($tarOk) {
    $restoreArgs = "$restoreArgs -Attachments `"$tar`""
    Write-Host "Attachments: $tar"
}
else {
    Write-Host "WARNING: the attachments were not backed up (is the server running?); the database backup is fine." -ForegroundColor Yellow
}

$size = "{0:N1} MB" -f ((Get-Item $file).Length / 1MB)
Write-Host "Done ($size). Restore with: .\restore.ps1 $restoreArgs"
