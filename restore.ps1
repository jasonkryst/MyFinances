#Requires -Version 5.1
# Restore the Postgres data volume from a backup.ps1 (or backup service) dump.
# DESTRUCTIVE: replaces every object in the myfinances database with the dump.
#
# All or nothing: the dump is checked before anything is touched, and the
# restore runs as one transaction, so an error (a cut-off or broken dump)
# rolls everything back and the database is left as it was. The server is
# stopped for the restore and started again afterwards, whatever the outcome.
#
# Attachments (#934): -Attachments <the .attachments.tar beside the dump>
# replaces the attachments volume with it, after the database restore
# succeeded. Without it the files stay as they are (an attachment whose file
# is not there shows as missing).
#
#   .\restore.ps1 -Path <dump-file> [-Attachments <tar-file>] [-Yes]
param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    [string]$Attachments = "",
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
if ($Attachments -and (-not (Test-Path -LiteralPath $Attachments -PathType Leaf) -or (Get-Item -LiteralPath $Attachments).Length -eq 0)) {
    Stop-Restore "$Attachments not found or empty; the database was not touched."
}

# Runs $Script in a one-off container of the server image (the attachments
# volume mounted), with the tar mounted read-only at /in/attachments.tar. Not a
# pipe (Windows PowerShell 5.1 pipes text and would corrupt the tar) and not a
# copy into the container (it is read-only, and its /tmp a small in-memory
# mount). $Script holds no double quote: Windows PowerShell 5.1 passes those to
# a native program unescaped, and sh would get a broken script.
function Invoke-AttachmentsShell([string]$Script) {
    $full = (Get-Item -LiteralPath $Attachments).FullName
    docker compose run --rm --no-deps -T -v "${full}:/in/attachments.tar:ro" --entrypoint sh server -c $Script | Out-Null
    return ($LASTEXITCODE -eq 0)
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

    # The whole tar is read here, so a cut-off or wrong file is refused now;
    # and no entry may point outside the attachments folder.
    if ($Attachments) {
        # tar warns (on stderr) when it strips a leading / or ../ from a name: any
        # warning refuses the tar. Only plain files and folders: busybox lists a
        # symlink as l... and a hard link as "name -> target".
        $ok = Invoke-AttachmentsShell 'tar -tvf /in/attachments.tar 2> /tmp/err > /tmp/list && [ ! -s /tmp/err ] && ! grep -Eq ''^[^d-]| -> '' /tmp/list'
        if (-not $ok) { Stop-Restore "$Attachments is not a readable attachments tar; the database was not touched." }
    }

    if (-not $Yes) {
        Write-Host "This will REPLACE all data in the myfinances-postgres database with the"
        Write-Host "contents of $Path. The server is stopped during the restore."
        if ($Attachments) { Write-Host "The attachments are replaced with the files in $Attachments." }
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

    if ($Attachments) {
        Write-Host "Restoring the attachments from $Attachments"
        $ok = Invoke-AttachmentsShell 'set -e; find /data/attachments -mindepth 1 -delete; tar -xf /in/attachments.tar -C /data/attachments'
        if (-not $ok) { Stop-Restore "the database was restored, but the attachments were not; run the same command again." }
    }
    else {
        Write-Host "WARNING: the attachments were not restored. The files on the attachments volume stay; any the restored" -ForegroundColor Yellow
        Write-Host "database does not name are moved to .orphaned in the volume within a day and deleted 30 days later," -ForegroundColor Yellow
        Write-Host "and an attachment whose file is not there shows as missing. Give -Attachments <the .attachments.tar" -ForegroundColor Yellow
        Write-Host "beside the dump> to restore them." -ForegroundColor Yellow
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
