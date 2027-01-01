'use strict';
// node tests/windows-clipboard.cjs — isolated temp builds, synthetic clipboard & tray only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('../.tools/browser/node_modules/playwright-core');

const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

function findVcvars64() {
  const candidates = [];
  if (process.env.MUISLINK_VCVARS) candidates.push(process.env.MUISLINK_VCVARS);
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const vswhere = path.join(pf86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (fs.existsSync(vswhere)) {
    try {
      const install = execFileSync(
        vswhere,
        ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'],
        { encoding: 'utf8', windowsHide: true }
      ).trim();
      if (install) candidates.push(path.join(install, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat'));
    } catch {}
  }
  for (const year of ['2022', '2019']) {
    for (const ed of ['BuildTools', 'Community', 'Professional', 'Enterprise']) {
      candidates.push(path.join(pf86, 'Microsoft Visual Studio', year, ed, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat'));
      candidates.push(path.join('C:\\Program Files', 'Microsoft Visual Studio', year, ed, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat'));
    }
  }
  for (const p of candidates) if (p && fs.existsSync(p)) return p;
  throw new Error('Could not locate Visual Studio vcvars64.bat');
}

function runStaticChecks() {
  const mainCpp = read('desktop/main.cpp');
  const clipH = read('desktop/clipboard.h');
  const trayH = read('desktop/tray.h');
  const commJs = read('client/communication.js');
  const appJs = read('client/app.js');
  const nativeAll = mainCpp + '\n' + clipH + '\n' + trayH;

  // Protocol message parity between JS and native.
  for (const tok of [
    'clipboard:enable', 'clipboard:disable', 'clipboard:write:',
    'clipboard:ready', 'clipboard:enabled', 'clipboard:disabled',
    'clipboard:changed:', 'clipboard:error'
  ]) {
    assert.ok(nativeAll.includes(tok), 'Missing native token: ' + tok);
  }
  for (const tok of ['clipboard:ready', 'clipboard:enabled', 'clipboard:disabled', 'clipboard:changed:', 'clipboard:error']) {
    assert.ok(commJs.includes(tok), 'Missing JS token: ' + tok);
  }
  for (const tok of ['muislinkClipboardRequested', 'muislinkClipboardAllowed']) {
    assert.ok(commJs.includes(tok), 'Missing JS global: ' + tok);
    assert.ok(clipH.includes(tok), 'Missing native check for: ' + tok);
  }
  assert.ok(appJs.includes('window.muislinkActive='), 'Missing window.muislinkActive in app.js');
  assert.ok(appJs.includes('window.muislinkStop='), 'Missing window.muislinkStop in app.js');
  assert.ok(mainCpp.includes('window.muislinkStop?.();'), 'Tray stop must invoke window.muislinkStop');
  assert.ok(commJs.includes("setAttribute('aria-pressed',String(b.on))"), 'Missing aria-pressed state in communication.js');

  // Bounds and 160-character cap preservation.
  assert.ok(clipH.includes('kMaxBridgeCmdLen = 160'));
  assert.ok(clipH.includes('kMaxClipboardUtf16 = 16384'));
  assert.ok(clipH.includes('kMaxClipboardEncoded = 65536'));
  assert.ok(mainCpp.includes('isAllowedBridgeMessage(msg,msgLen)'));
  assert.ok(!mainCpp.includes('wcslen(msg)<=160'), 'Old unbounded wcslen bridge check still present');

  // Event-driven Win32 notifications and lock/suspend revocation; no clipboard polling timers.
  for (const sym of [
    'AddClipboardFormatListener', 'RemoveClipboardFormatListener', 'WM_CLIPBOARDUPDATE',
    'WTSRegisterSessionNotification', 'WTSUnRegisterSessionNotification',
    'WM_WTSSESSION_CHANGE', 'WTS_SESSION_LOCK', 'WM_POWERBROADCAST', 'PBT_APMSUSPEND'
  ]) {
    assert.ok(nativeAll.includes(sym), 'Missing Win32 notification symbol: ' + sym);
  }
  assert.ok(!clipH.includes('SetTimer'), 'Clipboard must not poll with SetTimer');
  assert.equal((mainCpp.match(/SetTimer\(/g) || []).length, 2, 'Host watchdog and bounded exit only');
  assert.ok(mainCpp.includes('SetTimer(win,3,750,nullptr)') && mainCpp.includes('KillTimer(win,3)'));
  assert.ok(mainCpp.includes('tray.cb.beforeMenu=releaseMouse') && mainCpp.includes('tray.cb.modalActive=isModalBlocked'));
  assert.ok(mainCpp.includes('saveOp!=nullptr||saveDialog!=nullptr'));
  const approval = mainCpp.split('if(msg==L"tray:approval"){')[1].split('}')[0];
  assert.match(approval, /IsIconic\(win\).*restoreFromTray\(\)/);
  assert.doesNotMatch(approval, /consent\(|sharing=|control=|onEnable\(/);
  assert.ok(read('desktop/build.cmd').includes('wtsapi32.lib'));

  // Existing safety controls preserved.
  assert.ok(mainCpp.includes('L"MUISLinkStop"'), 'Sharing banner must be preserved');
  assert.ok(mainCpp.includes('RegisterHotKey(win,1,MOD_CONTROL|MOD_ALT|MOD_NOREPEAT,VK_END)'), 'Ctrl+Alt+End emergency stop must be preserved');
  assert.ok(mainCpp.includes('clip.inputSuspended()'), 'Remote input must suspend during clipboard prompts');
  assert.ok(mainCpp.includes('if(!sharing||!control||isModalBlocked())return;'), 'Remote input must suspend during all native modals and tray menu');
  assert.ok(mainCpp.includes('clip.noteRemoteInput()'), 'Remote input timestamps must be tracked');
  assert.ok(mainCpp.includes('add_NavigationCompleted'), 'NavigationCompleted must emit clipboard:ready');
  assert.ok(mainCpp.includes('tray.remove()'), 'Tray icon must be removed on exit/destroy');
  assert.ok(mainCpp.includes('kTrayCmdMinimize'), 'Window system menu minimize-to-tray must be wired');

  // No clipboard logging or persistence.
  for (const bad of ['ofstream', 'fopen', 'CreateFileW', 'RegSetValue', 'OutputDebugString']) {
    assert.ok(!clipH.includes(bad), 'Unexpected persistence/logging API in clipboard.h: ' + bad);
  }

  // Test mode isolation: real Win32 clipboard/shell APIs must live only under #ifndef MUISLINK_TEST / #else.
  const mainTestBlock = mainCpp.slice(mainCpp.indexOf('#ifdef MUISLINK_TEST'), mainCpp.lastIndexOf('#endif'));
  const mainTestOnly = mainTestBlock.slice(0, mainTestBlock.indexOf('#else'));
  for (const forbidden of ['OpenClipboard', 'AddClipboardFormatListener', 'WTSRegisterSessionNotification', 'GetClipboardSequenceNumber', 'NativeClipConsent']) {
    assert.ok(!mainTestOnly.includes(forbidden), 'MUISLINK_TEST branch in main.cpp must not call ' + forbidden);
  }
  const trayTestBlock = trayH.slice(trayH.indexOf('#ifdef MUISLINK_TEST'), trayH.indexOf('#else'));
  for (const forbidden of ['Shell_NotifyIconW', 'TrackPopupMenuEx', 'ShowWindow']) {
    assert.ok(!trayTestBlock.includes(forbidden), 'MUISLINK_TEST branch in tray.h must not call ' + forbidden);
  }
  assert.ok(clipH.includes('#ifndef MUISLINK_TEST') && clipH.includes('struct SyntheticClipboard'));
  console.log('PASS static protocol parity, bounds, notification, and MUISLINK_TEST isolation checks');
}

const cppHarness = String.raw`
#include <windows.h>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <iostream>
#include <queue>
#include <string>
#include <vector>

#include "tray.h"
#include "clipboard.h"

static void check(bool cond, const char* msg) {
    if (!cond) {
        std::fprintf(stderr, "FAIL: %s\n", msg);
        std::exit(1);
    }
}

static std::string toUtf8(const std::wstring& w) {
    if (w.empty()) return {};
    int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
    std::string out(static_cast<size_t>(n), '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), out.data(), n, nullptr, nullptr);
    return out;
}

static void testBridgeLimits() {
    size_t len = 0;
    check(!isAllowedBridgeMessage(nullptr, len), "null bridge message rejected");
    std::wstring ok160(160, L'a');
    check(isAllowedBridgeMessage(ok160.c_str(), len) && len == 160, "160-char cmd allowed");
    std::wstring bad161(161, L'a');
    check(!isAllowedBridgeMessage(bad161.c_str(), len), "161-char non-write cmd rejected");
    std::wstring okWrite = std::wstring(kClipWritePrefix) + std::wstring(kMaxClipboardEncoded, L'A');
    check(isAllowedBridgeMessage(okWrite.c_str(), len) && len == kClipWritePrefixLen + kMaxClipboardEncoded, "max clipboard:write allowed");
    std::wstring badWrite = okWrite + L'A';
    check(!isAllowedBridgeMessage(badWrite.c_str(), len), "oversized clipboard:write rejected");
}

static void testUnicodeAndBase64() {
    std::wstring b64, dec;
    // Valid ASCII, tabs, CRLF/LF preservation, emoji surrogate pair.
    const std::wstring sample = L"Hello\r\n\tWorld\n\xD83C\xDF0D";
    check(isValidClipboardText(sample), "valid sample text");
    check(encodeBase64Utf8(sample, b64), "encode sample");
    check(decodeBase64Utf8(b64, dec) && dec == sample, "round-trip sample preserving CRLF and emoji");

    // Max 16384 3-byte BMP chars -> exact 65536 base64 chars.
    std::wstring maxBmp(16384, static_cast<wchar_t>(0x6587));
    check(encodeBase64Utf8(maxBmp, b64), "encode 16384 BMP");
    check(b64.size() == 65536, "16384 3-byte BMP encodes to 65536 chars");
    check(decodeBase64Utf8(b64, dec) && dec == maxBmp, "round-trip 16384 BMP");

    // Max 8192 4-byte supplementary emoji pairs = 16384 UTF-16 units.
    std::wstring maxEmoji;
    maxEmoji.reserve(16384);
    for (int i = 0; i < 8192; ++i) { maxEmoji.push_back(0xD83C); maxEmoji.push_back(0xDF0D); }
    check(encodeBase64Utf8(maxEmoji, b64), "encode 8192 emoji pairs");
    check(decodeBase64Utf8(b64, dec) && dec == maxEmoji, "round-trip 8192 emoji pairs");

    // Reject invalid text cases.
    check(!isValidClipboardText(L""), "empty rejected");
    check(!isValidClipboardText(L"   \t\r\n"), "ascii whitespace-only rejected");
    check(!isValidClipboardText(L"\x00A0\x3000\xFEFF"), "unicode whitespace-only rejected");
    check(!isValidClipboardText(std::wstring(1, L'\0') + L"a"), "NUL rejected");
    check(!isValidClipboardText(L"a\x0007" L"b"), "BEL rejected");
    check(!isValidClipboardText(L"a\x000B" L"b"), "VT rejected");
    check(!isValidClipboardText(L"a\x000C" L"b"), "FF rejected");
    check(!isValidClipboardText(L"a\x001F" L"b"), "US rejected");
    check(!isValidClipboardText(L"a\x007F" L"b"), "DEL rejected");
    check(!isValidClipboardText(std::wstring(1, 0xD800)), "lone high surrogate rejected");
    check(!isValidClipboardText(std::wstring(1, 0xDC00)), "lone low surrogate rejected");
    std::wstring revSurr = { 0xDC00, 0xD800 };
    check(!isValidClipboardText(revSurr), "reversed surrogate pair rejected");
    check(!isValidClipboardText(std::wstring(16385, L'x')), "16385 UTF-16 rejected");

    // Reject invalid base64 & UTF-8.
    check(!decodeBase64Utf8(L"", dec), "empty b64 rejected");
    check(!decodeBase64Utf8(L"abc", dec), "unaligned b64 rejected");
    check(!decodeBase64Utf8(L"@@==", dec), "invalid b64 chars rejected");
    check(!decodeBase64Utf8(L"AA=A", dec), "mid padding rejected");
    check(!decodeBase64Utf8(L"AB==", dec), "non-canonical == padding bits rejected");
    check(!decodeBase64Utf8(L"AAB=", dec), "non-canonical = padding bits rejected");
    check(!decodeBase64Utf8(L"/w==", dec), "invalid utf8 0xFF rejected");
    check(!decodeBase64Utf8(L"wIA=", dec), "overlong utf8 rejected");
    check(!decodeBase64Utf8(L"7aCA", dec), "utf8 encoded surrogate rejected");
    check(!decodeBase64Utf8(L"IA==", dec), "whitespace-only decoded rejected");
    check(!decodeBase64Utf8(std::wstring(65540, L'A'), dec), ">65536 b64 rejected");
    // Valid UTF-8 for 16385 ASCII 'a's (21848 base64 chars < 65536, but decoded > 16384 UTF-16).
    std::wstring over16384b64;
    std::string raw(16385, 'a');
    static constexpr wchar_t kA[] = L"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (size_t i = 0; i < raw.size(); i += 3) {
        uint32_t b0 = static_cast<uint8_t>(raw[i]);
        bool h1 = i + 1 < raw.size(), h2 = i + 2 < raw.size();
        uint32_t b1 = h1 ? static_cast<uint8_t>(raw[i + 1]) : 0;
        uint32_t b2 = h2 ? static_cast<uint8_t>(raw[i + 2]) : 0;
        uint32_t t = (b0 << 16) | (b1 << 8) | b2;
        over16384b64.push_back(kA[(t >> 18) & 63]);
        over16384b64.push_back(kA[(t >> 12) & 63]);
        over16384b64.push_back(h1 ? kA[(t >> 6) & 63] : L'=');
        over16384b64.push_back(h2 ? kA[t & 63] : L'=');
    }
    check(!decodeBase64Utf8(over16384b64, dec), "decoded >16384 UTF-16 rejected");
}

struct ClipHarness {
    ClipboardController ctrl;
    SyntheticClipboard syn;
    std::vector<std::wstring> sent;
    std::queue<std::pair<std::wstring, std::function<void(bool, const std::wstring&)>>> evalQueue;
    std::queue<uint64_t> promptQueue;
    bool atHome = true;
    bool otherModal = false;
    bool hostSharing = true;
    bool hostControl = false;
    bool remoteHeld = false;
    unsigned hostGen = 1;
    bool layoutValid = true;
    bool lockNotifOk = true;
    bool evalSubmitOk = true;
    bool postPromptOk = true;
    ULONGLONG now = 10000;
    int cancelCount = 0;
    int askCount = 0;
    int readCalls = 0;
    int writeCalls = 0;
    int releaseMouseCalls = 0;
    int ensureVisibleCalls = 0;
    std::function<bool()> customAsk;
    std::wstring lastEnableScript;
    std::wstring lastRecheckScript;
    std::wstring lastAllowanceScript;

    ClipHarness() {
        ctrl.ops.sendMessage = [this](const std::wstring& m) { sent.push_back(m); };
        ctrl.ops.evalScript = [this](const std::wstring& s, std::function<void(bool, const std::wstring&)> cb) -> bool {
            if (!evalSubmitOk) return false;
            if (s.find(L"window.__muisClipBind={") != std::wstring::npos) lastEnableScript = s;
            else if (s.find(L"muislinkClipboardAllowed") != std::wstring::npos) lastAllowanceScript = s;
            else if (s.find(L"window.__muisClipBind?.ticket===") != std::wstring::npos) lastRecheckScript = s;
            if (cb) evalQueue.push({ s, std::move(cb) });
            return true;
        };
        ctrl.ops.postPrompt = [this](uint64_t ticket) -> bool {
            if (!postPromptOk) return false;
            promptQueue.push(ticket);
            return true;
        };
        ctrl.ops.askConsent = [this]() -> bool {
            ++askCount;
            if (customAsk) return customAsk();
            return syn.consentApprove;
        };
        ctrl.ops.cancelConsent = [this]() { ++cancelCount; };
        ctrl.ops.addListener = [this]() -> bool {
            if (syn.failAdd) return false;
            syn.listening = true;
            return true;
        };
        ctrl.ops.removeListener = [this]() { syn.listening = false; };
        ctrl.ops.sequenceNumber = [this]() -> DWORD { return syn.seq; };
        ctrl.ops.readText = [this](std::wstring& out) -> ClipReadResult {
            ++readCalls;
            if (!syn.hasText) return ClipReadResult::NoText;
            out = syn.text;
            return ClipReadResult::Ok;
        };
        ctrl.ops.writeText = [this](const std::wstring& text, DWORD& outSeq) -> bool {
            ++writeCalls;
            if (syn.failWrite) return false;
            syn.text = text;
            syn.hasText = true;
            outSeq = ++syn.seq;
            return true;
        };
        ctrl.ops.ensureLockNotification = [this]() -> bool { return lockNotifOk; };
        ctrl.ops.isAtHome = [this]() -> bool { return atHome; };
        ctrl.ops.isOtherModalActive = [this]() -> bool { return otherModal; };
        ctrl.ops.isHostSharing = [this]() -> bool { return hostSharing; };
        ctrl.ops.isHostControl = [this]() -> bool { return hostSharing && hostControl; };
        ctrl.ops.isRemoteMouseHeld = [this]() -> bool { return remoteHeld; };
        ctrl.ops.hostGeneration = [this]() -> unsigned { return hostGen; };
        ctrl.ops.isHostLayoutValid = [this]() -> bool { return layoutValid; };
        ctrl.ops.releaseMouse = [this]() { ++releaseMouseCalls; };
        ctrl.ops.ensureVisibleForPrompt = [this]() { ++ensureVisibleCalls; };
        ctrl.ops.nowMs = [this]() -> ULONGLONG { return now; };
    }

    void popEval(bool ok, const std::wstring& res) {
        check(!evalQueue.empty(), "expected pending evalScript");
        auto item = std::move(evalQueue.front());
        evalQueue.pop();
        item.second(ok, res);
    }

    void popPrompt() {
        check(!promptQueue.empty(), "expected pending prompt");
        uint64_t t = promptQueue.front();
        promptQueue.pop();
        ctrl.onPromptMessage(t);
    }

    void enableComplete(const std::wstring& role = L"\"host\"") {
        ctrl.onEnable();
        check(ctrl.inputSuspended(), "input suspended during VerifyingEnable");
        popEval(true, role);
        check(ctrl.inputSuspended(), "input suspended during Prompting");
        popPrompt();
        popEval(true, L"true");
    }
};

static void testClipboardLifecycleAndSecurity() {
    // 1. Disabled by default, pre-existing clipboard not sent on enable.
    {
        ClipHarness h;
        h.syn.setExternal(L"secret-before-enable");
        h.ctrl.onClipboardUpdate();
        std::wstring enc;
        check(encodeBase64Utf8(L"incoming", enc), "encode incoming");
        h.ctrl.onWrite(enc);
        check(h.readCalls == 0 && h.writeCalls == 0 && h.sent.empty(), "inactive ignores updates/writes");

        h.enableComplete(L"\"host\"");
        check(h.ctrl.isEnabled() && h.syn.listening, "enabled after consent");
        check(!h.ctrl.inputSuspended(), "input unsuspended after enable");
        check(h.sent.size() == 1 && h.sent[0] == L"clipboard:enabled", "no initial transfer on enable");
        check(h.readCalls == 0, "pre-existing clipboard was never read");
        check(h.ensureVisibleCalls == 1, "window ensured visible before prompt");
    }

    // 2. Denial, stale approval cancellation, re-entrancy guard.
    {
        ClipHarness h;
        h.syn.consentApprove = false;
        h.ctrl.onEnable();
        h.popEval(true, L"\"host\"");
        h.popPrompt();
        check(!h.ctrl.isEnabled() && !h.syn.listening, "denied stays off");
        check(h.sent.size() == 1 && h.sent[0] == L"clipboard:disabled", "denial emits disabled");
    }
    {
        ClipHarness h;
        int nestedSentBefore = 0;
        h.customAsk = [&]() -> bool {
            check(h.ctrl.inputSuspended(), "input suspended inside modal askConsent");
            h.ctrl.onDisable(); // cancels while modal is open
            check(h.cancelCount == 1, "cancelConsent invoked");
            nestedSentBefore = static_cast<int>(h.sent.size());
            // Re-entrant onEnable while modal still unwinding must be blocked.
            h.ctrl.onEnable();
            check(static_cast<int>(h.sent.size()) == nestedSentBefore + 1 && h.sent.back() == L"clipboard:disabled", "re-entrant enable rejected");
            return true; // stale YES click
        };
        h.ctrl.onEnable();
        h.popEval(true, L"\"host\"");
        h.popPrompt();
        check(!h.ctrl.isEnabled() && !h.syn.listening && h.askCount == 1, "stale approval discarded and no nested prompt");
        for (const auto& m : h.sent) check(m != L"clipboard:enabled", "stale approval must never emit enabled");
    }
    {
        // Post-consent recheck fails (session changed while dialog was open).
        ClipHarness h;
        h.ctrl.onEnable();
        h.popEval(true, L"\"host\"");
        h.popPrompt();
        h.popEval(true, L"false");
        check(!h.ctrl.isEnabled() && !h.syn.listening && h.sent.back() == L"clipboard:disabled", "recheck false blocks enable");
    }
    {
        // Host generation changes during prompt -> stale approval rejected.
        ClipHarness h;
        h.customAsk = [&]() { ++h.hostGen; return true; };
        h.ctrl.onEnable();
        h.popEval(true, L"\"host\"");
        h.popPrompt();
        check(!h.ctrl.isEnabled() && !h.syn.listening && h.sent.back() == L"clipboard:disabled", "host gen change rejects stale approval");
    }
    {
        // Late eval callback during VerifyingEnable after disable.
        ClipHarness h;
        h.ctrl.onEnable();
        h.ctrl.onDisable();
        check(h.sent.back() == L"clipboard:disabled", "disable acknowledges");
        h.popEval(true, L"\"host\"");
        check(!h.ctrl.isEnabled() && h.promptQueue.empty(), "stale VerifyingEnable callback ignored");
    }
    {
        // Other modal active or not at home.
        ClipHarness h;
        h.otherModal = true;
        h.ctrl.onEnable();
        check(h.sent.back() == L"clipboard:disabled" && h.evalQueue.empty(), "other modal blocks enable");
        h.otherModal = false; h.atHome = false;
        h.ctrl.onEnable();
        check(h.sent.back() == L"clipboard:disabled" && h.evalQueue.empty(), "non-home blocks enable");
    }

    // 3. Remote input protection & viewer role verification.
    {
        ClipHarness h;
        h.hostSharing = true; h.hostControl = true;
        h.ctrl.noteRemoteInput();
        h.now += 500; // < 1500ms
        h.ctrl.onEnable();
        check(h.sent.back() == L"clipboard:disabled" && h.evalQueue.empty(), "recent remote input blocks enable");

        h.now += 2000; // > 1500ms, but mouse still held
        h.remoteHeld = true;
        h.ctrl.onEnable();
        check(h.sent.back() == L"clipboard:disabled" && h.evalQueue.empty(), "held remote mouse blocks enable");

        h.remoteHeld = false;
        h.enableComplete(L"\"host\"");
        check(h.ctrl.isEnabled(), "control host enables once remote input quiet");
    }
    {
        // Role mismatch rejected; viewer succeeds when not host sharing.
        ClipHarness h;
        h.hostSharing = true;
        h.ctrl.onEnable();
        h.popEval(true, L"\"viewer\"");
        check(!h.ctrl.isEnabled() && h.sent.back() == L"clipboard:disabled", "viewer role rejected while host sharing");

        h.hostSharing = false;
        h.ctrl.onEnable();
        h.popEval(true, L"\"host\"");
        check(!h.ctrl.isEnabled() && h.sent.back() == L"clipboard:disabled", "host role rejected when not host sharing");

        h.enableComplete(L"\"viewer\"");
        check(h.ctrl.isEnabled() && h.syn.listening, "viewer enables cleanly");
    }

    {
        ClipHarness h;
        h.enableComplete();
        h.sent.clear();
        h.syn.setExternal(L"early"); h.ctrl.onClipboardUpdate();
        h.syn.setExternal(L"new"); h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"wait\"");
        check(!h.readCalls && h.sent.empty() && h.evalQueue.size() == 1, "newer copy needs fresh verification after wait");
        h.popEval(true, L"\"allow\"");
        check(h.sent.size() == 1 && h.sent[0] == L"clipboard:changed:bmV3", "only newer copy sent");
        h.ctrl.onWrite(L"b2xk"); h.ctrl.onWrite(L"bmV3");
        h.popEval(true, L"\"wait\"");
        check(!h.writeCalls && h.evalQueue.size() == 1, "newer write needs fresh verification after wait");
        h.popEval(true, L"\"allow\"");
        check(h.writeCalls == 1 && h.syn.text == L"new", "only newer write applied");
        h.ctrl.onDisable();
        check(!h.syn.listening && h.evalQueue.empty() && h.ctrl.activeWriteText.empty() && h.ctrl.pendingWrite.empty(), "pending work cleared");
    }
    // 4. Unpaired ('wait') vs paired ('allow'), echo suppression, non-text, coalescing.
    {
        ClipHarness h;
        h.hostSharing = false;
        h.enableComplete(L"\"viewer\"");
        h.sent.clear();

        // While local enabled & waiting for peer ('wait'), copies must NOT be read or revoke local opt-in.
        h.syn.setExternal(L"before-peer");
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"wait\"");
        check(h.ctrl.isEnabled() && h.readCalls == 0 && h.sent.empty(), "wait state skips read without revoking");
        // Same sequence after pairing must not leak pre-pair text.
        h.ctrl.onClipboardUpdate();
        check(h.evalQueue.empty(), "same seq after wait does not trigger read");

        // Incoming write while wait is discarded without revoking.
        std::wstring b64Wait;
        check(encodeBase64Utf8(L"early", b64Wait), "encode early");
        h.ctrl.onWrite(b64Wait);
        h.popEval(true, L"\"wait\"");
        check(h.ctrl.isEnabled() && h.writeCalls == 0, "wait state discards write without revoking");

        // Now paired ('allow'): valid local copy emits clipboard:changed with exact CRLF + emoji.
        const std::wstring localText = L"Line1\r\nLine2 \xD83C\xDF0D";
        std::wstring expectedB64;
        check(encodeBase64Utf8(localText, expectedB64), "encode localText");
        h.syn.setExternal(localText);
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        check(h.sent.size() == 1 && h.sent[0] == L"clipboard:changed:" + expectedB64, "paired copy emits exact changed payload");
        h.sent.clear();

        // Invalid text and non-text copies are silently ignored.
        h.syn.setExternal(L"   \t\r\n");
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        check(h.sent.empty() && h.ctrl.isEnabled(), "whitespace copy silently ignored");

        h.syn.setExternal(L"", false);
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        check(h.sent.empty() && h.ctrl.isEnabled(), "non-text copy silently ignored");

        // Remote write + echo suppression (both same seq and bumped seq with identical text).
        const std::wstring peerText = L"From peer\nLine 2";
        std::wstring peerB64;
        check(encodeBase64Utf8(peerText, peerB64), "encode peerText");
        h.ctrl.onWrite(peerB64);
        h.popEval(true, L"\"allow\"");
        check(h.writeCalls == 1 && h.syn.text == peerText, "remote write applied to synthetic clipboard");
        const int readsBeforeEcho = h.readCalls;
        h.ctrl.onClipboardUpdate(); // same seq
        check(h.evalQueue.empty() && h.readCalls == readsBeforeEcho, "same-seq self-write suppressed immediately");
        ++h.syn.seq; // clipboard manager re-sets identical text
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        check(h.sent.empty(), "bumped-seq identical text echo suppressed");

        // Non-text copy clears echo memory so re-copying peerText later sends it.
        h.syn.setExternal(L"", false);
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        h.syn.setExternal(peerText);
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        check(h.sent.size() == 1 && h.sent[0] == L"clipboard:changed:" + peerB64, "re-copy after non-text emits changed");
        h.sent.clear();

        // Invalid whitespace-only local copy after remote write also clears echo memory.
        h.ctrl.onWrite(peerB64);
        h.popEval(true, L"\"allow\"");
        h.syn.setExternal(L"   \r\n");
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        check(h.sent.empty(), "whitespace copy silently ignored after write");
        h.syn.setExternal(peerText);
        h.ctrl.onClipboardUpdate();
        h.popEval(true, L"\"allow\"");
        check(h.sent.size() == 1 && h.sent[0] == L"clipboard:changed:" + peerB64, "re-copy after invalid text emits changed");
        h.sent.clear();

        // Coalescing rapid writes while eval is in flight.
        const int writesBeforeCoalesce = h.writeCalls;
        std::wstring b1, b2;
        check(encodeBase64Utf8(L"first", b1) && encodeBase64Utf8(L"second", b2), "encode coalesce");
        h.ctrl.onWrite(b1);
        h.ctrl.onWrite(b2);
        h.popEval(true, L"\"allow\""); // first eval sees newer pendingWrite -> coalesces
        h.popEval(true, L"\"allow\""); // second eval writes "second"
        check(h.syn.text == L"second" && h.writeCalls == writesBeforeCoalesce + 1, "rapid writes coalesced to latest");
    }

    // 5. Revocation, lock, suspend, errors, always-ack disable.
    {
        ClipHarness h;
        h.ctrl.onDisable(); // already off
        check(h.sent.size() == 1 && h.sent[0] == L"clipboard:disabled", "disable while off still replies disabled");
        h.sent.clear();

        h.enableComplete(L"\"host\"");
        h.ctrl.onLockChange(true);
        check(!h.ctrl.isEnabled() && !h.syn.listening && h.sent.back() == L"clipboard:disabled", "lock revokes immediately");
        h.ctrl.onEnable();
        check(h.sent.back() == L"clipboard:disabled" && h.evalQueue.empty(), "cannot enable while locked");
        h.ctrl.onLockChange(false);
        check(!h.ctrl.isEnabled(), "unlock does not auto re-enable");
        h.enableComplete(L"\"host\"");
        h.ctrl.onSuspend();
        check(!h.ctrl.isEnabled() && h.sent.back() == L"clipboard:disabled", "suspend revokes immediately");

        // Lock during prompt cancels prompt.
        h.customAsk = [&]() { h.ctrl.onLockChange(true); return true; };
        h.ctrl.onEnable();
        h.popEval(true, L"\"host\"");
        h.popPrompt();
        check(!h.ctrl.isEnabled() && h.cancelCount == 1, "lock during prompt cancels consent");
        h.ctrl.onLockChange(false);
        h.customAsk = nullptr;

        // Error paths emit clipboard:error and follow-up disable replies clipboard:disabled.
        h.lockNotifOk = false;
        const int asksBeforeFailure = h.askCount;
        h.ctrl.onEnable();
        check(h.askCount == asksBeforeFailure && h.evalQueue.empty() && h.promptQueue.empty(), "registration failure prevents consent");
        check(!h.ctrl.isEnabled() && h.sent.back() == L"clipboard:error", "lock notif failure emits error");
        h.ctrl.onDisable();
        check(h.sent.back() == L"clipboard:disabled", "disable after error replies disabled");

        h.lockNotifOk = true;
        h.syn.failAdd = true;
        h.ctrl.onEnable();
        h.popEval(true, L"\"host\"");
        h.popPrompt();
        h.popEval(true, L"true");
        check(!h.ctrl.isEnabled() && h.sent.back() == L"clipboard:error", "addListener failure emits error");

        h.syn.failAdd = false;
        h.enableComplete(L"\"host\"");
        h.syn.failWrite = true;
        std::wstring wb;
        check(encodeBase64Utf8(L"boom", wb), "encode boom");
        h.ctrl.onWrite(wb);
        h.popEval(true, L"\"allow\"");
        check(!h.ctrl.isEnabled() && !h.syn.listening && h.sent.back() == L"clipboard:error", "writeText failure revokes with error");
    }
}

static void testTrayController() {
    check((kTrayCmdRestore & 0x000F) == 0 && kTrayCmdRestore < 0xF000, "kTrayCmdRestore WM_SYSCOMMAND aligned");
    check((kTrayCmdMinimize & 0x000F) == 0 && kTrayCmdMinimize < 0xF000, "kTrayCmdMinimize WM_SYSCOMMAND aligned");
    check((kTrayCmdStop & 0x000F) == 0 && kTrayCmdStop < 0xF000, "kTrayCmdStop WM_SYSCOMMAND aligned");
    check((kTrayCmdExit & 0x000F) == 0 && kTrayCmdExit < 0xF000, "kTrayCmdExit WM_SYSCOMMAND aligned");

    TrayController t;
    int added = 0, removed = 0, hidden = 0, restored = 0, stopCount = 0, exitCount = 0, onRestoredCount = 0, menuCount = 0;
    bool addSucceeds = true;
    UINT nextCmd = 0;
    POINT lastAnchor{};
    std::wstring lastTip;

    t.ops.addIcon = [&](HWND, UINT, HICON, const std::wstring& tip) { ++added; lastTip = tip; return addSucceeds; };
    t.ops.modifyTip = [&](HWND, UINT, const std::wstring& tip) { lastTip = tip; return true; };
    t.ops.removeIcon = [&](HWND, UINT) { ++removed; };
    t.ops.hideWindow = [&](HWND) { ++hidden; };
    t.ops.restoreWindow = [&](HWND) { ++restored; };
    t.ops.showPopupMenu = [&](HWND, POINT pt, bool, bool, bool) -> UINT { ++menuCount; lastAnchor = pt; return nextCmd; };
    t.ops.registerTaskbarMsg = []() -> UINT { return 0xC123; };
    t.cb.onStop = [&]() { ++stopCount; };
    t.cb.onExit = [&]() { ++exitCount; };
    t.cb.onRestored = [&]() { ++onRestoredCount; };

    HWND fakeWin = reinterpret_cast<HWND>(static_cast<uintptr_t>(0x1234));
    check(t.attach(fakeWin, nullptr) && t.added && added == 1, "tray attached");
    check(lastTip == L"MUISLink — Remote desktop" && lastTip.size() <= 127, "initial tip");

    // Modal blocks minimize to tray.
    check(!t.minimizeToTray(true) && !t.hiddenToTray && hidden == 0, "modal blocks minimize");
    check(t.minimizeToTray(false) && t.hiddenToTray && hidden == 1, "minimize hides window");
    check(lastTip.find(L"in tray") != std::wstring::npos, "tooltip notes tray");

    // Status tooltips across sharing + control + clipboard.
    t.updateStatus(true, true, true);
    check(lastTip.find(L"control") != std::wstring::npos && lastTip.find(L"clipboard") != std::wstring::npos && lastTip.size() <= 127, "sharing+control+clipboard tip");

    // WM_RBUTTONUP must NOT open menu (NOTIFYICON_VERSION_4 sends WM_CONTEXTMENU).
    t.handleCallback(0, WM_RBUTTONUP, false);
    check(menuCount == 0, "WM_RBUTTONUP does not double-open menu");

    int releases = 0;
    t.cb.beforeMenu = [&]() { check(t.menuOpen, "input blocked before release"); ++releases; };
    t.cb.modalActive = [&]() { check(!t.menuOpen, "modal recheck after popup"); return true; };
    nextCmd = kTrayCmdStop;
    t.handleCallback(0, WM_CONTEXTMENU, true);
    check(menuCount == 1 && stopCount == 1 && !t.hiddenToTray && restored == 1 && onRestoredCount == 1, "modal still permits stop");
    nextCmd = kTrayCmdMinimize;
    t.handleCallback(0, WM_CONTEXTMENU, false);
    check(!t.hiddenToTray && releases == 2, "new modal blocks minimize after menu");
    t.cb.modalActive = [](){ return false; };

    // WM_CONTEXTMENU dispatches Minimize, Restore, Stop, Exit.
    nextCmd = kTrayCmdMinimize;
    t.handleCallback(MAKEWPARAM(320, 1040), WM_CONTEXTMENU, false);
    check(menuCount == 3 && lastAnchor.x == 320 && lastAnchor.y == 1040 && t.hiddenToTray, "menu minimize works with anchor");

    nextCmd = kTrayCmdStop;
    t.handleCallback(0, WM_CONTEXTMENU, false);
    check(stopCount == 2, "menu stop fires onStop");

    // Left click / NIN_KEYSELECT restores.
    t.handleCallback(0, NIN_KEYSELECT, false);
    check(!t.hiddenToTray && restored == 2, "NIN_KEYSELECT restores");

    // TaskbarCreated re-adds icon; if re-add fails while hidden, restores window.
    check(t.isTaskbarCreated(0xC123), "TaskbarCreated matched");
    t.minimizeToTray(false);
    addSucceeds = false;
    t.onTaskbarCreated();
    check(!t.added && !t.hiddenToTray && restored == 3, "failed taskbar re-add restores hidden window");

    addSucceeds = true;
    t.onTaskbarCreated();
    check(t.added, "taskbar re-add succeeded");
    nextCmd = kTrayCmdExit;
    t.handleCallback(0, WM_CONTEXTMENU, true);
    check(removed == 1 && !t.added && exitCount == 1, "exit removes tray icon and invokes onExit");
}

static void dumpInteropScripts() {
    ClipHarness h;
    h.ctrl.onEnable();
    h.popEval(true, L"\"host\"");
    h.popPrompt();
    h.popEval(true, L"true");
    h.syn.setExternal(L"x");
    h.ctrl.onClipboardUpdate();
    std::printf("SCRIPT_ENABLE=%s\n", toUtf8(h.lastEnableScript).c_str());
    std::printf("SCRIPT_RECHECK=%s\n", toUtf8(h.lastRecheckScript).c_str());
    std::printf("SCRIPT_ALLOWANCE=%s\n", toUtf8(h.lastAllowanceScript).c_str());
}

int main() {
    testBridgeLimits();
    testUnicodeAndBase64();
    testClipboardLifecycleAndSecurity();
    testTrayController();
    dumpInteropScripts();
    std::printf("PASS_NATIVE_HARNESS\n");
    return 0;
}
`;

function runNativeHarnessAndBuilds(tmp, vcvars) {
  const src = path.join(tmp, 'harness.cpp');
  const exe = path.join(tmp, 'harness.exe');
  const bat = path.join(tmp, 'run.cmd');
  const wv = path.join(root, '.tools', 'webview2', 'build', 'native');
  const desktopInc = path.join(root, 'desktop');
  const libs = 'user32.lib gdi32.lib gdiplus.lib ole32.lib oleaut32.lib shlwapi.lib version.lib shell32.lib advapi32.lib crypt32.lib comctl32.lib uuid.lib wtsapi32.lib';
  const baseFlags = 'cl /nologo /utf-8 /std:c++20 /W4 /WX /O1 /MT /Gy /Gw /EHsc /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN /DNOMINMAX /D_WIN32_WINNT=0x0A00';

  fs.writeFileSync(src, cppHarness, 'utf8');
  fs.writeFileSync(
    bat,
    [
      '@echo off',
      `call "${vcvars}" >nul || exit /b 1`,
      `${baseFlags} /DMUISLINK_TEST /I"${desktopInc}" /Fo"${path.join(tmp, 'harness.obj')}" "${src}" /link /OUT:"${exe}" /SUBSYSTEM:CONSOLE user32.lib || exit /b 1`,
      `rc /nologo /fo "${path.join(tmp, 'client.res')}" "${path.join(root, 'desktop', 'client.rc')}" || exit /b 1`,
      `${baseFlags} /I"${path.join(wv, 'include')}" /Fo"${path.join(tmp, 'rel.obj')}" "${path.join(root, 'desktop', 'main.cpp')}" "${path.join(tmp, 'client.res')}" "${path.join(wv, 'x64', 'WebView2LoaderStatic.lib')}" /link /OUT:"${path.join(tmp, 'rel.exe')}" /OPT:REF /OPT:ICF /DYNAMICBASE /NXCOMPAT /SUBSYSTEM:WINDOWS ${libs} || exit /b 1`,
      `${baseFlags} /DMUISLINK_TEST /I"${path.join(wv, 'include')}" /Fo"${path.join(tmp, 'tst.obj')}" "${path.join(root, 'desktop', 'main.cpp')}" "${path.join(tmp, 'client.res')}" "${path.join(wv, 'x64', 'WebView2LoaderStatic.lib')}" /link /OUT:"${path.join(tmp, 'tst.exe')}" /OPT:REF /OPT:ICF /DYNAMICBASE /NXCOMPAT /SUBSYSTEM:WINDOWS ${libs} || exit /b 1`
    ].join('\r\n'),
    'ascii'
  );

  execFileSync('cmd.exe', ['/c', bat], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', windowsHide: true });
  assert.ok(fs.statSync(path.join(tmp, 'rel.exe')).size > 0);
  assert.ok(fs.statSync(path.join(tmp, 'tst.exe')).size > 0);
  console.log('PASS isolated release and MUISLINK_TEST builds of desktop/main.cpp (/W4 /WX)');

  const out = execFileSync(exe, [], { encoding: 'utf8', windowsHide: true });
  assert.ok(out.includes('PASS_NATIVE_HARNESS'), 'Native C++ harness did not pass');
  const scripts = {};
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('SCRIPT_ENABLE=')) scripts.enable = line.slice('SCRIPT_ENABLE='.length);
    if (line.startsWith('SCRIPT_RECHECK=')) scripts.recheck = line.slice('SCRIPT_RECHECK='.length);
    if (line.startsWith('SCRIPT_ALLOWANCE=')) scripts.allowance = line.slice('SCRIPT_ALLOWANCE='.length);
  }
  assert.ok(scripts.enable && scripts.recheck && scripts.allowance, 'Failed to extract native eval scripts');
  console.log('PASS compiled C++ tray and clipboard state-machine harness (synthetic only)');
  return scripts;
}

async function runCommunicationInterop(scripts) {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const html = read('client/index.html')
      .replace('/*STYLE*/', () => read('client/style.css') + read('client/communication.css'))
      .replace('/*APP*/', () => read('client/communication.js'));
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined });
      window.posted = [];
      window.sent = [];
      window.chrome = {
        webview: {
          postMessage: m => window.posted.push(m),
          addEventListener: (_name, fn) => { window.emitNative = data => fn({ data }); }
        }
      };
    });
    await page.goto('https://muislink.invalid/');

    // Check exact scripts generated by desktop/clipboard.h against live communication.js states.
    const res = await page.evaluate(sc => {
      const run = s => (0, eval)(s);
      window.muislinkActive = false;
      window.current = null;
      const out = {};
      out.idleEnable = run(sc.enable);
      out.idleAllowance = run(sc.allowance);

      // Start live host session.
      window.current = { host: true, state: 'live', send: (_k, m) => window.sent.push(m) };
      window.muislinkActive = true;
      document.querySelector('#start').hidden = true;
      document.querySelector('#waiting').hidden = false;
      window.emitNative('clipboard:ready');
      MUISLinkCommunication.start(window.current);
      MUISLinkCommunication.receive(window.current, { op: 'communication', version: 1, clipboard: 1 });
      out.beforeClickEnable = run(sc.enable);
      return out;
    }, scripts);
    assert.deepEqual(res, { idleEnable: '', idleAllowance: '', beforeClickEnable: '' });

    await page.click('#commToggle');
    await page.click('.commClipboard button');
    const afterFlow = await page.evaluate(sc => {
      const run = s => (0, eval)(s);
      const out = {};
      out.pendingEnable = run(sc.enable);
      out.pendingRecheck = run(sc.recheck);
      out.pendingAllowance = run(sc.allowance);
      // Native approves local side while peer has NOT enabled yet.
      window.emitNative('clipboard:enabled');
      out.localOnWaitingPeerAllowance = run(sc.allowance);
      // Peer enables -> paired!
      MUISLinkCommunication.receive(window.current, { op: 'clipboardState', epoch: 1, on: true });
      out.pairedAllowance = run(sc.allowance);
      // Peer disables -> revoked!
      MUISLinkCommunication.receive(window.current, { op: 'clipboardState', epoch: 2, on: false });
      out.afterPeerDisableAllowance = run(sc.allowance);
      window.emitNative('clipboard:disabled');
      return out;
    }, scripts);
    assert.deepEqual(afterFlow, {
      pendingEnable: 'host',
      pendingRecheck: true,
      pendingAllowance: 'wait',
      localOnWaitingPeerAllowance: 'wait',
      pairedAllowance: 'allow',
      afterPeerDisableAllowance: ''
    });

    // Viewer role + stale session object check.
    await page.evaluate(() => {
      MUISLinkCommunication.stop();
      window.current = { host: false, state: 'live', send: (_k, m) => window.sent.push(m) };
      window.muislinkActive = true;
      document.querySelector('#home').hidden = true;
      document.querySelector('#remote').hidden = false;
      MUISLinkCommunication.start(window.current);
      MUISLinkCommunication.receive(window.current, { op: 'communication', version: 1, clipboard: 1 });
    });
    await page.click('#commToggle');
    await page.click('.commClipboard button');
    const viewerFlow = await page.evaluate(sc => {
      const run = s => (0, eval)(s);
      const role = run(sc.enable);
      window.emitNative('clipboard:enabled');
      MUISLinkCommunication.receive(window.current, { op: 'clipboardState', epoch: 1, on: true });
      const paired = run(sc.allowance);
      // Swap current to a brand-new session object without re-binding.
      window.current = { host: false, state: 'live', send: () => {} };
      const staleSession = run(sc.allowance);
      return { role, paired, staleSession };
    }, scripts);
    assert.deepEqual(viewerFlow, { role: 'viewer', paired: 'allow', staleSession: '' });
    assert.deepEqual(errors, []);
    console.log('PASS native ExecuteScript checks verified against live client/communication.js (host + viewer)');
  } finally {
    await browser.close();
  }
}

(async () => {
  runStaticChecks();
  const vcvars = findVcvars64();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muislink-winclip-'));
  try {
    const scripts = runNativeHarnessAndBuilds(tmp, vcvars);
    await runCommunicationInterop(scripts);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
