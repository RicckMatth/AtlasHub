param([Parameter(Mandatory=$true)][string]$InputPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
function Send-Event($eventData) {
    [Console]::WriteLine(($eventData | ConvertTo-Json -Compress -Depth 8))
    [Console]::Out.Flush()
}
function Normalize-Label($value) {
    $s = ([string]$value).Normalize([System.Text.NormalizationForm]::FormD)
    return (($s -replace '[\u0300-\u036f]','').ToUpperInvariant() -replace '[^A-Z0-9]','')
}
function To-Cents($value) {
    if ($null -eq $value -or $value -is [string]) { throw 'Valor numerico ausente ou invalido.' }
    return [long][Math]::Round(([double]$value * 100), 0, [MidpointRounding]::AwayFromZero)
}
function File-Hash($file) { return (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() }
function Assert-Totals($sheet, $plan) {
    $checked = @()
    foreach ($t in $plan.totals) {
        $cell = $sheet.Range([string]$t.address)
        if ($cell.Application.WorksheetFunction.IsError($cell)) {
            throw ('Erro no total ' + $t.label + ' em ' + $t.address + '. O original foi preservado.')
        }
        try { $actual = To-Cents $cell.Value2 }
        catch { throw ('Total ' + $t.label + ' vazio ou invalido em ' + $t.address + '. Confira a formula. O original foi preservado.') }
        if ($actual -ne [long]$t.expected) {
            $culture = [Globalization.CultureInfo]::GetCultureInfo('pt-BR')
            $found = ([decimal]$actual / 100).ToString('N2', $culture)
            $expected = ([decimal]$t.expected / 100).ToString('N2', $culture)
            throw ('Total ' + $t.label + ' divergente em ' + $t.address + ': planilha ' + $found + ', PDF ' + $expected + '. O original foi preservado.')
        }
        $checked += @{address=[string]$t.address;cents=$actual}
    }
    return $checked
}
$excel = $null; $book = $null; $sheet = $null; $lockStream = $null
$temp = $null; $lock = $null; $ownsLock = $false
try {
    $plan = Get-Content -LiteralPath $InputPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $file = [IO.Path]::GetFullPath([string]$plan.file)
    $dir = [IO.Path]::GetDirectoryName($file)
    $lock = $file + '.atlas-arrec.lock'
    try {
        $lockStream = [IO.File]::Open($lock, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        $ownsLock = $true
    } catch { throw 'A planilha esta em uso por outra execucao ou existe uma trava de execucao anterior.' }
    if ((File-Hash $file) -ne $plan.hash) { throw 'A planilha foi alterada. Atualize a previa.' }
    # Do not replace a workbook currently open for editing.
    $probe = [IO.File]::Open($file, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
    $probe.Dispose()
    $temp = Join-Path $dir ('.atlas-' + [Guid]::NewGuid().ToString('N') + [IO.Path]::GetExtension($file))
    [IO.File]::Copy($file, $temp, $false)
    if ((File-Hash $temp) -ne $plan.hash) { throw 'A copia nao corresponde ao original.' }
    Send-Event @{type='progress';stage='copy';message='Copia de trabalho criada.'}
    $excel = New-Object -ComObject Excel.Application
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $excel.EnableEvents = $false
    $excel.AutomationSecurity = 3
    $book = $excel.Workbooks.Open($temp, 0, $false)
    if ($book.ReadOnly) { throw 'A copia foi aberta somente para leitura.' }
    $sheet = $book.Worksheets.Item([string]$plan.sheet)
    if ($sheet.ProtectContents) { throw 'A aba esta protegida.' }
    $allowed = @{}
    foreach ($r in $plan.rows) {
        $label = [string]$sheet.Cells.Item(([int]$r.row), 2).Value2
        if ((Normalize-Label $label) -ne (Normalize-Label $r.label)) { throw 'O rotulo de uma linha mudou.' }
        if ((Normalize-Label $label) -match '^(GR|TOTAL|VALORTOTAL|SALDO)') { throw 'Linha protegida.' }
        $allowed[[string]$r.address] = $true
    }
    foreach ($w in $plan.writes) {
        $address = [string]$w.address
        if (!$allowed.ContainsKey($address)) { throw 'Celula fora dos demonstrativos.' }
        $cell = $sheet.Range($address)
        if ($cell.HasFormula) { throw ('Formula protegida em ' + $address) }
        if ((Normalize-Label ([string]$sheet.Cells.Item(([int]$w.row),2).Value2)) -ne (Normalize-Label $w.label)) { throw 'Rotulo alterado.' }
        $cell.Value2 = [double]([double]$w.cents / 100.0)
        Send-Event @{type='progress';stage='cell';address=$address;cents=[long]$w.cents;message=('Preenchendo ' + $address)}
    }
    $excel.CalculateFullRebuild()
    foreach ($r in $plan.rows) {
        if ((To-Cents ($sheet.Range([string]$r.address).Value2)) -ne [long]$r.expected) { throw ('Divergencia na celula ' + $r.address) }
    }
    $checked = @(Assert-Totals $sheet $plan)
    $book.Save()
    $checked = @(Assert-Totals $sheet $plan)
    foreach ($t in $checked) {
        Send-Event @{type='progress';stage='total';address=$t.address;cents=$t.cents;message=('Total conferido em ' + $t.address)}
    }
    $book.Close($false); $book = $null
    $excel.Quit(); $excel = $null
    if ((File-Hash $file) -ne $plan.hash) { throw 'O original mudou durante a execucao. Nenhuma substituicao foi feita.' }
    $probe = [IO.File]::Open($file, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
    $probe.Dispose()
    $backupDir = Join-Path $dir 'Atlas_Backups'
    [IO.Directory]::CreateDirectory($backupDir) | Out-Null
    $backup = Join-Path $backupDir (([IO.Path]::GetFileNameWithoutExtension($file)) + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0,8) + [IO.Path]::GetExtension($file))
    # Replace with a backup on the same volume. Fail closed if the share does not support it.
    [IO.File]::Replace($temp, $file, $backup)
    $temp = $null
    Send-Event @{type='result';ok=$true;backup=$backup}
} catch {
    Send-Event @{type='result';ok=$false;error=$_.Exception.Message}
    exit 1
} finally {
    if ($book) { try { $book.Close($false) } catch {} }
    if ($excel) { try { $excel.Quit() } catch {} }
    if ($temp -and (Test-Path -LiteralPath $temp)) { try { Remove-Item -LiteralPath $temp -Force } catch {} }
    if ($lockStream) { $lockStream.Dispose() }
    if ($ownsLock) { try { Remove-Item -LiteralPath $lock -Force } catch {} }
    if ($sheet) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($sheet) }
}
