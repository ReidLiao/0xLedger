#!/usr/bin/env python3
"""
0xLedger Clean User Release Packager (Zero Dependencies)
1. Builds 0xLedger.html + 0xLedger.sha256 from src/
2. Runs scripts/test.py (aborts on any failure)
3. Produces dist/0xLedger-<version>-release.zip containing ONLY end-user files
   (no src/, scripts/, .DS_Store, or dev files) + dist/0xLedger-<version>-release.zip.sha256
"""
import hashlib
import os
import re
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(ROOT, 'dist')

USER_FILES = [
    '0xLedger.html',
    '0xLedger.sha256',
    '更新与修复记录.md',
    '资产-演示数据.csv',
    '机房设备-演示数据.csv',
    '公共盘-演示数据.csv',
    '附件/说明.txt',
]


def detect_version() -> str:
    cfg = open(os.path.join(ROOT, 'src', 'js', '02-drive-rack-settings.js'), encoding='utf-8').read()
    m = re.search(r"verBadge:\s*'(v[0-9.]+)'", cfg)
    return m.group(1) if m else 'v6.0'


def main() -> int:
    print('=== Step 1/3: Building 0xLedger.html ===')
    if subprocess.run([sys.executable, os.path.join(ROOT, 'scripts', 'build.py')]).returncode != 0:
        return 1

    print('\n=== Step 2/3: Running automated tests ===')
    if subprocess.run([sys.executable, os.path.join(ROOT, 'scripts', 'test.py')]).returncode != 0:
        print('ABORT: Tests failed, refusing to package release.')
        return 1

    ver = detect_version()
    os.makedirs(DIST_DIR, exist_ok=True)
    bundle_root = f'0xLedger-{ver}'
    zip_name = f'0xLedger-{ver}-release.zip'
    zip_path = os.path.join(DIST_DIR, zip_name)

    print(f'\n=== Step 3/3: Packaging clean user release {zip_name} ===')
    with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in USER_FILES:
            abs_p = os.path.join(ROOT, rel)
            if not os.path.isfile(abs_p):
                print(f'  [WARN] Skipping missing file: {rel}')
                continue
            arc_name = f'{bundle_root}/{rel}'
            zf.write(abs_p, arc_name)
            print(f'  + {arc_name} ({os.path.getsize(abs_p):,} bytes)')

    raw = open(zip_path, 'rb').read()
    sha = hashlib.sha256(raw).hexdigest()
    sha_path = zip_path + '.sha256'
    with open(sha_path, 'w', encoding='utf-8') as f:
        f.write(f'{sha}  {zip_name}\n')

    print(f'\nRelease ready: dist/{zip_name} ({len(raw)/1024:.1f} KB)')
    print(f'Release SHA256: {sha}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
