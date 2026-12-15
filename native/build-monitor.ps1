$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $compiler)) {
  $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
}
if (-not (Test-Path $compiler)) { throw 'Compilador .NET Framework 4 não encontrado.' }
$output = Join-Path $PSScriptRoot 'ExcelMonitor.exe'
& $compiler /nologo /target:exe /platform:anycpu /optimize+ /codepage:65001 "/out:$output" /reference:Microsoft.CSharp.dll /reference:System.Core.dll /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll (Join-Path $PSScriptRoot 'ExcelMonitor.cs')
if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar monitor Excel: $LASTEXITCODE" }
