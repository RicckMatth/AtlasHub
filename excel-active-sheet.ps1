$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$last = ''
while ($true) {
  $excel = $null; $book = $null; $sheet = $null
  try {
    $excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
    $book = $excel.ActiveWorkbook
    $sheet = $excel.ActiveSheet
    if ($book -and $sheet) {
      $state = @{ workbook = [string]$book.FullName; sheet = [string]$sheet.Name; status = 'active' }
    } else { $state = @{ status = 'no-workbook' } }
  } catch { $state = @{ status = 'no-excel' } }
  finally {
    foreach ($obj in @($sheet, $book, $excel)) {
      if ($null -ne $obj) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($obj) } catch {} }
    }
  }
  $json = $state | ConvertTo-Json -Compress
  if ($json -ne $last) { [Console]::WriteLine($json); $last = $json }
  Start-Sleep -Milliseconds 800
}
