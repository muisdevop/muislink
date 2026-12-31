"""Audit an existing release archive and its external checksum manifest.

Usage: python tests/package-audit.py path/to/dist
This script reads artifacts only and never builds or modifies them.
"""
import argparse
import hashlib
import re
import zipfile
from pathlib import Path

VERSION = '0.3.1'
BUNDLE = f'MUISLink-{VERSION}-windows-android.zip'
ARTIFACTS = ('MUISLink.exe', 'MUISLinkServer.exe', 'MUISLinkViewer.apk')
DOCUMENTS = ('README.md', 'VERIFICATION.md', 'SPEC.md', 'COOLIFY.md',
             'SECURITY.md', 'FEATURE_MATRIX.md', 'ADMIN.md', 'AUDIO.md',
             'CHANGELOG.md', 'COMPETITIVE_SCORECARD.md', 'CONTACTS.md',
             'RECORDING.md', 'TRANSFERS.md', 'UPDATES.md')
NOTICES = ('WebView2-LICENSE.txt', 'WebView2-NOTICE.txt',
           'Go-LICENSE.txt', 'WebSocket-LICENSE.txt')
MEMBERS = set(ARTIFACTS + NOTICES + DOCUMENTS + ('SHA256SUMS.txt',))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check(condition, message):
    if not condition:
        raise ValueError(message)


def manifest(data, expected):
    entries = {}
    for line in data.decode('ascii').splitlines():
        match = re.fullmatch(r'([0-9a-f]{64})  ([^/\\]+)', line)
        check(match is not None, 'Malformed checksum entry')
        checksum, name = match.groups()
        check(name not in entries, 'Duplicate checksum entry: ' + name)
        entries[name] = checksum
    check(set(entries) == set(expected), 'Unexpected checksum manifest entries')
    return entries


def audit(dist):
    external = manifest((dist / 'SHA256SUMS.txt').read_bytes(), (*ARTIFACTS, BUNDLE))
    for name, checksum in external.items():
        check(digest((dist / name).read_bytes()) == checksum, 'External checksum mismatch: ' + name)
    with zipfile.ZipFile(dist / BUNDLE) as archive:
        names = archive.namelist()
        check(len(names) == len(set(names)), 'Duplicate archive members')
        check(set(names) == MEMBERS, 'Unexpected or missing archive members: ' + repr(set(names) ^ MEMBERS))
        check(archive.testzip() is None, 'Archive CRC failure')
        internal = manifest(archive.read('SHA256SUMS.txt'), MEMBERS - {'SHA256SUMS.txt'})
        for name, checksum in internal.items():
            content = archive.read(name)
            check(bool(content), 'Empty archive member: ' + name)
            check(digest(content) == checksum, 'Archive checksum mismatch: ' + name)
        for name in ARTIFACTS:
            check(archive.read(name) == (dist / name).read_bytes(), 'Artifact differs from archive: ' + name)
        for name in ARTIFACTS[:2]:
            data = archive.read(name)
            check(len(data) >= 64 and data[:2] == b'MZ', 'Invalid PE file: ' + name)
            offset = int.from_bytes(data[60:64], 'little')
            check(data[offset:offset + 6] == b'PE\0\0\x64\x86', 'Not Windows x64: ' + name)
        with zipfile.ZipFile(dist / ARTIFACTS[2]) as apk:
            check(apk.testzip() is None, 'APK CRC failure')
            check('assets/index.html' in apk.namelist(), 'APK client asset missing')
    print('PASS: release archive contents, checksums, x64 executables and APK integrity')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', type=Path)
    args = parser.parse_args()
    audit(args.dist)
