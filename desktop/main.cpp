// MUISLink for Windows. Only this process can start native capture or inject approved input.
#include <windows.h>
#include <objidl.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <wincrypt.h>
#include <gdiplus.h>
#include <wrl.h>
#include <algorithm>
#include <atomic>
#include <string>
#include <vector>
#include <cwchar>
#include "WebView2.h"
using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
using std::wstring;
#include "monitors.h"
static Layout approved,grabLayout;
static Screen selected,grabScreen;
static Preset grabPreset=balanced;
static wstring pendingCapture;
static constexpr wchar_t home[]=L"https://muislink.invalid/";
static HWND win{},banner{};
static ComPtr<ICoreWebView2Environment> env;
static ComPtr<ICoreWebView2Controller> controller;
static ComPtr<ICoreWebView2> page;
static bool sharing=false,control=false,leftHeld=false,prompting=false;
static ULONGLONG lastGrab=0;
static std::atomic<unsigned> generation{0};
static bool grabRequested=false;
// Only the UI thread submits work. Keep one slot occupied until it consumes the result.
static PTP_WORK grabWork{};
static bool grabbing=false;
static unsigned grabTicket=0;
static wstring grabResult;
static void tell(const wstring& s){if(page)page->PostWebMessageAsString(s.c_str());}
static void releaseMouse(){
#ifndef MUISLINK_TEST
    if(leftHeld){INPUT i{};i.type=INPUT_MOUSE;i.mi.dwFlags=MOUSEEVENTF_LEFTUP;SendInput(1,&i,sizeof(INPUT));}
#endif
    leftHeld=false;
}
#include "download.h"
#include "recording.h"
#include "audio.h"
#include "tray.h"
#include "clipboard.h"
static bool exiting=false;
static TrayController tray;
static ClipboardController clip;
#ifdef MUISLINK_TEST
static SyntheticClipboard testClip;
#else
static bool wtsRegistered=false;
#endif
static bool isModalBlocked(){return exiting||prompting||soundPending||saveOp!=nullptr||saveDialog!=nullptr||clip.inputSuspended()||tray.menuOpen;}
static void syncTrayStatus(){tray.updateStatus(sharing,control,clip.isEnabled());}
static void revoke(bool notifyClip=true){
    ++generation;
#ifndef MUISLINK_TEST
    if(prompting||soundPending){
        if(prompting&&!tray.menuOpen)EndMenu();
        EnumThreadWindows(GetCurrentThreadId(),[](HWND dlg,LPARAM)->BOOL{
            wchar_t cls[16]{};
            if(GetWindow(dlg,GW_OWNER)==win&&GetClassNameW(dlg,cls,16)&&!wcscmp(cls,L"#32770")&&GetDlgItem(dlg,IDNO))
                PostMessageW(dlg,WM_COMMAND,MAKEWPARAM(IDNO,BN_CLICKED),reinterpret_cast<LPARAM>(GetDlgItem(dlg,IDNO)));
            return TRUE;
        },0);
    }
#endif
    clip.revoke(notifyClip);
    stopSound();
    if(sharing&&!control)cancelRecording(true);
    finishSave();grabRequested=false;sharing=control=false;releaseMouse();
    approved.clear();selected={};pendingCapture.clear();
    UnregisterHotKey(win,1);KillTimer(win,1);
    if(banner){DestroyWindow(banner);banner=nullptr;}
    syncTrayStatus();
}
static void stopNow(){revoke(true);tell(L"stop");}
static void stopFromTray(){
    if(sharing||prompting){stopNow();return;}
    revoke(true);
    if(atHome())page->ExecuteScript(L"window.muislinkStop?.();",nullptr);
}
static void exitFromTray(){
    if(exiting)return;
    exiting=true;
    stopFromTray();
    // Give the page time to send its disconnect after native access is revoked.
    if(!page||!SetTimer(win,3,750,nullptr))PostMessageW(win,WM_CLOSE,0,0);
}
static void fail(const wchar_t* msg){revoke(false);if(tray.hiddenToTray)tray.restoreFromTray();MessageBoxW(win,msg,L"MUISLink",MB_OK|MB_ICONERROR);PostMessageW(win,WM_CLOSE,0,0);}
static LRESULT CALLBACK bannerProc(HWND h,UINT msg,WPARAM wp,LPARAM lp){
    switch(msg){
    case WM_LBUTTONUP:{
        RECT r{};GetClientRect(h,&r);
        const int x=static_cast<short>(LOWORD(lp));
        if(sound&&x<r.right/(recording?3:2))stopSound();
        else if(recording&&x<(sound?2*r.right/3:r.right/2)){cancelRecording();if(sound)paintSound();}
        else stopNow();return 0;
    }
    case WM_CLOSE:stopNow();return 0;
    case WM_PAINT:{
        PAINTSTRUCT ps{};HDC dc=BeginPaint(h,&ps);RECT r{};GetClientRect(h,&r);
        auto bg=CreateSolidBrush(RGB(151,44,38));FillRect(dc,&r,bg);DeleteObject(bg);
        SetBkMode(dc,TRANSPARENT);SetTextColor(dc,RGB(255,255,255));auto font=CreateFontW(-16,0,0,0,FW_SEMIBOLD,FALSE,FALSE,FALSE,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Segoe UI");auto old=SelectObject(dc,font);
        if(sound){
            RECT audio=r;audio.right=r.right/(recording?3:2);r.left=audio.right;
            DrawTextW(dc,L"● Stop audio",-1,&audio,DT_CENTER|DT_SINGLELINE|DT_VCENTER);
        }
        if(recording){
            RECT left=r;left.right=sound?2*r.right/3:r.right/2;r.left=left.right;
            DrawTextW(dc,L"● Stop recording",-1,&left,DT_CENTER|DT_SINGLELINE|DT_VCENTER);
            DrawTextW(dc,L"Stop sharing",-1,&r,DT_CENTER|DT_SINGLELINE|DT_VCENTER);
        }else DrawTextW(dc,sound||r.right<395?L"Stop sharing":control?L"MUISLink  •  Control enabled     |     Stop sharing":L"MUISLink  •  View only     |     Stop sharing",-1,&r,DT_CENTER|DT_SINGLELINE|DT_VCENTER);
        SelectObject(dc,old);DeleteObject(font);EndPaint(h,&ps);return 0;
    }}return DefWindowProcW(h,msg,wp,lp);
}
static void consent(bool allowInput){
    if(sharing||prompting)return;
    if(isModalBlocked()){tell(L"denied");return;}
    if(tray.hiddenToTray||IsIconic(win))tray.restoreFromTray();
    auto ticket=generation.load();prompting=true;
    const auto all=screens();
    const auto index=chooseScreen(win,all);
    if(index>=all.size()||ticket!=generation||!page){prompting=false;if(ticket==generation&&page)tell(all.empty()?L"failed":L"denied");return;}
    const Screen target=all[index];
#ifndef MUISLINK_TEST
    const wstring question=L"Share this display?\n\n"+target.label()+
        (allowInput?L"\n\nAllow remote mouse and keyboard control of your PC? Keyboard input goes to the focused window, even on another screen. Only continue with someone you trust.":L"\n\nView only. The person with the invite will see everything on this display.")+
        L"\n\nClose sensitive windows first. Click the red bar or press Ctrl+Alt+End to stop.";
    const int result=MessageBoxW(win,question.c_str(),L"MUISLink — confirm sharing",MB_YESNO|MB_DEFBUTTON2|MB_ICONWARNING|MB_SETFOREGROUND);
#endif
    prompting=false;
    if(ticket!=generation||!page)return;
#ifndef MUISLINK_TEST
    if(result!=IDYES){tell(L"denied");return;}
#endif
    if(all!=screens()){revoke();tell(L"failed");return;}
    approved=all;selected=target;control=allowInput;
#ifndef MUISLINK_TEST
    if(!RegisterHotKey(win,1,MOD_CONTROL|MOD_ALT|MOD_NOREPEAT,VK_END)){revoke();tell(L"failed");return;}
    const RECT area=target.work;
    const int width=std::min<int>(400,area.right-area.left);
    if(width<180||area.bottom-area.top<44){revoke();tell(L"failed");return;}
    banner=CreateWindowExW(WS_EX_TOPMOST|WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE,L"MUISLinkStop",L"MUISLink • Stop sharing",WS_POPUP|WS_VISIBLE,area.left+(area.right-area.left-width)/2,area.top+4,width,40,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    if(!banner||MonitorFromWindow(banner,MONITOR_DEFAULTTONULL)!=target.handle||ticket!=generation){revoke();tell(L"failed");return;}
#endif
    if(!SetTimer(win,1,1000,nullptr)){revoke();tell(L"failed");return;}
    sharing=true;lastGrab=GetTickCount64();syncTrayStatus();
    if(!control&&!observeRecording()){revoke();tell(L"failed");return;}
    tell(control?L"allow:control":L"allow:view");
    if(!control)tell(L"audio:ready:"+std::to_wstring(generation.load()));
}
static wstring encodeJpeg(Gdiplus::Bitmap& image,ULONG quality){
    // GDI+ JPEG encoder, provided by Windows.
    const CLSID jpeg={0x557cf401,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    ComPtr<IStream> stream;if(FAILED(CreateStreamOnHGlobal(nullptr,TRUE,&stream)))return {};
    Gdiplus::EncoderParameters params{};params.Count=1;params.Parameter[0]={Gdiplus::EncoderQuality,1,Gdiplus::EncoderParameterValueTypeLong,&quality};
    if(image.Save(stream.Get(),&jpeg,&params)!=Gdiplus::Ok)return {};
    STATSTG stat{};HGLOBAL mem{};
    if(FAILED(stream->Stat(&stat,STATFLAG_NONAME))||!stat.cbSize.QuadPart||stat.cbSize.QuadPart>(2u<<20)-33||FAILED(GetHGlobalFromStream(stream.Get(),&mem)))return {};
    auto data=static_cast<const BYTE*>(GlobalLock(mem));if(!data)return {};
    constexpr DWORD flags=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF;DWORD chars=0;wstring out;
    if(CryptBinaryToStringW(data,stat.cbSize.LowPart,flags,nullptr,&chars)){
        out.resize(chars);if(CryptBinaryToStringW(data,stat.cbSize.LowPart,flags,out.data(),&chars))out.resize(chars);else out.clear();
    }GlobalUnlock(mem);return out;
}
static wstring capture(){
#ifdef MUISLINK_TEST
    Gdiplus::Bitmap image(640,360,PixelFormat24bppRGB);
    {Gdiplus::Graphics g(&image);g.Clear(Gdiplus::Color(22,74,105));Gdiplus::SolidBrush brush(Gdiplus::Color(97,225,180));g.FillRectangle(&brush,static_cast<int>(GetTickCount64()/8%540),130,100,100);}
    return encodeJpeg(image,grabPreset.quality);
#else
    const RECT bounds=grabScreen.bounds;
    const int sw=grabScreen.width(),sh=grabScreen.height();
    if(grabLayout!=screens()||grabTicket!=generation.load())return {};
    const double scale=std::min({1.0,double(grabPreset.width)/sw,double(grabPreset.height)/sh});const int w=std::max(2,static_cast<int>(sw*scale)&~1),h=std::max(2,static_cast<int>(sh*scale)&~1);
    HDC src=GetDC(nullptr);if(!src)return {};HDC dest=CreateCompatibleDC(src);HBITMAP bmp=CreateCompatibleBitmap(src,w,h);wstring data;
    if(dest&&bmp){
        auto old=SelectObject(dest,bmp);SetStretchBltMode(dest,HALFTONE);SetBrushOrgEx(dest,0,0,nullptr);
        BOOL ok=old&&old!=HGDI_ERROR&&StretchBlt(dest,0,0,w,h,src,bounds.left,bounds.top,sw,sh,SRCCOPY|CAPTUREBLT);
        CURSORINFO cur{sizeof(CURSORINFO)};
        if(ok&&GetCursorInfo(&cur)&&(cur.flags&CURSOR_SHOWING)&&PtInRect(&bounds,cur.ptScreenPos)){
            cur.ptScreenPos.x-=bounds.left;cur.ptScreenPos.y-=bounds.top;
            ICONINFO icon{};if(GetIconInfo(cur.hCursor,&icon)){
                DrawIconEx(dest,MulDiv(cur.ptScreenPos.x-static_cast<int>(icon.xHotspot),w,sw),MulDiv(cur.ptScreenPos.y-static_cast<int>(icon.yHotspot),h,sh),cur.hCursor,MulDiv(GetSystemMetrics(SM_CXCURSOR),w,sw),MulDiv(GetSystemMetrics(SM_CYCURSOR),h,sh),0,nullptr,DI_NORMAL);
                if(icon.hbmColor)DeleteObject(icon.hbmColor);if(icon.hbmMask)DeleteObject(icon.hbmMask);
            }
        }
        if(old&&old!=HGDI_ERROR)SelectObject(dest,old);
        if(ok&&grabTicket==generation.load()){
            Gdiplus::Bitmap image(bmp,nullptr);
            data=encodeJpeg(image,grabPreset.quality);
            if(data.empty()&&grabTicket==generation.load()){
                const int rw=std::max(2,w/2),rh=std::max(2,h/2);
                Gdiplus::Bitmap reduced(rw,rh,PixelFormat24bppRGB);
                {Gdiplus::Graphics g(&reduced);ok=g.DrawImage(&image,0,0,rw,rh)==Gdiplus::Ok;}
                if(ok)data=encodeJpeg(reduced,48);
            }
        }
    }
    if(bmp)DeleteObject(bmp);if(dest)DeleteDC(dest);ReleaseDC(nullptr,src);return data;
#endif
}
static void CALLBACK grabFrame(PTP_CALLBACK_INSTANCE,void*,PTP_WORK){
    const HRESULT hr=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
    if(SUCCEEDED(hr)){
        try{if(grabTicket==generation.load())grabResult=capture();}catch(...){grabResult.clear();}
        CoUninitialize();
    }
    PostMessageW(win,WM_APP+2,0,0);
}
static void input(const wstring& msg){
    if(!sharing||!control||isModalBlocked())return;
    std::vector<INPUT> batch;
    auto key=[&](WORD value,bool text){INPUT i{};i.type=INPUT_KEYBOARD;if(text){i.ki.wScan=value;i.ki.dwFlags=KEYEVENTF_UNICODE;}else{i.ki.wVk=value;if(value>=VK_PRIOR&&value<=VK_DELETE)i.ki.dwFlags=KEYEVENTF_EXTENDEDKEY;}batch.push_back(i);i.ki.dwFlags|=KEYEVENTF_KEYUP;batch.push_back(i);};
    if(msg.starts_with(L"s:")){
        struct Shortcut{const wchar_t* message;WORD vk;bool ctrl;};
        static constexpr Shortcut shortcuts[]={
            {L"s:Ctrl+C",'C',true},{L"s:Ctrl+V",'V',true},{L"s:Ctrl+X",'X',true},
            {L"s:Ctrl+A",'A',true},{L"s:Ctrl+Z",'Z',true},{L"s:Ctrl+Y",'Y',true},{L"s:Ctrl+F",'F',true},
            {L"s:ArrowLeft",VK_LEFT,false},{L"s:ArrowUp",VK_UP,false},{L"s:ArrowDown",VK_DOWN,false},{L"s:ArrowRight",VK_RIGHT,false},
            {L"s:Home",VK_HOME,false},{L"s:End",VK_END,false},{L"s:PageUp",VK_PRIOR,false},{L"s:PageDown",VK_NEXT,false},{L"s:Delete",VK_DELETE,false}
        };
        for(const auto& shortcut:shortcuts){
            if(msg!=shortcut.message)continue;
#ifndef MUISLINK_TEST
            // Avoid combining a remote action with locally held keys.
            for(int vk:{VK_SHIFT,VK_CONTROL,VK_MENU,VK_LWIN,VK_RWIN,int(shortcut.vk)})
                if(GetAsyncKeyState(vk)&0x8000)return;
#endif
            INPUT ctrl{};ctrl.type=INPUT_KEYBOARD;ctrl.ki.wVk=VK_CONTROL;
            if(shortcut.ctrl)batch.push_back(ctrl);
            key(shortcut.vk,false);
            if(shortcut.ctrl){ctrl.ki.dwFlags=KEYEVENTF_KEYUP;batch.push_back(ctrl);}
            break;
        }
    }else if(msg.starts_with(L"p:")){
        int x=0,y=0,b=0;if(swscanf_s(msg.c_str(),L"p:%d:%d:%d",&x,&y,&b)!=3||x<0||y<0||x>65535||y>65535||b<0||b>5)return;
        RECT desktop=selected.bounds;
        for(const auto& s:approved)UnionRect(&desktop,&desktop,&s.bounds);
        INPUT i{};i.type=INPUT_MOUSE;
        i.mi.dx=absoluteAxis(x,selected.bounds.left,selected.width(),desktop.left,desktop.right-desktop.left);
        i.mi.dy=absoluteAxis(y,selected.bounds.top,selected.height(),desktop.top,desktop.bottom-desktop.top);
        if(i.mi.dx<0||i.mi.dy<0){stopNow();return;}
        i.mi.dwFlags=MOUSEEVENTF_ABSOLUTE|MOUSEEVENTF_MOVE|MOUSEEVENTF_VIRTUALDESK;batch.push_back(i);
        auto click=[&](DWORD f,DWORD data=0){INPUT button{};button.type=INPUT_MOUSE;button.mi.dwFlags=f;button.mi.mouseData=data;batch.push_back(button);};
        if(b==1){click(MOUSEEVENTF_LEFTDOWN);leftHeld=true;}if(b==2&&leftHeld){click(MOUSEEVENTF_LEFTUP);leftHeld=false;}
        if(b==3){click(MOUSEEVENTF_RIGHTDOWN);click(MOUSEEVENTF_RIGHTUP);}if(b>=4)click(MOUSEEVENTF_WHEEL,static_cast<DWORD>(b==4?WHEEL_DELTA:-WHEEL_DELTA));
    }else if(msg.starts_with(L"k:")){
        const int vk=_wtoi(msg.c_str()+2);if(vk==8||vk==9||vk==13||vk==27||(vk>=33&&vk<=40)||vk==46)key(static_cast<WORD>(vk),false);
    }else if(msg.starts_with(L"t:")&&msg.size()<=130){for(size_t i=2;i<msg.size();++i){if(msg[i]<32||msg[i]==127)return;key(msg[i],true);}}
    if(batch.empty())return;
    clip.noteRemoteInput();
#ifdef MUISLINK_TEST
    tell(msg[0]==L'p'?L"observed:pointer":L"observed:key");
#else
    const UINT sent=SendInput(static_cast<UINT>(batch.size()),batch.data(),sizeof(INPUT));
    if(sent!=batch.size()){
        // Only release keys whose down events were accepted. Never replay a down event.
        if(msg[0]==L's'&&sent){
            if(sent==batch.size()/2)SendInput(1,&batch[sent],sizeof(INPUT));
            if(batch.size()==4)SendInput(1,&batch.back(),sizeof(INPUT));
        }
        releaseMouse();
    }
#endif
}
static void receive(const wstring& msg){
    if(exiting)return;
    if(msg==L"tray:approval"){
        if(!sharing&&!isModalBlocked()&&(tray.hiddenToTray||IsIconic(win)))tray.restoreFromTray();
        return;
    }
    if(msg==L"stop"){revoke();return;}
    if(msg==L"clipboard:enable"){clip.onEnable();return;}
    if(msg==L"clipboard:disable"){clip.onDisable();return;}
    if(msg.starts_with(kClipWritePrefix)){clip.onWrite(std::wstring_view(msg).substr(kClipWritePrefixLen));return;}
    if(saveOp&&msg==L"save:cancel:"+saveUrl){finishSave();return;}
    if(msg==L"request:view"||msg==L"request:control"){PostMessageW(win,WM_APP+1,msg==L"request:control",static_cast<LPARAM>(generation));return;}
    if(!sharing)return;
    if(!control&&msg.starts_with(L"audio:")){audioCommand(msg);return;}
    if(approved!=screens()){stopNow();return;}
    if(!control&&msg.starts_with(L"record:")){
        const auto key=L"record:"+std::to_wstring(generation.load());
        if(msg==key+L":off")markRecording(false);
        if(msg==key+L":on"){if(stripReady())markRecording(true);else cancelRecording();}
        if(sound)paintSound();
        return;
    }
    if(msg==L"capture"||msg==L"capture:speed"||msg==L"capture:detail"){
        if(grabbing){grabRequested=true;pendingCapture=msg;return;}
        grabScreen=selected;grabLayout=approved;
        grabPreset=msg==L"capture:speed"?speed:msg==L"capture:detail"?detail:balanced;
        if(!grabWork)grabWork=CreateThreadpoolWork(grabFrame,nullptr,nullptr);
        if(!grabWork){revoke();tell(L"failed");return;}
        lastGrab=GetTickCount64();grabTicket=generation.load();grabbing=true;
        SubmitThreadpoolWork(grabWork);
    }else input(msg);
}
static void sizePage(){if(controller){RECT r{};GetClientRect(win,&r);controller->put_Bounds(r);}}
static HRESULT setupPage(HRESULT hr,ICoreWebView2Controller* c){
    if(FAILED(hr)||!c){fail(L"WebView2 could not open. Install the Microsoft Edge WebView2 Runtime.");return S_OK;}
    controller=c;controller->get_CoreWebView2(&page);if(!page){fail(L"The WebView2 runtime is unavailable.");return S_OK;}
    ComPtr<ICoreWebView2Settings> settings;page->get_Settings(&settings);settings->put_AreDefaultContextMenusEnabled(FALSE);settings->put_AreDevToolsEnabled(FALSE);settings->put_IsStatusBarEnabled(FALSE);settings->put_IsZoomControlEnabled(FALSE);settings->put_AreHostObjectsAllowed(FALSE);
    ComPtr<ICoreWebView2Settings3> s3;if(SUCCEEDED(settings.As(&s3)))s3->put_AreBrowserAcceleratorKeysEnabled(FALSE);
    EventRegistrationToken token{};
    ComPtr<ICoreWebView2_4> downloads;
    if(FAILED(page.As(&downloads))||FAILED(downloads->add_DownloadStarting(Callback<ICoreWebView2DownloadStartingEventHandler>([](ICoreWebView2* sender,ICoreWebView2DownloadStartingEventArgs* args)->HRESULT{
        if(isModalBlocked())return args->put_Cancel(TRUE);
        return onDownload(sender,args);
    }).Get(),&token))){
        fail(L"Update the Microsoft Edge WebView2 Runtime to support safe downloads.");return S_OK;
    }
    page->add_PermissionRequested(Callback<ICoreWebView2PermissionRequestedEventHandler>([](ICoreWebView2*,ICoreWebView2PermissionRequestedEventArgs* a)->HRESULT{
        LPWSTR u=nullptr;COREWEBVIEW2_PERMISSION_KIND kind{};a->get_Uri(&u);a->get_PermissionKind(&kind);
        const bool allow=u&&wcscmp(u,home)==0&&kind==COREWEBVIEW2_PERMISSION_KIND_LOOPBACK_NETWORK;
        CoTaskMemFree(u);return a->put_State(allow?COREWEBVIEW2_PERMISSION_STATE_ALLOW:COREWEBVIEW2_PERMISSION_STATE_DENY);
    }).Get(),&token);
    page->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>([](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* a)->HRESULT{
        LPWSTR url=nullptr;a->get_Uri(&url);if(!url||wcscmp(url,home)!=0)a->put_Cancel(TRUE);else revoke(false);CoTaskMemFree(url);return S_OK;
    }).Get(),&token);
    page->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>([](ICoreWebView2*,ICoreWebView2NavigationCompletedEventArgs* a)->HRESULT{
        BOOL ok=FALSE;
        if(a&&SUCCEEDED(a->get_IsSuccess(&ok))&&ok&&atHome())tell(L"clipboard:ready");
        return S_OK;
    }).Get(),&token);
    page->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>([](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* a)->HRESULT{return a->put_Handled(TRUE);}).Get(),&token);
    page->add_ProcessFailed(Callback<ICoreWebView2ProcessFailedEventHandler>([](ICoreWebView2*,ICoreWebView2ProcessFailedEventArgs*)->HRESULT{revoke(false);tray.remove();PostMessageW(win,WM_CLOSE,0,0);return S_OK;}).Get(),&token);
    page->AddWebResourceRequestedFilter(L"https://muislink.invalid/*",COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
    page->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>([](ICoreWebView2*,ICoreWebView2WebResourceRequestedEventArgs* a)->HRESULT{
        ComPtr<ICoreWebView2WebResourceRequest> request;a->get_Request(&request);LPWSTR url=nullptr;request->get_Uri(&url);bool valid=url&&wcscmp(url,home)==0;CoTaskMemFree(url);
        auto r=FindResourceW(nullptr,MAKEINTRESOURCEW(101),RT_RCDATA);if(!r)return E_FAIL;
        auto p=static_cast<const BYTE*>(LockResource(LoadResource(nullptr,r)));ComPtr<IStream> stream;stream.Attach(SHCreateMemStream(p,SizeofResource(nullptr,r)));
        ComPtr<ICoreWebView2WebResourceResponse> response;env->CreateWebResourceResponse(valid?stream.Get():nullptr,valid?200:404,valid?L"OK":L"Missing",L"Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff",&response);return a->put_Response(response.Get());
    }).Get(),&token);
    page->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>([](ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs* a)->HRESULT{
        LPWSTR origin=nullptr,msg=nullptr;a->get_Source(&origin);
        size_t msgLen=0;
        if(origin&&wcscmp(origin,home)==0&&SUCCEEDED(a->TryGetWebMessageAsString(&msg))&&isAllowedBridgeMessage(msg,msgLen)){
            wstring payload(msg,msgLen);
            receive(payload);
            if(payload.starts_with(kClipWritePrefix))wipeString(payload);
        }
        CoTaskMemFree(origin);
        if(msg){
            if(msgLen)SecureZeroMemory(msg,msgLen*sizeof(wchar_t));
            CoTaskMemFree(msg);
        }
        return S_OK;
    }).Get(),&token);
    sizePage();controller->put_IsVisible(TRUE);return page->Navigate(home);
}
static LRESULT CALLBACK proc(HWND h,UINT msg,WPARAM w,LPARAM l){
    switch(msg){
    case WM_GETMINMAXINFO:{auto info=reinterpret_cast<MINMAXINFO*>(l);info->ptMinTrackSize={360,460};return 0;}
    case WM_SIZE:if(w!=SIZE_MINIMIZED)sizePage();else {stopSound();cancelRecording();}return 0;
    case WM_SHOWWINDOW:if(!w){stopSound();cancelRecording();}else tray.onWindowRestored();break;
    case WM_INITMENUPOPUP:
        if(HIWORD(l)!=0)EnableMenuItem(reinterpret_cast<HMENU>(w),kTrayCmdMinimize,MF_BYCOMMAND|((tray.added&&!isModalBlocked())?MF_ENABLED:MF_GRAYED));
        break;
    case WM_SYSCOMMAND:
        if((w&0xFFF0)==kTrayCmdMinimize){tray.minimizeToTray(isModalBlocked());return 0;}
        break;
    case WM_APP+5:
        if(exiting||saveOp||saveDialog||prompting||clip.inputSuspended()||tray.menuOpen){soundPending=false;stopSound();return 0;}
        if(tray.hiddenToTray||IsIconic(win))tray.restoreFromTray();
        approveSound(static_cast<unsigned>(w));return 0;
    case WM_APP+4:if(sharing&&w==generation.load())stopNow();return 0;
    case WM_DPICHANGED:{const auto r=reinterpret_cast<RECT*>(l);SetWindowPos(h,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER|SWP_NOACTIVATE);return 0;}
    case WM_APP+1:if(static_cast<unsigned>(l)==generation)consent(w!=0);return 0;
    case WM_APP+3:
        if(!saveOp||w!=saveSerial||saveDialog)return 0;
        if(exiting||prompting||soundPending||clip.inputSuspended()||tray.menuOpen){finishSave();return 0;}
        if(tray.hiddenToTray||IsIconic(win))tray.restoreFromTray();
        showSave(static_cast<unsigned>(w));return 0;
    case kTrayCallbackMsg:
        tray.handleCallback(w,l,isModalBlocked());return 0;
    case kClipPromptMsg:clip.onPromptMessage(unpackClipTicket(w,l));return 0;
    case WM_CLIPBOARDUPDATE:clip.onClipboardUpdate();return 0;
    case WM_WTSSESSION_CHANGE:
        if(w==WTS_SESSION_LOCK||w==WTS_CONSOLE_DISCONNECT||w==WTS_REMOTE_DISCONNECT||w==WTS_SESSION_LOGOFF)clip.onLockChange(true);
        else if(w==WTS_SESSION_UNLOCK||w==WTS_CONSOLE_CONNECT||w==WTS_REMOTE_CONNECT)clip.onLockChange(false);
        return 0;
    case WM_POWERBROADCAST:
        if(w==PBT_APMSUSPEND)clip.onSuspend();
        return TRUE;
    case WM_APP+2:{
        if(!grabbing)return 0;
        // Worker posts only after encoding. Synchronize before reusing the single slot.
        WaitForThreadpoolWorkCallbacks(grabWork,FALSE);grabbing=false;
        wstring data;data.swap(grabResult);
        const bool again=grabRequested;grabRequested=false;
        if(sharing&&grabTicket==generation.load()){
            if(approved!=screens()){stopNow();return 0;}
            if(data.empty()){revoke();tell(L"failed");return 0;}
            tell(L"frame:"+data);
        }
        if(sharing&&again)receive(pendingCapture);
        return 0;
    }
    case WM_HOTKEY:if(w==1)stopNow();return 0;
    case WM_DISPLAYCHANGE:if(sharing||prompting)stopNow();return 0;
    case WM_TIMER:
        if(w==3&&exiting){KillTimer(win,3);PostMessageW(win,WM_CLOSE,0,0);return 0;}
        if(w==2){if(saveOp)finishSave(L"failed");return 0;}
        if(sharing&&(GetTickCount64()-lastGrab>12000||approved!=screens()))stopNow();
        else if(recording&&!stripReady())cancelRecording();
        if(sound&&(!stripReady()||GetTickCount64()-soundPull>2000))stopSound();
        return 0;
    case WM_ENDSESSION:if(w){revoke(false);tray.remove();}return 0;
    case WM_DESTROY:
        revoke(false);tray.remove();
#ifndef MUISLINK_TEST
        if(wtsRegistered){WTSUnRegisterSessionNotification(win);wtsRegistered=false;}
#endif
        if(controller)controller->Close();page.Reset();controller.Reset();env.Reset();PostQuitMessage(0);return 0;
    }
    if(tray.isTaskbarCreated(msg)){tray.onTaskbarCreated();return 0;}
    return DefWindowProcW(h,msg,w,l);
}
static void setupControllers(HICON appIcon){
    tray.ops=defaultTrayOps();
    tray.cb.beforeMenu=releaseMouse;
    tray.cb.modalActive=isModalBlocked;
    tray.cb.onStop=[](){stopFromTray();};
    tray.cb.onExit=[](){exitFromTray();};
    tray.cb.onRestored=[](){sizePage();};
    tray.attach(win,appIcon);
    if(HMENU sys=GetSystemMenu(win,FALSE)){
        AppendMenuW(sys,MF_SEPARATOR,0,nullptr);
        AppendMenuW(sys,MF_STRING,kTrayCmdMinimize,L"Minimize to tray");
    }
    clip.ops.sendMessage=[](const wstring& m){tell(m);};
    clip.ops.evalScript=[](const wstring& script,std::function<void(bool,const wstring&)> done)->bool{
        if(!page)return false;
        if(!done)return SUCCEEDED(page->ExecuteScript(script.c_str(),nullptr));
        return SUCCEEDED(page->ExecuteScript(script.c_str(),
            Callback<ICoreWebView2ExecuteScriptCompletedHandler>([cb=std::move(done)](HRESULT hr,LPCWSTR result)->HRESULT{
                cb(SUCCEEDED(hr),result?wstring(result):wstring{});
                return S_OK;
            }).Get()));
    };
    clip.ops.postPrompt=[](uint64_t ticket)->bool{
        return win&&PostMessageW(win,kClipPromptMsg,packClipTicketLo(ticket),packClipTicketHi(ticket))!=FALSE;
    };
    clip.ops.isAtHome=[](){return atHome();};
    clip.ops.isOtherModalActive=[](){return exiting||prompting||soundPending||saveOp!=nullptr||saveDialog!=nullptr||tray.menuOpen;};
    clip.ops.isHostSharing=[](){return sharing;};
    clip.ops.isHostControl=[](){return sharing&&control;};
    clip.ops.isRemoteMouseHeld=[](){return leftHeld;};
    clip.ops.hostGeneration=[](){return generation.load();};
    clip.ops.isHostLayoutValid=[](){return approved==screens();};
    clip.ops.releaseMouse=[](){releaseMouse();};
    clip.ops.ensureVisibleForPrompt=[](){if(tray.hiddenToTray||IsIconic(win))tray.restoreFromTray();};
    clip.ops.onStateChanged=[](){syncTrayStatus();};
    clip.ops.nowMs=[](){return GetTickCount64();};
#ifdef MUISLINK_TEST
    clip.ops.askConsent=[](){return testClip.consentApprove;};
    clip.ops.cancelConsent=[](){};
    clip.ops.addListener=[](){if(testClip.failAdd)return false;testClip.listening=true;return true;};
    clip.ops.removeListener=[](){testClip.listening=false;};
    clip.ops.sequenceNumber=[](){return testClip.seq;};
    clip.ops.readText=[](wstring& out)->ClipReadResult{
        if(!testClip.hasText)return ClipReadResult::NoText;
        out=testClip.text;return ClipReadResult::Ok;
    };
    clip.ops.writeText=[](const wstring& text,DWORD& outSeq)->bool{
        if(testClip.failWrite)return false;
        testClip.text=text;testClip.hasText=true;outSeq=++testClip.seq;return true;
    };
    clip.ops.ensureLockNotification=[](){return true;};
#else
    clip.ops.askConsent=[](){return NativeClipConsent::ask(win);};
    clip.ops.cancelConsent=[](){NativeClipConsent::cancel();};
    clip.ops.addListener=[](){return win&&AddClipboardFormatListener(win)!=FALSE;};
    clip.ops.removeListener=[](){if(win)RemoveClipboardFormatListener(win);};
    clip.ops.sequenceNumber=[](){return GetClipboardSequenceNumber();};
    clip.ops.readText=[](wstring& out){return readWin32Clipboard(win,out);};
    clip.ops.writeText=[](const wstring& text,DWORD& outSeq){return writeWin32Clipboard(win,text,outSeq);};
    clip.ops.ensureLockNotification=[](){
        if(wtsRegistered)return true;
        wtsRegistered=win&&WTSRegisterSessionNotification(win,NOTIFY_FOR_THIS_SESSION)!=FALSE;
        return wtsRegistered;
    };
#endif
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,PWSTR,int show){
    if(!SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)&&
       !AreDpiAwarenessContextsEqual(GetThreadDpiAwarenessContext(),DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2))return 1;
    if(FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED)))return 1;
    Gdiplus::GdiplusStartupInput gdip;ULONG_PTR gdToken{};if(Gdiplus::GdiplusStartup(&gdToken,&gdip,nullptr)!=Gdiplus::Ok)return 1;
    WNDCLASSW wc{};wc.hInstance=instance;wc.lpfnWndProc=proc;wc.lpszClassName=L"MUISLinkMain";wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);wc.hbrBackground=GetSysColorBrush(COLOR_WINDOW);wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(102));if(!wc.hIcon)wc.hIcon=LoadIconW(nullptr,IDI_APPLICATION);RegisterClassW(&wc);
    wc.lpszClassName=L"MUISLinkStop";wc.lpfnWndProc=bannerProc;wc.hCursor=LoadCursorW(nullptr,IDC_HAND);RegisterClassW(&wc);
    RECT work{};SystemParametersInfoW(SPI_GETWORKAREA,0,&work,0);
    const int dpi=static_cast<int>(GetDpiForSystem());
    const int width=std::min<int>(MulDiv(1080,dpi,96),work.right-work.left);
    const int height=std::min<int>(MulDiv(760,dpi,96),work.bottom-work.top);
    win=CreateWindowExW(0,L"MUISLinkMain",L"MUISLink — Remote desktop",WS_OVERLAPPEDWINDOW,(work.left+work.right-width)/2,(work.top+work.bottom-height)/2,width,height,nullptr,nullptr,instance,nullptr);
    if(!win)return 1;setupControllers(wc.hIcon);ShowWindow(win,show);UpdateWindow(win);
    PWSTR local=nullptr;if(FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local)))return 1;
    wstring folder=wstring(local)+L"\\MUISLink\\WebView2";CoTaskMemFree(local);
#ifdef MUISLINK_TEST
    folder+=L"-test-"+std::to_wstring(GetCurrentProcessId());
#endif
    auto hr=CreateCoreWebView2EnvironmentWithOptions(nullptr,folder.c_str(),nullptr,Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([](HRESULT status,ICoreWebView2Environment* e)->HRESULT{
        if(FAILED(status)||!e){fail(L"Install the Microsoft Edge WebView2 Runtime to use MUISLink.");return S_OK;}
        env=e;return e->CreateCoreWebView2Controller(win,Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(setupPage).Get());
    }).Get());
    if(FAILED(hr))fail(L"Install the Microsoft Edge WebView2 Runtime to use MUISLink.");
    MSG msg{};while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
    if(grabWork){WaitForThreadpoolWorkCallbacks(grabWork,TRUE);CloseThreadpoolWork(grabWork);}
    Gdiplus::GdiplusShutdown(gdToken);CoUninitialize();return 0;
}
