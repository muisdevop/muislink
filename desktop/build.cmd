@echo off
setlocal
if not defined WINDIR set "WINDIR=%SystemRoot%"
call "%MUISLINK_VCVARS%" >nul
if errorlevel 1 exit /b 1
set "OUT=dist\MUISLink.exe"
set "FLAGS="
if "%~1"=="test" (
  set "OUT=.work\MUISLinkTest.exe"
  set "FLAGS=/DMUISLINK_TEST"
)
set "WV=.tools\webview2\build\native"
rc /nologo /fo .work\client.res desktop\client.rc || exit /b 1
cl /nologo /utf-8 /std:c++20 /W4 /O1 /GL /MT /Gy /Gw /EHsc /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN /DNOMINMAX /D_WIN32_WINNT=0x0A00 %FLAGS% /I"%WV%\include" /Fo.work\muislink.obj desktop\main.cpp .work\client.res "%WV%\x64\WebView2LoaderStatic.lib" /link /OUT:"%OUT%" /LTCG /OPT:REF /OPT:ICF /DYNAMICBASE /NXCOMPAT /SUBSYSTEM:WINDOWS user32.lib gdi32.lib gdiplus.lib ole32.lib oleaut32.lib shlwapi.lib version.lib shell32.lib advapi32.lib crypt32.lib comctl32.lib uuid.lib wtsapi32.lib || exit /b 1
for %%f in ("%OUT%") do echo %%~nxf %%~zf bytes
