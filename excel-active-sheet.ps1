$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$last = ''
$lastBook = ''; $hasAccounts = $false
while ($true) {
  $excel = $null; $book = $null; $sheet = $null
  try {
    $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
    $book = $excel.ActiveWorkbook
    $sheet = $excel.ActiveSheet
    if ($book -and $sheet) {
      $bookPath = [string]$book.FullName
      if ($bookPath -ne $lastBook) {
        $hasAccounts = $false
        foreach ($tab in $book.Worksheets) {
          try { if ([string]$tab.Name -match '\d[\d.]*\s*[-–]\s*[0-9X]') { $hasAccounts = $true; break } }
          finally { if ($null -ne $tab) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($tab) } }
        }
        $lastBook = $bookPath
      }
      $state = @{ workbook = $bookPath; sheet = [string]$sheet.Name; hasAccounts = $hasAccounts; status = 'active' }
    } else { $state = @{ status = 'no-workbook' } }
  } catch { $lastBook = ''; $state = @{ status = 'no-excel' } }
  finally {
    foreach ($obj in @($sheet, $book, $excel)) {
      if ($null -ne $obj) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($obj) } catch {} }
    }
  }
  $json = $state | ConvertTo-Json -Compress
  if ($json -ne $last) { [Console]::WriteLine($json); $last = $json }
  Start-Sleep -Milliseconds 800
}
