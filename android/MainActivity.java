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

public final class MainActivity extends Activity {
    private WebView web;
    private static final String HOME = "https://muislink.invalid/";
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
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(r.isForMainFrame() && HOME.equals(r.getUrl().toString())) {
                    try {return new WebResourceResponse("text/html","UTF-8",200,"OK",Collections.singletonMap("Cache-Control","no-store"),getAssets().open("index.html"));}
                    catch(IOException e){return blocked();}
                }
                return blocked();
            }
            private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Denied",null,new ByteArrayInputStream(new byte[0]));}
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                stopViewerChecks();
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
        handler.post(checkViewer);
    }
    @Override protected void onPause() {
        stopViewerChecks();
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
    @Override protected void onDestroy(){stopViewerChecks();if(web!=null){web.stopLoading();web.destroy();web=null;}super.onDestroy();}
}
