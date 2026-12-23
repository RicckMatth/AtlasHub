$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$unc = ([string][char]92) + ([string][char]92)
$shell = New-Object -ComObject Shell.Application
$names = @{}
$shortcuts = @()
$drives = @()

# Names returned by the Windows shell include user-assigned drive labels.
try {
  $computer = $shell.Namespace(17)
  foreach ($item in $computer.Items()) {
    $itemPath = [string]$item.Path
    if ($itemPath -match '^[A-Za-z]:') {
      $letter = $itemPath.Substring(0,2).ToUpperInvariant()
      $label = ([string]$item.Name) -replace '\s*\([A-Za-z]:\)\s*$', ''
      $names[$letter] = $label
    }
  }
} catch {}

# Network locations in Explorer can be shortcuts without drive letters.
try {
  $network = $shell.Namespace(19)
  $wscript = New-Object -ComObject WScript.Shell
  foreach ($item in $network.Items()) {
    $target = ''
    try { if ($item.IsLink) { $target = [string]$item.GetLink.Path } } catch {}
    try { if (-not $target -and ([string]$item.Path).StartsWith($unc)) { $target = [string]$item.Path } } catch {}
    try {
      if (-not $target) {
        $link = Join-Path ([string]$item.Path) 'target.lnk'
        if (Test-Path -LiteralPath $link -PathType Leaf) { $target = [string]$wscript.CreateShortcut($link).TargetPath }
      }
    } catch {}
    try { if (-not $target) { $target = [string]$item.ExtendedProperty('System.Link.TargetParsingPath') } } catch {}
    if ($target.StartsWith($unc) -or $target -match '^[A-Za-z]:') {
      $shortcuts += @{ path=$target; label=[string]$item.Name }
    }
  }
} catch {}

$disks = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=4' -OperationTimeoutSec 3)
foreach ($disk in $disks) {
  if (-not $disk.DeviceID) { continue }
  $letter = ([string]$disk.DeviceID).ToUpperInvariant()
  $target = [string]$disk.ProviderName
  try {
    $remote = [string](Get-ItemProperty -LiteralPath ('HKCU:\Network\' + $letter.Substring(0,1)) -Name RemotePath).RemotePath
    if ($remote.StartsWith($unc)) { $target = $remote }
  } catch {}
  if ($target.StartsWith($unc)) {
    $label = [string]$names[$letter]
    try {
      $mountName = '##' + $target.TrimStart([char]92).TrimEnd([char]92).Replace([char]92, '#')
      $mountKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\MountPoints2\' + $mountName
      $customLabel = [string](Get-ItemProperty -LiteralPath $mountKey -Name _LabelFromReg)._LabelFromReg
      if ($customLabel) { $label = $customLabel }
    } catch {}
    $drives += @{root=($letter + [char]92); target=$target; label=$label; source='shell'}
  }
}
foreach ($drive in @(Get-PSDrive -PSProvider FileSystem)) {
  if ($drive.Name -match '^[A-Za-z]$' -and $drive.DisplayRoot -and ([string]$drive.DisplayRoot).StartsWith($unc)) {
    $letter = ([string]$drive.Name + ':').ToUpperInvariant()
    if (-not ($drives | Where-Object { $_.root.StartsWith($letter) })) {
      $drives += @{root=($letter + [char]92); target=[string]$drive.DisplayRoot; label=[string]$names[$letter]; source='shell'}
    }
  }
}
@{drives=@($drives); locations=@($shortcuts)} | ConvertTo-Json -Depth 5 -Compress
