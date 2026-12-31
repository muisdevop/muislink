// Run from an x64 VS developer prompt with node tests/native-display.cjs.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'muis-display-'));
try{
 const desktop=path.resolve(__dirname,'../desktop');
 const main=fs.readFileSync(path.join(desktop,'main.cpp'),'utf8');
 const download=fs.readFileSync(path.join(desktop,'download.h'),'utf8');
 assert.match(download,/add_StateChanged/,'Save must track completion before publishing');
 assert.match(download,/remove_StateChanged/);
 const recording=fs.readFileSync(path.join(desktop,'recording.h'),'utf8');
 const script='(()=>{const id=17'+recording.split('LR"JS(')[1].split(')JS"')[0];
 let update,revoked=0,panel={dataset:{active:'false'},hidden:false};
 const messages=[],current={host:true,state:'live',control:false,media:{dead:false}};
 const window={MUISLinkRecording:{revoke(){revoked++;panel.dataset.active='false';}}};
 require('node:vm').runInNewContext(script,{window,current,document:{body:{},hidden:false,getElementById:()=>panel},
  chrome:{webview:{postMessage:m=>messages.push(m)}},MutationObserver:class{constructor(fn){update=fn;}observe(){}}});
 panel.dataset.active='true';update();update();
 current.control=true;update();assert.equal(revoked,1);
 current.control=false;panel.dataset.active='true';update();panel=null;update();
 assert.deepEqual(messages,['record:17:on','record:17:off','record:17:on','record:17:off']);
 assert.match(main,/case WM_SIZE:\s*if\(w!=SIZE_MINIMIZED\)sizePage\(\);else\s*\{\s*stopSound\(\);\s*cancelRecording\(\);\s*\}/);
 assert.match(main,/case WM_SHOWWINDOW:\s*if\(!w\)\{\s*stopSound\(\);\s*cancelRecording\(\);\s*\}/);
 assert.ok(main.includes('MOUSEEVENTF_VIRTUALDESK'),'Requires virtual desktop mapping');
 fs.writeFileSync(path.join(dir,'mapping.cpp'),`#include "display.h"
#include <cassert>
#include <filesystem>
#include <fstream>
#include "staging.h"
int main(){
 namespace fs=std::filesystem;
 const auto target=fs::absolute("result.bin");
 SaveStage stage;
 assert(stage.begin(target.wstring()));
 auto folder=stage.folder;
 std::ofstream(fs::path(stage.file))<<"abc";
 assert(!stage.publish(4)&&!fs::exists(target));
 std::ofstream(target)<<"existing";
 assert(!stage.publish(3)&&fs::file_size(target)==8);
 stage.clear();assert(!fs::exists(folder));
 assert(!stage.begin(target.wstring()));fs::remove(target);
 assert(stage.begin(target.wstring()));folder=stage.folder;
 std::ofstream(fs::path(stage.file))<<"abc";
 assert(stage.publish(3)&&fs::file_size(target)==3);
 stage.clear();assert(!fs::exists(folder));fs::remove(target);
 assert(stage.begin(target.wstring()));folder=stage.folder;
 std::ofstream(fs::path(stage.file+L".crdownload"))<<"partial";
 stage.clear();assert(!fs::exists(folder)&&!fs::exists(target));
 for(int n=0;n<=65535;++n){
  int x=absoluteAxis(n,-2560,2560,-2560,4480);
  int y=absoluteAxis(n,-360,1440,-360,1440);
  assert(x*4480LL/65536==(n*2559LL+32767)/65535);
  assert(y*1440LL/65536==(n*1439LL+32767)/65535);
  assert(absoluteAxis(n,0,1920,0,1920)*1920LL/65536==(n*1919LL+32767)/65535);
  assert(absoluteAxis(n,0,1920,-2560,4480)*4480LL/65536==2560+(n*1919LL+32767)/65535);
 }
 assert(absoluteAxis(0,0,1920,0,65537)==-1);
 assert(absoluteAxis(65536,0,1920,0,1920)==-1);
 assert(absoluteAxis(0,-1,1920,0,1920)==-1);
 assert(absoluteAxis(65535,1,1920,0,1920)==-1);
 assert(balanced.quality==73 && balanced.width==1600 && balanced.height==1000);
 assert(speed.width<balanced.width && detail.width>balanced.width);
 assert(speed.quality<balanced.quality && detail.quality>balanced.quality);
}`);
 execFileSync('cl.exe',['/nologo','/std:c++20','/EHsc','/I'+desktop,'mapping.cpp'],{cwd:dir,stdio:'inherit'});
 execFileSync(path.join(dir,'mapping.exe'),[],{cwd:dir,stdio:'inherit'});
}finally{fs.rmSync(dir,{recursive:true,force:true});assert.ok(!fs.existsSync(dir));}
console.log('PASS virtual desktop mapping, presets, staged save, overwrite refusal, recording observer and cleanup');
