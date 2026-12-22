param([Parameter(Mandatory=$true)][string]$InputPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'arrecadacao-save.ps1')
. (Join-Path $PSScriptRoot 'excel-running.ps1')
. (Join-Path $PSScriptRoot 'arrecadacao-undo-common.ps1')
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
function File-Hash($file) { return Get-AtlasFileHash $file }
function Assert-WorkbookAvailable($file) {
    try {
        $probe = [IO.File]::Open($file, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        $probe.Dispose()
    } catch { throw ('Nao foi possivel acessar a planilha para gravacao. O Excel aberto nao foi localizado nesta sessao. Verifique se o arquivo esta em uso em outro computador ou sem permissao de gravacao. ' + $_.Exception.Message) }
}
function Assert-PlannedTotals($plan) {
    if (@($plan.totals).Count -ne 4) { throw 'A conferencia dos quatro totais esta incompleta. O original foi preservado.' }
    $checked = @()
    $ids = @($plan.totals | ForEach-Object { [string]$_.id } | Sort-Object -Unique)
    if ($ids.Count -ne 4 -or @($ids | Where-Object { $_ -notin @('credito','repasses','receitas','total') }).Count) {
        throw 'Identificadores de totais invalidos.'
    }
    foreach ($t in $plan.totals) {
        if ($null -eq $t.planned -or $null -eq $t.expected) {
            throw ('Soma prevista ausente para ' + $t.label + '. O original foi preservado.')
        }
        $planned = [long]$t.planned
        $expected = [long]$t.expected
        if ($planned -ne $expected -and !($plan.testTotals -and $t.id -in @('receitas','total'))) {
            throw ('Soma prevista divergente para ' + $t.label + '. PDF ' + $expected + ' centavos, demonstrativos ' + $planned + ' centavos. O original foi preservado.')
        }
        $checked += @{address=[string]$t.address;cents=$planned}
    }
    return $checked
}
$excel = $null; $book = $null; $sheet = $null; $lockStream = $null
$journal = $null; $undoAvailable = $false
$backup = $null; $lock = $null; $ownsLock = $false; $attachedWorkbook = $false; $saveStarted = $false; $keepOpen = $false
$totalFormulas = @{}; $originalValues = @{}; $changedAddresses = @(); $excelSettings = $null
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
    $open = Find-OpenWorkbook $file
    if ($open -and $open.Workbook) {
        $excel = $open.Application
        $book = $open.Workbook
        $attachedWorkbook = $true
        if (!$book.Saved) { throw 'A planilha selecionada esta aberta com alteracoes nao salvas. Salve e atualize a previa antes de continuar.' }
    }
    # Back up the file before opening it for direct Excel editing.
    if (!$attachedWorkbook) { Assert-WorkbookAvailable $file }
    $backupDir = Join-Path $dir 'Atlas_Backups'
    $backup = Save-AtlasLatestBackup -Workbook $file -BackupDirectory $backupDir -ExpectedHash $plan.hash
    Send-Event @{type='progress';stage='backup';message=('Backup atualizado em ' + $backup)}
    if ((File-Hash $file) -ne $plan.hash) { throw 'A planilha mudou apos o backup. Atualize a previa.' }
    if (!$attachedWorkbook) {
        Assert-WorkbookAvailable $file
        $excel = New-Object -ComObject Excel.Application
    }
    $excelSettings = @{
        DisplayAlerts=$excel.DisplayAlerts
        EnableEvents=$excel.EnableEvents
        ScreenUpdating=$excel.ScreenUpdating
        AutomationSecurity=$excel.AutomationSecurity
    }
    $excel.Visible = $true
    $excel.WindowState = -4137
    $excel.DisplayAlerts = $false
    $excel.EnableEvents = $false
    $excel.ScreenUpdating = $true
    $excel.AutomationSecurity = 3
    Send-Event @{type='progress';stage='open';message='Abrindo a planilha original no Excel para preenchimento ao vivo.'}
    if (!$attachedWorkbook) { $book = $excel.Workbooks.Open($file, 0, $false) }
    if ($book.ReadOnly) { throw 'A planilha foi aberta somente para leitura.' }
    # Excel may normalize metadata while opening. The original hash was checked
    # immediately before Open and the workbook is now locked by this Excel session.
    $sheet = $book.Worksheets.Item([string]$plan.sheet)
    if ($sheet.ProtectContents) { throw 'A aba esta protegida.' }
    $book.Activate()
    $sheet.Activate()
    Send-Event @{type='progress';stage='open';message='Excel aberto. Conferindo os demonstrativos e a coluna da data.'}
    foreach ($t in $plan.totals) {
        $cell = $sheet.Range([string]$t.address)
        $totalFormulas[[string]$t.address] = if ($cell.HasFormula) { [string]$cell.Formula } else { $null }
    }
    $allowed = @{}
    foreach ($r in $plan.rows) {
        $label = [string]$sheet.Cells.Item(([int]$r.row), 2).Value2
        if ((Normalize-Label $label) -ne (Normalize-Label $r.label)) { throw 'O rotulo de uma linha mudou.' }
        if ((Normalize-Label $label) -match '^(GR|TOTAL|VALORTOTAL|SALDO)') { throw 'Linha protegida.' }
        if ([string]$r.address -ne ([string]$plan.column + [string]$r.row)) { throw 'Endereco de demonstrativo invalido.' }
        $allowed[[string]$r.address] = $true
    }
    $credit = @($plan.totals | Where-Object { $_.id -eq 'credito' })
    if ($credit.Count -ne 1 -or [string]$credit[0].address -ne ([string]$plan.column + [string]$credit[0].row) -or
        (Normalize-Label $credit[0].label) -ne 'VALORTOTALDOCREDITO') { throw 'Controle de credito invalido.' }
    $creditLabel = [string]$sheet.Cells.Item(([int]$credit[0].row), 2).Value2
    if ((Normalize-Label $creditLabel) -ne 'VALORTOTALDOCREDITO') { throw 'A linha do credito mudou.' }
    # Capture every original value before the first change, including blanks and zeroes.
    $journalCells = @()
    foreach ($w in $plan.writes) {
        $address = [string]$w.address
        if ($address -notmatch '^[A-Z]{1,3}[1-9][0-9]{0,3}$') { throw 'Endereco invalido para desfazer.' }
        $cell = $sheet.Range($address)
        if ($cell.HasFormula) { throw ('Formula protegida em ' + $address) }
        if (!$originalValues.ContainsKey($address)) {
            $originalValues[$address] = $cell.Value2
            $journalCells += @{address=$address;before=$cell.Value2;afterCents=[long]$w.cents}
        }
    }
    if ($journalCells.Count) {
        $journal = New-AtlasUndoJournal -Workbook $file -Sheet ([string]$plan.sheet) -Cells $journalCells
    }
    foreach ($w in $plan.writes) {
        $address = [string]$w.address
        if ($w.kind -eq 'credito') {
            if ($address -ne [string]$credit[0].address -or [int]$w.row -ne [int]$credit[0].row -or
                [long]$w.cents -ne [long]$credit[0].expected) { throw 'Gravacao de credito invalida.' }
        } elseif (!$allowed.ContainsKey($address)) { throw 'Celula fora dos demonstrativos.' }
        $cell = $sheet.Range($address)
        if ($cell.HasFormula) { throw ('Formula protegida em ' + $address) }
        if ((Normalize-Label ([string]$sheet.Cells.Item(([int]$w.row),2).Value2)) -ne (Normalize-Label $w.label)) { throw 'Rotulo alterado.' }
        if (!$originalValues.ContainsKey($address)) { $originalValues[$address] = $cell.Value2 }
        Send-Event @{type='progress';stage='cell-start';address=$address;message=('Escrevendo na planilha ' + $address)}
        $cell.Value2 = [double]([double]$w.cents / 100.0)
        $changedAddresses += $address
        Send-Event @{type='progress';stage='cell';kind=[string]$w.kind;address=$address;cents=[long]$w.cents;message=('Preenchendo ' + $address)}
        Start-Sleep -Milliseconds 90
    }
    $excel.CalculateFullRebuild()
    foreach ($r in $plan.rows) {
        if ((To-Cents ($sheet.Range([string]$r.address).Value2)) -ne [long]$r.expected) { throw ('Divergencia na celula ' + $r.address) }
    }
    if ((To-Cents ($sheet.Range([string]$credit[0].address).Value2)) -ne [long]$credit[0].expected) {
        throw ('O credito em ' + $credit[0].address + ' nao confere com o PDF. O original foi preservado.')
    }
    $checked = @()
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
        $actualCents = To-Cents $cell.Value2
        $required = if ($plan.testTotals) { [long]$t.planned } else { [long]$t.expected }
        if ($actualCents -ne $required) {
            throw ('O total em ' + $address + ' nao confere com a soma calculada. Planilha ' + $actualCents + ' centavos, soma esperada ' + $required + ' centavos.')
        }
        $checked += @{address=$address;id=[string]$t.id;cents=$actualCents;expected=[long]$t.expected}
    }
    $different = @($checked | Where-Object { $_.cents -ne $_.expected }).Count
    if ($different) {
        Send-Event @{type='progress';stage='totals-different';message='O Excel calculou os totais. Ha divergencias nos valores impressos no PDF.'}
    } else {
        Send-Event @{type='progress';stage='totals-exact';message='Os quatro totais foram comparados com o PDF, centavo por centavo.'}
    }
    Send-Event @{type='progress';stage='save';message='Salvando diretamente na planilha original pelo Excel.'}
    $saveStarted = $true
    $book.Save()
    if (!$book.Saved) { throw 'O Excel nao confirmou o salvamento.' }
    if ($journal) {
        try { Set-AtlasUndoMarker $journal 'ready'; $undoAvailable = $true }
        catch { Send-Event @{type='progress';stage='undo-warning';message='Planilha salva, mas nao foi possivel habilitar o desfazer. Confira o backup.'} }
    }
    foreach ($t in $checked) {
        Send-Event @{type='progress';stage='total';address=$t.address;id=$t.id;cents=$t.cents;expected=$t.expected;message=('Total calculado pelo Excel em ' + $t.address)}
    }
    $keepOpen = $true
    Send-Event @{type='result';ok=$true;backup=$backup;undoAvailable=$undoAvailable}
} catch {
    $message = $_.Exception.Message
    if ($journal -and !$saveStarted) { try { Set-AtlasUndoMarker $journal 'aborted' } catch {} }
    if ($attachedWorkbook -and !$saveStarted -and $book -and $sheet -and $changedAddresses.Count -gt 0) {
        try {
            foreach ($address in $changedAddresses) { $sheet.Range([string]$address).Value2 = $originalValues[$address] }
            $excel.CalculateFullRebuild()
            $message += ' As células alteradas durante esta tentativa foram restauradas na planilha aberta.'
        } catch { $message += ' Confira a planilha aberta antes de continuar. A restauração em memória não foi confirmada.' }
    }
    if ($saveStarted) {
        $message += ' O salvamento foi iniciado. Confira a planilha antes de repetir. Backup anterior: ' + $backup + '.'
    }
    Send-Event @{type='result';ok=$false;error=$message}
    exit 1
} finally {
    if ($excel -and $excelSettings) {
        try { $excel.DisplayAlerts = $excelSettings.DisplayAlerts } catch {}
        try { $excel.EnableEvents = $excelSettings.EnableEvents } catch {}
        try { $excel.ScreenUpdating = $excelSettings.ScreenUpdating } catch {}
        try { $excel.AutomationSecurity = $excelSettings.AutomationSecurity } catch {}
    }
    if (!$keepOpen -and !$attachedWorkbook) {
        if ($book) { try { $book.Close($false) } catch {} }
        if ($excel) { try { $excel.Quit() } catch {} }
        if ($sheet) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($sheet) }
    }
    if ($lockStream) { $lockStream.Dispose() }
    if ($ownsLock) { try { Remove-Item -LiteralPath $lock -Force } catch {} }
}
