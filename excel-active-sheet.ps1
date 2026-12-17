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
  $layout = @{ yield = @(); saldo = @(); ends = @(); current = 0; investment = 0; last = 160 }
  $range = $null; $used = $null; $usedRows = $null
  try {
    $used = $sheet.UsedRange; $usedRows = $used.Rows
    $layout.last = [Math]::Min(4096, [Math]::Max(160, [int]$used.Row + [int]$usedRows.Count - 1))
    for ($first = 1; $first -le $layout.last; $first += 512) {
      $final = [Math]::Min($layout.last, $first + 511)
      $range = $sheet.Range("A${first}:AD${final}"); $values = $range.Value2
      if ($values -is [Array]) {
        for ($r = $values.GetLowerBound(0); $r -le $values.GetUpperBound(0); $r++) {
          for ($c = $values.GetLowerBound(1); $c -le $values.GetUpperBound(1); $c++) {
            if ($values[$r,$c] -isnot [string]) { continue }
            $text = (($values[$r,$c].Normalize([Text.NormalizationForm]::FormD) -replace '\p{Mn}', '').ToLowerInvariant() -replace '[^a-z0-9]+', ' ').Trim()
            $row = $first + $r - $values.GetLowerBound(0); $col = $c - $values.GetLowerBound(1) + 1
            if ($text -eq 'rendimento acumulado do dia') { $layout.yield += ,@($row,$col) }
            if ($text -eq 'saldo') { $layout.saldo += ,@($row,$col) }
            if ($text -eq 'conta corrente' -and -not $layout.current) { $layout.current = $row }
            if (($text -eq 'conta investimento' -or $text -eq 'conta aplicacao') -and -not $layout.investment) { $layout.investment = $row }
            if ($text.StartsWith('saldo final conta ')) { $layout.ends += $row }
          }
        }
      }
      [void][Runtime.InteropServices.Marshal]::ReleaseComObject($range); $range = $null
    }
    if ($layoutCache.Count -ge 128) { $layoutCache.Clear() }
    $layoutCache[$key] = $layout
  } finally {
    foreach ($obj in @($range,$usedRows,$used)) {
      if ($null -ne $obj) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($obj) } catch {} }
    }
  }
  return $layout
}
function Get-AtlasBalance($sheet, $layout, $row, $column) {
  $col = 0; $start = 0; $end = 0; $range = $null
  foreach ($header in $layout.saldo) {
    $limit = @($layout.ends | Where-Object { $_ -gt $header[0] } | Sort-Object | Select-Object -First 1)
    $last = if ($limit.Count) { [int]$limit[0] } else { $layout.last }
    if ($column -eq $header[1] -and $row -gt $header[0] -and $row -le $last) {
      $col = $column; $start = $row; $end = $row; break
    }
  }
  if (-not $col -and $layout.investment -gt 0) {
    $header = $layout.saldo | Where-Object { $_[0] -gt $layout.investment } | Select-Object -First 1
    if ($null -ne $header) {
      $col = [int]$header[1]; $start = [int]$header[0] + 1
      $limit = @($layout.ends | Where-Object { $_ -ge $start } | Sort-Object | Select-Object -First 1)
      $end = if ($limit.Count) { [int]$limit[0] } else { $layout.last }
    }
  }
  if (-not $col -or $end -lt $start) { return @{ value=$null; address='' } }
  $letter = ''; $n = $col
  while ($n -gt 0) { $n--; $letter = [char](65 + ($n % 26)) + $letter; $n = [Math]::Floor($n / 26) }
  try {
    $range = $sheet.Range("${letter}${start}:${letter}${end}"); $values = $range.Value2
    if ($values -is [Array]) {
      for ($i = $values.GetUpperBound(0); $i -ge $values.GetLowerBound(0); $i--) {
        $v = $values[$i,1]
        if ($v -is [double] -or $v -is [int] -or $v -is [decimal]) { return @{ value=$v; address=($letter + ($start + $i - $values.GetLowerBound(0))) } }
      }
    } elseif ($values -is [double] -or $values -is [int] -or $values -is [decimal]) { return @{ value=$values; address=($letter + $start) } }
  } catch { } finally { if ($null -ne $range) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($range) } catch {} } }
  return @{ value=$null; address='' }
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
    $visible = $false; $visibleCount = 0
    if ($window) {
      $visibleRange = $window.VisibleRange
      $visibleRows = $visibleRange.Rows
      $visibleCount = [int]$visibleRows.Count
      $visible = $row -ge $scroll -and $row -lt ($scroll + $visibleCount)
    }
    $target = $false
    foreach ($header in $layout.yield) {
      if ($column -ne $header[1] -or $row -le $header[0]) { continue }
      $ended = @($layout.ends | Where-Object { $_ -gt $header[0] -and $_ -le $row }).Count -gt 0
      $next = @($layout.yield | Where-Object { $_[1] -eq $column -and $_[0] -gt $header[0] -and $_[0] -le $row }).Count -gt 0
      $value = if ($cell) { $cell.Value2 } else { $null }
      if ($visible -and -not $ended -and -not $next -and ($value -is [double] -or $value -is [int] -or $value -is [decimal])) { $target = $true }
    }
    $balance = Get-AtlasBalance $sheet $layout $row $column
    $json = @{ kind='interaction'; workbook=$bookPath; sheet=$sheetName; row=$row; column=$column;
      scrollRow=$scroll; visibleRows=$visibleCount; currentRow=$layout.current; investmentRow=$layout.investment; target=$target; foreground=$foreground;
      balance=$balance.value; balanceAddress=$balance.address;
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
