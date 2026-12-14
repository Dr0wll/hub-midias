param(
  [string]$Message = 'Atualiza Hub de Mídias',
  [string]$File = '',
  [string[]]$Files = @(),
  [switch]$All
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$token = $env:HUB_GH_TOKEN
if (-not $token) {
  $token = [Environment]::GetEnvironmentVariable('HUB_GH_TOKEN', 'User')
}
if (-not $token) {
  Write-Error 'Variável de ambiente HUB_GH_TOKEN não encontrada. Defina HUB_GH_TOKEN nas Variáveis de Ambiente do usuário e tente novamente.'
  exit 1
}

$targetList = New-Object System.Collections.Generic.List[string]
if ($All) {
  foreach ($rel in @('index.html', 'psn-worker.js', 'commit_hub.ps1', 'sw.js', 'README.md', 'testes/smoke.mjs')) {
    if (Test-Path -LiteralPath (Join-Path $PSScriptRoot $rel)) { $targetList.Add($rel) }
  }
  foreach ($dir in @('css', 'js')) {
    $dirPath = Join-Path $PSScriptRoot $dir
    if (Test-Path -LiteralPath $dirPath) {
      Get-ChildItem -LiteralPath $dirPath -File | Sort-Object Name | ForEach-Object {
        $targetList.Add("$dir/$($_.Name)")
      }
    }
  }
} elseif ($Files.Count -gt 0) {
  foreach ($f in $Files) { if ($f) { $targetList.Add(($f -replace '\\', '/').TrimStart('/')) } }
} elseif ($File) {
  $targetList.Add(($File -replace '\\', '/').TrimStart('/'))
} else {
  $targetList.Add('index.html')
}

$uniqueFiles = $targetList | Select-Object -Unique
if (-not $uniqueFiles -or $uniqueFiles.Count -eq 0) {
  Write-Error 'Nenhum arquivo selecionado para commit.'
  exit 1
}
foreach ($rel in $uniqueFiles) {
  $full = Join-Path $PSScriptRoot $rel
  if (-not (Test-Path -LiteralPath $full)) {
    Write-Error "Arquivo não encontrado: $full"
    exit 1
  }
}

# Testes de fumaça antes de publicar (se o Node estiver instalado)
$smoke = Join-Path $PSScriptRoot 'testes/smoke.mjs'
if (Test-Path -LiteralPath $smoke) {
  if (Get-Command node -ErrorAction SilentlyContinue) {
    Write-Host 'Rodando testes de fumaca...' -ForegroundColor Cyan
    & node $smoke
    if ($LASTEXITCODE -ne 0) {
      Write-Error 'Testes de fumaca falharam. Corrija antes de publicar.'
      exit 1
    }
  } else {
    Write-Host 'AVISO: Node nao encontrado - testes de fumaca foram PULADOS.' -ForegroundColor Yellow
    Write-Host 'Instale em https://nodejs.org (versao LTS) pra eles rodarem antes de publicar.' -ForegroundColor Yellow
  }
}
Write-Host 'Publicando no GitHub...' -ForegroundColor Cyan

$repo = 'Dr0wll/hub-midias'
$baseUrl = "https://api.github.com/repos/$repo"
$headers = @{
  Authorization = "Bearer $token"
  Accept = 'application/vnd.github+json'
  'X-GitHub-Api-Version' = '2022-11-28'
  'User-Agent' = 'HubMidias-PS'
}

$repoInfo = Invoke-RestMethod -Uri $baseUrl -Method Get -Headers $headers
$branch = if ($repoInfo.default_branch) { $repoInfo.default_branch } else { 'main' }

$refRes = Invoke-RestMethod -Uri "$baseUrl/git/ref/heads/$branch" -Method Get -Headers $headers
$headSha = $refRes.object.sha
$headCommit = Invoke-RestMethod -Uri "$baseUrl/git/commits/$headSha" -Method Get -Headers $headers
$baseTreeSha = $headCommit.tree.sha

$treeItems = @()
foreach ($rel in $uniqueFiles) {
  $full = Join-Path $PSScriptRoot $rel
  $bytes = [System.IO.File]::ReadAllBytes($full)
  $b64 = [Convert]::ToBase64String($bytes)
  $blobBody = [System.Text.Encoding]::UTF8.GetBytes((@{ content = $b64; encoding = 'base64' } | ConvertTo-Json -Compress))
  $blobRes = Invoke-RestMethod -Uri "$baseUrl/git/blobs" -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $blobBody
  $treeItems += @{
    path = $rel
    mode = '100644'
    type = 'blob'
    sha = $blobRes.sha
  }
}

$treeBody = [System.Text.Encoding]::UTF8.GetBytes((@{ base_tree = $baseTreeSha; tree = $treeItems } | ConvertTo-Json -Depth 4 -Compress))
$treeRes = Invoke-RestMethod -Uri "$baseUrl/git/trees" -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $treeBody

$commitBody = [System.Text.Encoding]::UTF8.GetBytes((@{ message = $Message; tree = $treeRes.sha; parents = @($headSha) } | ConvertTo-Json -Compress))
$newCommit = Invoke-RestMethod -Uri "$baseUrl/git/commits" -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $commitBody

$patchBody = [System.Text.Encoding]::UTF8.GetBytes((@{ sha = $newCommit.sha } | ConvertTo-Json -Compress))
Invoke-RestMethod -Uri "$baseUrl/git/refs/heads/$branch" -Method Patch -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $patchBody | Out-Null

$shortSha = $newCommit.sha.Substring(0, 7)
$commitUrl = "https://github.com/$repo/commit/$($newCommit.sha)"
Write-Output "COMMIT_OK=$shortSha URL=$commitUrl FILES=$($uniqueFiles.Count)"
