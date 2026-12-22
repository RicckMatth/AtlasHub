function Get-AtlasFileHash([string]$Path) {
    $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose(); $stream.Dispose() }
}
function Test-AtlasFileHash([string]$Path, [string]$Hash) {
    try { return [IO.File]::Exists($Path) -and (Get-AtlasFileHash $Path) -eq $Hash }
    catch { return $false }
}

# Keep one rolling backup per workbook. Reuse the latest legacy backup if present.
function Save-AtlasLatestBackup {
    param([string]$Workbook, [string]$BackupDirectory, [string]$ExpectedHash)
    if (!(Test-AtlasFileHash $Workbook $ExpectedHash)) { throw 'A planilha mudou antes do backup. Atualize a previa.' }
    [IO.Directory]::CreateDirectory($BackupDirectory) | Out-Null
    $name = [IO.Path]::GetFileNameWithoutExtension($Workbook)
    $ext = [IO.Path]::GetExtension($Workbook)
    $latest = Join-Path $BackupDirectory ($name + '.latest' + $ext)
    if (![IO.File]::Exists($latest)) {
        $pattern = '^' + [Regex]::Escape($name) + '-\d{8}-\d{6}-[0-9a-f]{8,32}' + [Regex]::Escape($ext) + '$'
        $candidate = $null
        foreach ($path in [IO.Directory]::GetFiles($BackupDirectory)) {
            if ([IO.Path]::GetFileName($path) -match $pattern) {
                if (!$candidate -or [IO.File]::GetLastWriteTimeUtc($path) -gt [IO.File]::GetLastWriteTimeUtc($candidate)) { $candidate = $path }
            }
        }
        if ($candidate) { $latest = $candidate }
    }
    $temp = Join-Path $BackupDirectory ('.atlas-backup-' + [Guid]::NewGuid().ToString('N') + $ext)
    $sourceStream = $null; $backupStream = $null
    try {
        $sourceStream = [IO.File]::Open($Workbook, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
        $backupStream = [IO.File]::Open($temp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        $sourceStream.CopyTo($backupStream); $backupStream.Flush($true)
        $backupStream.Dispose(); $backupStream = $null
        $sourceStream.Dispose(); $sourceStream = $null
        if (!(Test-AtlasFileHash $temp $ExpectedHash) -or !(Test-AtlasFileHash $Workbook $ExpectedHash)) {
            throw 'A copia de seguranca nao corresponde a planilha. Nenhuma gravacao foi iniciada.'
        }
        if ([IO.File]::Exists($latest)) {
            $previousHash = Get-AtlasFileHash $latest
            $previous = Publish-AtlasWorkbook -Source $temp -Destination $latest -BackupDirectory $BackupDirectory -ExpectedHash $previousHash
            if (!(Test-AtlasFileHash $latest $ExpectedHash)) { throw ('Nao foi possivel confirmar o backup. Confira ' + $previous) }
            if ($previous -and $previous -ne $latest -and (Test-AtlasFileHash $previous $previousHash)) {
                try { [IO.File]::Delete($previous) }
                catch { throw ('O backup foi atualizado, mas nao foi possivel remover a copia anterior em ' + $previous + '. Nenhuma gravacao foi iniciada.') }
            }
        } else {
            [IO.File]::Move($temp, $latest)
        }
        if (!(Test-AtlasFileHash $latest $ExpectedHash)) { throw 'Nao foi possivel confirmar o backup.' }
        return $latest
    } finally {
        if ($backupStream) { $backupStream.Dispose() }
        if ($sourceStream) { $sourceStream.Dispose() }
        if ([IO.File]::Exists($temp)) { try { [IO.File]::Delete($temp) } catch {} }
    }
}

# Keep the original recoverable even on shares that do not support ReplaceFile.
function Publish-AtlasWorkbook {
    param(
        [string]$Source, [string]$Destination, [string]$BackupDirectory, [string]$ExpectedHash,
        [scriptblock]$ReplaceAction = { param($s,$d,$b) [IO.File]::Replace($s,$d,$b) },
        [scriptblock]$MoveAction = { param($s,$d) [IO.File]::Move($s,$d) }
    )
    if (!(Test-AtlasFileHash $Destination $ExpectedHash)) { throw 'A planilha original mudou ou ficou inacessivel. A substituicao foi interrompida.' }
    $newHash = Get-AtlasFileHash $Source
    $name = [IO.Path]::GetFileNameWithoutExtension($Destination)
    $ext = [IO.Path]::GetExtension($Destination)
    $id = [DateTime]::Now.ToString('yyyyMMdd-HHmmss', [Globalization.CultureInfo]::InvariantCulture) + '-' + [Guid]::NewGuid().ToString('N')
    try {
        [IO.Directory]::CreateDirectory($BackupDirectory) | Out-Null
        $backup = Join-Path $BackupDirectory ($name + '-' + $id + $ext)
    } catch {
        $backup = Join-Path ([IO.Path]::GetDirectoryName($Destination)) ('.atlas-backup-' + $id + $ext)
    }
    try {
        & $ReplaceAction $Source $Destination $backup
    } catch {
        # ReplaceFile can fail after moving a file. Inspect the actual state first.
        if ((Test-AtlasFileHash $Destination $newHash) -and (Test-AtlasFileHash $backup $ExpectedHash)) { return $backup }
        if (![IO.File]::Exists($Destination) -and (Test-AtlasFileHash $backup $ExpectedHash)) {
            try { [IO.File]::Move($backup, $Destination) }
            catch { throw ('Nao foi possivel restaurar o original. A copia original esta em ' + $backup + '. ' + $_.Exception.Message) }
        }
        if (!(Test-AtlasFileHash $Destination $ExpectedHash) -or !(Test-AtlasFileHash $Source $newHash)) {
            throw ('A substituicao ficou em estado indeterminado. Confira os arquivos antes de repetir. Backup: ' + $backup)
        }
        # Rename within the same directory first. Move never overwrites an existing file.
        $rollback = Join-Path ([IO.Path]::GetDirectoryName($Destination)) ('.atlas-original-' + $id + $ext)
        try { & $MoveAction $Destination $rollback }
        catch { throw ('A pasta nao permitiu renomear a planilha original. Verifique permissoes de exclusao/renomeacao e feche o Excel. ' + $_.Exception.Message) }
        try {
            if (!(Test-AtlasFileHash $rollback $ExpectedHash)) { throw 'O original mudou durante a gravacao.' }
            & $MoveAction $Source $Destination
        } catch {
            $failure = $_.Exception.Message
            if (![IO.File]::Exists($Destination)) {
                try { [IO.File]::Move($rollback, $Destination) }
                catch { throw ('Falha ao salvar e restaurar. O original esta em ' + $rollback + '. ' + $_.Exception.Message) }
            } else {
                throw ('Falha ao salvar. O original foi preservado em ' + $rollback + '. ' + $failure)
            }
            throw ('Falha ao salvar. O original foi restaurado. ' + $failure)
        }
        if (!(Test-AtlasFileHash $Destination $newHash)) { throw ('Nao foi possivel confirmar a nova planilha. O original esta em ' + $rollback) }
        try { [IO.File]::Move($rollback, $backup) }
        catch { return $rollback }
        return $backup
    }
    if (!(Test-AtlasFileHash $Destination $newHash) -or !(Test-AtlasFileHash $backup $ExpectedHash)) {
        throw ('Nao foi possivel confirmar a substituicao. Confira a planilha e o backup em ' + $backup)
    }
    return $backup
}
