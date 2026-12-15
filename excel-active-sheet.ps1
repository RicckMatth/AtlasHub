$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$last = ''
$misses = 0
$bookTick = 0; $lastBooks = ''
$layoutCache = @{}
$foregroundAvailable = $false
try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AtlasForeground {
  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  public static uint ProcessId(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static uint Current() { return ProcessId(GetForegroundWindow()); }
}
'@
  $foregroundAvailable = $true
} catch { }
function Get-AtlasLayout($sheet, $key) {
  if ($layoutCache.ContainsKey($key)) { return $layoutCache[$key] }
  $layout = @{ yield = @(); ends = @(); investment = 0 }
  $range = $null
  try {
    $range = $sheet.Range('A1:AD160')
    $values = $range.Value2
    for ($r = 1; $r -le $values.GetUpperBound(0); $r++) {
      for ($c = 1; $c -le $values.GetUpperBound(1); $c++) {
        if ($values[$r,$c] -isnot [string]) { continue }
        $text = (($values[$r,$c].Normalize([Text.NormalizationForm]::FormD) -replace '\p{Mn}', '').ToLowerInvariant() -replace '[^a-z0-9]+', ' ').Trim()
        if ($text -eq 'rendimento acumulado do dia') { $layout.yield += ,@($r,$c) }
        if ($text -eq 'conta investimento' -or $text -eq 'conta aplicacao') { $layout.investment = $r }
        if ($text.StartsWith('saldo final conta ')) { $layout.ends += $r }
      }
    }
    if ($layoutCache.Count -ge 128) { $layoutCache.Clear() }
    $layoutCache[$key] = $layout
  } finally { if ($null -ne $range) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($range) } catch {} } }
  return $layout
}
function Send-AtlasInteraction($excel, $sheet, $bookPath, $sheetName) {
  if ($sheetName -notmatch '\d[\d.]*\s*[-–]\s*[0-9X]') { return }
  $cell = $null; $selection = $null; $window = $null; $visibleRange = $null; $visibleRows = $null
  try {
    $layout = Get-AtlasLayout $sheet ($bookPath + "`n" + $sheetName)
    $foreground = $false
    if ($foregroundAvailable) {
      $foreground = [AtlasForeground]::Current() -eq [AtlasForeground]::ProcessId([IntPtr]([long]$excel.Hwnd))
    }
    $row = 0; $column = 0; $scroll = 0
    $selection = $excel.Selection
    if ($null -ne $selection -and $selection.CountLarge -eq 1) {
      $cell = $excel.ActiveCell
      if ($cell) { $row = [int]$cell.Row; $column = [int]$cell.Column }
    }
    $window = $excel.ActiveWindow
    if ($window) { $scroll = [int]$window.ScrollRow }
    $visible = $false
    if ($window) {
      $visibleRange = $window.VisibleRange
      $visibleRows = $visibleRange.Rows
      $visible = $row -ge $scroll -and $row -lt ($scroll + [int]$visibleRows.Count)
    }
    $target = $false
    foreach ($header in $layout.yield) {
      if ($column -ne $header[1] -or $row -le $header[0]) { continue }
      $ended = @($layout.ends | Where-Object { $_ -gt $header[0] -and $_ -le $row }).Count -gt 0
      $next = @($layout.yield | Where-Object { $_[1] -eq $column -and $_[0] -gt $header[0] -and $_[0] -le $row }).Count -gt 0
      if ($visible -and -not $ended -and -not $next) { $target = $true }
    }
    $json = @{ kind='interaction'; workbook=$bookPath; sheet=$sheetName; row=$row; column=$column;
      scrollRow=$scroll; investmentRow=$layout.investment; target=$target; foreground=$foreground;
      at=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() } | ConvertTo-Json -Compress
    [Console]::WriteLine($json)
  } catch { } finally {
    foreach ($obj in @($visibleRows,$visibleRange,$window,$cell,$selection)) {
      if ($null -ne $obj) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($obj) } catch {} }
    }
  }
}
while ($true) {
  $excel = $null; $book = $null; $sheet = $null; $state = $null
  try {
    $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
    $book = $excel.ActiveWorkbook
    $sheet = $excel.ActiveSheet
    if ($book -and $sheet) {
      $state = @{ kind = 'state'; workbook = [string]$book.FullName; sheet = [string]$sheet.Name; status = 'active' }
      Send-AtlasInteraction $excel $sheet $state.workbook $state.sheet
    } else { $state = @{ kind = 'state'; status = 'no-workbook' } }
    $bookTick++
    if ($bookTick -ge 3) {
      $paths = @()
      foreach ($item in $excel.Workbooks) {
        try { $paths += [string]$item.FullName }
        finally { if ($null -ne $item) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($item) } catch {} } }
      }
      $paths = @($paths | Sort-Object)
      $booksJson = @{ kind = 'books'; workbooks = $paths } | ConvertTo-Json -Compress
      if ($booksJson -ne $lastBooks) { [Console]::WriteLine($booksJson); $lastBooks = $booksJson }
      $bookTick = 0
    }
    $misses = 0
  } catch {
    # Excel may reject COM calls while opening a workbook. Keep the last
    # observation until the application is consistently unavailable.
    $misses++
    if ($misses -ge 10 -and -not (Get-Process -Name EXCEL -ErrorAction SilentlyContinue)) {
      $state = @{ kind = 'state'; status = 'no-excel' }
      $booksJson = @{ kind = 'books'; workbooks = @() } | ConvertTo-Json -Compress
      if ($booksJson -ne $lastBooks) { [Console]::WriteLine($booksJson); $lastBooks = $booksJson }
    }
  } finally {
    foreach ($obj in @($sheet, $book, $excel)) {
      if ($null -ne $obj) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($obj) } catch {} }
    }
  }
  if ($null -ne $state) {
    $json = $state | ConvertTo-Json -Compress
    if ($json -ne $last) { [Console]::WriteLine($json); $last = $json }
  }
  Start-Sleep -Milliseconds 350
}
