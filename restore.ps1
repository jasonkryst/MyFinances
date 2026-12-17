#Requires -Version 5.1
# Restore the Postgres data volume from a backup.ps1 (or backup service) dump.
# DESTRUCTIVE: replaces every object in the myfinances database with the dump.
#
# All or nothing: the dump is checked before anything is touched, and the
# restore runs as one transaction, so an error (a cut-off or broken dump)
# rolls everything back and the database is left as it was. The server is
# stopped for the restore and started again afterwards, whatever the outcome.
#
#   .\restore.ps1 -Path <dump-file> [-Yes]
param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    # Skip the confirmation prompt.
    [switch]$Yes
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
# Windows PowerShell 5.1 does not stop when a native command (docker) fails,
# so every docker call below checks $LASTEXITCODE itself.

function Stop-Restore([string]$Message) {
    Write-Host "ERROR: $Message" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    Stop-Restore "$Path not found (or not a file); the database was not touched."
}
if ((Get-Item -LiteralPath $Path).Length -eq 0) {
    Stop-Restore "$Path is empty; the database was not touched."
}

$running = docker compose ps --status running -q postgres
if ($LASTEXITCODE -ne 0 -or -not $running) {
    Stop-Restore "postgres is not running; start it with 'docker compose up -d postgres'. Nothing was changed."
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$containerTmp = "/tmp/myfinances-restore-$timestamp.dump"
$containerScript = "$containerTmp.sh"
$serverWasRunning = $false
$serverStopped = $false
$restoring = $false

try {
    docker compose cp $Path "postgres:${containerTmp}"
    if ($LASTEXITCODE -ne 0) { Stop-Restore "could not copy $Path into the postgres container; the database was not touched." }
    docker compose cp (Join-Path $PSScriptRoot "server/scripts/restore-dump.sh") "postgres:${containerScript}"
    if ($LASTEXITCODE -ne 0) { Stop-Restore "could not copy the restore script into the postgres container; the database was not touched." }

    # The table of contents comes first in a custom-format dump: this catches
    # a wrong file or a broken header. A file cut off later is caught by the
    # one-transaction restore below, which then rolls back.
    docker compose exec -T postgres pg_restore -l $containerTmp | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Stop-Restore "$Path is not a readable pg_dump archive; the database was not touched."
    }

    if (-not $Yes) {
        Write-Host "This will REPLACE all data in the myfinances-postgres database with the"
        Write-Host "contents of $Path. The server is stopped during the restore."
        $confirm = Read-Host "Type 'yes' to continue"
        if ($confirm -ne "yes") {
            Write-Host "Aborted."
            exit 1
        }
    }

    $serverRunning = docker compose ps --status running -q server
    $serverWasRunning = [bool]$serverRunning
    $serverStopped = $true
    docker compose stop server | Out-Null

    Write-Host "Restoring $Path -> myfinances-postgres"
    $restoring = $true
    docker compose exec -T postgres sh $containerScript $containerTmp
    $restoring = $false
    if ($LASTEXITCODE -ne 0) {
        Stop-Restore "Restore failed; the transaction was rolled back and the database is unchanged."
    }

    Write-Host "Done."
}
finally {
    # Interrupted mid-restore (Ctrl+C): that stops the docker client here, not
    # the restore it started in the container, which would carry on and
    # commit. Stop it, so its transaction rolls back, before the server starts.
    if ($restoring) {
        Write-Host "Interrupted: stopping the restore; its transaction rolls back and the database is unchanged."
        docker compose exec -T postgres pkill -TERM -f $containerTmp | Out-Null
        for ($i = 0; $i -lt 10; $i++) {
            docker compose exec -T postgres pgrep -f $containerTmp | Out-Null
            if ($LASTEXITCODE -ne 0) { break }
            Start-Sleep -Seconds 1
        }
    }
    docker compose exec -T postgres rm -f $containerTmp "$containerTmp.restore" $containerScript | Out-Null
    if ($serverStopped -and $serverWasRunning) {
        Write-Host "Starting the server again."
        docker compose start server | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Host "WARNING: could not start the server; run 'docker compose start server'."
        }
    }
}
