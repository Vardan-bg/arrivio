# Local TLS certificate for the production-like rehearsal.
#
# Creates a private CA + server certificate for attnd.io, www.attnd.io,
# api.attnd.io and supabase.attnd.io, trusts ONLY the CA in the current user's
# Root store (no machine-wide change, no administrator prompt), and writes:
#
#   .tmp/production-like/tls/attndio.pfx   (Node proxy)
#   .tmp/production-like/tls/ca.pem        (NODE_EXTRA_CA_CERTS for Node fetch)
#   .tmp/production-like/tls/passphrase.txt
#
# Usage (from the repo root):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/production-like/certs.ps1 setup
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/production-like/certs.ps1 status
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/production-like/certs.ps1 teardown
#
# Teardown removes the trusted CA and the generated files. Browser trust changes
# are user-scoped and apply to the current Windows account only.

param(
  [ValidateSet('setup', 'teardown', 'status')]
  [string]$Action = 'status',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$TlsDir = Join-Path $RepoRoot '.tmp\production-like\tls'
$PfxPath = Join-Path $TlsDir 'attndio.pfx'
$CaCerPath = Join-Path $TlsDir 'ca.cer'
$CaPemPath = Join-Path $TlsDir 'ca.pem'
$PassPath = Join-Path $TlsDir 'passphrase.txt'

$CaSubject = 'CN=attnd.io Local Production Rehearsal CA'
$LeafSubject = 'CN=attnd.io Local Production Rehearsal'
$DnsNames = @(
  'attnd.io', 'www.attnd.io', 'api.attnd.io', 'supabase.attnd.io',
  'dev.attnd.io', 'api.dev.attnd.io', 'supabase.dev.attnd.io'
)
if ($env:DEV_HOST) {
  foreach ($extra in ($env:DEV_HOST -split ',')) {
    $name = $extra.Trim()
    if ($name -and $DnsNames -notcontains $name) { $DnsNames += $name }
  }
}
$MyStore = 'Cert:\CurrentUser\My'
$RootStore = 'Cert:\CurrentUser\Root'

function Get-CertBySubject([string]$Store, [string]$Subject) {
  Get-ChildItem $Store | Where-Object { $_.Subject -eq $Subject }
}

function Write-Pem([System.Security.Cryptography.X509Certificates.X509Certificate2]$Cert, [string]$Path) {
  $base64 = [Convert]::ToBase64String($Cert.RawData, 'InsertLineBreaks')
  $pem = "-----BEGIN CERTIFICATE-----`r`n$base64`r`n-----END CERTIFICATE-----`r`n"
  Set-Content -LiteralPath $Path -Value $pem -Encoding Ascii
}

function Show-Status {
  Write-Host "CA subject : $CaSubject"
  Write-Host "Leaf       : $LeafSubject"
  Write-Host "PFX        : $PfxPath $(if (Test-Path $PfxPath) { '[present]' } else { '[missing]' })"
  Write-Host "CA PEM     : $CaPemPath $(if (Test-Path $CaPemPath) { '[present]' } else { '[missing]' })"
  $ca = @(Get-CertBySubject $MyStore $CaSubject)
  $leaf = @(Get-CertBySubject $MyStore $LeafSubject)
  $trusted = @(Get-CertBySubject $RootStore $CaSubject)
  Write-Host "personal   : CA=$($ca.Count) leaf=$($leaf.Count)"
  Write-Host "trusted CA : $($trusted.Count) (current user root)"
}

function Remove-Certs {
  foreach ($store in @($MyStore, $RootStore)) {
    Get-CertBySubject $store $CaSubject | Remove-Item -Force -ErrorAction SilentlyContinue
    if ($store -eq $MyStore) {
      Get-CertBySubject $store $LeafSubject | Remove-Item -Force -ErrorAction SilentlyContinue
    }
  }
}

if ($Action -eq 'status') {
  Show-Status
  exit 0
}

if ($Action -eq 'teardown') {
  Remove-Certs
  if (Test-Path $TlsDir) { Remove-Item -LiteralPath $TlsDir -Recurse -Force }
  Write-Host 'Removed the rehearsal CA, server certificate and generated TLS files.'
  exit 0
}

if ((Test-Path $PfxPath) -and -not $Force) {
  Write-Host "Existing TLS bundle found at $PfxPath. Use -Force to regenerate."
  Show-Status
  exit 0
}

if (-not (Test-Path $TlsDir)) {
  New-Item -ItemType Directory -Path $TlsDir -Force | Out-Null
}

# Regenerate cleanly so repeated setup runs do not accumulate certs.
Remove-Certs

$ca = New-SelfSignedCertificate `
  -Subject $CaSubject `
  -CertStoreLocation $MyStore `
  -KeyExportPolicy Exportable `
  -KeyUsage CertSign, CRLSign, DigitalSignature `
  -KeyLength 2048 `
  -HashAlgorithm sha256 `
  -NotAfter (Get-Date).AddYears(3) `
  -TextExtension @('2.5.29.19={text}ca=1&pathlength=0')

Export-Certificate -Cert $ca -FilePath $CaCerPath -Type CERT | Out-Null
Write-Pem -Cert $ca -Path $CaPemPath
Import-Certificate -FilePath $CaCerPath -CertStoreLocation $RootStore | Out-Null

$leaf = New-SelfSignedCertificate `
  -Subject $LeafSubject `
  -DnsName $DnsNames `
  -Signer $ca `
  -CertStoreLocation $MyStore `
  -KeyExportPolicy Exportable `
  -KeyUsage DigitalSignature, KeyEncipherment `
  -KeyLength 2048 `
  -HashAlgorithm sha256 `
  -NotAfter (Get-Date).AddYears(2) `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.1')

$passphrase = ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')).Substring(0, 40)
Set-Content -LiteralPath $PassPath -Value $passphrase -Encoding Ascii
$secure = ConvertTo-SecureString -String $passphrase -Force -AsPlainText
Export-PfxCertificate -Cert $leaf -FilePath $PfxPath -Password $secure | Out-Null

# The proxy only needs the PFX; removing the personal leaf keeps the store clean.
Get-CertBySubject $MyStore $LeafSubject | Remove-Item -Force -ErrorAction SilentlyContinue

Write-Host 'Rehearsal TLS certificate created.'
Write-Host "  cookie/trust scope : current Windows user only"
Write-Host "  PFX                : $PfxPath"
Write-Host "  NODE_EXTRA_CA_CERTS: $CaPemPath"
Write-Host "  DNS names          : $($DnsNames -join ', ')"
Write-Host 'Run certs.ps1 teardown to remove it.'
