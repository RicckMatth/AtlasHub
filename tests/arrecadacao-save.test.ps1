$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\arrecadacao-save.ps1')
$root = Join-Path ([IO.Path]::GetTempPath()) ('atlas-save-test-' + [Guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($root) | Out-Null
function Assert-True($condition, $message) { if (!$condition) { throw $message } }
function New-Case($name) {
    $dir = Join-Path $root $name
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    $target = Join-Path $dir 'original.xls'
    $source = Join-Path $dir 'novo.xls'
    [IO.File]::WriteAllText($target, 'original')
    [IO.File]::WriteAllText($source, 'preenchido')
    return @{ target=$target; source=$source; backup=(Join-Path $dir 'backups'); hash=(Get-AtlasFileHash $target) }
}
$noReplace = { throw 'Replace indisponivel na rede' }
try {
    $c = New-Case 'rolling'
    $first = Save-AtlasLatestBackup -Workbook $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash
    Assert-True ([IO.File]::ReadAllText($first) -eq 'original') 'Primeiro backup incorreto.'
    [IO.File]::WriteAllText($c.target, 'segunda versao')
    $second = Save-AtlasLatestBackup -Workbook $c.target -BackupDirectory $c.backup -ExpectedHash (Get-AtlasFileHash $c.target)
    Assert-True ($first -eq $second) 'O backup mudou de nome.'
    Assert-True ([IO.File]::ReadAllText($second) -eq 'segunda versao') 'Backup nao atualizado.'
    Assert-True (@([IO.Directory]::GetFiles($c.backup)).Count -eq 1) 'Backups acumulados.'
    Assert-True ([IO.File]::ReadAllText($c.target) -eq 'segunda versao') 'Backup alterou o original.'
    $failed = $false
    try { Save-AtlasLatestBackup -Workbook $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash | Out-Null }
    catch { $failed = $true }
    Assert-True $failed 'Hash desatualizado nao foi recusado.'
    Assert-True ([IO.File]::ReadAllText($second) -eq 'segunda versao') 'Backup valido alterado apos falha.'

    $c = New-Case 'shared-open-file'
    $sharedHandle = [IO.File]::Open($c.target, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::ReadWrite)
    try {
        $sharedBackup = Save-AtlasLatestBackup -Workbook $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash
        Assert-True ([IO.File]::ReadAllText($sharedBackup) -eq 'original') 'Backup falhou com arquivo aberto e leitura compartilhada.'
    } finally { $sharedHandle.Dispose() }

    $c = New-Case 'legacy'
    [IO.Directory]::CreateDirectory($c.backup) | Out-Null
    $legacy = Join-Path $c.backup 'original-20261222-120000-12345678.xls'
    [IO.File]::WriteAllText($legacy, 'backup antigo')
    $actual = Save-AtlasLatestBackup -Workbook $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash
    Assert-True ($actual -eq $legacy) 'O ultimo backup existente nao foi reutilizado.'
    Assert-True ([IO.File]::ReadAllText($legacy) -eq 'original') 'Backup existente nao atualizado.'
    Assert-True (@([IO.Directory]::GetFiles($c.backup)).Count -eq 1) 'Backup legado acumulado.'

    $c = New-Case 'normal'
    $backup = Publish-AtlasWorkbook -Source $c.source -Destination $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash
    Assert-True ([IO.File]::ReadAllText($c.target) -eq 'preenchido') 'Destino nao atualizado.'
    Assert-True ([IO.File]::ReadAllText($backup) -eq 'original') 'Backup incorreto.'

    $c = New-Case 'fallback'
    $backup = Publish-AtlasWorkbook -Source $c.source -Destination $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash -ReplaceAction $noReplace
    Assert-True ([IO.File]::ReadAllText($c.target) -eq 'preenchido') 'Fallback nao atualizou destino.'
    Assert-True ([IO.File]::ReadAllText($backup) -eq 'original') 'Fallback nao preservou backup.'

    $c = New-Case 'backup-directory-unavailable'
    [IO.File]::WriteAllText($c.backup, 'nao e pasta')
    $backup = Publish-AtlasWorkbook -Source $c.source -Destination $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash -ReplaceAction $noReplace
    Assert-True ([IO.File]::ReadAllText($c.target) -eq 'preenchido') 'Destino nao atualizado com backup alternativo.'
    Assert-True ([IO.File]::ReadAllText($backup) -eq 'original') 'Backup alternativo incorreto.'

    $c = New-Case 'restore'
    $failPublish = { param($s,$d) if ([IO.Path]::GetFileName($s) -eq 'novo.xls') { throw 'Movimento negado' }; [IO.File]::Move($s,$d) }
    $failed = $false
    try { Publish-AtlasWorkbook -Source $c.source -Destination $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash -ReplaceAction $noReplace -MoveAction $failPublish | Out-Null }
    catch { $failed = $true }
    Assert-True $failed 'A falha simulada nao foi informada.'
    Assert-True ([IO.File]::ReadAllText($c.target) -eq 'original') 'Original nao restaurado.'
    Assert-True ([IO.File]::ReadAllText($c.source) -eq 'preenchido') 'Copia preenchida perdida.'

    $c = New-Case 'changed'
    [IO.File]::WriteAllText($c.target, 'alterado por outro usuario')
    $failed = $false
    try { Publish-AtlasWorkbook -Source $c.source -Destination $c.target -BackupDirectory $c.backup -ExpectedHash $c.hash -ReplaceAction $noReplace | Out-Null }
    catch { $failed = $true }
    Assert-True $failed 'Alteracao concorrente nao detectada.'
    Assert-True ([IO.File]::ReadAllText($c.target) -eq 'alterado por outro usuario') 'Alteracao concorrente sobrescrita.'
    [Console]::WriteLine('Testes de salvamento concluidos.')
} finally { if ([IO.Directory]::Exists($root)) { [IO.Directory]::Delete($root, $true) } }
