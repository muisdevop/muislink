#pragma once
#include <windows.h>
#include <sddl.h>
#include <string>
#include <vector>
#pragma comment(lib,"advapi32.lib")
#pragma comment(lib,"ole32.lib")
struct SaveStage {
    std::wstring folder,file,target;
    HANDLE lock=INVALID_HANDLE_VALUE;
    bool begin(const std::wstring& path){
        if(!folder.empty()||path.size()<4||path[1]!=L':'||path[2]!=L'\\'||path.find(L':',2)!=path.npos||
           GetFileAttributesW(path.c_str())!=INVALID_FILE_ATTRIBUTES||GetLastError()!=ERROR_FILE_NOT_FOUND)return false;
        const auto parent=path.substr(0,path.rfind(L'\\')+1);
        wchar_t root[MAX_PATH]{};DWORD flags{};
        if(!GetVolumePathNameW(parent.c_str(),root,MAX_PATH)||GetDriveTypeW(root)!=DRIVE_FIXED||
           !GetVolumeInformationW(root,nullptr,0,nullptr,nullptr,&flags,nullptr,0)||!(flags&FILE_PERSISTENT_ACLS))return false;
        GUID guid{};wchar_t id[40]{};
        if(FAILED(CoCreateGuid(&guid))||!StringFromGUID2(guid,id,40))return false;
        const auto dir=parent+L".muislink-"+id;
        HANDLE token{};DWORD size=0;
        if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token))return false;
        GetTokenInformation(token,TokenUser,nullptr,0,&size);
        std::vector<BYTE> info(size);
        const BOOL ok=GetTokenInformation(token,TokenUser,info.data(),size,&size);CloseHandle(token);
        LPWSTR sid=nullptr;
        if(!ok||!ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(info.data())->User.Sid,&sid))return false;
        const auto policy=std::wstring(L"D:P(A;OICI;FA;;;")+sid+L")";LocalFree(sid);
        PSECURITY_DESCRIPTOR sd=nullptr;
        if(!ConvertStringSecurityDescriptorToSecurityDescriptorW(policy.c_str(),SDDL_REVISION_1,&sd,nullptr))return false;
        SECURITY_ATTRIBUTES sa{sizeof(sa),sd,FALSE};
        const BOOL created=CreateDirectoryW(dir.c_str(),&sa);LocalFree(sd);
        if(!created)return false;
        folder=dir;target=path;file=dir+L"\\payload.bin";
        lock=CreateFileW(dir.c_str(),FILE_READ_ATTRIBUTES,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
        BY_HANDLE_FILE_INFORMATION attrs{};
        return lock!=INVALID_HANDLE_VALUE&&GetFileInformationByHandle(lock,&attrs)&&!(attrs.dwFileAttributes&FILE_ATTRIBUTE_REPARSE_POINT);
    }
    bool publish(INT64 expected){
        if(lock==INVALID_HANDLE_VALUE||expected<0||expected>10*1024*1024)return false;
        HANDLE f=CreateFileW(file.c_str(),GENERIC_READ|DELETE,0,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr);
        if(f==INVALID_HANDLE_VALUE)return false;
        BY_HANDLE_FILE_INFORMATION attrs{};LARGE_INTEGER size{};
        bool ok=GetFileInformationByHandle(f,&attrs)&&attrs.nNumberOfLinks==1&&!(attrs.dwFileAttributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))&&GetFileSizeEx(f,&size)&&size.QuadPart==expected;
        if(ok){
            const DWORD bytes=static_cast<DWORD>(target.size()*sizeof(wchar_t));
            std::vector<BYTE> buf(sizeof(FILE_RENAME_INFO)+bytes);
            auto rename=reinterpret_cast<FILE_RENAME_INFO*>(buf.data());
            rename->ReplaceIfExists=FALSE;rename->FileNameLength=bytes;memcpy(rename->FileName,target.data(),bytes);
            ok=SetFileInformationByHandle(f,FileRenameInfo,rename,static_cast<DWORD>(buf.size()))!=FALSE;
        }
        CloseHandle(f);return ok;
    }
    void clear(){
        if(folder.empty())return;
        if(lock!=INVALID_HANDLE_VALUE){
            DeleteFileW(file.c_str());DeleteFileW((file+L".crdownload").c_str());
            CloseHandle(lock);lock=INVALID_HANDLE_VALUE;
        }
        RemoveDirectoryW(folder.c_str());folder.clear();file.clear();target.clear();
    }
    ~SaveStage(){clear();}
};
