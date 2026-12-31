#pragma once
#include "staging.h"
static ComPtr<ICoreWebView2DownloadStartingEventArgs> saveArgs;
static ComPtr<ICoreWebView2Deferral> saveDeferral;
static ComPtr<ICoreWebView2DownloadOperation> saveOp;
static ComPtr<IFileSaveDialog> saveDialog;
static unsigned saveGeneration=0,saveSerial=0;
static EventRegistrationToken saveToken{};
static bool watching=false;
static SaveStage stage;
static wstring saveUrl;
static INT64 saveBytes=0;
static bool atHome(){
    LPWSTR url=nullptr;
    const bool ok=page&&SUCCEEDED(page->get_Source(&url))&&url&&wcscmp(url,home)==0;
    CoTaskMemFree(url);return ok;
}
static bool saveAllowed(){return saveOp&&saveGeneration==generation.load()&&!control&&!prompting&&atHome();}
static void finishSave(const wchar_t* status=L"cancelled"){
    if(!saveOp)return;
    KillTimer(win,2);
    auto op=saveOp;saveOp.Reset();
    if(watching)op->remove_StateChanged(saveToken);
    watching=false;
    if(saveArgs)saveArgs->put_Cancel(TRUE);
    else if(wcscmp(status,L"completed"))op->Cancel();
    auto done=saveDeferral;saveDeferral.Reset();saveArgs.Reset();
    if(saveDialog)saveDialog->Close(HRESULT_FROM_WIN32(ERROR_CANCELLED));
    if(done)done->Complete();
    stage.clear();
    if(saveGeneration==generation.load()&&atHome())tell(wstring(L"save:")+status+L":"+saveUrl);
    saveUrl.clear();
}
enum class SaveStep {Choose,Write,Commit};
static void checkSave(SaveStep step,const wstring& path={});
static void stateChanged(unsigned serial){
    if(serial!=saveSerial||!saveOp||saveArgs)return;
    COREWEBVIEW2_DOWNLOAD_STATE state{};
    if(FAILED(saveOp->get_State(&state))){finishSave(L"failed");return;}
    if(state==COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS)return;
    if(state==COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED){
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON why{};
        saveOp->get_InterruptReason(&why);
        finishSave(why==COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_CANCELED?L"cancelled":L"failed");return;
    }
    INT64 received=-1;LPWSTR name=nullptr;
    const bool ok=state==COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED&&SUCCEEDED(saveOp->get_BytesReceived(&received))&&received==saveBytes&&
        SUCCEEDED(saveOp->get_ResultFilePath(&name))&&name&&stage.file==name;
    CoTaskMemFree(name);
    if(ok)checkSave(SaveStep::Commit);else finishSave(L"failed");
}
static void writeSave(unsigned serial,const wstring& path){
    if(!stage.begin(path)||FAILED(saveOp->add_StateChanged(Callback<ICoreWebView2StateChangedEventHandler>([serial](ICoreWebView2DownloadOperation*,IUnknown*)->HRESULT{
        stateChanged(serial);return S_OK;
    }).Get(),&saveToken))){finishSave(L"failed");return;}
    watching=true;
    if(FAILED(saveArgs->put_ResultFilePath(stage.file.c_str()))||FAILED(saveArgs->put_Cancel(FALSE))){finishSave(L"failed");return;}
    auto done=saveDeferral;saveDeferral.Reset();saveArgs.Reset();
    if(FAILED(done->Complete()))finishSave(L"failed");else stateChanged(serial);
}
static void checkSave(SaveStep step,const wstring& path){
    if(!saveAllowed()){finishSave();return;}
    const unsigned serial=saveSerial;
    // Only a canonical local Blob UUID and decimal numbers enter this script.
    const wstring script=LR"JS((()=>{
        const p=document.getElementById('transferPanel');
        if(current?.state!=='live'||current.control!==false||!p||
           ![...p.querySelectorAll('button')].some(b=>!b.hidden&&b.textContent==='Save a copy'))return false;
        if(p.dataset.saveUrl!==')JS"+saveUrl+L"'||p.dataset.saveSize!=='"+std::to_wstring(saveBytes)+L"')return false;const serial="+std::to_wstring(serial)+
        (step==SaveStep::Choose?L";p.muisSave={serial,session:current};return true;})()":L";return p.muisSave?.serial===serial&&p.muisSave.session===current;})()");
    if(FAILED(page->ExecuteScript(script.c_str(),Callback<ICoreWebView2ExecuteScriptCompletedHandler>([serial,path,step](HRESULT hr,LPCWSTR result)->HRESULT{
        if(serial!=saveSerial||!saveOp)return S_OK;
        if(FAILED(hr))finishSave(L"failed");
        else if(!result||wcscmp(result,L"true")||!saveAllowed())finishSave();
        else if(step==SaveStep::Commit)finishSave(stage.publish(saveBytes)?L"completed":L"failed");
        else if(step==SaveStep::Write)writeSave(serial,path);
        else if(!PostMessageW(win,WM_APP+3,serial,0))finishSave(L"failed");
        return S_OK;
    }).Get())))finishSave(L"failed");
}
static void showSave(unsigned serial){
    if(serial!=saveSerial||!saveArgs||saveDialog)return;
    if(!saveAllowed()){finishSave();return;}
    if(FAILED(CoCreateInstance(CLSID_FileSaveDialog,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&saveDialog)))){finishSave(L"failed");return;}
    wstring path;FILEOPENDIALOGOPTIONS flags{};HRESULT hr=E_FAIL;
    ComPtr<IShellItem> item;PWSTR name=nullptr;
    if(SUCCEEDED(saveDialog->GetOptions(&flags))&&
       SUCCEEDED(saveDialog->SetOptions(flags|FOS_FORCEFILESYSTEM|FOS_PATHMUSTEXIST|FOS_OVERWRITEPROMPT|FOS_DONTADDTORECENT|FOS_NOCHANGEDIR|FOS_NODEREFERENCELINKS))&&
       SUCCEEDED(saveDialog->SetTitle(L"Save a new MUISLink file — choose an unused name"))&&
       SUCCEEDED(saveDialog->SetFileName(L"Received file.bin"))&&
       SUCCEEDED(hr=saveDialog->Show(win))&&SUCCEEDED(saveDialog->GetResult(&item))&&
       SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH,&name))&&name)path=name;
    CoTaskMemFree(name);saveDialog.Reset();
    if(serial!=saveSerial||!saveArgs)return;
    if(path.empty())finishSave(hr==HRESULT_FROM_WIN32(ERROR_CANCELLED)?L"cancelled":L"failed");else checkSave(SaveStep::Write,path);
}
static HRESULT onDownload(ICoreWebView2*,ICoreWebView2DownloadStartingEventArgs* args){
    if(FAILED(args->put_Cancel(TRUE)))return E_FAIL;
    ComPtr<ICoreWebView2DownloadOperation> op;
    if(!atHome()||FAILED(args->get_DownloadOperation(&op))||!op)return S_OK;
    LPWSTR uri=nullptr,mime=nullptr;INT64 bytes=-1;
    op->get_Uri(&uri);const wstring url=uri?uri:L"";CoTaskMemFree(uri);
    const wstring prefix=L"blob:https://muislink.invalid/";
    if(!url.starts_with(prefix)||url.size()!=prefix.size()+36||url.find_first_not_of(L"0123456789abcdef-",prefix.size())!=wstring::npos)return S_OK;
    const bool allowed=!control&&!prompting&&!saveOp&&!saveDialog&&SUCCEEDED(op->get_MimeType(&mime))&&mime&&!wcscmp(mime,L"application/octet-stream")&&
        SUCCEEDED(op->get_TotalBytesToReceive(&bytes))&&bytes>=0&&bytes<=10*1024*1024;
    CoTaskMemFree(mime);
    if(!allowed||FAILED(args->put_Handled(TRUE))||FAILED(args->GetDeferral(&saveDeferral))){tell(L"save:failed:"+url);return S_OK;}
    saveArgs=args;saveOp=op;saveUrl=url;saveBytes=bytes;saveGeneration=generation.load();++saveSerial;
    if(!SetTimer(win,2,120000,nullptr))finishSave(L"failed");else checkSave(SaveStep::Choose);
    return S_OK;
}
