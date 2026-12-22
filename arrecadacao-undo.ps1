param([Parameter(Mandatory=$true)][string]$InputPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'arrecadacao-save.ps1')
. (Join-Path $PSScriptRoot 'excel-running.ps1')
. (Join-Path $PSScriptRoot 'arrecadacao-undo-common.ps1')
function Send-Event($data) {
    [Console]::WriteLine(($data | ConvertTo-Json -Compress -Depth 8))
    [Console]::Out.Flush()
}
$excel=$null; $book=$null; $sheet=$null; $settings=$null; $lockStream=$null
$ownsLock=$false; $attached=$false; $keepOpen=$false; $saveStarted=$false; $changed=@()
try {
    $request = Get-Content -LiteralPath $InputPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $file = [IO.Path]::GetFullPath([string]$request.file)
    $lock = $file + '.atlas-arrec.lock'
    try {
        $lockStream = [IO.File]::Open($lock,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        $ownsLock=$true
    } catch { throw 'A planilha esta em uso por outra automacao.' }
    $journal = Get-AtlasLatestUndoJournal $file
    if (!$journal -or [IO.Path]::GetFileName($journal) -ne [string]$request.journalName) {
        throw 'O ultimo preenchimento mudou. Atualize a tela antes de desfazer.'
    }
    $record = Get-Content -LiteralPath $journal -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($record.version -ne 1 -or $record.workbook -ne [IO.Path]::GetFileName($file) -or
        !$record.sheet -or @($record.cells).Count -lt 1 -or @($record.cells).Count -gt 100) {
        throw 'Registro de desfazer invalido.'
    }
    $open = Find-OpenWorkbook $file
    if ($open -and $open.Workbook) {
        $excel=$open.Application; $book=$open.Workbook; $attached=$true
        if (!$book.Saved) { throw 'Salve as alteracoes pendentes no Excel antes de desfazer.' }
    } else {
        $probe=[IO.File]::Open($file,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
        $probe.Dispose()
    }
    # Preserve a copy of the current workbook before undoing.
    $hash=Get-AtlasFileHash $file
    $backup=Save-AtlasLatestBackup -Workbook $file -BackupDirectory (Get-AtlasUndoDirectory $file) -ExpectedHash $hash
    Send-Event @{type='progress';stage='backup';message='Backup atualizado antes de desfazer.'}
    if (!$attached) {
        $probe=[IO.File]::Open($file,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
        $probe.Dispose()
        $excel=New-Object -ComObject Excel.Application
    }
    $settings=@{DisplayAlerts=$excel.DisplayAlerts;EnableEvents=$excel.EnableEvents;ScreenUpdating=$excel.ScreenUpdating;AutomationSecurity=$excel.AutomationSecurity}
    $excel.Visible=$true; $excel.WindowState=-4137
    $excel.DisplayAlerts=$false; $excel.EnableEvents=$false; $excel.ScreenUpdating=$true; $excel.AutomationSecurity=3
    if (!$attached) { $book=$excel.Workbooks.Open($file,0,$false) }
    if ($book.ReadOnly) { throw 'A planilha esta somente para leitura.' }
    $sheet=$book.Worksheets.Item([string]$record.sheet)
    if ($sheet.ProtectContents) { throw 'A aba esta protegida.' }
    $book.Activate(); $sheet.Activate()
    $seen=@{}
    # Validate all target cells before changing any of them.
    foreach ($entry in $record.cells) {
        $address=[string]$entry.address
        if ($address -notmatch '^[A-Z]{1,3}[1-9][0-9]{0,3}$' -or $seen.ContainsKey($address) -or $null -eq $entry.afterCents) { throw 'Endereco invalido no registro.' }
        $seen[$address]=$true
        $cell=$sheet.Range($address)
        $value=$cell.Value2
        if ($cell.HasFormula -or $null -eq $value -or $value -is [string] -or $value -is [bool] -or
            [Math]::Abs(([double]$value * 100) - [double]$entry.afterCents) -gt 0.0001) {
            throw ('A celula ' + $address + ' mudou depois do preenchimento. Nada foi desfeito.')
        }
        if ($null -ne $entry.before -and $entry.before -is [string]) { throw ('Valor anterior nao numerico em ' + $address + '. Confira manualmente.') }
    }
    foreach ($entry in $record.cells) {
        $address=[string]$entry.address
        $cell=$sheet.Range($address)
        $changed += @{address=$address;value=$cell.Value2}
        if ($null -eq $entry.before) { $cell.ClearContents() } else { $cell.Value2=$entry.before }
        Send-Event @{type='progress';stage='undo-cell';message=('Restaurando ' + $address)}
    }
    $excel.CalculateFullRebuild()
    $saveStarted=$true
    $book.Save()
    if (!$book.Saved) { throw 'O Excel nao confirmou o salvamento.' }
    $keepOpen=$true
    $marked=$true
    try { Set-AtlasUndoMarker $journal 'undone' } catch { $marked=$false }
    Send-Event @{type='result';ok=$true;backup=$backup;marked=$marked}
} catch {
    $message=$_.Exception.Message
    if (!$saveStarted -and $sheet -and $changed.Count) {
        try {
            foreach ($entry in $changed) { $sheet.Range([string]$entry.address).Value2=$entry.value }
            $excel.CalculateFullRebuild()
        } catch { $message += ' Confira as celulas na planilha aberta.' }
    }
    if ($saveStarted) { $message += ' O salvamento foi iniciado. Confira a planilha e o backup antes de repetir.' }
    Send-Event @{type='result';ok=$false;error=$message}
    exit 1
} finally {
    if ($excel -and $settings) {
        try { $excel.DisplayAlerts=$settings.DisplayAlerts } catch {}
        try { $excel.EnableEvents=$settings.EnableEvents } catch {}
        try { $excel.ScreenUpdating=$settings.ScreenUpdating } catch {}
        try { $excel.AutomationSecurity=$settings.AutomationSecurity } catch {}
    }
    if (!$keepOpen -and !$attached) {
        if ($book) { try { $book.Close($false) } catch {} }
        if ($excel) { try { $excel.Quit() } catch {} }
    }
    if ($lockStream) { $lockStream.Dispose() }
    if ($ownsLock) { try { Remove-Item -LiteralPath $lock -Force } catch {} }
}
