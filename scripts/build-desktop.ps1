# Download and run the official source builder in Windows PowerShell or PowerShell 7.
[CmdletBinding()]
param([switch]$DownloadOnly)

$ErrorActionPreference = 'Stop'
$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $node) { throw 'Install Node.js 22.13 or newer first.' }

$builder = Join-Path ([IO.Path]::GetTempPath()) ("s3dock-builder-" + [Guid]::NewGuid() + ".mjs")
try {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://s3dock.3am.engineer/source/build-from-source.mjs' -OutFile $builder
    $builderArgs = @($builder)
    if ($DownloadOnly) { $builderArgs += '--download-only' }
    & $node.Source @builderArgs
    $result = $LASTEXITCODE
} finally {
    if (Test-Path -LiteralPath $builder) { Remove-Item -LiteralPath $builder }
}
exit $result
