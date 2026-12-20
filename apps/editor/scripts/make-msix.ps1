# Microsoft Store 版（MSIX）を作る（distribution-plan の段階 D3）。
# 使い方：pwsh scripts/make-msix.ps1 -Target x86_64-pc-windows-msvc -Version 0.51.0 -Name <製品 ID の Name> -Publisher "CN=..." -PublisherName "..."
# 前に、YAHIBO_CHANNEL=store を付けて npx tauri build --no-bundle でビルドしておく（ストア版は自動更新を使わない）。
# できた .msix は署名しない。パートナーセンターに出すと、Microsoft が署名する。
param(
  [Parameter(Mandatory)] [string] $Target,
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $Name,
  [Parameter(Mandatory)] [string] $Publisher,
  [Parameter(Mandatory)] [string] $PublisherName
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\..')
$rel = Join-Path $root "target\$Target\release"
$tauri = Join-Path $root 'apps\editor\src-tauri'
$out = Join-Path $root "target\$Target\release\msix"
$lay = Join-Path $out 'layout'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $lay 'assets') | Out-Null

# プログラム：同じものを 4 つの名前で置く（ファイル名でアプリが決まる）
$exe = Join-Path $rel 'matsuko-editor.exe'
if (!(Test-Path $exe)) { throw "見つかりません：$exe" }
foreach ($n in 'Matsuko Editor', 'Scenario Writer', 'Yahibo Studio', 'Yahibo Media Browser') { Copy-Item $exe (Join-Path $lay "$n.exe") }
# 同梱のプログラム（FFmpeg・whisper）
foreach ($n in 'ffmpeg', 'ffprobe', 'matsuko-whisper') {
  $p = Join-Path $rel "$n.exe"
  if (!(Test-Path $p)) { throw "見つかりません：$p" }
  Copy-Item $p $lay
}
# tauri.conf.json の resources と同じもの
$conf = Get-Content (Join-Path $tauri 'tauri.conf.json') -Raw | ConvertFrom-Json
foreach ($r in $conf.bundle.resources.PSObject.Properties) {
  $src = Join-Path $rel $r.Value
  $dst = Join-Path $lay $r.Value
  if (!(Test-Path $src)) { $src = Join-Path $tauri $r.Name }
  if (!(Test-Path $src)) { throw "見つかりません：$($r.Name)" }
  New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
  if ((Get-Item $src).PSIsContainer) { Copy-Item $src $dst -Recurse -Force } else { Copy-Item $src $dst -Force }
}

# 画像（ストアとスタートメニューのタイル）
Add-Type -AssemblyName System.Drawing
function Resize([string] $src, [string] $dst, [int] $size) {
  $img = [System.Drawing.Image]::FromFile($src)
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($img, 0, 0, $size, $size)
  $bmp.Save($dst, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose(); $img.Dispose()
}
$a = Join-Path $lay 'assets'
$ic = Join-Path $tauri 'icons'
Copy-Item (Join-Path $ic 'StoreLogo.png') $a
Copy-Item (Join-Path $ic 'Square150x150Logo.png') $a
Copy-Item (Join-Path $ic 'Square44x44Logo.png') $a
Resize (Join-Path $ic 'icon.png') (Join-Path $a 'document.png') 44
foreach ($k in 'scenario', 'portal', 'media') {
  Resize (Join-Path $ic "$k\icon.png") (Join-Path $a "$k-150.png") 150
  Resize (Join-Path $ic "$k\icon.png") (Join-Path $a "$k-44.png") 44
}
Resize (Join-Path $ic 'scenario\document.png') (Join-Path $a 'scenario-document.png') 44

# マニフェスト（版は 4 つの数にする：0.51.0 → 0.51.0.0）
$v = ($Version -split '[-+]')[0]
if (($v -split '\.').Count -eq 3) { $v = "$v.0" }
$m = Get-Content (Join-Path $tauri 'windows\msix\AppxManifest.xml') -Raw
$m = $m.Replace('{{NAME}}', $Name).Replace('{{PUBLISHER}}', [Security.SecurityElement]::Escape($Publisher)).Replace('{{PUBLISHER_NAME}}', [Security.SecurityElement]::Escape($PublisherName)).Replace('{{VERSION}}', $v)
[IO.File]::WriteAllText((Join-Path $lay 'AppxManifest.xml'), $m, (New-Object Text.UTF8Encoding $false))

# MakeAppx（Windows SDK）で固める
$mk = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe' | Sort-Object FullName -Descending | Select-Object -First 1
if (!$mk) { throw 'makeappx.exe が見つかりません（Windows SDK）' }
$pkg = Join-Path $out "YahiboStudio_${v}_x64.msix"
& $mk.FullName pack /o /d $lay /p $pkg
if ($LASTEXITCODE -ne 0) { throw "makeappx が失敗しました（$LASTEXITCODE）" }
Write-Host "msix: $pkg"
