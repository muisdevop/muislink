#pragma once
#include <cmath>
#ifndef MUISLINK_TEST
#include <mmdeviceapi.h>
#include <audioclient.h>
#endif

// UI apartment only. One pull produces at most 40 ms, with no worker queue.
struct RenderAudio {
    BYTE samples[640]{};
    unsigned used=0;
#ifdef MUISLINK_TEST
    unsigned phase=0;
    bool open(){return true;}
    bool read(){
        while(used<640)samples[used++]=static_cast<BYTE>(128+32*std::sin(6.283185307179586*(phase++%40)/40));
        return true;
    }
#else
    ComPtr<IAudioClient> client;
    ComPtr<IAudioCaptureClient> loop;
    unsigned channels=0,rate=0,clock=0,count=0;
    double sum=0;
    ~RenderAudio(){if(client)client->Stop();}
    bool open(){
        ComPtr<IMMDeviceEnumerator> devices;ComPtr<IMMDevice> device;
        if(FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_ALL,IID_PPV_ARGS(&devices)))||
           FAILED(devices->GetDefaultAudioEndpoint(eRender,eMultimedia,&device))||
           FAILED(device->Activate(__uuidof(IAudioClient),CLSCTX_ALL,nullptr,reinterpret_cast<void**>(client.GetAddressOf()))))return false;
        WAVEFORMATEX* f=nullptr;if(FAILED(client->GetMixFormat(&f))||!f)return false;
        const GUID ieee={3,0,0x10,{0x80,0,0,0xaa,0,0x38,0x9b,0x71}};
        channels=f->nChannels;rate=f->nSamplesPerSec;
        const bool ok=channels>=1&&channels<=8&&rate>=16000&&rate<=96000&&f->wBitsPerSample==32&&f->nBlockAlign==4*channels&&
            (f->wFormatTag==WAVE_FORMAT_IEEE_FLOAT||(f->wFormatTag==WAVE_FORMAT_EXTENSIBLE&&f->cbSize>=22&&reinterpret_cast<WAVEFORMATEXTENSIBLE*>(f)->SubFormat==ieee))&&
            SUCCEEDED(client->Initialize(AUDCLNT_SHAREMODE_SHARED,AUDCLNT_STREAMFLAGS_LOOPBACK,1000000,0,f,nullptr));
        CoTaskMemFree(f);
        return ok&&SUCCEEDED(client->GetService(IID_PPV_ARGS(&loop)))&&SUCCEEDED(client->Start());
    }
    bool read(){
        for(unsigned packet=0;packet<32&&used<640;++packet){
            BYTE* data=nullptr;UINT32 frames=0;DWORD flags=0;
            const HRESULT hr=loop->GetBuffer(&data,&frames,&flags,nullptr,nullptr);
            if(hr==AUDCLNT_S_BUFFER_EMPTY)break;
            if(FAILED(hr))return false;
            const bool silent=(flags&AUDCLNT_BUFFERFLAGS_SILENT)!=0;
            const bool valid=frames<=rate/4&&(silent||data);
            if(flags&AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY){used=clock=count=0;sum=0;}
            auto src=reinterpret_cast<const float*>(data);
            if(valid)for(unsigned i=0;i<frames;++i){
                if(!silent)for(unsigned j=0;j<channels;++j)sum+=src[i*channels+j];
                ++count;clock+=16000;
                if(clock>=rate){
                    const double v=sum/(count*channels);
                    if(used<640)samples[used++]=static_cast<BYTE>(128+127*std::clamp(std::isfinite(v)?v:0.,-1.,1.));
                    sum=0;count=0;clock-=rate;
                }
            }
            if(FAILED(loop->ReleaseBuffer(frames))||!valid)return false;
        }
        return true;
    }
#endif
};
#include <memory>
static std::unique_ptr<RenderAudio> sound;
static wstring soundKey;
static ULONGLONG soundPull=0;
static bool soundPending=false;
static void paintSound(){
    if(!banner)return;
    if(sound){
        SetWindowTextW(banner,recording?L"MUISLink • Stop audio | Stop recording | Stop sharing":L"MUISLink • Stop audio | Stop sharing");
        InvalidateRect(banner,nullptr,FALSE);UpdateWindow(banner);
    }else markRecording(recording);
}
static void stopSound(){
    if(soundKey.empty())return;
    const auto key=soundKey;soundKey.clear();sound.reset();paintSound();tell(key+L":off");
}
static void approveSound(unsigned ticket){
    if(!soundPending)return;
    const auto key=soundKey;
    bool yes=false;
    if(ticket==generation.load()&&!key.empty()&&stripReady()&&!prompting&&!saveDialog){
#ifdef MUISLINK_TEST
        yes=true;
#else
        yes=MessageBoxW(win,L"Share all sound playing on this PC’s current default output with the viewer? Calls, notifications and other apps may be heard. No microphone access. Click Stop audio on the red bar to revoke.",L"MUISLink — share system audio?",MB_YESNO|MB_DEFBUTTON2|MB_ICONWARNING|MB_SETFOREGROUND)==IDYES;
#endif
    }
    soundPending=false;
    if(key.empty()||key!=soundKey)return;
    if(!yes||ticket!=generation.load()||!stripReady()||approved!=screens()){stopSound();return;}
    sound=std::make_unique<RenderAudio>();paintSound();
    if(!sound->open()){stopSound();return;}
    soundPull=GetTickCount64();tell(key+L":on");
}
static void audioCommand(const wstring& msg){
    const auto prefix=L"audio:"+std::to_wstring(generation.load())+L":";
    if(!msg.starts_with(prefix))return;
    if(msg.ends_with(L":ask")){
        const auto key=msg.substr(0,msg.size()-4);
        if(key.size()<=prefix.size()||key.size()>prefix.size()+16||key.find_first_not_of(L"0123456789",prefix.size())!=wstring::npos)return;
        if(soundPending||sound||!stripReady()){tell(key+L":off");return;}
        soundKey=key;soundPending=true;
        if(!PostMessageW(win,WM_APP+5,generation.load(),0)){soundPending=false;stopSound();}
        return;
    }
    if(soundKey.empty())return;
    if(msg==soundKey+L":off"){stopSound();return;}
    if(!sound||msg!=soundKey+L":pull")return;
    const auto now=GetTickCount64();
    if(!stripReady()||now-soundPull>2000){stopSound();return;}
    if(now-soundPull<30){tell(soundKey+L":wait");return;}
    soundPull=now;
    if(!sound->read()){stopSound();return;}
    if(sound->used<640){tell(soundKey+L":wait");return;}
    wchar_t out[860]{};DWORD len=860;
    if(!CryptBinaryToStringW(sound->samples,640,CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF,out,&len)){stopSound();return;}
    sound->used=0;tell(soundKey+L":data:"+out);
}
