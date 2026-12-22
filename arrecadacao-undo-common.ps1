# Journals are immutable. A ready marker is created only after Excel saves.
function Get-AtlasUndoDirectory([string]$Workbook) {
    return Join-Path ([IO.Path]::GetDirectoryName($Workbook)) 'Atlas_Backups'
}
function New-AtlasUndoJournal {
    param([string]$Workbook,[string]$Sheet,[array]$Cells)
    $dir = Get-AtlasUndoDirectory $Workbook
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    $prefix = [IO.Path]::GetFileName($Workbook) + '.atlas-undo.'
    # The workbook lock serializes writers even when workstation clocks differ.
    $sequence = [decimal]::Parse([DateTime]::UtcNow.ToString('yyyyMMddHHmmssfffffff'), [Globalization.CultureInfo]::InvariantCulture)
    foreach ($existing in [IO.Directory]::GetFiles($dir, ($prefix + '*.json'))) {
        $suffix = [IO.Path]::GetFileName($existing).Substring($prefix.Length)
        if ($suffix -match '^(\d{21})-[0-9a-f]{32}\.json$') {
            $prior = [decimal]::Parse($Matches[1], [Globalization.CultureInfo]::InvariantCulture)
            if ($prior -ge $sequence) { $sequence = $prior + 1 }
        }
    }
    $id = $sequence.ToString('000000000000000000000', [Globalization.CultureInfo]::InvariantCulture) + '-' + [Guid]::NewGuid().ToString('N')
    $file = Join-Path $dir ($prefix + $id + '.json')
    $record = @{version=1; workbook=[IO.Path]::GetFileName($Workbook); sheet=$Sheet; cells=@($Cells); createdUtc=[DateTime]::UtcNow.ToString('o')}
    $bytes = [Text.Encoding]::UTF8.GetBytes(($record | ConvertTo-Json -Depth 8 -Compress))
    $stream = [IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
    return $file
}
function Set-AtlasUndoMarker([string]$Journal,[string]$Marker) {
    $stream = [IO.File]::Open(($Journal + '.' + $Marker),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $stream.Flush($true) } finally { $stream.Dispose() }
}
function Get-AtlasLatestUndoJournal([string]$Workbook) {
    $dir = Get-AtlasUndoDirectory $Workbook
    if (![IO.Directory]::Exists($dir)) { return $null }
    $prefix = [IO.Path]::GetFileName($Workbook) + '.atlas-undo.'
    $pattern = '^' + [Regex]::Escape($prefix) + '(\d{21}-[0-9a-f]{32})\.json$'
    $candidates = @([IO.Directory]::GetFiles($dir) | Where-Object {
        [IO.Path]::GetFileName($_) -match $pattern -and ![IO.File]::Exists($_ + '.aborted') -and ![IO.File]::Exists($_ + '.undone')
    } | Sort-Object -Descending)
    if ($candidates.Count) {
        if (![IO.File]::Exists($candidates[0] + '.ready')) { throw 'O ultimo preenchimento ficou sem confirmacao. Confira a planilha e o backup antes de desfazer.' }
        return $candidates[0]
    }
    return $null
}
