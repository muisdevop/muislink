#pragma once
static bool recording=false;
static void markRecording(bool active){
    recording=active;
    if(banner){
        SetWindowTextW(banner,active?L"MUISLink • Recording • Stop recording | Stop sharing":L"MUISLink • Stop sharing");
        InvalidateRect(banner,nullptr,FALSE);UpdateWindow(banner);
    }
}
static void cancelRecording(bool teardown=false){
    markRecording(false);
    if(!atHome())return;
    const wstring script=L"(()=>{const r=window.muisNativeRecord;if(r&&r.id!=="+std::to_wstring(generation.load())+L")return;"+
        (teardown?L"r?.observer.disconnect();delete window.muisNativeRecord;":L"")+L"window.MUISLinkRecording?.revoke();})()";
    page->ExecuteScript(script.c_str(),nullptr);
}
static bool stripReady(){
    if(!sharing||control||!atHome()||IsIconic(win)||!IsWindowVisible(win))return false;
#ifdef MUISLINK_TEST
    return true;
#else
    RECT r{};
    return banner&&IsWindowVisible(banner)&&!IsIconic(banner)&&(GetWindowLongPtrW(banner,GWL_EXSTYLE)&WS_EX_TOPMOST)&&
        GetClientRect(banner,&r)&&r.right>=300&&MonitorFromWindow(banner,MONITOR_DEFAULTTONULL)==selected.handle;
#endif
}
static bool observeRecording(){
    const auto ticket=generation.load();
    const wstring script=L"(()=>{const id="+std::to_wstring(ticket)+LR"JS(;
        window.muisNativeRecord?.observer.disconnect();
        let last=false;
        const update=()=>{
            const p=document.getElementById('recordPanel');
            const active=!!(p&&p.dataset.active==='true');
            const ok=active&&!p.hidden&&!document.hidden&&current?.host===true&&current.state==='live'&&current.control===false&&!current.media?.dead;
            if(active&&!ok)window.MUISLinkRecording?.revoke();
            if(ok!==last){last=ok;chrome.webview.postMessage('record:'+id+(ok?':on':':off'));}
        };
        const observer=new MutationObserver(update);
        observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-active','hidden']});
        window.muisNativeRecord={id,observer};update();return true;
    })())JS";
    return SUCCEEDED(page->ExecuteScript(script.c_str(),Callback<ICoreWebView2ExecuteScriptCompletedHandler>([ticket](HRESULT hr,LPCWSTR result)->HRESULT{
        if(ticket==generation.load()&&sharing&&(FAILED(hr)||!result||wcscmp(result,L"true")))PostMessageW(win,WM_APP+4,ticket,0);
        return S_OK;
    }).Get()));
}
