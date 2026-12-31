#pragma once
#include "display.h"
struct Screen {
    HMONITOR handle{};
    RECT bounds{},work{};
    wstring device,id;
    bool primary{};
    int width()const{return bounds.right-bounds.left;}
    int height()const{return bounds.bottom-bounds.top;}
    bool operator==(const Screen& b)const{
        return handle==b.handle&&device==b.device&&id==b.id&&primary==b.primary&&EqualRect(&bounds,&b.bounds)&&EqualRect(&work,&b.work);
    }
    wstring label()const{
        return device+(primary?L" (primary)":L"")+L"  "+std::to_wstring(width())+L" × "+std::to_wstring(height())+L"  at ("+std::to_wstring(bounds.left)+L", "+std::to_wstring(bounds.top)+L")";
    }
};
using Layout=std::vector<Screen>;
#ifndef MUISLINK_TEST
static BOOL CALLBACK collectScreen(HMONITOR h,HDC,LPRECT,LPARAM context){
    MONITORINFOEXW info{};info.cbSize=sizeof(info);
    if(!GetMonitorInfoW(h,&info))return FALSE;
    try{
        Screen s{h,info.rcMonitor,info.rcWork,info.szDevice,{},(info.dwFlags&MONITORINFOF_PRIMARY)!=0};
        DISPLAY_DEVICEW d{};d.cb=sizeof(d);
        for(DWORD i=0;EnumDisplayDevicesW(info.szDevice,i,&d,EDD_GET_DEVICE_INTERFACE_NAME);++i){
            if(d.StateFlags&DISPLAY_DEVICE_ACTIVE){s.id+=d.DeviceID;s.id+=L'\n';}
            d={};d.cb=sizeof(d);
        }
        if(s.width()<2||s.height()<2)return FALSE;
        reinterpret_cast<Layout*>(context)->push_back(s);return TRUE;
    }catch(...){return FALSE;}
}
#endif
static Layout screens(){
#ifdef MUISLINK_TEST
    return {{nullptr,{0,0,640,360},{0,0,640,360},L"Synthetic",{},true}};
#else
    Layout all;
    if(!EnumDisplayMonitors(nullptr,nullptr,collectScreen,reinterpret_cast<LPARAM>(&all)))return {};
    std::sort(all.begin(),all.end(),[](const Screen& a,const Screen& b){return a.device<b.device;});
    return all;
#endif
}
static size_t chooseScreen(HWND owner,const Layout& all){
    if(all.size()<2)return 0;
    HMENU menu=CreatePopupMenu();if(!menu)return all.size();
    bool ok=AppendMenuW(menu,MF_STRING|MF_DISABLED,0,L"Choose one display to share")!=FALSE;
    for(size_t i=0;i<all.size();++i)ok=ok&&AppendMenuW(menu,MF_STRING,i+1,all[i].label().c_str());
    RECT r{};GetWindowRect(owner,&r);
    const int id=ok?TrackPopupMenu(menu,TPM_RETURNCMD|TPM_NONOTIFY|TPM_CENTERALIGN,(r.left+r.right)/2,(r.top+r.bottom)/2,0,owner,nullptr):0;
    DestroyMenu(menu);return id>0?static_cast<size_t>(id-1):all.size();
}
