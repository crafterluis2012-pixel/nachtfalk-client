# Laedt ein portables JDK 25 (Eclipse Temurin) nach .tools/ und prueft die SHA-256-Summe.
# Es wird nichts systemweit installiert. Zum Entfernen genuegt es, .tools/ zu loeschen.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root '.tools'
if (Test-Path "$tools\jdk\bin\javac.exe") { Write-Output "JDK bereits vorhanden: $tools\jdk"; exit 0 }
New-Item -ItemType Directory -Force $tools | Out-Null
$api = 'https://api.adoptium.net/v3/assets/latest/25/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse'
$pkg = (Invoke-RestMethod $api)[0].binary.package
$zip = Join-Path $tools 'jdk.zip'
curl.exe -sSL --fail -o $zip $pkg.link
if ($LASTEXITCODE -ne 0) { throw 'JDK-Download fehlgeschlagen.' }
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $pkg.checksum) { Remove-Item $zip; throw 'Pruefsumme des JDK stimmt nicht.' }
$tmp = Join-Path $tools 'jdk-tmp'
New-Item -ItemType Directory -Force $tmp | Out-Null
tar.exe -xf $zip -C $tmp
Move-Item (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName (Join-Path $tools 'jdk')
Remove-Item $tmp -Recurse; Remove-Item $zip
Write-Output "JDK bereit: $tools\jdk"