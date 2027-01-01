'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const java=fs.readFileSync(`${__dirname}/../android/MainActivity.java`,'utf8');
for(const token of ['muislink-clipboard-v1','clipboard:ready','clipboard:enable','clipboard:enabled','clipboard:disable','clipboard:disabled','clipboard:write:','clipboard:changed:','clipboard:error','android.content.extra.IS_SENSITIVE','getHtmlText()','getUri()','getIntent()','MIMETYPE_TEXT_PLAIN','removePrimaryClipChangedListener','addPrimaryClipChangedListener','hasWindowFocus()','isInPictureInPictureMode()','16384','65536'])assert.ok(java.includes(token),token);
assert.doesNotMatch(java,/coerceToText|android\.util\.Log|addJavascriptInterface/);
assert.equal(java.match(/\.getPrimaryClip\(\)/g)?.length,1);
assert.match(java,/onPause\(\)\s*\{[^}]*revokeClipboard\(/);
assert.match(java,/onWindowFocusChanged\(boolean [^)]+\)\s*\{[\s\S]*?revokeClipboard\(/);
const live=java.match(/LIVE_VIEWER\s*=\s*"([^"]+)"/)[1];
const consent=new vm.Script(live+java.match(/CLIP_ALLOWED\s*=\s*LIVE_VIEWER\s*\+\s*"([^"]+)"/)[1]);
const ctx={window:{muislinkActive:true},current:{state:'live',host:false},document:{hidden:false,getElementById:()=>({hidden:false})}};
assert.equal(consent.runInNewContext(ctx),false);
ctx.window.muislinkClipboardAllowed=()=>true;
assert.equal(consent.runInNewContext(ctx),true);
ctx.document.hidden=true;assert.equal(consent.runInNewContext(ctx),false);
ctx.document.hidden=false;ctx.current=null;assert.equal(consent.runInNewContext(ctx),false);
const requested=new vm.Script(live+java.match(/CLIP_REQUESTED\s*=\s*LIVE_VIEWER\s*\+\s*"([^"]+)"/)[1]);
ctx.current={state:'live',host:false};ctx.window.muislinkClipboardRequested=()=>true;
ctx.window.muislinkClipboardAllowed=()=>false;
assert.equal(requested.runInNewContext(ctx),true);
assert.equal(consent.runInNewContext(ctx),false);
assert.ok(java.includes('epoch!=clipEpoch || listener==null || !foreground()'));
assert.ok(java.includes('description.getTimestamp()<=listeningSince'));
assert.ok(java.includes('text.equals(echo)'));
const enter=new vm.Script(live+java.match(/PIP_ENTER\s*=\s*LIVE_VIEWER\s*\+\s*"([^"]+)"/)[1]);
for(const result of [false,undefined,1,true]){
  ctx.window.muislinkPip=()=>result;
  assert.equal(enter.runInNewContext(ctx),result===true);
}
for(const guard of ['if(!debugBuild())clipReply("clipboard:ready")','if(debugBuild() || !foreground())','handler.postDelayed(verifyPip,2500)','handler.removeCallbacks(verifyPip)','addOnWindowFocusChangeListener','handler.postDelayed(consentTimeout,1500)','handler.removeCallbacks(consentTimeout)','sensitive(metadata)','sensitive(description)'])assert.ok(java.includes(guard),guard);
const failure=java.slice(java.indexOf('private void failPip()'),java.indexOf('private void clearPip()'));
assert.ok(failure.includes('clearPip();') && failure.includes('"pip:error"'));
assert.doesNotMatch(failure,/restoreViewer|muislinkPip\(false\)/);
assert.equal(java.match(/getSystemService\(ClipboardManager.class\)/g)?.length,1);
assert.ok(java.indexOf('sensitive(metadata)')<java.indexOf('.getPrimaryClip()'));
// Execute production guards with fake services and metadata only.
const path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'muislink-codec-'));
try{
  const methods=java.slice(java.indexOf('private static String decodeText('),java.indexOf('private void newClipboardText('));
  fs.writeFileSync(path.join(dir,'Codec.java'),`import java.nio.charset.StandardCharsets;
class Codec {
  ${methods}
  static class ClipboardManager {}
  static class ClipDescription {
    java.util.Map<String,Boolean> extras;
    java.util.Map<String,Boolean> getExtras(){return extras;}
  }
  boolean debug=true;
  boolean debugBuild(){return debug;}
  ClipboardManager getSystemService(Class<ClipboardManager> type){if(debug)throw new AssertionError();return new ClipboardManager();}
  ${java.slice(java.indexOf('private ClipboardManager clipboard()'),java.indexOf('private final Runnable consentTimeout'))}
  ${java.slice(java.indexOf('private static boolean sensitive('),java.indexOf('private boolean miniature;'))}
  static void reject(String value){try{decodeText(value);throw new AssertionError();}catch(IllegalArgumentException expected){}}
  static String encode(String s){return java.util.Base64.getEncoder().encodeToString(s.getBytes(StandardCharsets.UTF_8));}
  public static void main(String[] args){
    Codec fixture=new Codec();
    try{fixture.clipboard();throw new AssertionError();}catch(IllegalStateException expected){}
    fixture.debug=false;if(fixture.clipboard()==null)throw new AssertionError();
    ClipDescription clip=new ClipDescription();if(sensitive(clip))throw new AssertionError();
    clip.extras=new java.util.HashMap<>();if(sensitive(clip))throw new AssertionError();
    clip.extras.put("android.content.extra.IS_SENSITIVE",true);if(!sensitive(clip))throw new AssertionError();
    String max=String.join("",java.util.Collections.nCopies(16384,"界"));
    if(encode(max).length()!=65536 || !decodeText(encode(max)).equals(max))throw new AssertionError();
    if(!decodeText(encode("😀")).equals("😀"))throw new AssertionError();
    reject(encode(String.join("",java.util.Collections.nCopies(8193,"😀"))));
    reject(encode(max+"a"));reject("");reject("AA==");reject("/w==");reject("YQ");reject("YQ!!");
    if(validText(String.valueOf((char)0xd800)))throw new AssertionError();
  }
}`);
  execFileSync('javac',['--release','8','-Xlint:-options','-encoding','UTF-8','Codec.java'],{cwd:dir});
  execFileSync('java',['-cp','.', 'Codec'],{cwd:dir});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
assert.equal(fs.existsSync(dir),false);
console.log('Android clipboard consent, codec, cleanup and native source guards passed');
