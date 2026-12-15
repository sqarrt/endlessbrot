# Build from an allowlist. Never include local credentials or Windows binaries.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $PSScriptRoot
$output = Join-Path $root '.build'
[void][System.IO.Directory]::CreateDirectory($output)
$file = Join-Path $output 'endlessbrot-preview.zip'
$sources = @(
    'index.js', 'package.json', 'package-lock.json', 'docs/index.html',
    'preview/links.js', 'preview/page.js', 'preview/render.js',
    'src/position.js', 'src/pilot.js', 'src/orbit.js', 'src/landmarks.js',
    'src/director.js', 'src/catalog.js'
)
$stream = [System.IO.File]::Create($file)
try {
    $archive = [System.IO.Compression.ZipArchive]::new($stream, 'Create')
    try {
        foreach ($source in $sources) {
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive, (Join-Path $root $source), $source)
        }
    } finally { $archive.Dispose() }
} finally { $stream.Dispose() }
Write-Output $file
