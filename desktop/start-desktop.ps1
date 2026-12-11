$ErrorActionPreference = 'Stop'
$Port = 43123
$BaseUrl = "http://localhost:$Port"

function Test-HostPing {
  try {
    $res = Invoke-RestMethod -Uri "$BaseUrl/api/ping" -Method Get -TimeoutSec 1
    return ($res -and $res.ok -eq $true)
  } catch {
    return $false
  }
}

if (-not (Test-HostPing)) {
  $hostScript = Join-Path $PSScriptRoot 'hub-host.ps1'
  Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-STA',
    '-WindowStyle', 'Hidden',
    '-File', "`"$hostScript`"",
    '-Port', "$Port"
  ) -WindowStyle Hidden

  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 200
    if (Test-HostPing) { $ready = $true; break }
  }
  if (-not $ready) {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show(
      "Não foi possível iniciar o servidor local do Hub na porta $Port.",
      'Hub Desktop',
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
    exit 1
  }
}

$edgeCandidates = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$edgeExe = $edgeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

$profileDir = Join-Path $env:LOCALAPPDATA 'HubMidiasDesktop\EdgeProfile'
if ($edgeExe) {
  Start-Process -FilePath $edgeExe -ArgumentList @(
    "--app=$BaseUrl/?desktop=1",
    "--user-data-dir=`"$profileDir`"",
    '--window-size=1600,960',
    '--class=HubMidiasDesktop'
  )
} else {
  Start-Process "$BaseUrl/?desktop=1"
}
