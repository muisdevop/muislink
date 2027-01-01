"""Build MUISLink on Windows without global package installation. Python 3.10+."""
import argparse, hashlib, json, os, secrets, shutil, subprocess, sys, urllib.request, zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent
os.chdir(ROOT)
TOOLS=ROOT/'.tools'
WORK=ROOT/'.work'
DIST=ROOT/'dist'
for d in [TOOLS,WORK,DIST]:d.mkdir(exist_ok=True)

def run(*args,cwd=ROOT,env=None):
    subprocess.run([str(a) for a in args],cwd=cwd,check=True,env=env)

def setup():
    items=[('go1.27.5.windows-amd64.zip','https://go.dev/dl/','d32fac0b088b92c35df5c230fd5e8a71f3b68c5196c5c53dd349cbcb989e1847',TOOLS,TOOLS/'go/bin/go.exe'),('microsoft.web.webview2.1.0.4402.50.nupkg','https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/','ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b',TOOLS/'webview2',TOOLS/'webview2/build/native/include/WebView2.h')]
    for name,base,digest,dest,marker in items:
        if marker.is_file():continue
        pkg=TOOLS/name
        if not pkg.is_file():urllib.request.urlretrieve(base+name,pkg)
        if hashlib.sha256(pkg.read_bytes()).hexdigest()!=digest:raise ValueError('Dependency checksum mismatch: '+name)
        with zipfile.ZipFile(pkg) as z:z.extractall(dest)

def bundle():
    def read(name):return (ROOT/'client'/name).read_text('utf-8')
    page=read('index.html').replace('/*STYLE*/',read('style.css')+chr(10)+read('communication.css')+chr(10)+read('diagnostics.css')+chr(10)+read('transfers.css')+chr(10)+read('updates.css')+chr(10)+read('recording.css')+chr(10)+read('audio.css')+chr(10)+read('contacts.css')+chr(10)+read('session-workspace.css')).replace('/*WIRE*/',read('wire.js')).replace('/*APP*/',read('media.js')+'\n'+read('shortcuts.js')+chr(10)+read('app.js')+'\n'+read('pointer.js')+chr(10)+read('communication.js')+chr(10)+read('diagnostics.js')+chr(10)+read('transfers.js')+chr(10)+read('android-files.js')+chr(10)+read('updates.js')+chr(10)+read('recording.js')+chr(10)+read('audio.js')+chr(10)+read('contacts.js'))
    folder=WORK/'assets';folder.mkdir(exist_ok=True)
    (folder/'index.html').write_text(page,encoding='utf-8',newline='\n')

def backend():
    go=TOOLS/'go/bin/go.exe'
    if not go.exists():go=shutil.which('go') or 'go'
    env=dict(os.environ,CGO_ENABLED='0',GOTOOLCHAIN='local')
    run(go,'mod','verify',cwd=ROOT/'backend',env=env)
    run(go,'test','./...',cwd=ROOT/'backend',env=env)
    run(go,'build','-trimpath','-ldflags','-s -w','-o',DIST/'MUISLinkServer.exe','.',cwd=ROOT/'backend',env=env)

def desktop(test):
    bundle()
    vswhere=Path(os.environ['ProgramFiles(x86)'])/'Microsoft Visual Studio/Installer/vswhere.exe'
    vs=Path(subprocess.check_output([vswhere,'-latest','-products','*','-requires','Microsoft.VisualStudio.Component.VC.Tools.x86.x64','-property','installationPath'],text=True).strip())
    env=dict(os.environ,MUISLINK_VCVARS=str(vs/'VC/Auxiliary/Build/vcvars64.bat'))
    run('cmd.exe','/d','/c','desktop\\build.cmd','test' if test else 'release',env=env)
    for n in ('LICENSE','NOTICE'):shutil.copyfile(TOOLS/('webview2/'+n+'.txt'),DIST/('WebView2-'+n+'.txt'))

def android(test):
    bundle()
    sdk=Path(shutil.which('adb')).resolve().parents[1]
    bt=sdk/'build-tools/36.0.0';platform=sdk/'platforms/android-36/android.jar'
    out=WORK/('android-test' if test else 'android');out.mkdir(exist_ok=True)
    classes=out/'classes'
    if classes.exists():shutil.rmtree(classes)
    classes.mkdir()
    manifest=(ROOT/'android/AndroidManifest.xml').read_text('utf-8')
    if test:manifest=manifest.replace('<application ','<application android:debuggable="true" ').replace('package="app.muislink.viewer"','package="app.muislink.viewer.test"').replace('android:name=".MainActivity"','android:name="app.muislink.viewer.MainActivity"')
    (out/'AndroidManifest.xml').write_text(manifest,encoding='utf-8')
    run(bt/'aapt2.exe','compile','--dir','android/res','-o',out/'res.zip')
    run(bt/'aapt2.exe','link','-I',platform,'--manifest',out/'AndroidManifest.xml','-A',WORK/'assets','-o',out/'base.apk',out/'res.zip')
    run('javac','-encoding','UTF-8','--release','8','-Xlint:-options','-classpath',platform,'-d',classes,'android/MainActivity.java')
    run('jar','cf',out/'app.jar','-C',classes,'.')
    run('java','-cp',bt/'lib/d8.jar','com.android.tools.r8.D8','--min-api','26','--release','--lib',platform,'--output',out,out/'app.jar')
    with zipfile.ZipFile(out/'base.apk','a',zipfile.ZIP_DEFLATED) as apk:apk.write(out/'classes.dex','classes.dex')
    run(bt/'zipalign.exe','-f','-p','4',out/'base.apk',out/'aligned.apk')
    key=WORK/'development.jks';pw=WORK/'development.pass'
    if not key.exists():
        pw.write_text(secrets.token_urlsafe(30),encoding='ascii')
        run('keytool','-genkeypair','-alias','muislinkdev','-keyalg','RSA','-keysize','3072','-validity','3650','-dname','CN=MUISLink Development','-keystore',key,'-storepass:file',pw,'-keypass:file',pw,'-noprompt')
    dest=WORK/'MUISLinkViewerTest.apk' if test else DIST/'MUISLinkViewer.apk'
    sign=['java','--enable-native-access=ALL-UNNAMED','-jar',bt/'lib/apksigner.jar']
    run(*sign,'sign','--ks',key,'--ks-pass','file:'+str(pw),'--v4-signing-enabled','false','--out',dest,out/'aligned.apk')
    run(*sign,'verify','--verbose',dest)
    print(dest.name,dest.stat().st_size,'bytes')

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('target',choices=['setup','backend','desktop','android','all','bundle']);p.add_argument('--test',action='store_true');a=p.parse_args()
    if a.target in ('setup','all'):setup()
    if a.target=='bundle':bundle()
    if a.target in ('backend','all'):backend()
    if a.target in ('desktop','all'):desktop(a.test)
    if a.target in ('android','all'):android(a.test)
