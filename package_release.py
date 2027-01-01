"""Package only explicit distribution inputs. Exclude signing keys and test binaries."""
from pathlib import Path
import hashlib, shutil, subprocess, zipfile
from build import ROOT, DIST, TOOLS

def sha(data):return hashlib.sha256(data).hexdigest()
def package():
    go=TOOLS/'go/bin/go.exe'
    if not go.exists():go=shutil.which('go') or 'go'
    def go_info(*args):return Path(subprocess.check_output([str(go),*args],cwd=ROOT/'backend',text=True).strip())
    copies={'Go-LICENSE.txt':go_info('env','GOROOT')/'LICENSE','WebSocket-LICENSE.txt':go_info('list','-m','-f','{{.Dir}}','github.com/coder/websocket')/'LICENSE.txt','README.md':ROOT/'README.md','VERIFICATION.md':ROOT/'VERIFICATION.md','SPEC.md':ROOT/'SPEC.md','COOLIFY.md':ROOT/'COOLIFY.md','SECURITY.md':ROOT/'SECURITY.md','FEATURE_MATRIX.md':ROOT/'FEATURE_MATRIX.md',**{name:ROOT/name for name in ('ADMIN.md','AUDIO.md','CHANGELOG.md','COMPETITIVE_SCORECARD.md','CONTACTS.md','RECORDING.md','TRANSFERS.md','UPDATES.md')}}
    for name,src in copies.items():shutil.copyfile(src,DIST/name)
    files=['MUISLink.exe','MUISLinkServer.exe','MUISLinkViewer.apk','WebView2-LICENSE.txt','WebView2-NOTICE.txt',*copies]
    for name in files:
        if not (DIST/name).stat().st_size:raise RuntimeError('Missing '+name)
    for exe in ('MUISLink.exe','MUISLinkServer.exe'):
        b=(DIST/exe).read_bytes();offset=int.from_bytes(b[60:64],'little');assert b[:2]==b'MZ' and b[offset:offset+6]==bytes([80,69,0,0,100,134])
    assert (DIST/'MUISLink.exe').stat().st_size<7*1024**2
    with zipfile.ZipFile(DIST/'MUISLinkViewer.apk') as apk:
        assert apk.testzip() is None and apk.read('assets/index.html')==(ROOT/'.work/assets/index.html').read_bytes()
    checks=''.join(sha((DIST/n).read_bytes())+'  '+n+'\n' for n in files)
    (DIST/'SHA256SUMS.txt').write_text(checks,encoding='ascii',newline='\n')
    files.append('SHA256SUMS.txt')
    bundle=DIST/'MUISLink-0.4.0-windows-android.zip'
    with zipfile.ZipFile(bundle,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for name in files:z.write(DIST/name,name)
    with zipfile.ZipFile(bundle) as z:
        assert z.namelist()==files and z.testzip() is None
        for line in z.read('SHA256SUMS.txt').decode().splitlines():
            digest,name=line.split('  ',1);assert digest==sha(z.read(name))
    public=[*files[:3],bundle.name]
    (DIST/'SHA256SUMS.txt').write_text(''.join(sha((DIST/n).read_bytes())+'  '+n+'\n' for n in public),encoding='ascii',newline='\n')
    print('PASS release archive, manifest, architectures, APK assets and checksums')
    for p in [DIST/n for n in files[:3]]+[bundle]:print(p.name,p.stat().st_size,'bytes')
    print('Archive SHA-256',sha(bundle.read_bytes()))
if __name__=='__main__':package()
