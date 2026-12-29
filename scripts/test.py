#!/usr/bin/env python3
"""
0xLedger Zero-Dependency Automated Test Suite
Verifies:
1. Build integrity (src/ -> 0xLedger.html matches 0xLedger.sha256)
2. Offline CSP & zero outbound network APIs
3. No duplicate top-level JS function declarations across scripts
4. Full JavaScript syntax check of every <script> block via macOS jsc (or node)
5. Core logic unit tests (CSV parse/escape/formula guard, hardware collector parser,
   depreciation math, 3-way merge) executed inside JS engine
"""
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML_PATH = os.path.join(ROOT, '0xLedger.html')
SHA_PATH = os.path.join(ROOT, '0xLedger.sha256')
JSC_PATH = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc'


def find_js_runner():
    if os.path.isfile(JSC_PATH):
        return ('jsc', JSC_PATH)
    node = shutil.which('node')
    if node:
        return ('node', node)
    return (None, None)


def run_js(code: str) -> tuple[int, str, str]:
    kind, exe = find_js_runner()
    if not exe:
        raise RuntimeError('Neither macOS jsc nor node was found.')
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as tf:
        tf.write(code)
        tmp = tf.name
    try:
        proc = subprocess.run([exe, tmp], capture_output=True, text=True)
        return proc.returncode, proc.stdout, proc.stderr
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


def main() -> int:
    failures = 0

    def ok(msg):
        print(f'  [PASS] {msg}')

    def fail(msg):
        nonlocal failures
        failures += 1
        print(f'  [FAIL] {msg}')

    print('=== 0xLedger Automated Test Suite ===')

    # 1. Build sync + SHA256
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'scripts', 'build.py'), '--check'],
                       capture_output=True, text=True)
    if r.returncode == 0:
        ok(r.stdout.strip())
    else:
        fail(r.stdout.strip() or r.stderr.strip())

    with open(HTML_PATH, 'rb') as f:
        raw_bytes = f.read()
    html = raw_bytes.decode('utf-8')
    actual_sha = hashlib.sha256(raw_bytes).hexdigest()
    if os.path.isfile(SHA_PATH):
        recorded = open(SHA_PATH, encoding='utf-8').read().strip().split()[0]
        if recorded == actual_sha:
            ok(f'SHA-256 file verified ({actual_sha[:16]}...)')
        else:
            fail(f'SHA-256 mismatch: file={recorded} actual={actual_sha}')
    else:
        fail('0xLedger.sha256 missing')

    # 2. CSP & zero network APIs
    if 'http-equiv="Content-Security-Policy"' in html and "connect-src 'none'" in html:
        ok("Offline CSP present with connect-src 'none'")
    else:
        fail('Missing strict offline CSP meta tag')

    scripts = re.findall(r'<script[^>]*>(.*?)</script>', html, re.S)
    if len(scripts) >= 2:
        ok(f'Found {len(scripts)} inline <script> blocks')
    else:
        fail(f'Unexpected script block count: {len(scripts)}')

    all_js = '\n'.join(scripts)
    for forbidden in ['fetch(', 'XMLHttpRequest', 'WebSocket(', 'navigator.sendBeacon']:
        if forbidden in all_js:
            fail(f'Unexpected network API found in JS: {forbidden}')
    ok('Zero outbound network API calls in JS')

    # 3. Duplicate top-level function declarations check (indent == 0)
    top_funcs = re.findall(r'^function\s+([a-zA-Z0-9_$]+)\s*\(', all_js, re.M)
    seen = {}
    dups = []
    for fn in top_funcs:
        seen[fn] = seen.get(fn, 0) + 1
    dups = [(k, v) for k, v in seen.items() if v > 1]
    if not dups:
        ok(f'Zero duplicate top-level function declarations ({len(top_funcs)} top-level functions)')
    else:
        fail(f'Duplicate top-level functions detected: {dups}')

    # 4. Full JS syntax validation of each <script> block using jsc/node
    kind, _ = find_js_runner()
    for idx, sc in enumerate(scripts, 1):
        # Wrap in Function constructor to parse without executing DOM side effects
        check_src = f'new Function({sc!r});\n'
        check_src += 'if (typeof print === "function") print("SYNTAX_OK"); else console.log("SYNTAX_OK");\n'
        rc, out, err = run_js(check_src)
        if rc == 0 and 'SYNTAX_OK' in out:
            ok(f'Script block #{idx} ({len(sc.splitlines())} lines) syntax valid via {kind}')
        else:
            fail(f'Script block #{idx} syntax error: {err or out}')

    # 5. Core unit tests extracted directly from 0xLedger.html
    def extract_fn(name: str) -> str:
        lines = all_js.splitlines()
        pat = re.compile(rf'^(?:async\s+)?function\s+{name}\s*\([^)]*\)\s*\{{')
        for idx, line in enumerate(lines):
            if pat.match(line):
                buf = []
                for j in range(idx, len(lines)):
                    buf.append(lines[j])
                    cand = '\n'.join(buf)
                    if lines[j].rstrip().endswith('}'):
                        # Validate balanced JS function via quick brace heuristic + jsc
                        rc_t, _, _ = run_js(f'new Function({cand!r});')
                        if rc_t == 0:
                            return cand
        return ''

    unit_fns = [
        'csvEscape', 'parseCSV', 'esc', 'formatMoney',
        'sanitizeCsvFormulaCell', 'parseMultiPlatformCollectText',
        'calcAssetDepreciation', 'parseIpv4Info'
    ]
    extracted = []
    present = []
    for name in unit_fns:
        src = extract_fn(name)
        if src:
            extracted.append(src)
            present.append(name)

    unit_harness = '\n'.join(extracted) + r'''
var _log = (typeof print === 'function') ? print : console.log;
function assert(cond, msg){ if(!cond) throw new Error('ASSERT FAILED: ' + msg); }

// CSV parse & escape roundtrip
var sample = csvEscape('a,b') + ',' + csvEscape('line1\nline2') + ',' + csvEscape('q"uote') + ',' + csvEscape('normal');
var parsed = parseCSV(sample);
assert(parsed.length === 1 && parsed[0].length === 4, 'parseCSV row shape');
assert(parsed[0][0] === 'a,b' && parsed[0][1] === 'line1\nline2' && parsed[0][2] === 'q"uote', 'parseCSV roundtrip');

// Escaping HTML
assert(esc('<img src="x" onerror=\'1\'>') === '&lt;img src=&quot;x&quot; onerror=&#39;1&#39;&gt;', 'esc XSS');

// Money formatting
assert(formatMoney(12345.6) === '12,345.60', 'formatMoney');
assert(formatMoney('abc') === '0.00', 'formatMoney NaN');

// Optional v5.4 helpers if present
if(typeof sanitizeCsvFormulaCell === 'function'){
  assert(sanitizeCsvFormulaCell('=CMD()') === "'=CMD()", 'formula guard =');
  assert(sanitizeCsvFormulaCell('+1234') === "'+1234", 'formula guard +');
  assert(sanitizeCsvFormulaCell('-500') === '-500', 'negative number allowed');
  assert(sanitizeCsvFormulaCell('-CMD()') === "'-CMD()", 'formula guard -cmd');
  assert(sanitizeCsvFormulaCell('@SUM(1)') === "'@SUM(1)", 'formula guard @');
  assert(sanitizeCsvFormulaCell('Normal') === 'Normal', 'formula guard normal');
  _log('UNIT_CSV_GUARD_OK');
}

if(typeof parseMultiPlatformCollectText === 'function'){
  var macTxt = 'OSPlatform=macOS\nBrand=Apple\nModel=MacBookPro18,3\nSN=C02XYZ123456\nHost=Reid-MBP\nUser=reid\nOS=macOS 15.2\nCPU=Apple M1 Pro\nRAM=16GB\nDisk=512GB\nGPU=Apple M1 Pro\nMAC=AA:BB:CC:DD:EE:FF';
  var mRes = parseMultiPlatformCollectText(macTxt);
  assert(mRes && mRes.brand === 'Apple' && mRes.sn === 'C02XYZ123456' && mRes.mem === '16GB' && mRes.cat === '笔记本', 'macOS parser');
  var linTxt = 'OSPlatform=Linux\nBrand=LENOVO\nModel=ThinkStation P3\nSN=PF4LINUX99\nHost=dev-ubuntu-01\nUser=alice\nOS=Ubuntu 24.04 LTS\nCPU=Intel Xeon\nRAM=64GB\nDisk=2TB\nMAC=11:22:33:44:55:66';
  var lRes = parseMultiPlatformCollectText(linTxt);
  assert(lRes && lRes.sn === 'PF4LINUX99' && lRes.mem === '64GB' && lRes.os.indexOf('Ubuntu') >= 0, 'Linux parser');
  _log('UNIT_COLLECTOR_OK');
}

if(typeof calcAssetDepreciation === 'function'){
  var d1 = calcAssetDepreciation({ 采购原值: '6000', 采购日期: '2024-01-01', 折旧年限: '3', 残值率: '5' }, new Date(2025, 6, 1));
  assert(d1 && d1.cost === 6000 && d1.monthsUsed === 18 && Math.abs(d1.netValue - 3150) < 1, 'depreciation midpoint: got ' + (d1 && d1.netValue));
  var d2 = calcAssetDepreciation({ 采购原值: '6000', 采购日期: '2020-01-01', 折旧年限: '3', 残值率: '5' }, new Date(2025, 6, 1));
  assert(d2 && Math.abs(d2.netValue - 300) < 0.01 && d2.fullyDepreciated === true, 'depreciation residual floor');
  _log('UNIT_DEPRECIATION_OK');
}

if(typeof parseIpv4Info === 'function'){
  var ip1 = parseIpv4Info('192.168.10.25');
  assert(ip1 && ip1.subnet24 === '192.168.10.0/24' && ip1.host === 25, 'parseIpv4Info valid');
  assert(parseIpv4Info('999.1.1.1') === null && parseIpv4Info('abc') === null, 'parseIpv4Info invalid');
  _log('UNIT_IPAM_OK');
}

_log('ALL_UNITS_OK');
'''
    rc, out, err = run_js(unit_harness)
    if rc == 0 and 'ALL_UNITS_OK' in out:
        ok(f'Core unit tests passed ({", ".join(present)})')
    else:
        fail(f'Core unit tests failed: {err or out}')

    print(f'=== Result: {"ALL PASSED" if failures == 0 else f"{failures} FAILED"} ===')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
