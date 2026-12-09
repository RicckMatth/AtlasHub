param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference = 'Stop'

$app = Join-Path $Root 'crates/ui-egui/src/app.rs'
if (-not (Test-Path $app)) {
    throw "Fonte do PDF Editor nao encontrada: $app"
}

$crlf = [char]13 + [char]10
$lf = [char]10
$text = (Get-Content -Raw -Encoding UTF8 $app).Replace($crlf, $lf)
$old = "            embedded: false," + $lf
$new = "            // Atlas Hub usa o editor como aplicativo local: ocultar links externos da comunidade." + $lf + "            embedded: true," + $lf

if (-not $text.Contains($old)) {
    throw "Nao foi possivel localizar a configuracao de links externos do PDF Editor."
}

$text = $text.Replace($old, $new)
Set-Content -Path $app -Value $text -Encoding UTF8

Write-Host 'PDF Editor preparado sem o botao Discord e sem o cartao de comunidade.'
