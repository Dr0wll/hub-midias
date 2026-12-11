param(
  [int]$Port = 43123
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$script:HubRoot = Split-Path -Parent $PSScriptRoot
$script:ExecsFile = Join-Path $PSScriptRoot 'execs.json'
$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$script:MimeMap = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.ico'  = 'image/x-icon'
  '.txt'  = 'text/plain; charset=utf-8'
}

$script:BlockedExeDirs = @(
  'C:\', 'D:\', 'E:\',
  'C:\WINDOWS', 'C:\WINDOWS\SYSTEM32',
  'C:\PROGRAM FILES', 'C:\PROGRAM FILES (X86)',
  $env:USERPROFILE.ToUpperInvariant(),
  ([Environment]::GetFolderPath('Desktop')).ToUpperInvariant(),
  (Join-Path $env:USERPROFILE 'Downloads').ToUpperInvariant()
)

function ConvertTo-HashtableSafe($obj) {
  if ($null -eq $obj) { return @{} }
  if ($obj -is [hashtable]) { return $obj }
  if ($obj -is [System.Management.Automation.PSCustomObject]) {
    $ht = @{}
    foreach ($p in $obj.PSObject.Properties) {
      $ht[$p.Name] = ConvertTo-HashtableSafe $p.Value
    }
    return $ht
  }
  if ($obj -is [System.Collections.IEnumerable] -and -not ($obj -is [string])) {
    $arr = @()
    foreach ($item in $obj) { $arr += ,(ConvertTo-HashtableSafe $item) }
    return $arr
  }
  return $obj
}

function Read-ExecsStore {
  if (-not (Test-Path -LiteralPath $script:ExecsFile)) { return @{} }
  try {
    $raw = [System.IO.File]::ReadAllText($script:ExecsFile, $script:Utf8NoBom)
    if (-not $raw -or -not $raw.Trim()) { return @{} }
    $parsed = $raw | ConvertFrom-Json
    return (ConvertTo-HashtableSafe $parsed)
  } catch {
    return @{}
  }
}

function Save-ExecsStore([hashtable]$Map) {
  $json = $Map | ConvertTo-Json -Depth 6
  if (-not $json) { $json = '{}' }
  [System.IO.File]::WriteAllText($script:ExecsFile, $json, $script:Utf8NoBom)
}

function Get-SteamInfo {
  $steamPath = ''
  $runningAppId = 0
  try {
    $reg = Get-ItemProperty -LiteralPath 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue
    if ($reg) {
      if ($reg.SteamPath) { $steamPath = [string]$reg.SteamPath }
      if ($reg.RunningAppID) { $runningAppId = [int]$reg.RunningAppID }
    }
  } catch {}
  return @{
    steamPath = $steamPath
    runningAppId = $runningAppId
  }
}

function Test-SteamAppRunning([int]$AppId) {
  if ($AppId -le 0) { return $false }
  try {
    $reg = Get-ItemProperty -LiteralPath 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue
    if ($reg -and [int]$reg.RunningAppID -eq $AppId) { return $true }
  } catch {}
  try {
    $appKey = "HKCU:\Software\Valve\Steam\Apps\$AppId"
    if (Test-Path -LiteralPath $appKey) {
      $appReg = Get-ItemProperty -LiteralPath $appKey -ErrorAction SilentlyContinue
      if ($appReg -and [int]$appReg.Running -eq 1) { return $true }
    }
  } catch {}
  return $false
}

function Is-SafeDirWatch([string]$DirPath) {
  if (-not $DirPath) { return $false }
  $norm = $DirPath.Trim().TrimEnd('\').ToUpperInvariant()
  if (-not $norm -or $norm.Length -le 3) { return $false }
  if ($script:BlockedExeDirs -contains $norm) { return $false }
  return $true
}

function Test-ExecProcessAlive([hashtable]$Session) {
  $pidVal = [int]$Session.pid
  if ($pidVal -gt 0) {
    $p = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
    if ($p -and -not $p.HasExited) { return $true }
  }

  try {
    $allProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
    if ($allProcs) {
      if ($pidVal -gt 0) {
        $child = $allProcs | Where-Object { [int]$_.ParentProcessId -eq $pidVal } | Select-Object -First 1
        if ($child) {
          $Session.pid = [int]$child.ProcessId
          return $true
        }
      }
      $dir = [string]$Session.exeDir
      if (Is-SafeDirWatch $dir) {
        $prefix = $dir.TrimEnd('\') + '\'
        $peer = $allProcs | Where-Object {
          $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)
        } | Select-Object -First 1
        if ($peer) {
          $Session.pid = [int]$peer.ProcessId
          return $true
        }
      }
    }
  } catch {}

  return $false
}

function Open-NativeFilePicker([string]$Mode, [string]$Title) {
  $dlg = New-Object System.Windows.Forms.OpenFileDialog
  $owner = New-Object System.Windows.Forms.Form
  try {
    $owner.TopMost = $true
    $owner.ShowInTaskbar = $false
    $owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedToolWindow
    $owner.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
    $owner.Location = New-Object System.Drawing.Point(-32000, -32000)
    $owner.Size = New-Object System.Drawing.Size(1, 1)
    $owner.Show()
    $owner.Activate()

    $dlg.Title = if ($Title) { $Title } elseif ($Mode -eq 'exe') { 'Selecionar executável ou atalho do jogo' } else { 'Selecionar arquivo ou ROM' }
    if ($Mode -eq 'exe') {
      $dlg.Filter = 'Executáveis e atalhos (*.exe;*.lnk;*.bat;*.cmd)|*.exe;*.lnk;*.bat;*.cmd|Todos os arquivos (*.*)|*.*'
    } else {
      $dlg.Filter = 'Todos os arquivos (*.*)|*.*'
    }
    $dlg.CheckFileExists = $true
    $dlg.Multiselect = $false

    $res = $dlg.ShowDialog($owner)
    if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
      return [string]$dlg.FileName
    }
    return ''
  } finally {
    $dlg.Dispose()
    $owner.Close()
    $owner.Dispose()
  }
}

$script:Session = $null
$script:LastFinished = $null

function Complete-Session([string]$Reason) {
  if ($null -eq $script:Session) { return $null }
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $dur = [Math]::Max(0, [int]($now - [int64]$script:Session.startedAtSec))
  $recordable = $script:Session.reachedRunning -or ($Reason -eq 'manual')
  $fin = @{
    id = [Guid]::NewGuid().ToString('N')
    key = $script:Session.key
    title = $script:Session.title
    mode = $script:Session.mode
    startedAtMs = $script:Session.startedAtMs
    endedAtMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    durationSec = if ($recordable) { $dur } else { 0 }
    reason = $Reason
    saved = $recordable
  }
  $script:Session = $null
  $script:LastFinished = $fin
  return $fin
}

function Update-SessionState {
  if ($null -eq $script:Session) { return }
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $elapsed = [Math]::Max(0, [int]($now - [int64]$script:Session.startedAtSec))

  $alive = $false
  if ($script:Session.mode -eq 'steam') {
    $alive = Test-SteamAppRunning ([int]$script:Session.steamId)
  } else {
    $alive = Test-ExecProcessAlive $script:Session
  }

  if ($alive) {
    $script:Session.reachedRunning = $true
    $script:Session.missCount = 0
    return
  }

  if (-not $script:Session.reachedRunning) {
    $graceSec = if ($script:Session.mode -eq 'steam') { 60 } else { 15 }
    if ($elapsed -ge $graceSec) {
      Complete-Session 'timeout' | Out-Null
    }
    return
  }

  $script:Session.missCount = [int]$script:Session.missCount + 1
  $maxMiss = if ($script:Session.mode -eq 'steam') { 3 } else { 2 }
  if ($script:Session.missCount -ge $maxMiss) {
    Complete-Session 'exited' | Out-Null
  }
}

function Send-JsonResponse($Context, $Data, [int]$StatusCode = 200) {
  $resp = $Context.Response
  $resp.StatusCode = $StatusCode
  $resp.ContentType = 'application/json; charset=utf-8'
  $resp.Headers.Add('Cache-Control', 'no-store')
  $resp.Headers.Add('Access-Control-Allow-Origin', '*')
  $resp.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  $resp.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
  $json = $Data | ConvertTo-Json -Depth 8 -Compress
  if (-not $json) { $json = '{}' }
  $bytes = $script:Utf8NoBom.GetBytes($json)
  $resp.ContentLength64 = $bytes.Length
  $resp.OutputStream.Write($bytes, 0, $bytes.Length)
  $resp.Close()
}

function Send-StaticFile($Context, [string]$RelPath) {
  $resp = $Context.Response
  if (-not $RelPath -or $RelPath -eq '/') { $RelPath = 'index.html' }
  $cleanRel = $RelPath.TrimStart('/').Replace('/', '\')
  if ($cleanRel.Contains('..') -or $cleanRel.StartsWith('desktop\', [System.StringComparison]::OrdinalIgnoreCase)) {
    $resp.StatusCode = 403
    $resp.Close()
    return
  }
  $fullPath = [System.IO.Path]::GetFullPath((Join-Path $script:HubRoot $cleanRel))
  if (-not $fullPath.StartsWith($script:HubRoot, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
    $resp.StatusCode = 404
    $resp.Close()
    return
  }
  $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
  $ctype = if ($script:MimeMap.ContainsKey($ext)) { $script:MimeMap[$ext] } else { 'application/octet-stream' }
  $bytes = [System.IO.File]::ReadAllBytes($fullPath)
  $resp.StatusCode = 200
  $resp.ContentType = $ctype
  $resp.Headers.Add('Cache-Control', 'no-store')
  $resp.ContentLength64 = $bytes.Length
  $resp.OutputStream.Write($bytes, 0, $bytes.Length)
  $resp.Close()
}

function Read-JsonBody($Request) {
  if (-not $Request.HasEntityBody) { return @{} }
  $reader = New-Object System.IO.StreamReader($Request.InputStream, [System.Text.Encoding]::UTF8)
  try {
    $txt = $reader.ReadToEnd()
    if (-not $txt -or -not $txt.Trim()) { return @{} }
    return (ConvertTo-HashtableSafe ($txt | ConvertFrom-Json))
  } catch {
    return @{}
  } finally {
    $reader.Dispose()
  }
}

$listener = New-Object System.Net.HttpListener
$prefix = "http://localhost:$Port/"
$listener.Prefixes.Add($prefix)
try {
  $listener.Start()
} catch {
  Write-Error "Não foi possível iniciar o servidor em ${prefix}: $($_.Exception.Message)"
  exit 1
}

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $method = $req.HttpMethod.ToUpperInvariant()
    $path = $req.Url.AbsolutePath

    try {
      if ($method -eq 'OPTIONS') {
        $ctx.Response.StatusCode = 204
        $ctx.Response.Headers.Add('Access-Control-Allow-Origin', '*')
        $ctx.Response.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        $ctx.Response.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
        $ctx.Response.Close()
        continue
      }

      if ($path -eq '/api/ping' -and $method -eq 'GET') {
        $stInfo = Get-SteamInfo
        Send-JsonResponse $ctx @{
          ok = $true
          desktop = $true
          port = $Port
          steamPath = $stInfo.steamPath
          runningAppId = $stInfo.runningAppId
        }
        continue
      }

      if ($path -eq '/api/execs' -and $method -eq 'GET') {
        $execs = Read-ExecsStore
        Send-JsonResponse $ctx @{ ok = $true; execs = $execs }
        continue
      }

      if ($path -eq '/api/execs' -and $method -eq 'POST') {
        $body = Read-JsonBody $req
        $key = [string]$body.key
        if (-not $key) {
          Send-JsonResponse $ctx @{ ok = $false; error = 'Chave de mídia inválida.' } 400
          continue
        }
        $execs = Read-ExecsStore
        if ($null -eq $body.config) {
          if ($execs.ContainsKey($key)) { $execs.Remove($key) }
        } else {
          $cfg = $body.config
          $execs[$key] = @{
            mode = [string]$cfg.mode
            exePath = [string]$cfg.exePath
            args = [string]$cfg.args
          }
        }
        Save-ExecsStore $execs
        Send-JsonResponse $ctx @{ ok = $true; execs = $execs }
        continue
      }

      if ($path -eq '/api/browse' -and $method -eq 'POST') {
        $body = Read-JsonBody $req
        $mode = if ($body.mode -eq 'file') { 'file' } else { 'exe' }
        $picked = Open-NativeFilePicker $mode ([string]$body.title)
        Send-JsonResponse $ctx @{ ok = $true; path = $picked }
        continue
      }

      if ($path -eq '/api/session' -and $method -eq 'GET') {
        Update-SessionState
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        if ($null -ne $script:Session) {
          $elapsed = [Math]::Max(0, [int]($now - [int64]$script:Session.startedAtSec))
          Send-JsonResponse $ctx @{
            ok = $true
            active = $true
            session = @{
              key = $script:Session.key
              title = $script:Session.title
              mode = $script:Session.mode
              startedAtMs = $script:Session.startedAtMs
              reachedRunning = [bool]$script:Session.reachedRunning
            }
            elapsedSec = $elapsed
            finished = $script:LastFinished
          }
        } else {
          Send-JsonResponse $ctx @{
            ok = $true
            active = $false
            session = $null
            elapsedSec = 0
            finished = $script:LastFinished
          }
        }
        continue
      }

      if ($path -eq '/api/ack' -and $method -eq 'POST') {
        $body = Read-JsonBody $req
        if ($null -ne $script:LastFinished -and [string]$body.id -eq [string]$script:LastFinished.id) {
          $script:LastFinished = $null
        }
        Send-JsonResponse $ctx @{ ok = $true }
        continue
      }

      if ($path -eq '/api/stop' -and $method -eq 'POST') {
        $fin = Complete-Session 'manual'
        Send-JsonResponse $ctx @{ ok = $true; finished = $fin }
        continue
      }

      if ($path -eq '/api/launch' -and $method -eq 'POST') {
        Update-SessionState
        if ($null -ne $script:Session) {
          Send-JsonResponse $ctx @{ ok = $false; error = "Já existe um jogo em execução ($($script:Session.title))." } 409
          continue
        }
        $body = Read-JsonBody $req
        $key = [string]$body.key
        $title = [string]$body.title
        $mode = if ([string]$body.mode -eq 'steam') { 'steam' } else { 'exec' }
        $steamIdStr = ([string]$body.steamId) -replace '\D+', ''
        $steamIdNum = if ($steamIdStr) { [int]$steamIdStr } else { 0 }
        $exePath = ([string]$body.exePath).Trim().Trim('"')
        $argsRaw = ([string]$body.args).Trim()

        if (-not $key) {
          Send-JsonResponse $ctx @{ ok = $false; error = 'Mídia não informada.' } 400
          continue
        }

        $nowSec = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

        if ($mode -eq 'steam') {
          if ($steamIdNum -le 0) {
            Send-JsonResponse $ctx @{ ok = $false; error = 'Steam AppID não configurado para este jogo.' } 400
            continue
          }
          Start-Process "steam://rungameid/$steamIdNum"
          $script:LastFinished = $null
          $script:Session = @{
            key = $key
            title = $title
            mode = 'steam'
            steamId = $steamIdNum
            exePath = ''
            exeDir = ''
            pid = 0
            startedAtSec = $nowSec
            startedAtMs = $nowMs
            reachedRunning = $false
            missCount = 0
          }
        } else {
          if (-not $exePath -or -not (Test-Path -LiteralPath $exePath)) {
            Send-JsonResponse $ctx @{ ok = $false; error = 'Arquivo executável não encontrado neste PC.' } 400
            continue
          }
          $target = $exePath
          $finalArgs = $argsRaw
          $workDir = Split-Path -Parent $target
          if ([System.IO.Path]::GetExtension($exePath).ToLowerInvariant() -eq '.lnk') {
            $shell = New-Object -ComObject WScript.Shell
            $sc = $shell.CreateShortcut($exePath)
            if ($sc.TargetPath) { $target = [string]$sc.TargetPath }
            if ($sc.Arguments -and -not $finalArgs) { $finalArgs = [string]$sc.Arguments }
            if ($sc.WorkingDirectory) { $workDir = [string]$sc.WorkingDirectory }
            elseif ($target) { $workDir = Split-Path -Parent $target }
          }
          if (-not $target -or -not (Test-Path -LiteralPath $target)) {
            Send-JsonResponse $ctx @{ ok = $false; error = 'Destino do atalho não encontrado.' } 400
            continue
          }
          $procParams = @{ FilePath = $target; PassThru = $true }
          if ($workDir -and (Test-Path -LiteralPath $workDir)) { $procParams.WorkingDirectory = $workDir }
          if ($finalArgs) { $procParams.ArgumentList = $finalArgs }
          $proc = Start-Process @procParams
          $exeDir = Split-Path -Parent $target
          $script:LastFinished = $null
          $script:Session = @{
            key = $key
            title = $title
            mode = 'exec'
            steamId = 0
            exePath = $target
            exeDir = $exeDir
            pid = if ($proc) { [int]$proc.Id } else { 0 }
            startedAtSec = $nowSec
            startedAtMs = $nowMs
            reachedRunning = $true
            missCount = 0
          }
        }

        Send-JsonResponse $ctx @{
          ok = $true
          session = @{
            key = $script:Session.key
            title = $script:Session.title
            mode = $script:Session.mode
            startedAtMs = $script:Session.startedAtMs
            reachedRunning = $script:Session.reachedRunning
          }
        }
        continue
      }

      if ($path -eq '/api/shutdown' -and $method -eq 'POST') {
        Send-JsonResponse $ctx @{ ok = $true }
        break
      }

      if ($method -eq 'GET') {
        Send-StaticFile $ctx $path
        continue
      }

      $ctx.Response.StatusCode = 404
      $ctx.Response.Close()
    } catch {
      try {
        Send-JsonResponse $ctx @{ ok = $false; error = $_.Exception.Message } 500
      } catch {}
    }
  }
} finally {
  if ($listener.IsListening) { $listener.Stop() }
  $listener.Close()
}
