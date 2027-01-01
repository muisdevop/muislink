#pragma once
#include <windows.h>
#include <shellapi.h>
#include <cwchar>
#include <functional>
#include <string>

inline constexpr UINT kTrayCallbackMsg = WM_APP + 6;
inline constexpr UINT kTrayIconId = 1;
inline constexpr UINT kTrayCmdRestore = 0xA010;
inline constexpr UINT kTrayCmdMinimize = 0xA020;
inline constexpr UINT kTrayCmdStop = 0xA030;
inline constexpr UINT kTrayCmdExit = 0xA040;

struct TrayOps {
    std::function<bool(HWND, UINT, HICON, const std::wstring&)> addIcon;
    std::function<bool(HWND, UINT, const std::wstring&)> modifyTip;
    std::function<void(HWND, UINT)> removeIcon;
    std::function<void(HWND)> hideWindow;
    std::function<void(HWND)> restoreWindow;
    std::function<UINT(HWND, POINT anchor, bool hidden, bool isSharing, bool modalBlocked)> showPopupMenu;
    std::function<UINT()> registerTaskbarMsg;
};

struct TrayCallbacks {
    std::function<void()> onStop;
    std::function<void()> onExit;
    std::function<void()> onRestored;
    std::function<void()> beforeMenu;
    std::function<bool()> modalActive;
};

inline TrayOps defaultTrayOps() {
    TrayOps ops;
#ifdef MUISLINK_TEST
    ops.addIcon = [](HWND, UINT, HICON, const std::wstring&) { return true; };
    ops.modifyTip = [](HWND, UINT, const std::wstring&) { return true; };
    ops.removeIcon = [](HWND, UINT) {};
    ops.hideWindow = [](HWND) {};
    ops.restoreWindow = [](HWND) {};
    ops.showPopupMenu = [](HWND, POINT, bool, bool, bool) -> UINT { return 0; };
    ops.registerTaskbarMsg = []() -> UINT { return 0; };
#else
    ops.addIcon = [](HWND h, UINT id, HICON ico, const std::wstring& tip) -> bool {
        NOTIFYICONDATAW nid{};
        nid.cbSize = sizeof(nid);
        nid.hWnd = h;
        nid.uID = id;
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP;
        nid.uCallbackMessage = kTrayCallbackMsg;
        nid.hIcon = ico;
        wcsncpy_s(nid.szTip, tip.c_str(), _TRUNCATE);
        if (!Shell_NotifyIconW(NIM_ADD, &nid)) return false;
        nid.uVersion = NOTIFYICON_VERSION_4;
        Shell_NotifyIconW(NIM_SETVERSION, &nid);
        return true;
    };
    ops.modifyTip = [](HWND h, UINT id, const std::wstring& tip) -> bool {
        NOTIFYICONDATAW nid{};
        nid.cbSize = sizeof(nid);
        nid.hWnd = h;
        nid.uID = id;
        nid.uFlags = NIF_TIP | NIF_SHOWTIP;
        wcsncpy_s(nid.szTip, tip.c_str(), _TRUNCATE);
        return Shell_NotifyIconW(NIM_MODIFY, &nid) != FALSE;
    };
    ops.removeIcon = [](HWND h, UINT id) {
        NOTIFYICONDATAW nid{};
        nid.cbSize = sizeof(nid);
        nid.hWnd = h;
        nid.uID = id;
        Shell_NotifyIconW(NIM_DELETE, &nid);
    };
    ops.hideWindow = [](HWND h) {
        ShowWindow(h, SW_HIDE);
    };
    ops.restoreWindow = [](HWND h) {
        ShowWindow(h, SW_SHOW);
        if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
        const HWND popup = GetLastActivePopup(h);
        if (popup && IsWindowVisible(popup) && IsWindowEnabled(popup)) h = popup;
        SetForegroundWindow(h);
    };
    ops.showPopupMenu = [](HWND h, POINT anchor, bool hidden, bool isSharing, bool modalBlocked) -> UINT {
        HMENU menu = CreatePopupMenu();
        if (!menu) return 0;
        if (hidden) {
            AppendMenuW(menu, MF_STRING, kTrayCmdRestore, L"Restore MUISLink");
            SetMenuDefaultItem(menu, kTrayCmdRestore, FALSE);
        } else if (IsIconic(h)) {
            AppendMenuW(menu, MF_STRING, kTrayCmdRestore, L"Restore MUISLink");
            AppendMenuW(menu, MF_STRING | (modalBlocked ? MF_GRAYED : MF_ENABLED), kTrayCmdMinimize, L"Minimize to tray");
            SetMenuDefaultItem(menu, kTrayCmdRestore, FALSE);
        } else {
            AppendMenuW(menu, MF_STRING | (modalBlocked ? MF_GRAYED : MF_ENABLED), kTrayCmdMinimize, L"Minimize to tray");
            SetMenuDefaultItem(menu, kTrayCmdMinimize, FALSE);
        }
        AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
        AppendMenuW(menu, MF_STRING, kTrayCmdStop, isSharing ? L"Stop sharing" : L"Stop session");
        AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
        AppendMenuW(menu, MF_STRING, kTrayCmdExit, L"Exit MUISLink");
        POINT pt = anchor;
        if (pt.x == 0 && pt.y == 0) GetCursorPos(&pt);
        const HWND popup = GetLastActivePopup(h);
        if (popup && IsWindowVisible(popup) && IsWindowEnabled(popup)) h = popup;
        SetForegroundWindow(h);
        const UINT cmd = static_cast<UINT>(TrackPopupMenuEx(
            menu, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON, pt.x, pt.y, h, nullptr));
        PostMessageW(h, WM_NULL, 0, 0);
        DestroyMenu(menu);
        return cmd;
    };
    ops.registerTaskbarMsg = []() -> UINT {
        return RegisterWindowMessageW(L"TaskbarCreated");
    };
#endif
    return ops;
}

struct TrayController {
    TrayOps ops;
    TrayCallbacks cb;
    HWND owner{};
    HICON icon{};
    UINT taskbarMsg = 0;
    bool added = false;
    bool hiddenToTray = false;
    bool menuOpen = false;
    bool sharingActive = false;
    bool controlActive = false;
    bool clipboardOn = false;

    std::wstring tooltip() const {
        std::wstring tip;
        if (sharingActive) {
            tip = controlActive ? L"MUISLink — Sharing (control" : L"MUISLink — Sharing (view only";
            if (clipboardOn) tip += L", clipboard";
            if (hiddenToTray) tip += L", in tray";
            tip += L")";
        } else if (clipboardOn) {
            tip = hiddenToTray ? L"MUISLink — Clipboard sync active (in tray)"
                               : L"MUISLink — Clipboard sync active";
        } else {
            tip = hiddenToTray ? L"MUISLink — Remote desktop (in tray)"
                               : L"MUISLink — Remote desktop";
        }
        if (tip.size() > 127) tip.resize(127);
        return tip;
    }

    bool attach(HWND h, HICON ico) {
        owner = h;
        icon = ico;
        if (!ops.addIcon) ops = defaultTrayOps();
        taskbarMsg = ops.registerTaskbarMsg ? ops.registerTaskbarMsg() : 0;
        added = owner && ops.addIcon && ops.addIcon(owner, kTrayIconId, icon, tooltip());
        return added;
    }

    void remove() {
        if (added && owner && ops.removeIcon) ops.removeIcon(owner, kTrayIconId);
        added = false;
        hiddenToTray = false;
        menuOpen = false;
    }

    void refreshTip() {
        if (added && owner && ops.modifyTip) ops.modifyTip(owner, kTrayIconId, tooltip());
    }

    void updateStatus(bool isSharing, bool isControl, bool isClipboard) {
        sharingActive = isSharing;
        controlActive = isSharing && isControl;
        clipboardOn = isClipboard;
        refreshTip();
    }

    bool minimizeToTray(bool modalBlocked) {
        if (!added || !owner || modalBlocked || menuOpen || !ops.hideWindow) return false;
        hiddenToTray = true;
        ops.hideWindow(owner);
        refreshTip();
        return true;
    }

    bool restoreFromTray() {
        if (!owner || !ops.restoreWindow) return false;
        hiddenToTray = false;
        ops.restoreWindow(owner);
        refreshTip();
        if (cb.onRestored) cb.onRestored();
        return true;
    }

    void onWindowRestored() {
        if (!hiddenToTray) return;
        hiddenToTray = false;
        refreshTip();
    }

    bool isTaskbarCreated(UINT msg) const {
        return taskbarMsg != 0 && msg == taskbarMsg;
    }

    void onTaskbarCreated() {
        if (!owner || !ops.addIcon) return;
        added = ops.addIcon(owner, kTrayIconId, icon, tooltip());
        if (!added && hiddenToTray) restoreFromTray();
    }

    void dispatchCommand(UINT cmd, bool modalBlocked) {
        switch (cmd) {
        case kTrayCmdRestore:
            restoreFromTray();
            break;
        case kTrayCmdMinimize:
            minimizeToTray(modalBlocked);
            break;
        case kTrayCmdStop:
            if (cb.onStop) cb.onStop();
            break;
        case kTrayCmdExit:
            remove();
            if (cb.onExit) cb.onExit();
            break;
        default:
            break;
        }
    }

    void handleCallback(WPARAM wp, LPARAM lp, bool modalBlocked) {
        const UINT evt = LOWORD(lp);
        if (evt == WM_LBUTTONUP || evt == WM_LBUTTONDBLCLK || evt == NIN_SELECT || evt == NIN_KEYSELECT) {
            restoreFromTray();
            return;
        }
        if (evt == WM_CONTEXTMENU) {
            if (!added || !owner || menuOpen || !ops.showPopupMenu) return;
            if (modalBlocked && hiddenToTray) restoreFromTray();
            const POINT anchor{ static_cast<short>(LOWORD(wp)), static_cast<short>(HIWORD(wp)) };
            menuOpen = true;
            if (cb.beforeMenu) cb.beforeMenu();
            const UINT cmd = ops.showPopupMenu(owner, anchor, hiddenToTray, sharingActive, modalBlocked);
            menuOpen = false;
            const bool blockedNow = cb.modalActive ? cb.modalActive() : modalBlocked;
            if (added && cmd) dispatchCommand(cmd, modalBlocked || blockedNow);
        }
    }
};
