param(
  [string]$Message = 'Atualiza Hub de Mídias',
  [string]$File = '',
  [string[]]$Files = @(),
  [string[]]$Delete = @(),
  [switch]$All,
  [switch]$SkipTests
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
  foreach ($rel in @('index.html', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png', '.well-known/assetlinks.json', 'psn-worker.js', 'commit_hub.ps1', 'sw.js', 'README.md', 'testes/smoke.mjs')) {
    if (Test-Path -LiteralPath (Join-Path $PSScriptRoot $rel)) { $targetList.Add($rel) }
  }
  foreach ($pair in @(@('css', '*.css'), @('js', '*.js'))) {
    $dir = $pair[0]; $flt = $pair[1]
    $dirPath = Join-Path $PSScriptRoot $dir
    if (Test-Path -LiteralPath $dirPath) {
      Get-ChildItem -LiteralPath $dirPath -File -Filter $flt | Sort-Object Name | ForEach-Object {
        $targetList.Add("$dir/$($_.Name)")
      }
    }
  }
} elseif ($Files.Count -gt 0) {
  foreach ($f in ($Files | ForEach-Object { $_ -split ',' })) { if ($f) { $targetList.Add(($f.Trim() -replace '\\', '/').TrimStart('/')) } }
} elseif ($File) {
  $targetList.Add(($File.Trim() -replace '\\', '/').TrimStart('/'))
} elseif ($Delete.Count -eq 0) {
  Write-Error 'Informe -All, -File, -Files ou -Delete.'
  exit 1
}

$uniqueFiles = @($targetList | Select-Object -Unique)
$deleteList = @($Delete | ForEach-Object { $_ -split ',' } | Where-Object { $_ -and $_.Trim() } | ForEach-Object { ($_.Trim() -replace '\\', '/').TrimStart('/') } | Select-Object -Unique)
if ($uniqueFiles.Count -eq 0 -and $deleteList.Count -eq 0) {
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

# Testes de fumaça antes de publicar (obrigatório salvo -SkipTests)
$smoke = Join-Path $PSScriptRoot 'testes/smoke.mjs'
if (-not $SkipTests) {
  if (-not (Test-Path -LiteralPath $smoke)) {
    Write-Error "Suite de testes não encontrada: $smoke"
    exit 1
  }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error 'Node.js não encontrado; instale Node LTS ou passe -SkipTests explicitamente.'
    exit 1
  }
  Write-Host 'Rodando testes de fumaca...' -ForegroundColor Cyan
  & node $smoke
  if ($LASTEXITCODE -ne 0) {
    Write-Error 'Testes de fumaca falharam. Corrija antes de publicar.'
    exit 1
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

if ($deleteList.Count -gt 0) {
  $curTree = Invoke-RestMethod -Uri "$baseUrl/git/trees/$baseTreeSha`?recursive=1" -Method Get -Headers $headers
  if ($curTree.truncated) {
    Write-Error 'Árvore remota truncada; abortando -Delete por segurança.'
    exit 1
  }
  foreach ($node in $curTree.tree) {
    if ($node.type -eq 'blob' -and ($deleteList -notcontains $node.path) -and ($uniqueFiles -notcontains $node.path)) {
      $treeItems += @{
        path = $node.path
        mode = $node.mode
        type = 'blob'
        sha = $node.sha
      }
    }
  }
  $treeBody = [System.Text.Encoding]::UTF8.GetBytes((@{ tree = $treeItems } | ConvertTo-Json -Depth 4 -Compress))
} else {
  $treeBody = [System.Text.Encoding]::UTF8.GetBytes((@{ base_tree = $baseTreeSha; tree = $treeItems } | ConvertTo-Json -Depth 4 -Compress))
}
$treeRes = Invoke-RestMethod -Uri "$baseUrl/git/trees" -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $treeBody

$commitBody = [System.Text.Encoding]::UTF8.GetBytes((@{ message = $Message; tree = $treeRes.sha; parents = @($headSha) } | ConvertTo-Json -Compress))
$newCommit = Invoke-RestMethod -Uri "$baseUrl/git/commits" -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $commitBody

$patchBody = [System.Text.Encoding]::UTF8.GetBytes((@{ sha = $newCommit.sha } | ConvertTo-Json -Compress))
Invoke-RestMethod -Uri "$baseUrl/git/refs/heads/$branch" -Method Patch -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $patchBody | Out-Null

$shortSha = $newCommit.sha.Substring(0, 7)
$commitUrl = "https://github.com/$repo/commit/$($newCommit.sha)"
Write-Output "COMMIT_OK=$shortSha URL=$commitUrl FILES=$($uniqueFiles.Count) DELETED=$($deleteList.Count)"
