$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$hubRoot = Split-Path -Parent $PSScriptRoot
$csFile = Join-Path $PSScriptRoot 'HubDesktop.cs'
$icoFile = Join-Path $PSScriptRoot 'hub.ico'
$outExe = Join-Path $hubRoot 'Hub Desktop.exe'

function New-HubBitmap([int]$Size) {
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $margin = [Math]::Max(1, [int][Math]::Round($Size * 0.04))
  $boxW = $Size - $margin * 2
  $radius = [Math]::Max(2, [int][Math]::Round($Size * 0.16))
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $radius * 2
  $path.AddArc($margin, $margin, $d, $d, 180, 90)
  $path.AddArc($margin + $boxW - $d, $margin, $d, $d, 270, 90)
  $path.AddArc($margin + $boxW - $d, $margin + $boxW - $d, $d, $d, 0, 90)
  $path.AddArc($margin, $margin + $boxW - $d, $d, $d, 90, 90)
  $path.CloseFigure()

  $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 11, 12, 15))
  $g.FillPath($bgBrush, $path)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(75, 255, 255, 255), [Math]::Max(1, [single]($Size * 0.02)))
  $g.DrawPath($pen, $path)

  $barBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 230, 232, 238))
  $s = [float]$Size
  $g.FillRectangle($barBrush, $s * 0.25, $s * 0.265, $s * 0.50, $s * 0.095)
  $g.FillRectangle($barBrush, $s * 0.25, $s * 0.453, $s * 0.50, $s * 0.095)
  $g.FillRectangle($barBrush, $s * 0.25, $s * 0.640, $s * 0.3125, $s * 0.095)

  $pen.Dispose()
  $bgBrush.Dispose()
  $barBrush.Dispose()
  $path.Dispose()
  $g.Dispose()
  return $bmp
}

function Save-MultiIcon([string]$Path, [int[]]$Sizes) {
  $pngEntries = New-Object System.Collections.Generic.List[object]
  foreach ($sz in $Sizes) {
    $bmp = New-HubBitmap $sz
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngEntries.Add(@{ Size = $sz; Bytes = $ms.ToArray() })
    $ms.Dispose()
    $bmp.Dispose()
  }

  $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
  $bw = New-Object System.IO.BinaryWriter($fs)
  try {
    $bw.Write([uint16]0)
    $bw.Write([uint16]1)
    $bw.Write([uint16]$pngEntries.Count)

    $offset = 6 + (16 * $pngEntries.Count)
    foreach ($entry in $pngEntries) {
      $sz = [int]$entry.Size
      $len = [int]$entry.Bytes.Length
      $wByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
      $bw.Write($wByte)
      $bw.Write($wByte)
      $bw.Write([byte]0)
      $bw.Write([byte]0)
      $bw.Write([uint16]1)
      $bw.Write([uint16]32)
      $bw.Write([uint32]$len)
      $bw.Write([uint32]$offset)
      $offset += $len
    }
    foreach ($entry in $pngEntries) {
      $bw.Write([byte[]]$entry.Bytes)
    }
  } finally {
    $bw.Dispose()
    $fs.Dispose()
  }
}

Save-MultiIcon -Path $icoFile -Sizes @(256, 64, 32, 16)

$fw = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $fw 'csc.exe'

& $csc /nologo /target:winexe /optimize+ /platform:x64 `
  "/win32icon:$icoFile" `
  "/out:$outExe" `
  "/r:$fw\System.Windows.Forms.dll" `
  "/r:$fw\System.Drawing.dll" `
  "/r:$fw\System.Web.Extensions.dll" `
  "/r:$fw\System.Management.dll" `
  "$csFile"

if ($LASTEXITCODE -ne 0) {
  Write-Error "Falha na compilação (csc.exe exit $LASTEXITCODE)"
  exit $LASTEXITCODE
}

Write-Output "BUILD_OK=$outExe SIZE=$((Get-Item -LiteralPath $outExe).Length)"
