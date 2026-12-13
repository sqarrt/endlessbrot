$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    node build.mjs
    if ($LASTEXITCODE) { throw 'HTML build failed' }
    New-Item -ItemType Directory -Force -Path .build | Out-Null
    node windows/icon.mjs
    if ($LASTEXITCODE) { throw 'Icon generation failed' }

    $version = '1.0.4370.26'
    $sdk = ".build\webview2-$version"
    $hash = '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
    if (!(Test-Path -LiteralPath "$sdk.zip")) {
        $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
        Invoke-WebRequest -Uri $url -OutFile "$sdk.zip"
    }
    if ((Get-FileHash -LiteralPath "$sdk.zip").Hash -ne $hash) { throw 'WebView2 SDK hash mismatch' }
    if (!(Test-Path -LiteralPath "$sdk\build\native\x64\WebView2LoaderStatic.lib")) {
        Expand-Archive -LiteralPath "$sdk.zip" -DestinationPath $sdk -Force
    }
    Get-Content -LiteralPath "$sdk\LICENSE.txt","$sdk\NOTICE.txt" | Set-Content -LiteralPath '.build\third-party.txt' -Encoding UTF8

    if (!(Get-Command cl.exe -ErrorAction SilentlyContinue)) {
        $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
        $vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
        if (!$vs) { throw 'Visual Studio Build Tools with C++ not found' }
        & "$vs\Common7\Tools\Launch-VsDevShell.ps1" -Arch amd64 -HostArch amd64 -SkipAutomaticLocation
    }
    rc.exe /nologo /fo .build\app.res windows\resources.rc
    if ($LASTEXITCODE) { throw 'Resource build failed' }
    cl.exe /nologo /std:c++17 /utf-8 /EHsc /O2 /MT /W4 /DUNICODE /D_UNICODE "/I$sdk\build\native\include" /Fo.build\main.obj windows\main.cpp .build\app.res "$sdk\build\native\x64\WebView2LoaderStatic.lib" user32.lib gdi32.lib ole32.lib oleaut32.lib shell32.lib shlwapi.lib version.lib advapi32.lib dwmapi.lib /FeMandelbrot.exe /link /SUBSYSTEM:WINDOWS /OPT:REF /OPT:ICF
    if ($LASTEXITCODE) { throw 'Executable build failed' }
} finally {
    Pop-Location
}
