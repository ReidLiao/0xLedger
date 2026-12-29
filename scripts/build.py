#!/usr/bin/env python3
"""
0xLedger Zero-Dependency Single-File Builder
Assembles src/ modular HTML/CSS/JS files into a single offline 0xLedger.html
and writes 0xLedger.sha256 for enterprise intranet integrity verification.

Usage:
    python3 scripts/build.py            # Build 0xLedger.html + 0xLedger.sha256
    python3 scripts/build.py --check    # Verify 0xLedger.html is up-to-date
"""
import hashlib
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE_PATH = os.path.join(ROOT, 'src', 'template.html')
OUTPUT_PATH = os.path.join(ROOT, '0xLedger.html')
SHA_PATH = os.path.join(ROOT, '0xLedger.sha256')

INCLUDE_RE = re.compile(r'\{\{INCLUDE:([^}]+)\}\}')


def assemble() -> tuple[str, list[tuple[str, int]]]:
    with open(TEMPLATE_PATH, 'r', encoding='utf-8') as f:
        tpl = f.read()

    included: list[tuple[str, int]] = []

    def replace_inc(match: re.Match) -> str:
        rel_path = match.group(1).strip()
        abs_path = os.path.join(ROOT, rel_path)
        if not os.path.isfile(abs_path):
            raise FileNotFoundError(f'Missing include file: {rel_path}')
        with open(abs_path, 'r', encoding='utf-8') as inc:
            data = inc.read()
        included.append((rel_path, len(data.encode('utf-8'))))
        return data

    out = INCLUDE_RE.sub(replace_inc, tpl)
    leftover = INCLUDE_RE.findall(out)
    if leftover:
        raise RuntimeError(f'Unresolved include directives: {leftover}')
    return out, included


def main() -> int:
    check_only = '--check' in sys.argv
    out_text, included = assemble()
    out_bytes = out_text.encode('utf-8')
    sha256 = hashlib.sha256(out_bytes).hexdigest()

    if check_only:
        if not os.path.isfile(OUTPUT_PATH):
            print('FAIL: 0xLedger.html does not exist.')
            return 1
        with open(OUTPUT_PATH, 'rb') as f:
            cur = f.read()
        if cur != out_bytes:
            print('FAIL: 0xLedger.html is out of sync with src/. Run: python3 scripts/build.py')
            return 1
        print(f'OK: 0xLedger.html matches src/ ({len(out_bytes):,} bytes, SHA-256: {sha256})')
        return 0

    with open(OUTPUT_PATH, 'wb') as f:
        f.write(out_bytes)
    with open(SHA_PATH, 'w', encoding='utf-8') as f:
        f.write(f'{sha256}  0xLedger.html\n')

    lines = out_text.count('\n') + 1
    print(f'Built 0xLedger.html from {len(included)} modules:')
    for rel, sz in included:
        print(f'  - {rel:<38} {sz/1024:7.1f} KB')
    print(f'Total : {len(out_bytes):,} bytes ({len(out_bytes)/1024:.1f} KB), {lines:,} lines')
    print(f'SHA256: {sha256}  (written to 0xLedger.sha256)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
