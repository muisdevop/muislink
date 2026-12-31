# Isolated test only. Never use a physical device or persist emulator changes.
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$sdk=Split-Path (Split-Path (Get-Command adb).Source)
$emulator=Join-Path $sdk 'emulator\emulator.exe'
$targets=@(& $emulator -list-avds)
if($targets.Count -ne 1){throw 'Choose one test AVD in the script before running.'}
if(@(adb devices | Where-Object {$_ -match '^emulator-5580\s+'}).Count){throw 'Port 5580 is already assigned.'}
$serial='emulator-5580'
$proc=Start-Process -WindowStyle Hidden -FilePath $emulator -ArgumentList @('-avd',$targets[0],'-port','5580','-no-window','-no-audio','-no-snapshot','-read-only','-no-boot-anim','-gpu','swiftshader_indirect','-camera-back','none','-camera-front','none') -PassThru
$boot=$false
try{
    for($n=0;$n -lt 80;$n++){
        Start-Sleep -Seconds 2
        if(@(adb devices | Where-Object {$_ -match '^emulator-5580\s+device$'}).Count -and (adb -s $serial shell getprop sys.boot_completed) -eq '1'){$boot=$true;break}
    }
    if(!$boot){throw 'Android emulator did not boot'}
    'Android API '+(adb -s $serial shell getprop ro.build.version.sdk)
    adb -s $serial shell dumpsys webviewupdate | Select-String 'Current WebView package' | Select-Object -First 1
    adb -s $serial shell input keyevent KEYCODE_WAKEUP
    adb -s $serial shell wm dismiss-keyguard
    adb -s $serial install -r dist\MUISLinkViewer.apk
    if($LASTEXITCODE){throw 'APK install failed'}
    adb -s $serial shell am start -W -n app.muislink.viewer/.MainActivity | Select-String 'Status:|TotalTime:'
    Start-Sleep -Seconds 3
    if(!(adb -s $serial shell pidof app.muislink.viewer)){throw 'Release APK did not stay open'}
    'PASS signed Android client startup'
    adb -s $serial shell am force-stop app.muislink.viewer
    node tests\native.cjs --android
    if($LASTEXITCODE){throw 'Android integration test failed'}
}finally{
    if($boot){adb -s $serial emu kill | Out-Null}
    if(!$proc.HasExited){[void]$proc.WaitForExit(10000)}
}
