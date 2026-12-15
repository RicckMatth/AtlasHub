$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$last = ''
$misses = 0
$bookTick = 0; $lastBooks = ''
while ($true) {
  $excel = $null; $book = $null; $sheet = $null; $state = $null
  try {
    $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
    $book = $excel.ActiveWorkbook
    $sheet = $excel.ActiveSheet
    if ($book -and $sheet) {
      $state = @{ kind = 'state'; workbook = [string]$book.FullName; sheet = [string]$sheet.Name; status = 'active' }
    } else { $state = @{ kind = 'state'; status = 'no-workbook' } }
    $bookTick++
    if ($bookTick -ge 5) {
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
  Start-Sleep -Milliseconds 200
}
