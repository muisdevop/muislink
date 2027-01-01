#pragma once
#include <windows.h>
#ifndef MUISLINK_TEST
#include <wtsapi32.h>
#pragma comment(lib,"wtsapi32.lib")
#endif
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <cwchar>
#include <functional>
#include <string>
#include <string_view>
#include <vector>

inline constexpr UINT kClipPromptMsg = WM_APP + 7;
inline constexpr size_t kMaxBridgeCmdLen = 160;
inline constexpr size_t kMaxClipboardUtf16 = 16384;
inline constexpr size_t kMaxClipboardEncoded = 65536;
inline constexpr size_t kMaxClipboardUtf8 = kMaxClipboardUtf16 * 3;
inline constexpr wchar_t kClipWritePrefix[] = L"clipboard:write:";
inline constexpr size_t kClipWritePrefixLen = 16;
inline constexpr ULONGLONG kRemoteInputGuardMs = 1500;

inline WPARAM packClipTicketLo(uint64_t t) {
    return static_cast<WPARAM>(t & 0xFFFFFFFFull);
}

inline LPARAM packClipTicketHi(uint64_t t) {
    return static_cast<LPARAM>((t >> 32) & 0xFFFFFFFFull);
}

inline uint64_t unpackClipTicket(WPARAM w, LPARAM l) {
    return (static_cast<uint64_t>(static_cast<uint32_t>(l)) << 32) |
           static_cast<uint64_t>(static_cast<uint32_t>(w));
}

inline void wipeString(std::wstring& s) {
    if (!s.empty()) SecureZeroMemory(s.data(), s.size() * sizeof(wchar_t));
    s.clear();
    s.shrink_to_fit();
}

inline void wipeBytes(std::vector<uint8_t>& b) {
    if (!b.empty()) SecureZeroMemory(b.data(), b.size());
    b.clear();
    b.shrink_to_fit();
}

inline bool isAllowedBridgeMessage(const wchar_t* msg, size_t& outLen) {
    if (!msg) return false;
    if (wcsncmp(msg, kClipWritePrefix, kClipWritePrefixLen) == 0) {
        const size_t cap = kClipWritePrefixLen + kMaxClipboardEncoded;
        const size_t len = wcsnlen(msg, cap + 1);
        if (len > cap) return false;
        outLen = len;
        return true;
    }
    const size_t len = wcsnlen(msg, kMaxBridgeCmdLen + 1);
    if (len > kMaxBridgeCmdLen) return false;
    outLen = len;
    return true;
}

inline bool isJsWhitespace(wchar_t ch) {
    return ch == 0x0009 || ch == 0x000A || ch == 0x000B || ch == 0x000C || ch == 0x000D ||
           ch == 0x0020 || ch == 0x00A0 || ch == 0x1680 ||
           (ch >= 0x2000 && ch <= 0x200A) ||
           ch == 0x2028 || ch == 0x2029 || ch == 0x202F || ch == 0x205F ||
           ch == 0x3000 || ch == 0xFEFF;
}

inline bool isValidClipboardText(const std::wstring& text) {
    if (text.empty() || text.size() > kMaxClipboardUtf16) return false;
    bool hasNonSpace = false;
    for (size_t i = 0; i < text.size(); ++i) {
        const wchar_t ch = text[i];
        if (ch <= 0x0008 || ch == 0x000B || ch == 0x000C || (ch >= 0x000E && ch <= 0x001F) || ch == 0x007F)
            return false;
        if (ch >= 0xD800 && ch <= 0xDBFF) {
            if (i + 1 >= text.size()) return false;
            const wchar_t lo = text[i + 1];
            if (lo < 0xDC00 || lo > 0xDFFF) return false;
            hasNonSpace = true;
            ++i;
            continue;
        }
        if (ch >= 0xDC00 && ch <= 0xDFFF) return false;
        if (!isJsWhitespace(ch)) hasNonSpace = true;
    }
    return hasNonSpace;
}

inline bool encodeBase64Utf8(const std::wstring& text, std::wstring& out) {
    wipeString(out);
    if (!isValidClipboardText(text)) return false;
    const int utf8Len = WideCharToMultiByte(
        CP_UTF8, WC_ERR_INVALID_CHARS, text.data(), static_cast<int>(text.size()), nullptr, 0, nullptr, nullptr);
    if (utf8Len <= 0 || static_cast<size_t>(utf8Len) > kMaxClipboardUtf8) return false;
    std::vector<uint8_t> utf8(static_cast<size_t>(utf8Len));
    if (WideCharToMultiByte(
            CP_UTF8, WC_ERR_INVALID_CHARS, text.data(), static_cast<int>(text.size()),
            reinterpret_cast<char*>(utf8.data()), utf8Len, nullptr, nullptr) != utf8Len) {
        wipeBytes(utf8);
        return false;
    }
    static constexpr wchar_t kAlphabet[] = L"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const size_t encodedLen = ((utf8.size() + 2) / 3) * 4;
    if (encodedLen == 0 || encodedLen > kMaxClipboardEncoded) {
        wipeBytes(utf8);
        return false;
    }
    out.reserve(encodedLen);
    for (size_t i = 0; i < utf8.size(); i += 3) {
        const uint32_t b0 = utf8[i];
        const bool has1 = (i + 1 < utf8.size());
        const bool has2 = (i + 2 < utf8.size());
        const uint32_t b1 = has1 ? utf8[i + 1] : 0;
        const uint32_t b2 = has2 ? utf8[i + 2] : 0;
        const uint32_t triple = (b0 << 16) | (b1 << 8) | b2;
        out.push_back(kAlphabet[(triple >> 18) & 0x3F]);
        out.push_back(kAlphabet[(triple >> 12) & 0x3F]);
        out.push_back(has1 ? kAlphabet[(triple >> 6) & 0x3F] : L'=');
        out.push_back(has2 ? kAlphabet[triple & 0x3F] : L'=');
    }
    wipeBytes(utf8);
    return true;
}

inline int base64Value(wchar_t ch) {
    if (ch >= L'A' && ch <= L'Z') return ch - L'A';
    if (ch >= L'a' && ch <= L'z') return ch - L'a' + 26;
    if (ch >= L'0' && ch <= L'9') return ch - L'0' + 52;
    if (ch == L'+') return 62;
    if (ch == L'/') return 63;
    return -1;
}

inline bool decodeBase64Utf8(std::wstring_view b64, std::wstring& out) {
    wipeString(out);
    if (b64.empty() || b64.size() > kMaxClipboardEncoded || (b64.size() % 4) != 0) return false;
    const size_t groups = b64.size() / 4;
    std::vector<uint8_t> utf8;
    utf8.reserve(groups * 3);
    for (size_t g = 0; g < groups; ++g) {
        const wchar_t c0 = b64[g * 4 + 0];
        const wchar_t c1 = b64[g * 4 + 1];
        const wchar_t c2 = b64[g * 4 + 2];
        const wchar_t c3 = b64[g * 4 + 3];
        const int v0 = base64Value(c0);
        const int v1 = base64Value(c1);
        if (v0 < 0 || v1 < 0) { wipeBytes(utf8); return false; }
        const bool lastGroup = (g + 1 == groups);
        if (c2 == L'=') {
            if (!lastGroup || c3 != L'=' || (v1 & 0x0F) != 0) { wipeBytes(utf8); return false; }
            utf8.push_back(static_cast<uint8_t>((v0 << 2) | (v1 >> 4)));
        } else {
            const int v2 = base64Value(c2);
            if (v2 < 0) { wipeBytes(utf8); return false; }
            if (c3 == L'=') {
                if (!lastGroup || (v2 & 0x03) != 0) { wipeBytes(utf8); return false; }
                utf8.push_back(static_cast<uint8_t>((v0 << 2) | (v1 >> 4)));
                utf8.push_back(static_cast<uint8_t>(((v1 & 0x0F) << 4) | (v2 >> 2)));
            } else {
                const int v3 = base64Value(c3);
                if (v3 < 0) { wipeBytes(utf8); return false; }
                utf8.push_back(static_cast<uint8_t>((v0 << 2) | (v1 >> 4)));
                utf8.push_back(static_cast<uint8_t>(((v1 & 0x0F) << 4) | (v2 >> 2)));
                utf8.push_back(static_cast<uint8_t>(((v2 & 0x03) << 6) | v3));
            }
        }
        if (utf8.size() > kMaxClipboardUtf8) { wipeBytes(utf8); return false; }
    }
    if (utf8.empty()) { wipeBytes(utf8); return false; }
    const int wideLen = MultiByteToWideChar(
        CP_UTF8, MB_ERR_INVALID_CHARS, reinterpret_cast<const char*>(utf8.data()),
        static_cast<int>(utf8.size()), nullptr, 0);
    if (wideLen <= 0 || static_cast<size_t>(wideLen) > kMaxClipboardUtf16) {
        wipeBytes(utf8);
        return false;
    }
    out.resize(static_cast<size_t>(wideLen));
    if (MultiByteToWideChar(
            CP_UTF8, MB_ERR_INVALID_CHARS, reinterpret_cast<const char*>(utf8.data()),
            static_cast<int>(utf8.size()), out.data(), wideLen) != wideLen) {
        wipeBytes(utf8);
        wipeString(out);
        return false;
    }
    wipeBytes(utf8);
    if (!isValidClipboardText(out)) {
        wipeString(out);
        return false;
    }
    return true;
}

enum class ClipPhase { Off, VerifyingEnable, Prompting, Enabled };
enum class ClipReadResult { Ok, NoText, BusyOrFailed };

struct SyntheticClipboard {
    std::wstring text;
    bool hasText = false;
    bool listening = false;
    DWORD seq = 1;
    bool failAdd = false;
    bool failWrite = false;
    bool consentApprove = true;

    void setExternal(const std::wstring& t, bool textFormat = true) {
        text = textFormat ? t : std::wstring{};
        hasText = textFormat;
        ++seq;
    }
};

#ifndef MUISLINK_TEST
struct NativeClipConsent {
    static inline HHOOK hook = nullptr;
    static inline HWND dialog = nullptr;
    static inline HWND ownerWin = nullptr;
    static inline bool cancelled = false;

    static LRESULT CALLBACK cbtProc(int code, WPARAM wp, LPARAM lp) {
        if (code == HCBT_ACTIVATE && !dialog) {
            HWND h = reinterpret_cast<HWND>(wp);
            wchar_t cls[16]{};
            if (GetWindow(h, GW_OWNER) == ownerWin && GetClassNameW(h, cls, 16) && wcscmp(cls, L"#32770") == 0 && GetDlgItem(h, IDNO) != nullptr) {
                dialog = h;
                if (cancelled) {
                    PostMessageW(dialog, WM_COMMAND, MAKEWPARAM(IDNO, BN_CLICKED),
                        reinterpret_cast<LPARAM>(GetDlgItem(dialog, IDNO)));
                }
            }
        }
        return CallNextHookEx(hook, code, wp, lp);
    }

    static bool ask(HWND owner) {
        dialog = nullptr;
        ownerWin = owner;
        cancelled = false;
        hook = SetWindowsHookExW(WH_CBT, cbtProc, nullptr, GetCurrentThreadId());
        if (!hook) { ownerWin = nullptr; return false; }
        const int res = MessageBoxW(
            owner,
            L"Allow plain-text clipboard synchronization for this live session?\n\n"
            L"Text you copy after enabling will be sent to the connected peer, and plain text copied by the peer will replace this PC's clipboard.\n\n"
            L"Only enable with someone you trust. Nothing already on your clipboard is sent automatically, and nothing is pasted automatically. Revoke anytime in MUISLink or by ending the session.",
            L"MUISLink — confirm clipboard sync",
            MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SETFOREGROUND);
        if (hook) {
            UnhookWindowsHookEx(hook);
            hook = nullptr;
        }
        dialog = nullptr;
        ownerWin = nullptr;
        return !cancelled && res == IDYES;
    }

    static void cancel() {
        cancelled = true;
        if (!ownerWin) return;
        if (!dialog || !IsWindow(dialog)) {
            EnumThreadWindows(GetCurrentThreadId(), [](HWND h, LPARAM) -> BOOL {
                wchar_t cls[16]{};
                if (GetWindow(h, GW_OWNER) != ownerWin || !GetClassNameW(h, cls, 16) ||
                    wcscmp(cls, L"#32770") || !GetDlgItem(h, IDNO)) return TRUE;
                dialog = h;
                return FALSE;
            }, 0);
        }
        if (dialog && GetWindow(dialog, GW_OWNER) == ownerWin) {
            PostMessageW(dialog, WM_COMMAND, MAKEWPARAM(IDNO, BN_CLICKED),
                reinterpret_cast<LPARAM>(GetDlgItem(dialog, IDNO)));
        }
    }
};

inline ClipReadResult readWin32Clipboard(HWND owner, std::wstring& out) {
    wipeString(out);
    if (!IsClipboardFormatAvailable(CF_UNICODETEXT)) return ClipReadResult::NoText;
    bool opened = false;
    for (int attempt = 0; attempt < 3; ++attempt) {
        if (OpenClipboard(owner)) { opened = true; break; }
        Sleep(5);
    }
    if (!opened) return ClipReadResult::BusyOrFailed;
    HANDLE h = GetClipboardData(CF_UNICODETEXT);
    if (!h) {
        CloseClipboard();
        return ClipReadResult::NoText;
    }
    const SIZE_T bytes = GlobalSize(h);
    const auto* ptr = static_cast<const wchar_t*>(GlobalLock(h));
    if (!ptr || bytes < sizeof(wchar_t)) {
        if (ptr) GlobalUnlock(h);
        CloseClipboard();
        return ClipReadResult::NoText;
    }
    const size_t maxChars = static_cast<size_t>(bytes / sizeof(wchar_t));
    const size_t scanLimit = std::min<size_t>(maxChars, kMaxClipboardUtf16 + 1);
    const size_t len = wcsnlen(ptr, scanLimit);
    const bool validBounds = (len < maxChars) && (len <= kMaxClipboardUtf16);
    if (validBounds) out.assign(ptr, len);
    GlobalUnlock(h);
    CloseClipboard();
    return validBounds ? ClipReadResult::Ok : ClipReadResult::NoText;
}

inline bool writeWin32Clipboard(HWND owner, const std::wstring& text, DWORD& outSeq) {
    if (!isValidClipboardText(text)) return false;
    const size_t bytes = (text.size() + 1) * sizeof(wchar_t);
    HGLOBAL mem = GlobalAlloc(GMEM_MOVEABLE, bytes);
    if (!mem) return false;
    auto* dst = static_cast<wchar_t*>(GlobalLock(mem));
    if (!dst) {
        GlobalFree(mem);
        return false;
    }
    memcpy(dst, text.data(), text.size() * sizeof(wchar_t));
    dst[text.size()] = L'\0';
    GlobalUnlock(mem);
    bool opened = false;
    for (int attempt = 0; attempt < 5; ++attempt) {
        if (OpenClipboard(owner)) { opened = true; break; }
        Sleep(5);
    }
    if (!opened) {
        GlobalFree(mem);
        return false;
    }
    if (!EmptyClipboard() || !SetClipboardData(CF_UNICODETEXT, mem)) {
        CloseClipboard();
        GlobalFree(mem);
        return false;
    }
    outSeq = GetClipboardSequenceNumber();
    CloseClipboard();
    return true;
}
#endif

struct ClipboardOps {
    std::function<void(const std::wstring&)> sendMessage;
    std::function<bool(const std::wstring&, std::function<void(bool ok, const std::wstring& result)>)> evalScript;
    std::function<bool(uint64_t ticket)> postPrompt;
    std::function<bool()> askConsent;
    std::function<void()> cancelConsent;
    std::function<bool()> addListener;
    std::function<void()> removeListener;
    std::function<DWORD()> sequenceNumber;
    std::function<ClipReadResult(std::wstring& out)> readText;
    std::function<bool(const std::wstring& text, DWORD& outSeq)> writeText;
    std::function<bool()> ensureLockNotification;
    std::function<bool()> isAtHome;
    std::function<bool()> isOtherModalActive;
    std::function<bool()> isHostSharing;
    std::function<bool()> isHostControl;
    std::function<bool()> isRemoteMouseHeld;
    std::function<unsigned()> hostGeneration;
    std::function<bool()> isHostLayoutValid;
    std::function<void()> releaseMouse;
    std::function<void()> ensureVisibleForPrompt;
    std::function<void()> onStateChanged;
    std::function<ULONGLONG()> nowMs;
};

struct ClipboardController {
    ClipboardOps ops;
    ClipPhase phase = ClipPhase::Off;
    uint64_t epoch = 0;
    uint64_t bindTicket = 0;
    bool listening = false;
    bool workstationLocked = false;
    bool consentModalOpen = false;
    bool writingNow = false;
    bool boundHost = false;
    unsigned boundGen = 0;
    bool hasRemoteInput = false;
    ULONGLONG lastRemoteInput = 0;
    DWORD lastObservedSeq = 0;
    DWORD lastWrittenSeq = 0;
    bool hasLastWritten = false;
    std::wstring lastWrittenText;
    bool readInFlight = false;
    bool readPending = false;
    bool writeInFlight = false;
    bool hasPendingWrite = false;
    std::wstring pendingWrite;
    std::wstring activeWriteText;

    ~ClipboardController() { clearSensitive(); }

    void noteRemoteInput() {
        lastRemoteInput = ops.nowMs ? ops.nowMs() : GetTickCount64();
        hasRemoteInput = true;
    }

    bool isRecentRemoteInput() const {
        if (!hasRemoteInput) return false;
        const ULONGLONG now = ops.nowMs ? ops.nowMs() : GetTickCount64();
        return now >= lastRemoteInput && (now - lastRemoteInput) < kRemoteInputGuardMs;
    }

    bool inputSuspended() const {
        return phase == ClipPhase::VerifyingEnable || phase == ClipPhase::Prompting || consentModalOpen;
    }

    bool isEnabled() const {
        return phase == ClipPhase::Enabled;
    }

    bool isPrompting() const {
        return phase == ClipPhase::Prompting;
    }

    void clearSensitive() {
        wipeString(lastWrittenText);
        wipeString(pendingWrite);
        wipeString(activeWriteText);
        hasLastWritten = false;
        hasPendingWrite = false;
        writeInFlight = false;
        readInFlight = false;
        readPending = false;
        lastObservedSeq = 0;
        lastWrittenSeq = 0;
        boundHost = false;
        boundGen = 0;
        bindTicket = 0;
    }

    void teardownLocal(bool clearJsBind) {
        ++epoch;
        if (listening) {
            if (ops.removeListener) ops.removeListener();
            listening = false;
        }
        if ((phase == ClipPhase::Prompting || consentModalOpen) && ops.cancelConsent) ops.cancelConsent();
        phase = ClipPhase::Off;
        clearSensitive();
        if (clearJsBind && ops.isAtHome && ops.isAtHome() && ops.evalScript) {
            ops.evalScript(L"delete window.__muisClipBind;", nullptr);
        }
        if (ops.onStateChanged) ops.onStateChanged();
    }

    void onDisable() {
        teardownLocal(true);
        if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
    }

    void revoke(bool notify) {
        const bool wasActive = (phase != ClipPhase::Off || listening);
        teardownLocal(notify);
        if (notify && wasActive && ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
    }

    void failError() {
        teardownLocal(true);
        if (ops.sendMessage) ops.sendMessage(L"clipboard:error");
    }

    void onLockChange(bool locked) {
        workstationLocked = locked;
        if (locked) revoke(true);
    }

    void onSuspend() {
        revoke(true);
    }

    bool hostBindingStillValid() const {
        const bool sharingNow = ops.isHostSharing && ops.isHostSharing();
        if (!boundHost) return !sharingNow;
        return sharingNow &&
               (!ops.hostGeneration || ops.hostGeneration() == boundGen) &&
               (!ops.isHostLayoutValid || ops.isHostLayoutValid());
    }

    std::wstring sessionAllowanceScript() const {
        return L"(()=>{if(window.muislinkActive!==true||typeof current!=='object'||current?.state!=='live'||"
               L"window.__muisClipBind?.ticket!==" + std::to_wstring(bindTicket) +
               L"||window.__muisClipBind.session!==current)return '';"
               L"if(typeof window.muislinkClipboardAllowed==='function'&&window.muislinkClipboardAllowed()===true)return 'allow';"
               L"if((typeof window.muislinkClipboardRequested==='function'&&window.muislinkClipboardRequested()===true)||"
               L"document.querySelector('#commPanel .commClipboard button')?.getAttribute('aria-pressed')==='true')return 'wait';"
               L"return '';})()";
    }

    void onEnable() {
        if (phase != ClipPhase::Off) return;
        const bool homeOk = ops.isAtHome && ops.isAtHome();
        const bool otherModal = ops.isOtherModalActive && ops.isOtherModalActive();
        if (!homeOk || workstationLocked || otherModal || consentModalOpen || !ops.evalScript) {
            if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
            return;
        }
        const bool wasSharing = ops.isHostSharing && ops.isHostSharing();
        const bool wasControl = wasSharing && ops.isHostControl && ops.isHostControl();
        const bool remoteHeld = ops.isRemoteMouseHeld && ops.isRemoteMouseHeld();
        if (wasControl && (isRecentRemoteInput() || remoteHeld)) {
            if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
            return;
        }
        if (!ops.ensureLockNotification || !ops.ensureLockNotification()) { failError(); return; }
        if (workstationLocked || phase != ClipPhase::Off) return;
        const uint64_t ticket = ++epoch;
        const unsigned hostGen = ops.hostGeneration ? ops.hostGeneration() : 0;
        phase = ClipPhase::VerifyingEnable;
        if (ops.releaseMouse) ops.releaseMouse();
        if (ops.onStateChanged) ops.onStateChanged();
        const std::wstring script =
            L"(()=>{if(window.muislinkActive!==true||typeof current!=='object'||current?.state!=='live')return '';"
            L"if(typeof window.muislinkClipboardRequested!=='function'||window.muislinkClipboardRequested()!==true)return '';"
            L"const role=current.host===true?'host':current.host===false?'viewer':'';"
            L"if(!role)return '';"
            L"window.__muisClipBind={ticket:" + std::to_wstring(ticket) + L",session:current,host:current.host};"
            L"return role;})()";
        const bool submitted = ops.evalScript(script, [this, ticket, wasSharing, wasControl, hostGen](bool ok, const std::wstring& res) {
            if (ticket != epoch || phase != ClipPhase::VerifyingEnable) return;
            const bool homeNow = ops.isAtHome && ops.isAtHome();
            const bool modalNow = ops.isOtherModalActive && ops.isOtherModalActive();
            if (!ok || !homeNow || workstationLocked || modalNow || consentModalOpen) {
                teardownLocal(true);
                if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
                return;
            }
            if (res == L"\"host\"") {
                const bool sharingNow = ops.isHostSharing && ops.isHostSharing();
                const bool controlNow = sharingNow && ops.isHostControl && ops.isHostControl();
                const bool heldNow = ops.isRemoteMouseHeld && ops.isRemoteMouseHeld();
                const bool genOk = !ops.hostGeneration || ops.hostGeneration() == hostGen;
                const bool layoutOk = !ops.isHostLayoutValid || ops.isHostLayoutValid();
                if (!wasSharing || !sharingNow || controlNow != wasControl || !genOk || !layoutOk ||
                    (controlNow && (isRecentRemoteInput() || heldNow))) {
                    teardownLocal(true);
                    if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
                    return;
                }
                boundHost = true;
                boundGen = hostGen;
            } else if (res == L"\"viewer\"") {
                const bool sharingNow = ops.isHostSharing && ops.isHostSharing();
                if (wasSharing || sharingNow) {
                    teardownLocal(true);
                    if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
                    return;
                }
                boundHost = false;
                boundGen = 0;
            } else {
                teardownLocal(true);
                if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
                return;
            }
            bindTicket = ticket;
            phase = ClipPhase::Prompting;
            if (ops.onStateChanged) ops.onStateChanged();
            if (!ops.postPrompt || !ops.postPrompt(ticket)) {
                teardownLocal(true);
                if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
            }
        });
        if (!submitted) {
            teardownLocal(false);
            if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
        }
    }

    void onPromptMessage(uint64_t ticket) {
        if (ticket != epoch || phase != ClipPhase::Prompting) return;
        const bool homeNow = ops.isAtHome && ops.isAtHome();
        const bool modalNow = ops.isOtherModalActive && ops.isOtherModalActive();
        if (!homeNow || workstationLocked || modalNow || consentModalOpen || !hostBindingStillValid()) {
            teardownLocal(true);
            if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
            return;
        }
        if (ops.ensureVisibleForPrompt) ops.ensureVisibleForPrompt();
        if (ticket != epoch || phase != ClipPhase::Prompting) return;
        if (workstationLocked || (ops.isOtherModalActive && ops.isOtherModalActive()) || !hostBindingStillValid()) { revoke(true); return; }
        if (ops.releaseMouse) ops.releaseMouse();
        consentModalOpen = true;
        const bool accepted = ops.askConsent ? ops.askConsent() : false;
        consentModalOpen = false;
        if (ticket != epoch || phase != ClipPhase::Prompting) return;
        if (!accepted || !(ops.isAtHome && ops.isAtHome()) || workstationLocked || !hostBindingStillValid() || !ops.evalScript) {
            teardownLocal(true);
            if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
            return;
        }
        const std::wstring recheck =
            L"(()=>window.muislinkActive===true&&typeof current==='object'&&current?.state==='live'&&"
            L"window.__muisClipBind?.ticket===" + std::to_wstring(bindTicket) +
            L"&&window.__muisClipBind.session===current&&"
            L"typeof window.muislinkClipboardRequested==='function'&&window.muislinkClipboardRequested()===true)()";
        const bool submitted = ops.evalScript(recheck, [this, ticket](bool ok, const std::wstring& res) {
            if (ticket != epoch || phase != ClipPhase::Prompting) return;
            if (!ok || res != L"true" || !(ops.isAtHome && ops.isAtHome()) || workstationLocked || !hostBindingStillValid()) {
                teardownLocal(true);
                if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
                return;
            }
            if (!ops.addListener || !ops.addListener()) {
                failError();
                return;
            }
            listening = true;
            lastObservedSeq = ops.sequenceNumber ? ops.sequenceNumber() : 0;
            phase = ClipPhase::Enabled;
            if (ops.onStateChanged) ops.onStateChanged();
            if (ops.sendMessage) ops.sendMessage(L"clipboard:enabled");
        });
        if (!submitted) {
            teardownLocal(true);
            if (ops.sendMessage) ops.sendMessage(L"clipboard:disabled");
        }
    }

    void onClipboardUpdate() {
        if (writingNow || phase != ClipPhase::Enabled || !listening) return;
        if (!(ops.isAtHome && ops.isAtHome()) || workstationLocked || !hostBindingStillValid()) {
            revoke(true);
            return;
        }
        const DWORD seq = ops.sequenceNumber ? ops.sequenceNumber() : 0;
        if (seq == lastObservedSeq) return;
        lastObservedSeq = seq;
        if (hasLastWritten && seq == lastWrittenSeq) return;
        if (readInFlight) {
            readPending = true;
            return;
        }
        beginVerifiedRead(epoch);
    }

    void beginVerifiedRead(uint64_t ticket) {
        if (!ops.evalScript) { failError(); return; }
        readInFlight = true;
        readPending = false;
        const bool submitted = ops.evalScript(sessionAllowanceScript(), [this, ticket](bool ok, const std::wstring& res) {
            if (ticket != epoch || phase != ClipPhase::Enabled) return;
            readInFlight = false;
            if (!ok) { failError(); return; }
            if (!(ops.isAtHome && ops.isAtHome()) || workstationLocked || !hostBindingStillValid()) {
                revoke(true);
                return;
            }
            if (res == L"\"wait\"") {
                // Discard this event. A distinct notification needs its own permission check.
                if (readPending) beginVerifiedRead(ticket);
                return;
            }
            if (res != L"\"allow\"") {
                revoke(true);
                return;
            }
            const DWORD curSeq = ops.sequenceNumber ? ops.sequenceNumber() : 0;
            lastObservedSeq = curSeq;
            if (!(hasLastWritten && curSeq == lastWrittenSeq)) {
                std::wstring text;
                const ClipReadResult rr = ops.readText ? ops.readText(text) : ClipReadResult::NoText;
                if (rr == ClipReadResult::Ok) {
                    if (isValidClipboardText(text)) {
                        if (!(hasLastWritten && text == lastWrittenText)) {
                            hasLastWritten = false;
                            wipeString(lastWrittenText);
                            std::wstring b64;
                            if (encodeBase64Utf8(text, b64) && ops.sendMessage) {
                                std::wstring msg = L"clipboard:changed:";
                                msg += b64;
                                ops.sendMessage(msg);
                                wipeString(msg);
                            }
                            wipeString(b64);
                        }
                    } else {
                        hasLastWritten = false;
                        wipeString(lastWrittenText);
                    }
                    wipeString(text);
                } else if (rr == ClipReadResult::NoText) {
                    hasLastWritten = false;
                    wipeString(lastWrittenText);
                }
            }
            if (readPending) {
                readPending = false;
                onClipboardUpdate();
            }
        });
        if (!submitted) failError();
    }

    void onWrite(std::wstring_view encoded) {
        if (phase != ClipPhase::Enabled || !listening) return;
        if (!(ops.isAtHome && ops.isAtHome()) || workstationLocked || !hostBindingStillValid()) {
            revoke(true);
            return;
        }
        std::wstring decoded;
        if (!decodeBase64Utf8(encoded, decoded)) return;
        wipeString(pendingWrite);
        pendingWrite = std::move(decoded);
        hasPendingWrite = true;
        if (!writeInFlight) beginVerifiedWrite(epoch);
    }

    void beginVerifiedWrite(uint64_t ticket) {
        if (!hasPendingWrite) return;
        if (!ops.evalScript) { failError(); return; }
        writeInFlight = true;
        wipeString(activeWriteText);
        activeWriteText = std::move(pendingWrite);
        pendingWrite.clear();
        hasPendingWrite = false;
        const bool submitted = ops.evalScript(sessionAllowanceScript(), [this, ticket](bool ok, const std::wstring& res) {
            if (ticket != epoch || phase != ClipPhase::Enabled) return;
            writeInFlight = false;
            if (!ok) { failError(); return; }
            if (!(ops.isAtHome && ops.isAtHome()) || workstationLocked || !hostBindingStillValid()) {
                revoke(true);
                return;
            }
            if (res == L"\"wait\"") {
                wipeString(activeWriteText);
                if (hasPendingWrite) beginVerifiedWrite(ticket);
                return;
            }
            if (res != L"\"allow\"") {
                revoke(true);
                return;
            }
            if (hasPendingWrite) {
                wipeString(activeWriteText);
                beginVerifiedWrite(ticket);
                return;
            }
            wipeString(lastWrittenText);
            lastWrittenText = activeWriteText;
            hasLastWritten = true;
            DWORD writtenSeq = 0;
            writingNow = true;
            const bool wrote = ops.writeText && ops.writeText(activeWriteText, writtenSeq);
            writingNow = false;
            wipeString(activeWriteText);
            if (ticket != epoch || phase != ClipPhase::Enabled) return;
            if (!wrote) {
                failError();
                return;
            }
            lastWrittenSeq = writtenSeq;
            lastObservedSeq = writtenSeq;
            if (hasPendingWrite) beginVerifiedWrite(ticket);
        });
        if (!submitted) failError();
    }
};
