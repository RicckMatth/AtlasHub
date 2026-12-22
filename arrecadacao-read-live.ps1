param([Parameter(Mandatory=$true)][string]$InputPath)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'excel-running.ps1')
try {
    $request = Get-Content -LiteralPath $InputPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $open = Find-OpenWorkbook ([string]$request.file)
    if (!$open) {
        [Console]::WriteLine('{"found":false}')
        exit 0
    }
    # Read only. Never open, activate, recalculate or save the user's workbook.
    $sheet = $open.Workbook.Worksheets.Item([string]$request.sheet)
    $cells = @()
    foreach ($entry in $request.entries) {
        $cells += @{address=[string]$entry.address; label=$sheet.Cells.Item([int]$entry.row, 2).Value2
            value=$sheet.Range([string]$entry.address).Value2}
    }
    $result = @{found=$true; dateValue=$sheet.Range([string]$request.dateCell).Value2; cells=$cells}
    [Console]::WriteLine(($result | ConvertTo-Json -Compress -Depth 6))
} catch {
    [Console]::WriteLine((@{error=$_.Exception.Message} | ConvertTo-Json -Compress))
    exit 1
}
