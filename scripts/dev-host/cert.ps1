# Separate leaf certificate for the dev-host HTTPS proxy.
#
# It is signed by the existing rehearsal CA, so the browser trust installed by
# `npm run prodlike:certs` applies and the production-like certificate is left
# untouched. The phone trusts the same CA (`ca.cer`).

param(
  [Parameter(Mandatory = $true)]
  [string]$DnsName
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$TlsDir = Join-Path $RepoRoot '.tmp\dev-host\tls'
$PfxPath = Join-Path $TlsDir 'dev.pfx'
$PassPath = Join-Path $TlsDir 'passphrase.txt'
$CaCerPath = Join-Path $RepoRoot '.tmp\production-like\tls\ca.cer'
$CaPemPath = Join-Path $RepoRoot '.tmp\production-like\tls\ca.pem'
$CaSubject = 'CN=attnd.io Local Production Rehearsal CA'
$LeafSubject = 'CN=attnd.io Dev Host'
$MyStore = 'Cert:\CurrentUser\My'

if (-not (Test-Path $TlsDir)) { New-Item -ItemType Directory -Path $TlsDir -Force | Out-Null }

$ca = Get-ChildItem $MyStore | Where-Object { $_.Subject -eq $CaSubject } | Select-Object -First 1
if (-not $ca) {
  throw "Rehearsal CA not found. Run 'npm run prodlike:certs' first."
}

Get-ChildItem $MyStore | Where-Object { $_.Subject -eq $LeafSubject } | Remove-Item -Force -ErrorAction SilentlyContinue

$leaf = New-SelfSignedCertificate `
  -Subject $LeafSubject `
  -DnsName $DnsName `
  -Signer $ca `
  -CertStoreLocation $MyStore `
  -KeyExportPolicy Exportable `
  -KeyUsage DigitalSignature, KeyEncipherment `
  -KeyLength 2048 `
  -HashAlgorithm sha256 `
  -NotAfter (Get-Date).AddYears(1) `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.1')

$passphrase = ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')).Substring(0, 40)
Set-Content -LiteralPath $PassPath -Value $passphrase -Encoding Ascii
$secure = ConvertTo-SecureString -String $passphrase -Force -AsPlainText
Export-PfxCertificate -Cert $leaf -FilePath $PfxPath -Password $secure | Out-Null

if (-not (Test-Path $CaCerPath)) {
  Export-Certificate -Cert $ca -FilePath $CaCerPath -Type CERT | Out-Null
}
if (-not (Test-Path $CaPemPath)) {
  $base64 = [Convert]::ToBase64String($ca.RawData, 'InsertLineBreaks')
  $pem = "-----BEGIN CERTIFICATE-----`r`n$base64`r`n-----END CERTIFICATE-----`r`n"
  Set-Content -LiteralPath $CaPemPath -Value $pem -Encoding Ascii
}

Get-ChildItem $MyStore | Where-Object { $_.Subject -eq $LeafSubject } | Remove-Item -Force -ErrorAction SilentlyContinue

Write-Host "Dev-host certificate written for $DnsName"
Write-Host "  PFX: $PfxPath"
Write-Host "  CA : $CaCerPath"
