# Cold boot a disposable test device. Never open an existing AVD.
param([switch]$BootOnly,[switch]$Sustained)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$sdk=Split-Path (Split-Path (Get-Command adb).Source)
$emulator=Join-Path $sdk 'emulator\emulator.exe'
$image='system-images\android-37.0\google_apis_playstore\x86_64\'
if(!(Test-Path (Join-Path $sdk ($image+'system.img')))){throw 'Install Android 37.0 Google Play x86_64 system image'}
$serial='emulator-5580'
if((adb devices | Where-Object {$_ -match '^emulator-5580\s'}) -or ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port | Where-Object {$_ -in 5580,5581})){throw 'Test ports 5580/5581 already assigned'}
$name='MUISLink_'+[guid]::NewGuid().ToString('N')
$root=Join-Path ([IO.Path]::GetTempPath()) $name
$avd=Join-Path $root ($name+'.avd')
$oldHome=$env:ANDROID_AVD_HOME
$oldName=$env:MUIS_TEST_AVD
$proc=$null
function Test-OwnedDevice {
    if(!$proc -or $proc.HasExited){return $false}
    $reply=@(adb -s $serial emu avd name 2>$null | Where-Object {$_ -ne ''})
    if($LASTEXITCODE -ne 0 -or $reply.Count -gt 2){return $false}
    $ids=@($reply | Where-Object {$_ -cne 'OK'})
    return ($ids.Count -eq 1 -and $ids[0] -ceq $name)
}
function Get-TestChildren {
    Get-CimInstance Win32_Process -Filter ('ParentProcessId='+$proc.Id) | Where-Object {$_.Name -like 'qemu-system-*' -and $_.CommandLine.Contains($name)}
}
$null=New-Item -ItemType Directory -Path $root
try{
    $env:ANDROID_AVD_HOME=$root
    $env:MUIS_TEST_AVD=$name
    $null=New-Item -ItemType Directory -Path $avd
    [IO.File]::WriteAllLines((Join-Path $root ($name+'.ini')),@('avd.ini.encoding=UTF-8',"path=$avd",'target=android-37.0'))
    [IO.File]::WriteAllLines((Join-Path $avd 'config.ini'),@("AvdId=$name","avd.ini.displayname=$name","image.sysdir.1=$image",'abi.type=x86_64','hw.cpu.arch=x86_64','hw.cpu.ncore=2','hw.ramSize=2048','hw.lcd.width=720','hw.lcd.height=1280','hw.lcd.density=320','hw.gpu.enabled=yes','hw.keyboard=yes','disk.dataPartition.size=6G','tag.id=google_apis_playstore','PlayStore.enabled=true'))
    $info=New-Object Diagnostics.ProcessStartInfo
    $info.FileName=$emulator
    $info.Arguments="-avd $name -port 5580 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader -camera-back none -camera-front none"
    $info.UseShellExecute=$false;$info.CreateNoWindow=$true
    $info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
    $timer=[Diagnostics.Stopwatch]::StartNew()
    $proc=[Diagnostics.Process]::Start($info)
    $logs=@($proc.StandardOutput.ReadToEndAsync(),$proc.StandardError.ReadToEndAsync())
    $stage='waiting for ADB';$boot=$false
    # API 37 cold boots measured 82-266 seconds on the same Windows host.
    while($timer.Elapsed.TotalSeconds -lt 420 -and !$proc.HasExited){
        if((adb devices | Where-Object {$_ -match '^emulator-5580\s+device\s*$'}) -and (Test-OwnedDevice)){
            $stage='waiting for Android'
            if((adb -s $serial shell getprop sys.boot_completed) -eq '1'){
                $stage='waiting for package manager'
                if((adb -s $serial shell pm path android) -match '^package:'){$boot=$true;break}
            }
        }
        Start-Sleep -Seconds 2
    }
    if(!$boot){
        $reason=if($proc.HasExited){'exit '+$proc.ExitCode}else{'timeout'}
        $log=foreach($stream in $logs){if($stream.Wait(1000)){$stream.Result}}
        foreach($pattern in 'PANIC','FATAL','ERROR','WHPX','swiftshader','insufficient','failed to bind','already running','offline','unauthorized','not enough space','missing','Vulkan'){
            if($log -match $pattern){Write-Output "Emulator diagnostic marker: $pattern"}
        }
        throw "Emulator $reason while $stage"
    }
    'PASS disposable Android API '+(adb -s $serial shell getprop ro.build.version.sdk)+' boot in '+[int]$timer.Elapsed.TotalSeconds+'s'
    adb -s $serial shell dumpsys webviewupdate | Select-String 'Current WebView package' | Select-Object -First 1
    if($BootOnly){return}
    adb -s $serial shell input keyevent KEYCODE_WAKEUP
    adb -s $serial shell wm dismiss-keyguard
    adb -s $serial install -r dist\MUISLinkViewer.apk
    if($LASTEXITCODE){throw 'APK install failed'}
    adb -s $serial shell am start -W -n app.muislink.viewer/.MainActivity | Select-String 'Status:|TotalTime:'
    Start-Sleep -Seconds 3
    if(!(adb -s $serial shell pidof app.muislink.viewer)){throw 'Release APK did not stay open'}
    'PASS signed Android client startup'
    adb -s $serial shell am force-stop app.muislink.viewer
    $opts=@('--android');if($Sustained){$opts+='--sustained'}
    node tests\native.cjs @opts
    if($LASTEXITCODE){throw 'Android integration test failed'}
}finally{
    $env:ANDROID_AVD_HOME=$oldHome
    $env:MUIS_TEST_AVD=$oldName
    if($proc){
        if(Test-OwnedDevice){adb -s $serial emu kill | Out-Null}
        if(!$proc.WaitForExit(15000)){
            foreach($child in Get-TestChildren){Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue}
            if(!$proc.WaitForExit(5000)){$proc.Kill();$proc.WaitForExit()}
        }
        if(Get-TestChildren){throw 'Temporary emulator still running; retained its directory'}
    }
    if((Split-Path -Leaf $root) -ceq $name -and (Resolve-Path -LiteralPath $root).Path -eq $root){Remove-Item -LiteralPath $root -Recurse -Force}
    'PASS temporary AVD cleanup'
}
