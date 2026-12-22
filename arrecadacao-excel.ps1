param([Parameter(Mandatory=$true)][string]$InputPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'arrecadacao-save.ps1')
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
function Assert-WorkbookAvailable($file) {
    try {
        $probe = [IO.File]::Open($file, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        $probe.Dispose()
    } catch { throw ('Nao foi possivel acessar a planilha para gravacao. Feche o Excel e verifique as permissoes da pasta e do arquivo. ' + $_.Exception.Message) }
}
function Assert-PlannedTotals($plan) {
    if (@($plan.totals).Count -ne 4) { throw 'A conferencia dos quatro totais esta incompleta. O original foi preservado.' }
    $checked = @()
    foreach ($t in $plan.totals) {
        if ($null -eq $t.planned -or $null -eq $t.expected) {
            throw ('Soma prevista ausente para ' + $t.label + '. O original foi preservado.')
        }
        $planned = [long]$t.planned
        $expected = [long]$t.expected
        if ($planned -ne $expected) {
            throw ('Soma prevista divergente para ' + $t.label + '. PDF ' + $expected + ' centavos, demonstrativos ' + $planned + ' centavos. O original foi preservado.')
        }
        $checked += @{address=[string]$t.address;cents=$planned}
    }
    return $checked
}
$excel = $null; $book = $null; $sheet = $null; $lockStream = $null
$temp = $null; $lock = $null; $ownsLock = $false; $publishing = $false; $totalFormulas = @{}
try {
    $plan = Get-Content -LiteralPath $InputPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $checked = @(Assert-PlannedTotals $plan)
    $file = [IO.Path]::GetFullPath([string]$plan.file)
    $dir = [IO.Path]::GetDirectoryName($file)
    $lock = $file + '.atlas-arrec.lock'
    try {
        $lockStream = [IO.File]::Open($lock, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        $ownsLock = $true
    } catch { throw 'A planilha esta em uso por outra execucao ou existe uma trava de execucao anterior.' }
    if ((File-Hash $file) -ne $plan.hash) { throw 'A planilha foi alterada. Atualize a previa.' }
    # Do not replace a workbook currently open for editing.
    Assert-WorkbookAvailable $file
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
    foreach ($t in $plan.totals) {
        $cell = $sheet.Range([string]$t.address)
        $totalFormulas[[string]$t.address] = if ($cell.HasFormula) { [string]$cell.Formula } else { $null }
    }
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
    foreach ($t in $plan.totals) {
        $address = [string]$t.address
        $cell = $sheet.Range($address)
        $before = $totalFormulas[$address]
        if ($null -ne $before -and (!$cell.HasFormula -or [string]$cell.Formula -ne $before)) {
            throw ('A formula do total em ' + $address + ' foi alterada. O original foi preservado.')
        }
        if ($null -eq $before -and $cell.HasFormula) {
            throw ('Foi criada uma formula no total em ' + $address + '. O original foi preservado.')
        }
    }
    $checked = @(Assert-PlannedTotals $plan)
    $book.Save()
    foreach ($t in $checked) {
        Send-Event @{type='progress';stage='total';address=$t.address;cents=$t.cents;message=('Soma dos demonstrativos conferida com o PDF em ' + $t.address)}
    }
    $book.Close($false)
    if ($cell) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($cell); $cell = $null }
    if ($sheet) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($sheet); $sheet = $null }
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($book); $book = $null
    $excel.Quit()
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel); $excel = $null
    if ((File-Hash $file) -ne $plan.hash) { throw 'O original mudou durante a execucao. Nenhuma substituicao foi feita.' }
    Assert-WorkbookAvailable $file
    $backupDir = Join-Path $dir 'Atlas_Backups'
    $publishing = $true
    $backup = Publish-AtlasWorkbook -Source $temp -Destination $file -BackupDirectory $backupDir -ExpectedHash $plan.hash
    $temp = $null
    Send-Event @{type='result';ok=$true;backup=$backup}
} catch {
    $message = $_.Exception.Message
    if ($publishing -and $temp -and [IO.File]::Exists($temp)) { $message += ' A copia preenchida foi mantida em ' + $temp + '.' }
    Send-Event @{type='result';ok=$false;error=$message}
    exit 1
} finally {
    if ($book) { try { $book.Close($false) } catch {} }
    if ($excel) { try { $excel.Quit() } catch {} }
    if (!$publishing -and $temp -and (Test-Path -LiteralPath $temp)) { try { Remove-Item -LiteralPath $temp -Force } catch {} }
    if ($lockStream) { $lockStream.Dispose() }
    if ($ownsLock) { try { Remove-Item -LiteralPath $lock -Force } catch {} }
    if ($sheet) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($sheet) }
}
