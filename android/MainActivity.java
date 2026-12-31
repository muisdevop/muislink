package app.muislink.viewer;

import android.app.Activity;
import android.os.Bundle;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Insets;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.webkit.*;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.OutputStream;

public final class MainActivity extends Activity {
    private WebView web;
    private static final String HOME = "https://muislink.invalid/";
    private static final int LIMIT=10*1024*1024, CHUNK=49152;
    private WebMessagePort documents;
    private boolean resumed,workerBusy;
    private int nextRequest=100;
    private volatile Job job;
    private static final class Job {
        int id,offset,request;
        boolean save;
        String name;
        byte[] bytes;
        Uri result;
        long deadline=android.os.SystemClock.elapsedRealtime()+120000;
    }
    private boolean local(){return web!=null && HOME.equals(web.getUrl()) && !isFinishing();}
    private boolean valid(Job j){return job==j && android.os.SystemClock.elapsedRealtime()<j.deadline;}
    private final Runnable expireJob=()->finishJob("error");
    private void reply(String op,String fields){
        if(documents!=null && local())documents.postMessage(new WebMessage("{\"id\":"+(job==null?0:job.id)+",\"op\":\""+op+"\""+fields+"}"));
    }
    private void finishJob(String op){
        handler.removeCallbacks(expireJob);
        if(job!=null && op!=null)reply(op,"");
        job=null;
    }
    private void closeDocuments(){
        finishJob(null);
        if(documents!=null){documents.close();documents=null;}
    }
    private void connectDocuments(){
        if(!local()||documents!=null)return;
        WebMessagePort[] ports=web.createWebMessageChannel();documents=ports[0];
        documents.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
            @Override public void onMessage(WebMessagePort p,WebMessage m){
                if(p!=documents || !local())return;
                try{documentMessage(m.getData());}catch(Exception failure){finishJob("error");}
            }
        });
        web.postWebMessage(new WebMessage("muislink-documents-v1",new WebMessagePort[]{ports[1]}),Uri.parse(HOME));
    }
    private void documentMessage(String raw)throws Exception{
        if(raw==null||raw.length()>66000)throw new IOException();
        JSONObject m=new JSONObject(raw);int id=m.getInt("id");String op=m.getString("op");
        if(job==null){
            if(id<=0||!("open".equals(op)||"save".equals(op)))return;
            Job j=new Job();job=j;j.id=id;j.save="save".equals(op);
            if(!resumed||workerBusy)throw new IOException();
            handler.postDelayed(expireJob,120000);
            if(j.save){
                int size=m.getInt("size");j.name=m.getString("name");
                if(size<0||size>LIMIT||!j.name.matches("[\\p{L}\\p{N}_-][\\p{L}\\p{M}\\p{N} _.()-]{0,119}")||j.name.contains(".."))throw new IOException();
                j.bytes=new byte[size];
                if(size>0){reply("pull",",\"offset\":0");return;}
            }
            launch(j);return;
        }
        Job j=job;if(j.id!=id)return;
        if("cancel".equals(op)||"done".equals(op)){finishJob(null);return;}
        if(!valid(j)||!resumed||j.request!=0||workerBusy||j.bytes==null||m.getInt("offset")!=j.offset)throw new IOException();
        int n=Math.min(CHUNK,j.bytes.length-j.offset);if(n<=0)throw new IOException();
        if(j.save && "data".equals(op)){
            byte[] part=Base64.decode(m.getString("data"),Base64.NO_WRAP);
            if(part.length!=n)throw new IOException();
            System.arraycopy(part,0,j.bytes,j.offset,n);j.offset+=n;
            if(j.offset==j.bytes.length)launch(j);else reply("pull",",\"offset\":"+j.offset);
        }else if(!j.save && "pull".equals(op)){
            reply("data",",\"offset\":"+j.offset+",\"data\":\""+Base64.encodeToString(j.bytes,j.offset,n,Base64.NO_WRAP)+"\"");j.offset+=n;
        }else throw new IOException();
    }
    private void launch(Job j){
        web.evaluateJavascript("!current && !window.muislinkActive && !document.hidden",answer->{
            if(job!=j)return;
            if(!valid(j)||!local()||!resumed||!"true".equals(answer)||nextRequest>65535){finishJob("error");return;}
            Intent intent=new Intent(j.save?Intent.ACTION_CREATE_DOCUMENT:Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE).setType(j.save?"application/octet-stream":"*/*");
            if(j.save)intent.putExtra(Intent.EXTRA_TITLE,j.name);
            j.request=nextRequest++;
            try{startActivityForResult(intent,j.request);}catch(RuntimeException unavailable){finishJob("error");}
        });
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        Job j=job;if(j==null||request!=j.request||request==0)return;
        j.request=0;
        if(result!=RESULT_OK){finishJob("cancelled");return;}
        try{
            Uri uri=data.getData();int grant=j.save?Intent.FLAG_GRANT_WRITE_URI_PERMISSION:Intent.FLAG_GRANT_READ_URI_PERMISSION;
            if(!valid(j)||!local()||data.getClipData()!=null||uri==null||!"content".equals(uri.getScheme())||
                (data.getFlags()&grant)==0||!DocumentsContract.isDocumentUri(this,uri)||DocumentsContract.isTreeUri(uri))throw new IOException();
            j.result=uri;processResult();
        }catch(Exception invalid){finishJob("error");}
    }
    private void processResult(){
        Job j=job;if(!resumed||j==null||j.result==null||workerBusy)return;
        Uri uri=j.result;j.result=null;
        if(!valid(j)||!local()||getSystemService(android.app.KeyguardManager.class).isKeyguardLocked()){finishJob("error");return;}
        workerBusy=true;
        new Thread(()->{
            boolean ok=false;
            try{
                if(j.save)writeDocument(j,uri);else readDocument(j,uri);
                ok=true;
            }catch(Exception failure){/* No provider details in logs or messages. */}
            final boolean complete=ok;
            handler.post(()->{
                workerBusy=false;if(job!=j)return;
                if(!complete||!valid(j)||!local()||!resumed){finishJob("error");return;}
                if(j.save)finishJob("saved");
                else reply("meta",",\"size\":"+j.bytes.length+",\"name\":"+JSONObject.quote(j.name));
            });
        },"DocumentIO").start();
    }
    private void readDocument(Job j,Uri uri)throws IOException{
        try(android.database.Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
            if(c==null||!c.moveToFirst()||c.isNull(1)||c.getLong(1)<0||c.getLong(1)>LIMIT)throw new IOException();
            j.name=c.getString(0);if(j.name==null||j.name.length()>240||!valid(j))throw new IOException();
            j.bytes=new byte[c.getInt(1)];
        }
        try(InputStream in=getContentResolver().openInputStream(uri)){
            int pos=0;
            while(pos<j.bytes.length){
                if(!valid(j))throw new IOException();
                int n=in.read(j.bytes,pos,Math.min(CHUNK,j.bytes.length-pos));if(n<=0)throw new IOException();pos+=n;
            }
            if(in.read()!=-1)throw new IOException();
        }
    }
    private void writeDocument(Job j,Uri uri)throws Exception{
        boolean started=false,complete=false;
        try{
            try(ParcelFileDescriptor fd=getContentResolver().openFileDescriptor(uri,"rw")){
                if(fd==null||fd.getStatSize()!=0||!valid(j))throw new IOException();
                started=true;
                try(OutputStream out=new ParcelFileDescriptor.AutoCloseOutputStream(fd)){
                    for(int pos=0;pos<j.bytes.length;pos+=CHUNK){
                        if(!valid(j))throw new IOException();
                        out.write(j.bytes,pos,Math.min(CHUNK,j.bytes.length-pos));
                    }
                    out.flush();fd.getFileDescriptor().sync();
                    if(fd.getStatSize()!=j.bytes.length||!valid(j))throw new IOException();
                }
            }
            complete=true;
        }finally{
            if(started&&!complete)DocumentsContract.deleteDocument(getContentResolver(),uri);
        }
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        int navy=Color.rgb(12,27,42);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(navy);
        if (android.os.Build.VERSION.SDK_INT>=30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,wi)->{
                Insets i=wi.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web=new WebView(this);
        web.setBackgroundColor(navy);
        root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient(){
            @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){closeDocuments();}
            @Override public void onPageFinished(WebView v,String url){if(HOME.equals(url))connectDocuments();}
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(r.isForMainFrame() && HOME.equals(r.getUrl().toString())) {
                    try {return new WebResourceResponse("text/html","UTF-8",200,"OK",Collections.singletonMap("Cache-Control","no-store"),getAssets().open("index.html"));}
                    catch(IOException e){return blocked();}
                }
                if (!r.isForMainFrame() && "POST".equals(r.getMethod()) && "https://link.muiscloud.com/v1/updates".equals(r.getUrl().toString())) return null;
                return blocked();
            }
            private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Denied",null,new ByteArrayInputStream(new byte[0]));}
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                stopViewerChecks();
                closeDocuments();
                ((FrameLayout)v.getParent()).removeView(v);v.destroy();web=null;finish();return true;
            }
        });
        web.loadUrl(HOME);
    }
    // A connection awaiting approval must still allow normal display timeout.
    private static final String LIVE_VIEWER =
        "window.muislinkActive === true && !document.hidden && current?.state === 'live' && !current.host && document.getElementById('remote')?.hidden === false";
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private int generation;
    private final Runnable checkViewer = this::checkViewer;
    private final Runnable releaseScreen = () -> {
        if (web != null) web.setKeepScreenOn(false);
    };

    private void checkViewer() {
        WebView view = web;
        if (view == null) return;
        int token = ++generation;
        // Retry a stalled renderer without letting an old reply renew the flag.
        handler.postDelayed(checkViewer, 2000);
        if (!HOME.equals(view.getUrl()) || !view.isShown()) {
            releaseScreen.run();
            return;
        }
        view.evaluateJavascript(LIVE_VIEWER, result -> {
            if (token != generation || web != view) return;
            handler.removeCallbacks(checkViewer);
            handler.removeCallbacks(releaseScreen);
            boolean live = "true".equals(result) && HOME.equals(view.getUrl()) && view.isShown();
            view.setKeepScreenOn(live);
            if (live) handler.postDelayed(releaseScreen, 2000);
            handler.postDelayed(checkViewer, 500);
        });
    }
    private void stopViewerChecks() {
        generation++;
        handler.removeCallbacks(checkViewer);
        handler.removeCallbacks(releaseScreen);
        releaseScreen.run();
    }
    @Override protected void onResume() {
        super.onResume();
        resumed=true;processResult();
        handler.post(checkViewer);
    }
    @Override protected void onPause() {
        stopViewerChecks();
        resumed=false;
        if(job==null||job.request==0){finishJob(null);reply("background","");}
        super.onPause();
    }
    @Override public void onBackPressed(){
        if(web==null){finish();return;}
        web.evaluateJavascript("Boolean(window.muislinkActive)",result->{
            if("true".equals(result))new AlertDialog.Builder(this).setTitle("End this session?").setMessage("You will need a new invite to reconnect.").setNegativeButton("Stay",null).setPositiveButton("End session",(d,n)->{if(web!=null)web.evaluateJavascript("window.muislinkStop()",null);}).show();
            else finish();
        });
    }
    @Override protected void onStop(){if(web!=null)web.evaluateJavascript("if(window.muislinkStop)window.muislinkStop()",null);super.onStop();}
    @Override protected void onDestroy(){stopViewerChecks();closeDocuments();if(web!=null){web.stopLoading();web.destroy();web=null;}super.onDestroy();}
}
