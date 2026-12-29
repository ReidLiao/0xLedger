/* SMB 权限 · 校验与 PowerShell 生成（纯函数，不依赖 DOM） */
(function (global) {
  'use strict';

  var LEVELS = {
    read:   { label: '只读',     share: 'Read', rights: 1179817 },
    change: { label: '读写',     share: 'Change', rights: 1245631 },
    full:   { label: '完全控制', share: 'Full', rights: 2032127 }
  };

  // 14 项高级 NTFS。bit 为 FileSystemRights 数值；同值位（如 ListDirectory 与 ReadData 都是 1）生成时自动去重。
  var ADV_RIGHTS = [
    { key: 'traverse',   name: '遍历文件夹',         en: 'Traverse',                     bit: 32,     scene: '能穿过父文件夹去子文件夹但看不到父文件夹内容，配子文件夹仅可进就靠它' },
    { key: 'list',       name: '列出文件夹',         en: 'ListDirectory',                bit: 1,      scene: '能看到文件夹里的名字' },
    { key: 'readData',   name: '读取数据',           en: 'ReadData',                     bit: 1,      scene: '能打开文件读取内容' },
    { key: 'readAttr',   name: '读取属性',           en: 'ReadAttributes',               bit: 128,    scene: '能看大小、时间等基本属性' },
    { key: 'readExt',    name: '读取扩展属性',       en: 'ReadExtendedAttributes',       bit: 8,      scene: '能看扩展属性' },
    { key: 'createFile', name: '创建文件',           en: 'CreateFiles',                  bit: 2,      scene: '能新建文件或写入数据' },
    { key: 'createDir',  name: '创建文件夹',         en: 'CreateDirectories',            bit: 4,      scene: '能新建子文件夹或附加数据' },
    { key: 'writeAttr',  name: '写入属性',           en: 'WriteAttributes',              bit: 256,    scene: '能改时间、只读隐藏等属性' },
    { key: 'writeExt',   name: '写入扩展属性',       en: 'WriteExtendedAttributes',      bit: 16,     scene: '能改扩展属性' },
    { key: 'delSub',     name: '删除子文件夹和文件', en: 'DeleteSubdirectoriesAndFiles', bit: 64,     scene: '能删别人文件，改自己不能删别人就是去掉这项' },
    { key: 'del',        name: '删除',               en: 'Delete',                       bit: 65536,  scene: '能删自己的文件' },
    { key: 'readPerm',   name: '读取权限',           en: 'ReadPermissions',              bit: 131072, scene: '能看权限列表，只有管理员组才给' },
    { key: 'changePerm', name: '更改权限',           en: 'ChangePermissions',            bit: 262144, scene: '能改权限，只有管理员组才给' },
    { key: 'takeOwn',    name: '取得所有权',         en: 'TakeOwnership',                bit: 524288, scene: '能夺取所有权，只有管理员组才给' }
  ];
  var PRESETS = {
    read:  ['traverse', 'list', 'readData', 'readAttr', 'readExt', 'readPerm'],
    write: ['traverse', 'list', 'readData', 'readAttr', 'readExt', 'createFile', 'createDir', 'writeAttr', 'writeExt', 'del', 'readPerm'],
    all:   ADV_RIGHTS.map(function (r) { return r.key; }),
    none:  []
  };

  var CACHE_HINTS = {
    Manual: '手动缓存，默认最常用',
    None: '不缓存，必须联网，适合保密盘、大文件盘',
    Documents: '自动缓存文档，适合出差笔记本',
    Programs: '自动缓存程序，一般不用'
  };

  function hasControl(s) { return /[\u0000-\u001f\u007f]/.test(String(s)); }

  // 单引号字符串转义：' -> ''；换行/控制字符直接拒绝
  function psQuote(v) {
    var s = String(v == null ? '' : v);
    if (hasControl(s)) { throw new Error('值中含有换行或控制字符，已拒绝：' + JSON.stringify(s)); }
    return "'" + s.replace(/'/g, "''") + "'";
  }

  var ILLEGAL = /[<>:"|?*\/\\]/;

  function checkName(v, label, errors, opt) {
    opt = opt || {};
    var s = String(v == null ? '' : v).trim();
    if (!s) { if (!opt.optional) errors.push(label + '不能为空'); return s; }
    if (hasControl(s)) errors.push(label + '含有换行或控制字符');
    if (s.indexOf('..') >= 0) errors.push(label + '不能包含 ..（路径穿越）');
    if (s.indexOf(':') >= 0) errors.push(label + '不能包含盘符或冒号 :');
    if (/^[\/\\]/.test(s)) errors.push(label + '不能以 / 或 \\ 开头');
    if (/[<>:"|?*]/.test(s)) errors.push(label + '含有非法字符 <>:"|?*');
    if (/[\/\\]/.test(s)) errors.push(label + '不能包含路径分隔符 / 或 \\');
    if (/[\. ]$/.test(s)) errors.push(label + '不能以点或空格结尾');
    if (opt.share && /[\[\]+=;,']/.test(s.replace(/\$$/, ''))) errors.push(label + '含有共享名不允许的字符 [ ] + = ; ,');
    if (opt.share && s.length > 80) errors.push(label + '过长（最多 80 个字符）');
    return s;
  }

  function checkRoot(v, errors) {
    var s = String(v == null ? '' : v).trim().replace(/\//g, '\\');
    if (!s) { errors.push('服务器根目录不能为空'); return s; }
    if (hasControl(s)) errors.push('服务器根目录含有换行或控制字符');
    if (!/^[A-Za-z]:\\/.test(s) && !/^[A-Za-z]:$/.test(s)) errors.push('服务器根目录必须是盘符路径，例如 D:\\Shares');
    if (s.indexOf('..') >= 0) errors.push('服务器根目录不能包含 ..（路径穿越）');
    var rest = s.slice(2);
    if (/[<>:"|?*]/.test(rest)) errors.push('服务器根目录含有非法字符 <>:"|?*');
    if (/\\\\/.test(rest)) errors.push('服务器根目录不能包含连续的 \\');
    if (/^[A-Za-z]:$/.test(s)) s += '\\';
    if (s.length > 3) s = s.replace(/\\+$/, '');
    return s;
  }

  function checkAccount(v, label, errors) {
    var s = String(v == null ? '' : v).trim();
    if (!s) { errors.push(label + '不能为空'); return s; }
    if (hasControl(s)) errors.push(label + '含有换行或控制字符');
    if (/["\/\[\]:;|=,+*?<>]/.test(s)) errors.push(label + '含有账号不允许的字符');
    if ((s.match(/\\/g) || []).length > 1) errors.push(label + '格式不正确，应为 域\\账号 或 账号');
    if (/^\\|\\$/.test(s)) errors.push(label + '格式不正确');
    return s;
  }

  function isProtectedAdmin(acct) {
    var a = String(acct || '').trim().toLowerCase();
    if (!a) return false;
    var bare = a.indexOf('\\') >= 0 ? a.slice(a.lastIndexOf('\\') + 1) : a;
    var exact = ['administrators', 'builtin\\administrators', 'system', 'nt authority\\system', 'domain admins', 'enterprise admins', 'administrator'];
    if (exact.indexOf(a) >= 0) return true;
    if (a.indexOf('\\') >= 0 && ['domain admins', 'enterprise admins', 'administrator', 'administrators'].indexOf(bare) >= 0) return true;
    if (a === 's-1-5-18' || a === 's-1-5-32-544') return true;
    return false;
  }

  function joinPath(root, name) {
    return /\\$/.test(root) ? root + name : root + '\\' + name;
  }

  function domainPrefix(domain) {
    var d = String(domain || '').trim();
    return d ? d + '\\' : '';
  }

  function templateRows(tpl, domain) {
    var p = domainPrefix(domain);
    if (tpl === 'archive') return [{ account: p ? p + 'Domain Users' : 'Users', level: 'read' }];
    return [{ account: p + 'Dept-组名', level: 'change' }, { account: p + 'Dept-管理员组', level: 'full' }];
  }

  function levelLabel(l) { return LEVELS[l] ? LEVELS[l].label : String(l || ''); }

  // 高级 NTFS：返回 { mask, names }，同值位去重
  function advMask(keys) {
    var mask = 0, names = [], seen = {};
    ADV_RIGHTS.forEach(function (r) {
      if ((keys || []).indexOf(r.key) < 0) return;
      if (!seen[r.bit]) { seen[r.bit] = true; mask |= r.bit; names.push(r.en); }
      else { names.push(r.en + '(同值位已合并)'); }
    });
    return { mask: mask >>> 0, names: names };
  }

  function groupSubs(subs) {
    var order = [], map = {};
    (subs || []).forEach(function (r) {
      var k = String(r.folder || '').trim().toLowerCase();
      if (!map[k]) { map[k] = { folder: String(r.folder || '').trim(), rows: [] }; order.push(k); }
      map[k].rows.push(r);
    });
    return order.map(function (k) { return map[k]; });
  }

  function validateSubs(subs, errors, prefix) {
    (subs || []).forEach(function (r, i) {
      var tag = prefix + '第 ' + (i + 1) + ' 条子文件夹规则：';
      checkName(r.folder, tag + '子文件夹名', errors);
      checkAccount(r.account, tag + '用户/组', errors);
      if (r.mode !== 'allow' && r.mode !== 'deny') errors.push(tag + '模式无效');
      if (r.mode === 'deny' && isProtectedAdmin(r.account)) errors.push(tag + '禁止对管理员/SYSTEM（' + r.account + '）设置 Deny');
      if (r.mode === 'allow' && !LEVELS[r.level]) errors.push(tag + '权限无效');
    });
  }

  function validateAdv(adv, errors, prefix) {
    if (!adv || !adv.enabled) return;
    checkAccount(adv.account, prefix + '高级 NTFS 目标用户/组', errors);
    if (!adv.keys || !adv.keys.length) errors.push(prefix + '高级 NTFS 已启用，但没有勾选任何权限');
  }

  function validateCreate(s, idx, opt) {
    var errors = [];
    if (opt) s = normalizeCreate(s, opt, [], errors, idx == null ? '' : '清单第 ' + (idx + 1) + ' 个 ');
    var p = idx == null ? '' : '清单第 ' + (idx + 1) + ' 个：';
    checkName(s.shareName, p + '共享名', errors, { share: true });
    checkName(s.folderName || s.shareName, p + '文件夹名', errors);
    checkRoot(s.root, errors.map ? [] : []);
    var re = []; checkRoot(s.root, re); re.forEach(function (e) { errors.push(p + e); });
    if (hasControl(s.description || '')) errors.push(p + '描述含有换行或控制字符');
    if (['Manual', 'None', 'Documents', 'Programs'].indexOf(s.caching) < 0) errors.push(p + '脱机缓存选项无效');
    if (!s.perms || !s.perms.length) errors.push(p + '根目录权限至少需要一行');
    (s.perms || []).forEach(function (r, i) {
      checkAccount(r.account, p + '根目录权限第 ' + (i + 1) + ' 行用户/组', errors);
      if (!LEVELS[r.level]) errors.push(p + '根目录权限第 ' + (i + 1) + ' 行权限无效');
    });
    validateAdv(s.adv, errors, p);
    validateSubs(s.subs, errors, p);
    return errors;
  }

  function validateModify(m) {
    var errors = [];
    var sn = String(m.shareName || '').trim();
    if (!sn) errors.push('共享名不能为空');
    else {
      if (hasControl(sn)) errors.push('共享名含有换行或控制字符');
      if (sn.indexOf('..') >= 0) errors.push('共享名不能包含 ..（路径穿越）');
      if (/[<>:"|?*\/\\]/.test(sn)) errors.push('共享名含有非法字符 <>:"|?*\\/');
      if (/[\[\]+=;,']/.test(sn.replace(/\$$/, ''))) errors.push('共享名含有不允许的字符');
    }
    if (m.subFolder) checkName(m.subFolder, '子文件夹', errors, { optional: true });
    var any = (m.perms && m.perms.length) || (m.adv && m.adv.enabled) || (m.subs && m.subs.length);
    if (!any) errors.push('请至少添加一条权限变更、启用高级 NTFS 或添加子文件夹规则');
    (m.perms || []).forEach(function (r, i) {
      var tag = '根目录权限第 ' + (i + 1) + ' 行：';
      checkAccount(r.account, tag + '用户/组', errors);
      if (['add', 'change', 'remove'].indexOf(r.action) < 0) errors.push(tag + '动作无效');
      if (r.action !== 'remove' && !LEVELS[r.level]) errors.push(tag + '权限无效');
      if (r.action === 'remove' && isProtectedAdmin(r.account)) errors.push(tag + '不允许删除管理员/SYSTEM（' + r.account + '）的权限');
    });
    validateAdv(m.adv, errors, '');
    validateSubs(m.subs, errors, '');
    return errors;
  }


  // ---------- 账号规范化：DNS 域名 -> NetBIOS ----------
  function normalizeAccount(acct, opt, notes, errors, label) {
    opt = opt || {};
    var nb = String(opt.netbios || '').trim();
    var dns = String(opt.dns || '').trim().toLowerCase();
    var s = String(acct == null ? '' : acct).trim();
    var i = s.indexOf('\\');
    if (i < 0) return s;
    var prefix = s.slice(0, i), name = s.slice(i + 1);
    if (dns && prefix.toLowerCase() === dns) {
      if (!nb) { errors.push(label + '：账号 ' + s + ' 使用了 DNS 域名，但设置里没有填写 NetBIOS 域名，请先在设置里填写 NetBIOS 域名'); return s; }
      var conv = nb + '\\' + name;
      if (notes) notes.push(label + '：' + s + ' 已自动转换为 ' + conv);
      return conv;
    }
    if (nb && prefix.toLowerCase() === nb.toLowerCase()) return s;
    if (prefix.indexOf('.') >= 0 && prefix !== '.') {
      errors.push(label + '：账号 ' + s + ' 的前缀含有点号，疑似 DNS 域名格式，无法可靠解析。请改用 NetBIOS 格式（如 ' + (nb || 'TPAICDOM') + '\\用户名）' + (dns ? '' : '，或在设置里填写对应的 DNS 域名以便自动转换'));
    }
    return s;
  }

  function normalizeCreate(s, opt, notes, errors, prefix) {
    var c = JSON.parse(JSON.stringify(s));
    (c.perms || []).forEach(function (r, i) { r.account = normalizeAccount(r.account, opt, notes, errors, prefix + '根目录权限第 ' + (i + 1) + ' 行'); });
    if (c.adv && c.adv.enabled) c.adv.account = normalizeAccount(c.adv.account, opt, notes, errors, prefix + '高级 NTFS');
    (c.subs || []).forEach(function (r, i) { r.account = normalizeAccount(r.account, opt, notes, errors, prefix + '第 ' + (i + 1) + ' 条子文件夹规则'); });
    return c;
  }
  function normalizeModify(m, opt, notes, errors) {
    var c = JSON.parse(JSON.stringify(m));
    (c.perms || []).forEach(function (r, i) { r.account = normalizeAccount(r.account, opt, notes, errors, '根目录权限第 ' + (i + 1) + ' 行'); });
    if (c.adv && c.adv.enabled) c.adv.account = normalizeAccount(c.adv.account, opt, notes, errors, '高级 NTFS');
    (c.subs || []).forEach(function (r, i) { r.account = normalizeAccount(r.account, opt, notes, errors, '第 ' + (i + 1) + ' 条子文件夹规则'); });
    return c;
  }

  // ---------- 同一路径同一账号的 Allow 规则合并（按位或） ----------
  var SHARE_RANK = { Read: 1, Change: 2, Full: 3 };
  function mergeAllows(items) {
    var order = [], map = {};
    items.forEach(function (it) {
      var acct = String(it.account || '').trim();
      var k = acct.toLowerCase();
      if (!map[k]) { map[k] = { account: acct, rights: 0, share: null, sources: [] }; order.push(k); }
      map[k].rights = ((map[k].rights >>> 0) | (it.rights >>> 0)) >>> 0;
      if (it.share && (!map[k].share || SHARE_RANK[it.share] > SHARE_RANK[map[k].share])) map[k].share = it.share;
      map[k].sources.push(it.source || '');
    });
    return order.map(function (k) { return map[k]; });
  }
  function rootAllowItems(s) {
    var items = [];
    (s.perms || []).forEach(function (r) { var lv = LEVELS[r.level]; items.push({ account: r.account, rights: lv.rights, share: lv.share, source: '根权限 ' + lv.label }); });
    if (s.adv && s.adv.enabled) { var am = advMask(s.adv.keys); items.push({ account: s.adv.account, rights: am.mask, share: null, source: '高级 NTFS ' + am.names.join(',') }); }
    return items;
  }

  // 断言：生成的脚本中，同一路径（含子文件夹上下文）、同一账号只能有一次 Set-NtfsRule Allow
  function assertUniqueAllow(script) {
    var seen = {}, dup = [], ctx = '';
    var shareIdx = 0;
    script.split('\n').forEach(function (line) {
      if (/^\s*\$ShareName = /.test(line)) shareIdx++;
      var j = line.match(/\$SubPath = Join-Path (\S+) ('(?:[^']|'')*')/);
      if (j) { ctx = j[1] + '\\' + j[2].toLowerCase(); return; }
      if (/^\$ShareName = /.test(line)) ctx = '';
      if (line.indexOf('Set-NtfsRule') < 0 || line.indexOf("-Type 'Allow'") < 0) return;
      var m = line.match(/Set-NtfsRule -Path (\S+) -Account ('(?:[^']|'')*')/);
      if (!m) return;
      var path = 'share#' + shareIdx + ':' + (m[1] === '$SubPath' ? '$SubPath:' + ctx : m[1]);
      var key = path.toLowerCase() + '|' + m[2].toLowerCase();
      if (seen[key]) dup.push(key); else seen[key] = true;
    });
    return dup;
  }

  // ---------- 文件名（纯 ASCII）与 .bat ----------
  function shortHash(str) {
    var h = 5381;
    str = String(str || '');
    for (var i = 0; i < str.length; i++) h = (((h << 5) + h) ^ str.charCodeAt(i)) >>> 0;
    return ('0000' + h.toString(16)).slice(-4);
  }
  function asciiSlug(name) {
    var raw = String(name || '').trim().replace(/\$$/, '');
    var cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-_]+|[-_]+$/g, '');
    if (!cleaned || !/[A-Za-z0-9]/.test(cleaned)) return 'share-' + shortHash(raw);
    if (cleaned !== raw) return cleaned + '-' + shortHash(raw);
    return cleaned;
  }
  function createBaseName(list) {
    if (list.length > 1) return 'SMB-Create-Batch-' + list.length + 'shares';
    return 'SMB-Create-' + asciiSlug(list[0] && list[0].shareName);
  }
  function modifyBaseName(m) { return 'SMB-Modify-' + asciiSlug(m && m.shareName); }

  function buildBat(baseName) {
    if (!/^[A-Za-z0-9_-]+$/.test(baseName)) throw new Error('baseName 非法');
    return [
      '@echo off',
      'chcp 936 >nul',
      'net session >nul 2>&1',
      'if errorlevel 1 (',
      '  powershell -NoProfile -Command "Start-Process -FilePath \'%~f0\' -Verb RunAs"',
      '  exit /b',
      ')',
      'if not exist "%~dp0' + baseName + '.ps1" (',
      '  echo Script file not found: "%~dp0' + baseName + '.ps1"',
      '  echo Please put the .bat and .ps1 files in the same folder.',
      '  pause',
      '  exit /b 1',
      ')',
      'powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0' + baseName + '.ps1"',
      'echo.',
      'pause',
      ''
    ].join('\r\n');
  }
  // .bat 字节：纯 ASCII、无 BOM、CRLF
  function toBatBytes(text) {
    var s = String(text).replace(/\r?\n/g, '\r\n');
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c > 0x7f) throw new Error('.bat 内容含非 ASCII 字符');
      out[i] = c;
    }
    return out;
  }

  function psAccountList(accounts) {
    var seen = {}, out = [];
    accounts.forEach(function (a) {
      a = String(a || '').trim();
      if (!a || seen[a.toLowerCase()]) return;
      seen[a.toLowerCase()] = true;
      out.push(psQuote(a));
    });
    return '@(' + out.join(', ') + ')';
  }

  function wrapScript(L) {
    // L: 头部（含函数定义）之后的主体。整体包在 try/catch/finally 中，结尾必定停住
    var out = ['$script:ExitCode = 0', 'try {'];
    L.forEach(function (l) { out.push(l === '' ? '' : '    ' + l); });
    out.push('} catch {');
    out.push("    Write-Log ('脚本发生异常：' + $_.Exception.Message) 'ERROR'");
    out.push('    $script:ExitCode = 1');
    out.push('} finally {');
    out.push("    try { $null = Read-Host '执行完毕，按回车退出' } catch {}");
    out.push('}');
    out.push('');
    return out;
  }

  // ---------- 变更对比 ----------
  function buildDiff(m) {
    var rows = [];
    var target = m.subFolder ? '子文件夹 ' + m.subFolder : '共享根目录';
    (m.perms || []).forEach(function (r) {
      var before = r.before && LEVELS[r.before] ? levelLabel(r.before) : '';
      if (r.action === 'add') rows.push({ obj: target + ' · ' + r.account + '（加）', from: before || '无 / 以服务器现状为准', to: levelLabel(r.level) + '（共享 + NTFS）' });
      else if (r.action === 'change') rows.push({ obj: target + ' · ' + r.account + '（改）', from: before || '以服务器现状为准', to: levelLabel(r.level) + '（共享 + NTFS 一次改完）' });
      else rows.push({ obj: target + ' · ' + r.account + '（删）', from: before || '以服务器现状为准', to: '移除（共享 + NTFS）' });
    });
    if (m.adv && m.adv.enabled) {
      var am = advMask(m.adv.keys);
      rows.push({ obj: target + ' · ' + (m.adv.account || '?') + '（高级 NTFS）', from: '以服务器现状为准', to: '授予 ' + am.names.join('、') + '（掩码 ' + am.mask + '）' });
    }
    groupSubs(m.subs).forEach(function (g) {
      g.rows.forEach(function (r) {
        rows.push({ obj: '子文件夹 ' + g.folder + ' · ' + r.account, from: '继承自上级 / 以服务器现状为准', to: r.mode === 'deny' ? '禁止进入（Deny，权限无效）' : '仅允许进入，' + levelLabel(r.level) });
      });
    });
    if (m.recurse) rows.push({ obj: '范围', from: '仅目标文件夹', to: '同时应用到子文件夹' });
    return rows;
  }

  // ---------- PowerShell 公共部分 ----------
  function psHeader(title, count) {
    return [
      '#Requires -RunAsAdministrator',
      '# ============================================================',
      '# ' + title,
      '# 由「SMB 权限 v5.2」本地生成 · 适用于 Windows Server 2012 R2 / PowerShell 4.0、5.1',
      '# 生成时间：' + (count || ''),
      '# ============================================================',
      "$ErrorActionPreference = 'Continue'",
      'if ($PSScriptRoot) { $ScriptDir = $PSScriptRoot } else { $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path }',
      'if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }',
      "$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'",
      "$LogFile = Join-Path $ScriptDir ('SMB-Permissions-' + $Stamp + '.log')",
      '$script:LogEncoding = New-Object System.Text.UTF8Encoding($true)',
      '',
      '# 控制台输出统一走这里：即使出现 0x1F 等控制台写入错误也不中断脚本',
      'function Write-ConsoleSafe {',
      "    param([string]$Message, [string]$Color = '')",
      '    try {',
      "        if ($Color) { Write-Host $Message -ForegroundColor $Color }",
      '        else { Write-Host $Message }',
      '    } catch { }',
      '}',
      '',
      'function Write-Log {',
      "    param([string]$Message, [string]$Level = 'INFO')",
      "    $line = '[{0}] [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message",
      "    if ($Level -eq 'ERROR') { Write-ConsoleSafe $line 'Red' }",
      "    elseif ($Level -eq 'WARN') { Write-ConsoleSafe $line 'Yellow' }",
      "    elseif ($Level -eq 'OK') { Write-ConsoleSafe $line 'Green' }",
      '    else { Write-ConsoleSafe $line }',
      '    try { [System.IO.File]::AppendAllText($LogFile, $line + [Environment]::NewLine, $script:LogEncoding) } catch { }',
      '}',
      '',
      '# 修改前自动备份 ACL（icacls /save），备份文件放在脚本同目录',
      'function Backup-Acl {',
      '    param([string]$Path, [string]$Tag)',
      "    if (-not (Test-Path -LiteralPath $Path)) { Write-Log ('路径不存在，跳过 ACL 备份：' + $Path) 'WARN'; return }",
      "    $safe = ($Tag -replace '[\\\\/:*?\"<>|$]', '_')",
      "    $file = Join-Path $ScriptDir ('ACL-Backup-' + $safe + '-' + $Stamp + '.acl')",
      '    $n = 1',
      "    while (Test-Path -LiteralPath $file) { $file = Join-Path $ScriptDir ('ACL-Backup-' + $safe + '-' + $Stamp + '-' + $n + '.acl'); $n++ }",
      '    $out = & icacls.exe $Path /save $file /c 2>&1',
      "    if ($LASTEXITCODE -eq 0) { Write-Log ('ACL 已备份：' + $Path + ' -> ' + $file) 'OK' }",
      "    else { Write-Log ('ACL 备份可能不完整：' + $Path + ' ' + (($out | ForEach-Object { [string]$_ }) -join ' ')) 'WARN' }",
      '}',
      '',
      'function Test-ProtectedPrincipal {',
      '    param([string]$Account)',
      '    $n = ([string]$Account).Trim()',
      "    $list = @('SYSTEM', 'NT AUTHORITY\\SYSTEM', 'Administrators', 'BUILTIN\\Administrators', 'Administrator', 'Domain Admins', 'Enterprise Admins', 'S-1-5-18', 'S-1-5-32-544')",
      '    foreach ($p in $list) { if ($n -ieq $p) { return $true } }',
      "    if ($n -imatch '\\\\(Domain Admins|Enterprise Admins|Administrators|Administrator)$') { return $true }",
      '    try {',
      '        $sid = (New-Object System.Security.Principal.NTAccount($n)).Translate([System.Security.Principal.SecurityIdentifier]).Value',
      "        if ($sid -eq 'S-1-5-18' -or $sid -eq 'S-1-5-32-544') { return $true }",
      "        if ($sid -match '^S-1-5-21-.*-(512|519|500)$') { return $true }",
      '    } catch { }',
      '    return $false',
      '}',
      '',
      'function Resolve-Sid {',
      '    param([string]$Account)',
      "    if (-not $Account) { return '' }",
      "    if ($Account -match '^S-1-') { return $Account.ToUpper() }",
      "    try { return (New-Object System.Security.Principal.NTAccount($Account)).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { return '' }",
      '}',
      '',
      '# 账号预检：用 NTAccount 翻译为 SID，失败返回空字符串',
      'function Resolve-AccountSid {',
      '    param([string]$Account)',
      "    if (-not $Account) { return '' }",
      "    if ($Account -match '^S-1-') { return $Account.ToUpper() }",
      "    try { return (New-Object System.Security.Principal.NTAccount($Account)).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { return '' }",
      '}',
      '',
      '# 修改任何共享或 ACL 之前，逐一验证本次涉及的全部账号；任何一个失败就终止',
      'function Test-AccountsOrStop {',
      '    param([string[]]$Accounts)',
      "    Write-Log '----- 账号预检（NTAccount -> SID） -----'",
      '    $bad = 0',
      '    foreach ($a in @($Accounts)) {',
      '        if (-not $a) { continue }',
      '        $sid = Resolve-AccountSid $a',
      "        if ($sid) { Write-Log ('账号可解析：' + $a + ' -> ' + $sid) 'OK' }",
      '        else {',
      '            $bad++',
      "            Write-Log ('账号无法解析：' + $a + '。请确认账号存在，并使用 NetBIOS 格式（如 TPAICDOM\\用户名），不要使用 DNS 域名格式（如 tpaicdom.com\\用户名）。') 'ERROR'",
      '        }',
      '    }',
      '    if ($bad -gt 0) {',
      "        Write-Log ('账号预检失败，共 ' + $bad + ' 个账号无法解析，脚本终止，未修改任何共享或权限。') 'ERROR'",
      '        exit 1',
      '    }',
      "    Write-Log '账号预检通过' 'OK'",
      '}',
      '',
      'function Test-UnderRoot {',
      '    param([string]$Root, [string]$Target)',
      '    try {',
      "        $r = [System.IO.Path]::GetFullPath($Root).TrimEnd('\\')",
      "        $t = [System.IO.Path]::GetFullPath($Target).TrimEnd('\\')",
      '    } catch { return $false }',
      '    if ($t.Equals($r, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }',
      "    return $t.StartsWith($r + '\\', [System.StringComparison]::OrdinalIgnoreCase)",
      '}',
      '',
      "$InheritFlags = [System.Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'",
      '$PropNone = [System.Security.AccessControl.PropagationFlags]::None',
      '$AllowType = [System.Security.AccessControl.AccessControlType]::Allow',
      '$DenyType = [System.Security.AccessControl.AccessControlType]::Deny',
      '',
      '# 断开继承并清除 Everyone 等继承权限，只留 SYSTEM + Administrators 完全控制',
      'function Reset-AclAdminOnly {',
      '    param([string]$Path)',
      '    try {',
      '        $acl = Get-Acl -LiteralPath $Path',
      '        $acl.SetAccessRuleProtection($true, $false)',
      '        foreach ($r in @($acl.Access)) { [void]$acl.RemoveAccessRuleSpecific($r) }',
      '        $full = [System.Security.AccessControl.FileSystemRights]::FullControl',
      "        $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule('NT AUTHORITY\\SYSTEM', $full, $InheritFlags, $PropNone, $AllowType)))",
      "        $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule('BUILTIN\\Administrators', $full, $InheritFlags, $PropNone, $AllowType)))",
      '        Set-Acl -LiteralPath $Path -AclObject $acl',
      "        Write-Log ('已清除 Everyone 继承，仅保留 SYSTEM + Administrators：' + $Path) 'OK'",
      '    } catch { Write-Log (\'重置 ACL 失败：\' + $Path + \' \' + $_.Exception.Message) \'ERROR\' }',
      '}',
      '',
      '# 用 Set-Acl + FileSystemAccessRule 写入 NTFS 权限；同一账号同类型的显式 ACE 先移除再写入',
      'function Set-NtfsRule {',
      '    param([string]$Path, [string]$Account, [int]$Rights, [string]$Type = \'Allow\')',
      "    if ($Type -eq 'Deny' -and (Test-ProtectedPrincipal $Account)) { Write-Log ('安全保护：拒绝对管理员/SYSTEM 设置 Deny：' + $Account) 'ERROR'; return }",
      '    try {',
      '        $acl = Get-Acl -LiteralPath $Path',
      '        $rightsEnum = [System.Security.AccessControl.FileSystemRights]$Rights',
      '        if ($Type -eq \'Deny\') { $typeEnum = $DenyType } else { $typeEnum = $AllowType }',
      '        $sid = Resolve-Sid $Account',
      '        foreach ($r in @($acl.Access)) {',
      '            if (-not $r.IsInherited -and $r.AccessControlType -eq $typeEnum) {',
      '                $rv = $r.IdentityReference.Value',
      '                if ($rv -ieq $Account -or ($sid -and ((Resolve-Sid $rv) -eq $sid))) { [void]$acl.RemoveAccessRuleSpecific($r) }',
      '            }',
      '        }',
      '        $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($Account, $rightsEnum, $InheritFlags, $PropNone, $typeEnum)',
      '        $acl.AddAccessRule($rule)',
      '        Set-Acl -LiteralPath $Path -AclObject $acl',
      "        Write-Log ('NTFS ' + $Type + '：' + $Account + ' [0x' + ('{0:X}' -f $Rights) + '] -> ' + $Path) 'OK'",
      '    } catch { Write-Log (\'NTFS 授权失败：\' + $Account + \' -> \' + $Path + \' \' + $_.Exception.Message) \'ERROR\' }',
      '}',
      '',
      'function Remove-NtfsAccount {',
      '    param([string]$Path, [string]$Account)',
      "    if (Test-ProtectedPrincipal $Account) { Write-Log ('安全保护：不移除 SYSTEM 或管理员的 NTFS 权限：' + $Account) 'WARN'; return }",
      '    try {',
      '        $acl = Get-Acl -LiteralPath $Path',
      '        $sid = Resolve-Sid $Account',
      '        $n = 0',
      '        foreach ($r in @($acl.Access)) {',
      '            if ($r.IsInherited) { continue }',
      '            $rv = $r.IdentityReference.Value',
      '            $match = ($rv -ieq $Account)',
      '            if (-not $match -and $sid) { if ((Resolve-Sid $rv) -eq $sid) { $match = $true } }',
      "            if (-not $match -and $Account -notmatch '\\\\') { if ($rv -imatch ('\\\\' + [regex]::Escape($Account) + '$')) { $match = $true } }",
      '            if ($match) { [void]$acl.RemoveAccessRuleSpecific($r); $n++ }',
      '        }',
      "        if ($n -gt 0) { Set-Acl -LiteralPath $Path -AclObject $acl; Write-Log ('已移除 NTFS 权限 ' + $n + ' 条：' + $Account + ' <- ' + $Path) 'OK' }",
      "        else { Write-Log ('未找到可移除的显式 NTFS 权限：' + $Account + ' <- ' + $Path) 'WARN' }",
      '    } catch { Write-Log (\'移除 NTFS 权限失败：\' + $Account + \' <- \' + $Path + \' \' + $_.Exception.Message) \'ERROR\' }',
      '}',
      '',
      '# 共享权限：加 / 改 都先撤销旧条目再授予，一次完成',
      'function Set-ShareAccess {',
      '    param([string]$ShareName, [string]$Account, [string]$Right)',
      '    try {',
      '        Revoke-SmbShareAccess -Name $ShareName -AccountName $Account -Force -ErrorAction SilentlyContinue | Out-Null',
      '        Grant-SmbShareAccess -Name $ShareName -AccountName $Account -AccessRight $Right -Force -ErrorAction Stop | Out-Null',
      "        Write-Log ('共享权限：' + $ShareName + ' <- ' + $Account + ' [' + $Right + ']') 'OK'",
      "    } catch { Write-Log ('设置共享权限失败：' + $ShareName + ' <- ' + $Account + ' ' + $_.Exception.Message) 'ERROR' }",
      '}',
      '',
      'function Remove-ShareAccess {',
      '    param([string]$ShareName, [string]$Account)',
      "    if (Test-ProtectedPrincipal $Account) { Write-Log ('安全保护：不移除 SYSTEM 或管理员的共享权限：' + $Account) 'WARN'; return }",
      '    try {',
      '        Revoke-SmbShareAccess -Name $ShareName -AccountName $Account -Force -ErrorAction Stop | Out-Null',
      "        Write-Log ('已移除共享权限：' + $ShareName + ' <- ' + $Account) 'OK'",
      "    } catch { Write-Log ('移除共享权限失败（可能本来就没有）：' + $ShareName + ' <- ' + $Account + ' ' + $_.Exception.Message) 'WARN' }",
      '}',
      '',
      'function Get-TargetList {',
      '    param([string]$Path, [bool]$Recurse)',
      '    $list = New-Object System.Collections.ArrayList',
      '    [void]$list.Add($Path)',
      '    if ($Recurse) {',
      '        Get-ChildItem -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue | Where-Object { $_.PSIsContainer } | ForEach-Object { [void]$list.Add($_.FullName) }',
      '    }',
      '    return ,$list',
      '}',
      '',
      'function Show-CurrentPermissions {',
      '    param([string]$ShareName, [string]$Path)',
      "    Write-Log ('----- 当前共享信息：' + $ShareName + ' -----')",
      '    Get-SmbShare -Name $ShareName -ErrorAction SilentlyContinue | Format-List Name, Path, Description, FolderEnumerationMode, CachingMode | Out-String -Stream | ForEach-Object { Write-ConsoleSafe ([string]$_) }',
      "    Write-Log ('----- 当前共享权限：' + $ShareName + ' -----')",
      '    Get-SmbShareAccess -Name $ShareName -ErrorAction SilentlyContinue | Format-Table AccountName, AccessControlType, AccessRight -AutoSize | Out-String -Stream | ForEach-Object { Write-ConsoleSafe ([string]$_) }',
      "    Write-Log ('----- 当前 NTFS 权限：' + $Path + ' -----')",
      '    & icacls.exe $Path',
      '}',
      '',
      ''
    ].join('\n');
  }

  var PS_CREDENTIAL = [
      '# ---- 服务器上执行前身份确认：弹一次 Get-Credential，只记录用户名，绝不记录或输出密码 ----',
      '$OpCred = $null',
      "try { $OpCred = Get-Credential -Message '服务器上执行前身份确认：请输入域账号和密码（只记录用户名，不记录密码）' } catch { $OpCred = $null }",
      'if (-not $OpCred) { Write-Log \'未完成身份确认（已取消或未输入），脚本退出，未做任何修改\' \'WARN\'; exit 1 }',
      "Write-Log ('操作者身份确认：' + $OpCred.UserName)",
      '$OpCred = $null',
      'Remove-Variable -Name OpCred -ErrorAction SilentlyContinue'
  ].join('\n').split('\n');

  function psSubRules(groups, baseVar) {
    var out = [];
    groups.forEach(function (g) {
      var allowRows = g.rows.filter(function (r) { return r.mode === 'allow'; });
      var denyRows = g.rows.filter(function (r) { return r.mode === 'deny'; });
      out.push('    # 子文件夹 ' + g.folder.replace(/[\r\n]/g, '') + '（共 ' + g.rows.length + ' 条规则，已分组）');
      out.push('    $SubPath = Join-Path ' + baseVar + ' ' + psQuote(g.folder));
      out.push('    if (-not (Test-UnderRoot ' + baseVar + ' $SubPath)) { Write-Log (\'子文件夹路径越界，已跳过：\' + $SubPath) \'ERROR\' }');
      out.push('    else {');
      out.push('        if (-not (Test-Path -LiteralPath $SubPath)) { New-Item -ItemType Directory -Path $SubPath -Force | Out-Null; Write-Log (\'已创建子文件夹：\' + $SubPath) }');
      out.push('        Backup-Acl -Path $SubPath -Tag ' + psQuote(g.folder));
      if (allowRows.length) {
        out.push('        # 仅以下人可进：断开继承，只留 SYSTEM + Administrators，再逐个授予');
        out.push('        Reset-AclAdminOnly -Path $SubPath');
        mergeAllows(allowRows.map(function (r) { return { account: r.account, rights: LEVELS[r.level].rights, source: LEVELS[r.level].label }; })).forEach(function (mg) {
          out.push('        Set-NtfsRule -Path $SubPath -Account ' + psQuote(mg.account) + ' -Rights ' + mg.rights + " -Type 'Allow'   # " + mg.sources.join(' + ') + (mg.sources.length > 1 ? '（已按位或合并）' : ''));
        });
      }
      denyRows.forEach(function (r) {
        out.push('        # 以下人禁止进：Deny 完全控制，优先级最高，权限无效');
        out.push('        Set-NtfsRule -Path $SubPath -Account ' + psQuote(r.account.trim()) + " -Rights 2032127 -Type 'Deny'");
      });
      out.push('    }');
    });
    return out;
  }

  function finalShareName(s) {
    var n = String(s.shareName || '').trim().replace(/\$$/, '');
    return s.hidden ? n + '$' : n;
  }

  function generateCreate(list, opt) {
    var errors = [], notes = [];
    if (!list || !list.length) errors.push('没有可生成的共享');
    list = (list || []).map(function (s, i) { return normalizeCreate(s, opt, notes, errors, list.length > 1 ? '清单第 ' + (i + 1) + ' 个 ' : ''); });
    list.forEach(function (s, i) { errors = errors.concat(validateCreate(s, list.length > 1 ? i : null)); });
    var baseName = list.length ? createBaseName(list) : 'SMB-Create-share';
    if (errors.length) return { ok: false, errors: errors, notes: notes, script: '', baseName: baseName };
    var L = [psHeader('新建 SMB 共享脚本（共 ' + list.length + ' 个共享）', new Date().toLocaleString('zh-CN'))];
    var B = [];
    B = B.concat(PS_CREDENTIAL);
    var allAccounts = [];
    list.forEach(function (s) {
      mergeAllows(rootAllowItems(s)).forEach(function (mg) { allAccounts.push(mg.account); });
      (s.subs || []).forEach(function (r) { allAccounts.push(r.account); });
    });
    B.push('$PrecheckAccounts = ' + psAccountList(allAccounts));
    B.push('Test-AccountsOrStop -Accounts $PrecheckAccounts');
    B.push("Write-Log '脚本开始执行，共 " + list.length + " 个共享'");
    list.forEach(function (s, i) {
      var root = checkRoot(s.root, []);
      var folder = String(s.folderName || s.shareName).trim();
      var share = finalShareName(s);
      var path = joinPath(root, folder);
      var tplName = s.template === 'archive' ? '只读归档盘' : (s.template === 'dept' ? '部门公共盘' : '自定义');
      B.push('');
      B.push('# ------------------------------------------------------------');
      B.push('# [' + (i + 1) + '] 共享 ' + share + '  ->  ' + path + '  （模板：' + tplName + '）');
      B.push('# ------------------------------------------------------------');
      B.push("Write-Log '===== 开始处理共享 " + share.replace(/'/g, '') + " ====='");
      B.push('$Root = ' + psQuote(root));
      B.push('$ShareName = ' + psQuote(share));
      B.push('$SharePath = ' + psQuote(path));
      B.push('if (-not (Test-UnderRoot $Root $SharePath)) { Write-Log (\'路径越界，已跳过：\' + $SharePath) \'ERROR\' }');
      B.push('elseif (Get-SmbShare -Name $ShareName -ErrorAction SilentlyContinue) { Write-Log (\'共享已存在，为避免覆盖现有共享，跳过：\' + $ShareName + \'（请改用修改权限脚本）\') \'WARN\' }');
      B.push('else {');
      B.push('    if (-not (Test-Path -LiteralPath $Root)) { New-Item -ItemType Directory -Path $Root -Force | Out-Null; Write-Log (\'已创建根目录：\' + $Root) }');
      B.push('    if (Test-Path -LiteralPath $SharePath) { Write-Log (\'文件夹已存在，将在其基础上设置权限：\' + $SharePath) \'WARN\' }');
      B.push('    else { New-Item -ItemType Directory -Path $SharePath -Force | Out-Null; Write-Log (\'已创建文件夹：\' + $SharePath) \'OK\' }');
      B.push('    Backup-Acl -Path $SharePath -Tag $ShareName');
      if (s.clearEveryone !== false) B.push('    Reset-AclAdminOnly -Path $SharePath');
      var abe = s.accessBased ? 'AccessBased' : 'Unrestricted';
      B.push('    try {');
      B.push('        New-SmbShare -Name $ShareName -Path $SharePath -Description ' + psQuote(s.description || '') + ' -CachingMode ' + s.caching + ' -FolderEnumerationMode ' + abe + " -FullAccess 'BUILTIN\\Administrators' -ErrorAction Stop | Out-Null");
      B.push("        Write-Log ('已创建共享：' + $ShareName + ' -> ' + $SharePath) 'OK'");
      B.push("    } catch { Write-Log ('创建共享失败：' + $ShareName + ' ' + $_.Exception.Message) 'ERROR' }");
      B.push('    if (Get-SmbShare -Name $ShareName -ErrorAction SilentlyContinue) {');
      if (s.clearEveryone !== false) {
        B.push("        Revoke-SmbShareAccess -Name $ShareName -AccountName 'Everyone' -Force -ErrorAction SilentlyContinue | Out-Null");
        B.push("        Write-Log '已清除共享权限中的 Everyone（如存在）'");
      }
      B.push('        # 根目录权限：同时设置共享权限和 NTFS 权限；同一账号的根权限与高级 NTFS 已按位或合并为一条');
      mergeAllows(rootAllowItems(s)).forEach(function (mg) {
        B.push('        # ' + mg.account + '：' + mg.sources.join(' + ') + (mg.sources.length > 1 ? '（已合并）' : '') + ' -> NTFS 0x' + mg.rights.toString(16).toUpperCase());
        if (mg.share) B.push('        Set-ShareAccess -ShareName $ShareName -Account ' + psQuote(mg.account) + " -Right '" + mg.share + "'");
        B.push('        Set-NtfsRule -Path $SharePath -Account ' + psQuote(mg.account) + ' -Rights ' + mg.rights + " -Type 'Allow'");
      });
      var groups = groupSubs(s.subs);
      if (groups.length) {
        B.push('        # 子文件夹特殊权限（同一子文件夹已先分组）');
        B = B.concat(psSubRules(groups, '$SharePath'));
      }
      B.push("        Write-Log ('----- 完成后的共享权限：' + $ShareName + ' -----')");
      B.push('        Get-SmbShareAccess -Name $ShareName | Format-Table AccountName, AccessControlType, AccessRight -AutoSize | Out-String -Stream | ForEach-Object { Write-ConsoleSafe ([string]$_) }');
      B.push('        & icacls.exe $SharePath');
      B.push('    }');
      B.push('}');
    });
    B.push('');
    B.push("Write-Log ('全部处理完成，日志：' + $LogFile) 'OK'");
    B.push('');
    var script = L.concat(wrapScript(B)).join('\n');
    var dup = assertUniqueAllow(script);
    if (dup.length) return { ok: false, errors: ['内部检查失败：同一路径同一账号出现多次 Allow 写入：' + dup.join('；')], notes: notes, script: '', baseName: baseName };
    return { ok: true, errors: [], notes: notes, script: script, baseName: baseName, bat: buildBat(baseName) };
  }

  function generateModify(m, opt) {
    var errors = [], notes = [];
    m = normalizeModify(m, opt, notes, errors);
    errors = errors.concat(validateModify(m));
    var baseName = modifyBaseName(m);
    if (errors.length) return { ok: false, errors: errors, notes: notes, script: '', diff: buildDiff(m), baseName: baseName };
    var share = String(m.shareName).trim();
    var L = [psHeader('修改 SMB 共享权限脚本：' + share, new Date().toLocaleString('zh-CN'))];
    L = L.concat(PS_CREDENTIAL);
    var pre = [];
    (m.perms || []).forEach(function (r) { pre.push(r.account); });
    if (m.adv && m.adv.enabled) pre.push(m.adv.account);
    (m.subs || []).forEach(function (r) { pre.push(r.account); });
    L.push('$PrecheckAccounts = ' + psAccountList(pre));
    L.push('Test-AccountsOrStop -Accounts $PrecheckAccounts');
    L.push('');
    L.push('$ShareName = ' + psQuote(share));
    L.push('$share = Get-SmbShare -Name $ShareName -ErrorAction SilentlyContinue');
    L.push("if (-not $share) { Write-Log ('找不到共享：' + $ShareName) 'ERROR'; exit 1 }");
    L.push('$SharePath = [string]$share.Path');
    if (m.subFolder) {
      L.push('$TargetPath = Join-Path $SharePath ' + psQuote(String(m.subFolder).trim()));
      L.push("if (-not (Test-UnderRoot $SharePath $TargetPath)) { Write-Log ('子文件夹路径越界，已退出：' + $TargetPath) 'ERROR'; exit 1 }");
      L.push("if (-not (Test-Path -LiteralPath $TargetPath)) { Write-Log ('子文件夹不存在，已退出：' + $TargetPath) 'ERROR'; exit 1 }");
    } else {
      L.push('$TargetPath = $SharePath');
    }
    L.push('$Recurse = ' + (m.recurse ? '$true' : '$false'));
    L.push('');
    L.push('# 执行前先打印当前共享与 NTFS 权限');
    L.push('Show-CurrentPermissions -ShareName $ShareName -Path $TargetPath');
    L.push('# 修改前自动备份 ACL');
    L.push('Backup-Acl -Path $TargetPath -Tag $ShareName');
    L.push('');
    L.push('# 计划变更（原来 → 改为）：');
    buildDiff(m).forEach(function (d) { L.push('#   ' + (d.obj + '：' + d.from + ' → ' + d.to).replace(/[\r\n]/g, ' ')); });
    L.push('');
    var advAcctKey = (m.adv && m.adv.enabled) ? m.adv.account.trim().toLowerCase() : null;
    var advUsed = false;
    var doneAllow = {};
    (m.perms || []).forEach(function (r) {
      var acct = psQuote(r.account.trim());
      if (r.action === 'remove') {
        L.push('# 删：' + r.account.trim());
        if (!m.subFolder) L.push('Remove-ShareAccess -ShareName $ShareName -Account ' + acct);
        L.push('foreach ($p in (Get-TargetList -Path $TargetPath -Recurse $Recurse)) { Remove-NtfsAccount -Path $p -Account ' + acct + ' }');
      } else {
        var key = r.account.trim().toLowerCase();
        if (doneAllow[key]) { L.push('# ' + r.account.trim() + ' 的后续行已合并到上一条，跳过重复写入'); return; }
        doneAllow[key] = true;
        // 同一账号的所有 加/改 行 + 高级 NTFS 按位或合并
        var items = [];
        (m.perms || []).forEach(function (q) {
          if (q.action !== 'remove' && q.account.trim().toLowerCase() === key) items.push({ account: q.account, rights: LEVELS[q.level].rights, share: LEVELS[q.level].share, source: (q.action === 'add' ? '加 ' : '改 ') + LEVELS[q.level].label });
        });
        if (advAcctKey === key) { var am0 = advMask(m.adv.keys); items.push({ account: m.adv.account, rights: am0.mask, source: '高级 NTFS ' + am0.names.join(',') }); advUsed = true; }
        var mg = mergeAllows(items)[0];
        L.push('# ' + (r.action === 'add' ? '加' : '改（一次改完共享权限和 NTFS 权限）') + '：' + mg.account + ' -> ' + mg.sources.join(' + ') + (mg.sources.length > 1 ? '（已按位或合并）' : '') + ' NTFS 0x' + mg.rights.toString(16).toUpperCase());
        if (mg.share) {
          if (!m.subFolder) L.push('Set-ShareAccess -ShareName $ShareName -Account ' + psQuote(mg.account) + " -Right '" + mg.share + "'");
          else L.push("# 目标是子文件夹，共享权限在共享根上，不改共享权限");
        }
        L.push('foreach ($p in (Get-TargetList -Path $TargetPath -Recurse $Recurse)) { Set-NtfsRule -Path $p -Account ' + psQuote(mg.account) + ' -Rights ' + mg.rights + " -Type 'Allow' }");
      }
    });
    if (m.adv && m.adv.enabled && !advUsed) {
      var am = advMask(m.adv.keys);
      L.push('# 高级 NTFS：' + m.adv.account.trim() + ' 授予 ' + am.names.join(', '));
      L.push('foreach ($p in (Get-TargetList -Path $TargetPath -Recurse $Recurse)) { Set-NtfsRule -Path $p -Account ' + psQuote(m.adv.account.trim()) + ' -Rights ' + am.mask + " -Type 'Allow' }");
    }
    var groups = groupSubs(m.subs);
    if (groups.length) {
      L.push('# 子文件夹特殊权限（同一子文件夹已先分组）');
      L.push('if ($true) {');
      L = L.concat(psSubRules(groups, '$SharePath'));
      L.push('}');
    }
    L.push('');
    L.push("Write-Log '----- 修改后的权限 -----'");
    L.push('Show-CurrentPermissions -ShareName $ShareName -Path $TargetPath');
    L.push("Write-Log ('修改完成，日志：' + $LogFile) 'OK'");
    L.push('');
    var script = wrapModify(L);
    var dup = assertUniqueAllow(script);
    if (dup.length) return { ok: false, errors: ['内部检查失败：同一路径同一账号出现多次 Allow 写入：' + dup.join('；')], notes: notes, script: '', diff: buildDiff(m), baseName: baseName };
    return { ok: true, errors: [], notes: notes, script: script, diff: buildDiff(m), baseName: baseName, bat: buildBat(baseName) };
  }

  function modifyBatchBaseName(list) {
    if (!list || !list.length) return 'SMB-Modify-share';
    if (list.length > 1) return 'SMB-Modify-Batch-' + list.length + 'shares';
    return modifyBaseName(list[0]);
  }

  function generateModifyBatch(list, opt) {
    if (!list || !list.length) return { ok: false, errors: ['修改清单为空，请先加入修改任务'], notes: [], script: '', baseName: 'SMB-Modify-share' };
    if (list.length === 1) return generateModify(list[0], opt);
    var errors = [], notes = [];
    var normList = list.map(function (m, idx) {
      var me = [], mn = [];
      var nm = normalizeModify(m, opt, mn, me);
      me = me.concat(validateModify(nm));
      mn.forEach(function (n) { notes.push('第 ' + (idx + 1) + ' 个修改任务：' + n); });
      me.forEach(function (e) { errors.push('第 ' + (idx + 1) + ' 个修改任务（' + (m.shareName || '未填共享名') + '）：' + e); });
      return nm;
    });
    var baseName = modifyBatchBaseName(normList);
    if (errors.length) return { ok: false, errors: errors, notes: notes, script: '', baseName: baseName };
    var L = [psHeader('批量修改 SMB 共享权限脚本（共 ' + normList.length + ' 个共享任务）', new Date().toLocaleString('zh-CN'))];
    var B = [];
    B = B.concat(PS_CREDENTIAL);
    var pre = [];
    normList.forEach(function (m) {
      (m.perms || []).forEach(function (r) { pre.push(r.account); });
      if (m.adv && m.adv.enabled) pre.push(m.adv.account);
      (m.subs || []).forEach(function (r) { pre.push(r.account); });
    });
    B.push('$PrecheckAccounts = ' + psAccountList(pre));
    B.push('Test-AccountsOrStop -Accounts $PrecheckAccounts');
    B.push("Write-Log '脚本开始执行，共 " + normList.length + " 个共享修改任务'");
    normList.forEach(function (m, idx) {
      var share = String(m.shareName).trim();
      B.push('');
      B.push('# ------------------------------------------------------------');
      B.push('# [' + (idx + 1) + '] 修改共享 ' + share + (m.subFolder ? '（子文件夹：' + m.subFolder + '）' : ''));
      B.push('# ------------------------------------------------------------');
      B.push("Write-Log '===== 开始修改共享 " + share.replace(/'/g, '') + " ====='");
      B.push('$ShareName = ' + psQuote(share));
      B.push('$share = Get-SmbShare -Name $ShareName -ErrorAction SilentlyContinue');
      B.push("if (-not $share) { Write-Log ('找不到共享，已跳过：' + $ShareName) 'ERROR' }");
      B.push('else {');
      B.push('    $SharePath = [string]$share.Path');
      B.push('    $TargetOk = $true');
      if (m.subFolder) {
        B.push('    $TargetPath = Join-Path $SharePath ' + psQuote(String(m.subFolder).trim()));
        B.push("    if (-not (Test-UnderRoot $SharePath $TargetPath)) { Write-Log ('子文件夹路径越界，已跳过：' + $TargetPath) 'ERROR'; $TargetOk = $false }");
        B.push("    elseif (-not (Test-Path -LiteralPath $TargetPath)) { Write-Log ('子文件夹不存在，已跳过：' + $TargetPath) 'ERROR'; $TargetOk = $false }");
      } else {
        B.push('    $TargetPath = $SharePath');
      }
      B.push('    if ($TargetOk) {');
      B.push('        $Recurse = ' + (m.recurse ? '$true' : '$false'));
      B.push('        Show-CurrentPermissions -ShareName $ShareName -Path $TargetPath');
      B.push('        Backup-Acl -Path $TargetPath -Tag $ShareName');
      buildDiff(m).forEach(function (d) { B.push('        #   ' + (d.obj + '：' + d.from + ' → ' + d.to).replace(/[\r\n]/g, ' ')); });
      var advAcctKey = (m.adv && m.adv.enabled) ? m.adv.account.trim().toLowerCase() : null;
      var advUsed = false;
      var doneAllow = {};
      (m.perms || []).forEach(function (r) {
        var acct = psQuote(r.account.trim());
        if (r.action === 'remove') {
          B.push('        # 删：' + r.account.trim());
          if (!m.subFolder) B.push('        Remove-ShareAccess -ShareName $ShareName -Account ' + acct);
          B.push('        foreach ($p in (Get-TargetList -Path $TargetPath -Recurse $Recurse)) { Remove-NtfsAccount -Path $p -Account ' + acct + ' }');
        } else {
          var key = r.account.trim().toLowerCase();
          if (doneAllow[key]) { B.push('        # ' + r.account.trim() + ' 的后续行已合并到上一条，跳过重复写入'); return; }
          doneAllow[key] = true;
          var items = [];
          (m.perms || []).forEach(function (q) {
            if (q.action !== 'remove' && q.account.trim().toLowerCase() === key) items.push({ account: q.account, rights: LEVELS[q.level].rights, share: LEVELS[q.level].share, source: (q.action === 'add' ? '加 ' : '改 ') + LEVELS[q.level].label });
          });
          if (advAcctKey === key) { var am0 = advMask(m.adv.keys); items.push({ account: m.adv.account, rights: am0.mask, source: '高级 NTFS ' + am0.names.join(',') }); advUsed = true; }
          var mg = mergeAllows(items)[0];
          B.push('        # ' + (r.action === 'add' ? '加' : '改') + '：' + mg.account + ' -> ' + mg.sources.join(' + '));
          if (mg.share && !m.subFolder) B.push('        Set-ShareAccess -ShareName $ShareName -Account ' + psQuote(mg.account) + " -Right '" + mg.share + "'");
          B.push('        foreach ($p in (Get-TargetList -Path $TargetPath -Recurse $Recurse)) { Set-NtfsRule -Path $p -Account ' + psQuote(mg.account) + ' -Rights ' + mg.rights + " -Type 'Allow' }");
        }
      });
      if (m.adv && m.adv.enabled && !advUsed) {
        var am = advMask(m.adv.keys);
        B.push('        # 高级 NTFS：' + m.adv.account.trim() + ' 授予 ' + am.names.join(', '));
        B.push('        foreach ($p in (Get-TargetList -Path $TargetPath -Recurse $Recurse)) { Set-NtfsRule -Path $p -Account ' + psQuote(m.adv.account.trim()) + ' -Rights ' + am.mask + " -Type 'Allow' }");
      }
      var groups = groupSubs(m.subs);
      if (groups.length) {
        B.push('        # 子文件夹特殊权限（同一子文件夹已先分组）');
        psSubRules(groups, '$SharePath').forEach(function (line) { B.push('    ' + line); });
      }
      B.push("        Write-Log '----- 修改后的权限 -----'");
      B.push('        Show-CurrentPermissions -ShareName $ShareName -Path $TargetPath');
      B.push('    }');
      B.push('}');
    });
    B.push('');
    B.push("Write-Log ('全部修改任务完成，日志：' + $LogFile) 'OK'");
    B.push('');
    var script = L.concat(wrapScript(B)).join('\n');
    var dup = assertUniqueAllow(script);
    if (dup.length) return { ok: false, errors: ['内部检查失败：同一路径同一账号出现多次 Allow 写入：' + dup.join('；')], notes: notes, script: '', baseName: baseName };
    return { ok: true, errors: [], notes: notes, script: script, baseName: baseName, bat: buildBat(baseName) };
  }

  // 修改脚本：头部函数之后的主体包进 try/catch/finally
  function wrapModify(L) {
    var head = psHeader('', '').split('\n');
    var idx = -1;
    for (var i = 0; i < L.length; i++) { if (L[i] === PS_CREDENTIAL[0]) { idx = i; break; } }
    return L.slice(0, idx).concat(wrapScript(L.slice(idx))).join('\n');
  }

  // 下载内容：UTF-8 BOM + CRLF
  function toDownloadText(script) {
    return '\uFEFF' + String(script).replace(/\r?\n/g, '\r\n');
  }

  global.SMBCore = {
    LEVELS: LEVELS, ADV_RIGHTS: ADV_RIGHTS, PRESETS: PRESETS, CACHE_HINTS: CACHE_HINTS,
    psQuote: psQuote, checkName: checkName, checkRoot: checkRoot, checkAccount: checkAccount,
    isProtectedAdmin: isProtectedAdmin, templateRows: templateRows, advMask: advMask, groupSubs: groupSubs,
    validateCreate: validateCreate, validateModify: validateModify, buildDiff: buildDiff,
    generateCreate: generateCreate, generateModify: generateModify, generateModifyBatch: generateModifyBatch, toDownloadText: toDownloadText,
    finalShareName: finalShareName, levelLabel: levelLabel,
    normalizeAccount: normalizeAccount,
    assertUniqueAllow: assertUniqueAllow, mergeAllows: mergeAllows,
    asciiSlug: asciiSlug, createBaseName: createBaseName, modifyBaseName: modifyBaseName, modifyBatchBaseName: modifyBatchBaseName, buildBat: buildBat, toBatBytes: toBatBytes
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* SMB 权限 · 界面逻辑与工作台台账桥接（严格限定在 #smb_root 与 smb_ 前缀内，与工作台零冲突） */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var rootEl = document.getElementById('smb_root');
  if (!rootEl || !window.SMBCore) return;
  var C = window.SMBCore;
  var $ = function (id) { return document.getElementById('smb_' + id); };
  var STORE_KEY = 'smb-permissions-settings-v52';

  // ---------- 设置（只存根目录、域名与防误操作开关，绝不存密码） ----------
  var settings = { root: 'D:\\Shares', domain: 'CONTOSO', dns: '', requireAuth: true };
  function loadSettingsFromStorage() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        if (typeof saved.root === 'string' && saved.root) settings.root = saved.root;
        if (typeof saved.requireAuth === 'boolean') settings.requireAuth = saved.requireAuth;
        if (typeof saved.netbios === 'string') {
          settings.domain = saved.netbios;
          if (typeof saved.dns === 'string') settings.dns = saved.dns;
        } else if (typeof saved.domain === 'string') {
          if (saved.domain.indexOf('.') >= 0) { settings.dns = saved.domain; settings.domain = 'CONTOSO'; }
          else settings.domain = saved.domain;
          saveSettingsToStorage();
        }
      }
    } catch (e) {}
  }
  function saveSettingsToStorage() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        root: settings.root, netbios: settings.domain, dns: settings.dns, requireAuth: settings.requireAuth !== false
      }));
    } catch (e) {}
  }
  loadSettingsFromStorage();
  function domainOpt() { return { netbios: settings.domain, dns: settings.dns }; }
  function formatAcctWithDomain(acct) {
    var s = String(acct || '').trim();
    if (!s) return '';
    if (s.indexOf('\\') >= 0 || /^everyone$/i.test(s) || /^users$/i.test(s) || /^system$/i.test(s) || /^administrators$/i.test(s)) return s;
    return settings.domain ? (settings.domain + '\\' + s) : s;
  }

  function toast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }
  function showErrors(id, errs) {
    var el = $(id); if (!el) return;
    if (!errs || !errs.length) { el.classList.remove('show'); el.innerHTML = ''; return; }
    el.innerHTML = '<b>请先修正以下问题：</b><ul>' + errs.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
    el.classList.add('show');
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function openModal(id) { var el = $(id); if (el) el.classList.add('show'); }
  function closeModal(id) { var el = $(id); if (el) el.classList.remove('show'); }
  function logAudit(action, detail) {
    try { if (typeof window.recordAuditLog === 'function') window.recordAuditLog('公共盘', action, detail); } catch (e) {}
  }

  // ---------- 渐进式披露：可折叠高级卡片 ----------
  function setCollapseOpen(id, open) {
    var el = $(id); if (!el) return;
    el.classList.toggle('is-open', !!open);
  }
  rootEl.querySelectorAll('[data-smb-toggle]').forEach(function (head) {
    head.addEventListener('click', function () {
      var card = $(head.getAttribute('data-smb-toggle'));
      if (card) card.classList.toggle('is-open');
    });
  });

  // ---------- 内部视图切换（新建共享 / 修改权限） ----------
  function switchView(v) {
    rootEl.querySelectorAll('.view').forEach(function (s) { s.classList.toggle('active', s.id === 'smb_view-' + v); });
    rootEl.querySelectorAll('.smb-nav-btn[data-smb-view]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-smb-view') === v); });
    refreshSuggestions();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  rootEl.querySelectorAll('.smb-nav-btn[data-smb-view]').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.getAttribute('data-smb-view')); });
  });

  // ---------- 动态联想数据源（读取工作台公共盘 + 资产表） ----------
  function refreshSuggestions() {
    var dlS = $('dlShares'), dlA = $('dlAccounts');
    var drives = {}, driveList = [];
    var accts = {}, acctList = [];
    try {
      if (Array.isArray(window.driveData)) {
        window.driveData.forEach(function (r) {
          var d = String(r['公共盘名称'] || '').trim();
          if (d && !drives[d.toLowerCase()]) { drives[d.toLowerCase()] = 1; driveList.push(d); }
          var a = String(r['域账号'] || '').trim();
          var u = String(r['使用人'] || '').trim();
          if (a) {
            var fa = formatAcctWithDomain(a);
            if (!accts[fa.toLowerCase()]) { accts[fa.toLowerCase()] = u || a; acctList.push({ v: fa, label: u ? (u + ' · ' + a) : fa }); }
          }
        });
      }
      if (Array.isArray(window.data)) {
        window.data.forEach(function (r) {
          var a = String(r['域账号'] || '').trim();
          var u = String(r['使用人'] || '').trim();
          if (a) {
            var fa = formatAcctWithDomain(a);
            if (!accts[fa.toLowerCase()]) { accts[fa.toLowerCase()] = u || a; acctList.push({ v: fa, label: u ? (u + ' · ' + a) : fa }); }
          }
        });
      }
    } catch (e) {}
    if (dlS) dlS.innerHTML = driveList.map(function (d) { return '<option value="' + esc(d) + '">'; }).join('');
    if (dlA) dlA.innerHTML = acctList.map(function (it) { return '<option value="' + esc(it.v) + '" label="' + esc(it.label) + '">'; }).join('');
  }

  // ---------- 域账号验证（凭据只在内存；可在设置中开关） ----------
  var auth = { user: '', pass: '', until: 0, always: false };
  var pendingAction = null;
  function authValid() { return settings.requireAuth === false || (!auth.always && !!auth.user && Date.now() < auth.until); }
  function clearAuth() { auth.user = ''; auth.pass = ''; auth.until = 0; }
  function renderAuth() {
    var pill = $('authPill'), txt = $('authText'), lockBtn = $('lockBtn');
    if (!pill || !txt) return;
    if (settings.requireAuth === false) {
      txt.textContent = '已关闭前置验证（执行时服务器核验）';
      pill.classList.add('ok');
      if (lockBtn) lockBtn.style.display = 'none';
      return;
    }
    if (lockBtn) lockBtn.style.display = '';
    if (authValid()) {
      var left = Math.max(0, auth.until - Date.now());
      var mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
      txt.textContent = '已验证 · ' + auth.user + ' · 剩余 ' + mm + ':' + (ss < 10 ? '0' : '') + ss;
      pill.classList.add('ok');
    } else {
      txt.textContent = auth.always ? '未验证（每次都重新验证）' : '未验证';
      pill.classList.remove('ok');
    }
  }
  setInterval(renderAuth, 1000);
  function requireAuth(action) {
    if (authValid()) { action(); return; }
    pendingAction = action;
    $('authUser').value = ''; $('authPass').value = '';
    $('authAlways').checked = auth.always;
    showErrors('authErrors', []);
    openModal('authModal');
    setTimeout(function () { $('authUser').focus(); }, 30);
  }
  $('authOk').addEventListener('click', function () {
    var u = $('authUser').value.trim(), p = $('authPass').value;
    var errs = [];
    if (!u) errs.push('请输入域账号');
    if (!p) errs.push('请输入域密码');
    if (errs.length) { showErrors('authErrors', errs); return; }
    auth.user = u; auth.pass = p;
    auth.always = $('authAlways').checked;
    auth.until = Date.now() + 15 * 60 * 1000;
    $('authPass').value = '';
    closeModal('authModal');
    renderAuth();
    var a = pendingAction; pendingAction = null;
    if (a) a();
  });
  $('authPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('authOk').click(); });
  $('authCancel').addEventListener('click', function () { pendingAction = null; $('authPass').value = ''; closeModal('authModal'); });
  $('lockBtn').addEventListener('click', function () {
    clearAuth(); pendingAction = null; renderAuth();
    toast('已锁定，下次添加用户需重新输入域账号密码');
  });
  window.addEventListener('pagehide', clearAuth);
  window.addEventListener('beforeunload', clearAuth);

  // ---------- 状态数据 ----------
  var create = null, queue = [], modify = null, mQueue = [], folderTouched = false;
  function newCreate(tpl) {
    return {
      template: tpl || 'dept', shareName: '', folderName: '', root: settings.root, description: '', hidden: false,
      caching: 'Manual', accessBased: true, clearEveryone: true,
      perms: C.templateRows(tpl || 'dept', settings.domain),
      adv: { enabled: false, account: '', keys: C.PRESETS.read.slice() },
      subs: []
    };
  }
  function newModify() {
    return { shareName: '', subFolder: '', recurse: false, perms: [], adv: { enabled: false, account: '', keys: C.PRESETS.read.slice() }, subs: [] };
  }
  create = newCreate('dept'); modify = newModify();

  var levelOpts = function (sel) {
    return ['read', 'change', 'full'].map(function (l) { return '<option value="' + l + '"' + (l === sel ? ' selected' : '') + '>' + C.LEVELS[l].label + '</option>'; }).join('');
  };

  // ---------- 高级徽章 & 风险横幅 ----------
  function updateCollapseBadges() {
    var cAdvB = $('cAdvBadge'), mAdvB = $('mAdvBadge'), cSubB = $('cSubBadge'), mSubB = $('mSubBadge');
    if (cAdvB) {
      cAdvB.textContent = create.adv.enabled ? ('已启用 · ' + create.adv.keys.length + ' 项') : '未启用';
      cAdvB.classList.toggle('is-active', !!create.adv.enabled);
    }
    if (mAdvB) {
      mAdvB.textContent = modify.adv.enabled ? ('已启用 · ' + modify.adv.keys.length + ' 项') : '未启用';
      mAdvB.classList.toggle('is-active', !!modify.adv.enabled);
    }
    if (cSubB) {
      cSubB.textContent = create.subs.length + ' 条规则';
      cSubB.classList.toggle('is-active', create.subs.length > 0);
    }
    if (mSubB) {
      mSubB.textContent = modify.subs.length + ' 条规则';
      mSubB.classList.toggle('is-active', modify.subs.length > 0);
    }
  }
  function updateRiskBars() {
    var cTags = [];
    if (create.clearEveryone) cTags.push('断开继承并清除 Everyone');
    if (create.hidden) cTags.push('创建隐藏共享 ($)');
    if (create.subs.some(function (r) { return r.mode === 'deny'; })) cTags.push('含子文件夹 Deny 拒绝规则（优先级最高）');
    if (queue.length > 1) cTags.push('清单合并批量建盘（' + queue.length + ' 个共享）');
    var cBar = $('cRiskBar'), cWrap = $('cRiskTags');
    if (cBar && cWrap) {
      cWrap.innerHTML = cTags.map(function (t) { return '<span class="smb-risk-tag">' + esc(t) + '</span>'; }).join('');
      cBar.classList.toggle('show', cTags.length > 0);
    }

    var mTags = [];
    var allMod = mQueue.length ? mQueue.concat([modify]) : [modify];
    var rmCnt = 0, denyCnt = 0, recCnt = 0;
    allMod.forEach(function (item) {
      if (item.recurse) recCnt++;
      (item.perms || []).forEach(function (p) { if (p.action === 'remove') rmCnt++; });
      (item.subs || []).forEach(function (s) { if (s.mode === 'deny') denyCnt++; });
    });
    if (rmCnt) mTags.push('将移除 ' + rmCnt + ' 条共享/NTFS 权限');
    if (recCnt) mTags.push('已勾选递归应用到所有子文件夹 (-Recurse)');
    if (denyCnt) mTags.push('含 ' + denyCnt + ' 条子文件夹 Deny 拒绝规则');
    if (mQueue.length > 0) mTags.push('修改清单含 ' + mQueue.length + ' 个共享任务');
    var mBar = $('mRiskBar'), mWrap = $('mRiskTags');
    if (mBar && mWrap) {
      mWrap.innerHTML = mTags.map(function (t) { return '<span class="smb-risk-tag">' + esc(t) + '</span>'; }).join('');
      mBar.classList.toggle('show', mTags.length > 0);
    }
  }

  function focusOutputCard(cardId) {
    var el = $(cardId);
    if (!el) return;
    el.classList.remove('smb-out-flash');
    void el.offsetWidth;
    el.classList.add('smb-out-flash');
    setTimeout(function () { el.classList.remove('smb-out-flash'); }, 1500);
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---------- 新建共享：表单 <-> 状态 ----------
  function readCreateForm() {
    create.shareName = $('cShare').value;
    create.folderName = $('cFolder').value || $('cShare').value;
    create.root = $('cRoot').value;
    create.description = $('cDesc').value;
    create.hidden = $('cHidden').checked;
    create.caching = $('cCache').value;
    create.accessBased = $('cAbe').checked;
    create.clearEveryone = $('cClear').checked;
    create.adv.enabled = $('cAdvOn').checked;
    create.adv.account = $('cAdvAcct').value;
    create.adv.keys = Array.prototype.map.call(document.querySelectorAll('#smb_cRights input:checked'), function (i) { return i.value; });
    create.perms = Array.prototype.map.call($('cPermBody').querySelectorAll('tr[data-i]'), function (tr) {
      return { account: tr.querySelector('.acct').value, level: tr.querySelector('.lvl').value };
    });
    var st0 = create;
    create.subs = Array.prototype.map.call($('cSubBody').querySelectorAll('tr[data-i]'), function (tr) {
      var lv = tr.querySelector('.lvl');
      return { folder: tr.querySelector('.folder').value, mode: tr.querySelector('.mode').value, account: tr.querySelector('.acct').value, level: lv ? lv.value : (st0.subs[+tr.getAttribute('data-i')] || {}).level || 'read' };
    });
    updateCollapseBadges();
    updateRiskBars();
    return create;
  }
  function writeCreateForm() {
    $('cShare').value = create.shareName;
    $('cFolder').value = create.folderName;
    $('cRoot').value = create.root;
    $('cDesc').value = create.description;
    $('cHidden').checked = create.hidden;
    $('cCache').value = create.caching;
    $('cAbe').checked = create.accessBased;
    $('cClear').checked = create.clearEveryone;
    $('cAdvOn').checked = create.adv.enabled;
    $('cAdvAcct').value = create.adv.account;
    renderRights('cRights', create.adv.keys);
    $('cAdvBody').classList.toggle('disabled', !create.adv.enabled);
    if (create.adv.enabled) setCollapseOpen('sec-adv', true);
    if (create.subs.length) setCollapseOpen('sec-sub', true);
    rootEl.querySelectorAll('.tpl').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tpl') === create.template); });
    renderPerms('c'); renderSubs('c'); updateHints(); updateCollapseBadges(); updateRiskBars();
  }

  function renderRights(id, keys) {
    $(id).innerHTML = C.ADV_RIGHTS.map(function (r, i) {
      return '<label class="right"><input type="checkbox" value="' + r.key + '"' + (keys.indexOf(r.key) >= 0 ? ' checked' : '') + '>' +
        '<span style="display:block"><b>' + (i + 1) + '. ' + esc(r.name) + '（<code>' + r.en + '</code>）</b><span>' + esc(r.scene) + '</span></span></label>';
    }).join('');
  }

  function renderPerms(which) {
    var st = which === 'c' ? create : modify;
    var body = $(which + 'PermBody');
    if (!st.perms.length) { body.innerHTML = '<tr><td colspan="5" class="empty">暂无，点击右上角添加</td></tr>'; return; }
    body.innerHTML = st.perms.map(function (r, i) {
      if (which === 'c') {
        return '<tr data-i="' + i + '"><td><input type="text" class="acct" list="smb_dlAccounts" value="' + esc(r.account) + '" placeholder="域\\账号或组名"></td>' +
          '<td><select class="lvl">' + levelOpts(r.level) + '</select></td>' +
          '<td><button type="button" class="btn small danger" data-del="perm">删除</button></td></tr>';
      }
      var beforeOpts = '<option value="">未知</option>' + ['read', 'change', 'full'].map(function (l) { return '<option value="' + l + '"' + (r.before === l ? ' selected' : '') + '>' + C.LEVELS[l].label + '</option>'; }).join('');
      return '<tr data-i="' + i + '"><td><select class="act">' + [['add', '加'], ['change', '改'], ['remove', '删']].map(function (a) { return '<option value="' + a[0] + '"' + (r.action === a[0] ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select></td>' +
        '<td><input type="text" class="acct" list="smb_dlAccounts" value="' + esc(r.account) + '" placeholder="域\\账号或组名"></td>' +
        '<td><select class="before">' + beforeOpts + '</select></td>' +
        '<td>' + (r.action === 'remove' ? '<span class="denied">移除</span><select class="lvl" hidden>' + levelOpts(r.level) + '</select>' : '<select class="lvl">' + levelOpts(r.level) + '</select>') + '</td>' +
        '<td><button type="button" class="btn small danger" data-del="perm">删除</button></td></tr>';
    }).join('');
  }

  function renderSubs(which) {
    var st = which === 'c' ? create : modify;
    var body = $(which + 'SubBody');
    if (!st.subs.length) { body.innerHTML = '<tr><td colspan="5" class="empty">暂无子文件夹规则</td></tr>'; return; }
    body.innerHTML = st.subs.map(function (r, i) {
      var deny = r.mode === 'deny';
      return '<tr data-i="' + i + '"><td><input type="text" class="folder" value="' + esc(r.folder) + '" placeholder="例如 机密"></td>' +
        '<td><select class="mode"><option value="allow"' + (!deny ? ' selected' : '') + '>仅以下人可进</option><option value="deny"' + (deny ? ' selected' : '') + '>以下人禁止进</option></select></td>' +
        '<td><input type="text" class="acct" list="smb_dlAccounts" value="' + esc(r.account) + '" placeholder="域\\账号或组名"></td>' +
        '<td>' + (deny ? '<span class="denied">已拒绝，权限无效</span>' : '<select class="lvl">' + levelOpts(r.level) + '</select>') + '</td>' +
        '<td><button type="button" class="btn small danger" data-del="sub">删除</button></td></tr>';
    }).join('');
  }

  function updateHints() {
    var p = settings.domain ? settings.domain + '\\' : '';
    $('tplDeptDesc').textContent = '默认：' + p + 'Dept-组名 读写；' + p + 'Dept-管理员组 完全控制';
    $('tplArchiveDesc').textContent = '默认：' + (p ? p + 'Domain Users' : 'Users') + ' 只读（全员只读）';
    $('tplExplain').innerHTML = '<b>Dept-组名</b> 是部门普通成员组，比如 <code>' + esc(p || '') + '财务部</code>；<b>Dept-管理员组</b> 是部门管理员组，比如 <code>' + esc(p || '') + '财务部-管理员</code>。域名可点击上方「域名」胶囊或右上角设置图标修改' + (settings.domain ? '' : '（当前域名为空，使用本地组）') + '。';
    var sn = $('cShare').value.trim().replace(/\$$/, '');
    $('cShareHint').textContent = $('cHidden').checked && sn ? '实际共享名：' + sn + '$' : '';
    $('pillRoot').textContent = '根目录：' + settings.root;
    $('pillDomain').textContent = '域名：' + (settings.domain || '本地组') + (settings.dns ? '（DNS：' + settings.dns + '）' : '');
    $('pillQueue').textContent = '待新建：' + queue.length + ' 个';
    if ($('pillModQueue')) $('pillModQueue').textContent = '待修改：' + mQueue.length + ' 个';
  }

  // 事件：新建
  $('cShare').addEventListener('input', function () { if (!folderTouched) $('cFolder').value = $('cShare').value; updateHints(); });
  $('cFolder').addEventListener('input', function () { folderTouched = $('cFolder').value !== '' && $('cFolder').value !== $('cShare').value; });
  $('cHidden').addEventListener('change', function () { readCreateForm(); updateHints(); });
  $('cClear').addEventListener('change', function () { readCreateForm(); });
  $('cCache').addEventListener('change', updateHints);
  $('cAdvOn').addEventListener('change', function () {
    $('cAdvBody').classList.toggle('disabled', !this.checked);
    if (this.checked) setCollapseOpen('sec-adv', true);
    readCreateForm();
  });
  $('cRights').addEventListener('change', function () { readCreateForm(); });
  $('mAdvOn').addEventListener('change', function () {
    $('mAdvBody').classList.toggle('disabled', !this.checked);
    if (this.checked) setCollapseOpen('msec-adv', true);
    renderDiff();
  });

  rootEl.querySelectorAll('.tpl').forEach(function (b) {
    b.addEventListener('click', function () {
      readCreateForm();
      create.template = b.getAttribute('data-tpl');
      create.perms = C.templateRows(create.template, settings.domain);
      writeCreateForm();
      toast('已套用模板：' + (create.template === 'dept' ? '部门公共盘' : '只读归档盘'));
    });
  });

  rootEl.querySelectorAll('[data-preset]').forEach(function (b) {
    b.addEventListener('click', function () {
      var which = b.getAttribute('data-adv');
      var keys = C.PRESETS[b.getAttribute('data-preset')];
      renderRights(which + 'Rights', keys);
      if (which === 'c') { create.adv.keys = keys.slice(); updateCollapseBadges(); }
      else { modify.adv.keys = keys.slice(); renderDiff(); }
    });
  });

  function bindTable(which) {
    var st = function () { return which === 'c' ? create : modify; };
    $(which + 'PermBody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]'); if (!b) return;
      syncAll(); st().perms.splice(+b.closest('tr').getAttribute('data-i'), 1); renderPerms(which);
      if (which === 'm') renderDiff(); else { updateCollapseBadges(); updateRiskBars(); }
    });
    $(which + 'SubBody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]'); if (!b) return;
      syncAll(); st().subs.splice(+b.closest('tr').getAttribute('data-i'), 1); renderSubs(which);
      if (which === 'm') renderDiff(); else { updateCollapseBadges(); updateRiskBars(); }
    });
    $(which + 'SubBody').addEventListener('change', function (e) {
      if (!e.target.classList.contains('mode')) return;
      syncAll(); renderSubs(which); if (which === 'm') renderDiff(); else updateRiskBars();
    });
    $(which + 'PermBody').addEventListener('change', function (e) {
      if (which === 'm' && e.target.classList.contains('act')) { syncAll(); renderPerms('m'); }
      if (which === 'm') renderDiff();
    });
    $(which + 'PermBody').addEventListener('input', function () { if (which === 'm') renderDiff(); });
    $(which + 'SubBody').addEventListener('input', function () { if (which === 'm') renderDiff(); });
  }
  bindTable('c'); bindTable('m');

  function syncAll() { readCreateForm(); readModifyForm(); }

  function defaultAcct() { return ''; }
  $('cAddPerm').addEventListener('click', function () { requireAuth(function () { readCreateForm(); create.perms.push({ account: defaultAcct(), level: 'read' }); renderPerms('c'); }); });
  $('cAddSub').addEventListener('click', function () { requireAuth(function () { readCreateForm(); create.subs.push({ folder: '', mode: 'allow', account: defaultAcct(), level: 'read' }); setCollapseOpen('sec-sub', true); renderSubs('c'); updateCollapseBadges(); updateRiskBars(); }); });
  $('mAddPerm').addEventListener('click', function () { requireAuth(function () { readModifyForm(); modify.perms.push({ action: 'add', account: defaultAcct(), level: 'read', before: '' }); renderPerms('m'); renderDiff(); }); });
  $('mAddSub').addEventListener('click', function () { requireAuth(function () { readModifyForm(); modify.subs.push({ folder: '', mode: 'allow', account: defaultAcct(), level: 'read' }); setCollapseOpen('msec-sub', true); renderSubs('m'); renderDiff(); }); });

  // ---------- 新建清单 ----------
  function renderQueue() {
    var el = $('cQueue');
    if (!queue.length) el.innerHTML = '<div class="hint">待建清单为空。</div>';
    else el.innerHTML = queue.map(function (s, i) {
      return '<div class="queue-item"><div><b>' + (i + 1) + '. ' + esc(C.finalShareName(s)) + '</b> <span class="hint">' + esc(s.root) + '\\' + esc(s.folderName || s.shareName) + ' · 根权限 ' + s.perms.length + ' 行 · 子文件夹规则 ' + s.subs.length + ' 条</span></div>' +
        '<div class="row"><button type="button" class="btn small" data-edit="' + i + '">载入编辑</button><button type="button" class="btn small danger" data-rm="' + i + '">移除</button></div></div>';
    }).join('');
    updateHints(); updateRiskBars();
  }
  $('cQueue').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-rm')) { queue.splice(+b.getAttribute('data-rm'), 1); renderQueue(); }
    if (b.hasAttribute('data-edit')) {
      create = JSON.parse(JSON.stringify(queue[+b.getAttribute('data-edit')]));
      folderTouched = true; writeCreateForm(); toast('已载入清单项，修改后可再次加入清单');
    }
  });
  $('cAddQueue').addEventListener('click', function () {
    var s = JSON.parse(JSON.stringify(readCreateForm()));
    var errs = C.validateCreate(s, null, domainOpt());
    if (errs.length) { showErrors('cErrors', errs); return; }
    showErrors('cErrors', []);
    queue.push(s); renderQueue(); toast('已加入待建清单，共 ' + queue.length + ' 个共享');
  });
  var cBase = '', mBase = '';
  function showNotes(id, notes) {
    if (notes && notes.length) toast(notes.join('；'));
  }
  function outputCreate(res, auditLabel) {
    if (!res.ok) { showErrors('cErrors', res.errors); cBase = ''; $('cFileNames').textContent = ''; $('cOut').value = ''; return; }
    showErrors('cErrors', []);
    $('cOut').value = res.script;
    cBase = res.baseName;
    $('cFileNames').textContent = ' 文件名：' + cBase + '.ps1 / ' + cBase + '.bat / ' + cBase + '.zip';
    logAudit('生成SMB新建脚本', auditLabel || cBase);
    showNotes('cErrors', res.notes);
    if (!res.notes || !res.notes.length) toast('新建共享脚本已生成');
    focusOutputCard('sec-out');
  }
  $('cGenOne').addEventListener('click', function () {
    var item = JSON.parse(JSON.stringify(readCreateForm()));
    outputCreate(C.generateCreate([item], domainOpt()), '单盘：' + (item.shareName || ''));
  });
  $('cGenAll').addEventListener('click', function () {
    if (!queue.length) { showErrors('cErrors', ['待建清单为空，请先点击「加入待建清单」']); return; }
    outputCreate(C.generateCreate(JSON.parse(JSON.stringify(queue)), domainOpt()), '批量 ' + queue.length + ' 盘：' + queue.map(function (q) { return q.shareName; }).join('、'));
  });

  // ---------- 修改权限（支持单盘 + 多盘清单） ----------
  function writeModifyForm() {
    $('mShare').value = modify.shareName || '';
    $('mSub').value = modify.subFolder || '';
    $('mRecurse').checked = !!modify.recurse;
    $('mAdvOn').checked = !!(modify.adv && modify.adv.enabled);
    $('mAdvAcct').value = (modify.adv && modify.adv.account) || '';
    renderRights('mRights', (modify.adv && modify.adv.keys) || C.PRESETS.read.slice());
    $('mAdvBody').classList.toggle('disabled', !(modify.adv && modify.adv.enabled));
    if (modify.adv && modify.adv.enabled) setCollapseOpen('msec-adv', true);
    if (modify.subs && modify.subs.length) setCollapseOpen('msec-sub', true);
    renderPerms('m'); renderSubs('m'); renderDiff();
  }
  function readModifyForm() {
    modify.shareName = $('mShare').value;
    modify.subFolder = $('mSub').value.trim();
    modify.recurse = $('mRecurse').checked;
    modify.adv.enabled = $('mAdvOn').checked;
    modify.adv.account = $('mAdvAcct').value;
    modify.adv.keys = Array.prototype.map.call(document.querySelectorAll('#smb_mRights input:checked'), function (i) { return i.value; });
    modify.perms = Array.prototype.map.call($('mPermBody').querySelectorAll('tr[data-i]'), function (tr) {
      var lvl = tr.querySelector('.lvl');
      return { action: tr.querySelector('.act').value, account: tr.querySelector('.acct').value, before: tr.querySelector('.before').value, level: lvl ? lvl.value : 'read' };
    });
    modify.subs = Array.prototype.map.call($('mSubBody').querySelectorAll('tr[data-i]'), function (tr) {
      var lvl = tr.querySelector('.lvl');
      return { folder: tr.querySelector('.folder').value, mode: tr.querySelector('.mode').value, account: tr.querySelector('.acct').value, level: lvl ? lvl.value : 'read' };
    });
    updateCollapseBadges();
    updateRiskBars();
    return modify;
  }
  function renderDiff() {
    var m = readModifyForm();
    var rows = C.buildDiff(m);
    $('mDiff').innerHTML = rows.length ? rows.map(function (d) {
      return '<tr><td>' + esc(d.obj) + '</td><td>' + esc(d.from) + '</td><td class="arrow">→</td><td>' + esc(d.to) + '</td></tr>';
    }).join('') : '<tr><td colspan="4" class="empty">暂无变更</td></tr>';
  }
  function renderModifyQueue() {
    var el = $('mQueue');
    if (!el) return;
    if (!mQueue.length) {
      el.innerHTML = '<div class="hint">修改清单为空（单盘修改直接点「生成当前修改脚本」即可；多盘批量改权可逐个加入清单或从离职向导一键带入）。</div>';
    } else {
      el.innerHTML = '<div class="row" style="justify-content:space-between;margin-bottom:4px"><b style="font-size:13px">多盘修改清单（共 ' + mQueue.length + ' 个共享）</b><button type="button" class="btn small danger" id="smb_mClearQueue">清空清单</button></div>' +
        mQueue.map(function (item, i) {
          var addN = (item.perms || []).filter(function (p) { return p.action === 'add'; }).length;
          var chgN = (item.perms || []).filter(function (p) { return p.action === 'change'; }).length;
          var rmN = (item.perms || []).filter(function (p) { return p.action === 'remove'; }).length;
          var summary = [addN ? '加 ' + addN : '', chgN ? '改 ' + chgN : '', rmN ? '删 ' + rmN : '', (item.subs && item.subs.length) ? '子目录 ' + item.subs.length : ''].filter(Boolean).join(' · ') || '高级 NTFS';
          return '<div class="queue-item"><div><b>' + (i + 1) + '. ' + esc(item.shareName) + (item.subFolder ? ' \\ ' + esc(item.subFolder) : '') + '</b> <span class="hint">' + esc(summary) + (item.recurse ? ' · 递归子目录' : '') + '</span></div>' +
            '<div class="row"><button type="button" class="btn small" data-medit="' + i + '">载入编辑</button><button type="button" class="btn small danger" data-mrm="' + i + '">移除</button></div></div>';
        }).join('');
      var clr = $('mClearQueue');
      if (clr) clr.addEventListener('click', function () { mQueue = []; renderModifyQueue(); });
    }
    updateHints(); updateRiskBars();
  }
  $('mQueue').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-mrm')) { mQueue.splice(+b.getAttribute('data-mrm'), 1); renderModifyQueue(); }
    if (b.hasAttribute('data-medit')) {
      modify = JSON.parse(JSON.stringify(mQueue[+b.getAttribute('data-medit')]));
      writeModifyForm(); toast('已载入修改任务，调整后可重新加入清单');
    }
  });
  $('mAddQueue').addEventListener('click', function () {
    var item = JSON.parse(JSON.stringify(readModifyForm()));
    var testRes = C.generateModify(item, domainOpt());
    if (!testRes.ok) { showErrors('mErrors', testRes.errors); return; }
    showErrors('mErrors', []);
    mQueue.push(item); renderModifyQueue(); toast('已加入修改清单，共 ' + mQueue.length + ' 个共享');
  });
  function outputModify(res, auditLabel) {
    if (!res.ok) { showErrors('mErrors', res.errors); mBase = ''; $('mFileNames').textContent = ''; $('mOut').value = ''; return; }
    showErrors('mErrors', []);
    $('mOut').value = res.script;
    mBase = res.baseName;
    $('mFileNames').textContent = ' 文件名：' + mBase + '.ps1 / ' + mBase + '.bat / ' + mBase + '.zip';
    logAudit('生成SMB修改脚本', auditLabel || mBase);
    if (res.notes && res.notes.length) toast(res.notes.join('；')); else toast('修改脚本已生成');
    focusOutputCard('msec-out');
  }
  ['mShare', 'mSub', 'mAdvAcct'].forEach(function (id) { $(id).addEventListener('input', renderDiff); });
  $('mRecurse').addEventListener('change', renderDiff);
  $('mRights').addEventListener('change', renderDiff);
  $('mGen').addEventListener('click', function () {
    renderDiff();
    var item = JSON.parse(JSON.stringify(readModifyForm()));
    outputModify(C.generateModify(item, domainOpt()), '单盘：' + (item.shareName || ''));
  });
  $('mGenAll').addEventListener('click', function () {
    if (!mQueue.length) { showErrors('mErrors', ['修改清单为空，请先点击「加入修改清单」或从离职向导一键带入']); return; }
    outputModify(C.generateModifyBatch(JSON.parse(JSON.stringify(mQueue)), domainOpt()), '批量 ' + mQueue.length + ' 盘：' + mQueue.map(function (q) { return q.shareName; }).join('、'));
  });

  // ---------- 复制 / 下载 .ps1 / .bat / 一键打包 .zip ----------
  function copyText(id) {
    var ta = $(id);
    if (!ta.value) { toast('还没有生成脚本'); return; }
    var done = function () { toast('已复制到剪贴板'); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ta.value).then(done, fallback); else fallback();
    function fallback() { ta.removeAttribute('readonly'); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动选择复制'); } ta.setAttribute('readonly', ''); }
  }
  function saveBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function downloadPs1(id, base) {
    var v = $(id).value;
    if (!v || !base) { toast('还没有生成脚本'); return; }
    saveBlob(new Blob([C.toDownloadText(v)], { type: 'text/plain;charset=utf-8' }), base + '.ps1');
    logAudit('下载SMB脚本', base + '.ps1');
  }
  function downloadBat(id, base) {
    if (!$(id).value || !base) { toast('还没有生成脚本'); return; }
    saveBlob(new Blob([C.toBatBytes(C.buildBat(base))], { type: 'application/octet-stream' }), base + '.bat');
    logAudit('下载SMB启动器', base + '.bat');
  }
  function downloadZip(id, base) {
    var v = $(id).value;
    if (!v || !base) { toast('还没有生成脚本'); return; }
    if (typeof window.zipStore !== 'function') {
      toast('ZIP 组件未加载，请分别下载 .ps1 和 .bat');
      return;
    }
    var enc = new TextEncoder();
    var psBytes = enc.encode(C.toDownloadText(v));
    var batBytes = C.toBatBytes(C.buildBat(base));
    var zipBytes = window.zipStore([
      { name: base + '.ps1', data: psBytes },
      { name: base + '.bat', data: batBytes }
    ]);
    saveBlob(new Blob([zipBytes], { type: 'application/zip' }), base + '.zip');
    logAudit('打包下载SMB脚本ZIP', base + '.zip');
    toast('已打包下载 ' + base + '.zip（解压后双击 .bat 运行）');
  }
  $('cCopy').addEventListener('click', function () { copyText('cOut'); });
  $('mCopy').addEventListener('click', function () { copyText('mOut'); });
  $('cDownload').addEventListener('click', function () { downloadPs1('cOut', cBase); });
  $('mDownload').addEventListener('click', function () { downloadPs1('mOut', mBase); });
  $('cDownloadBat').addEventListener('click', function () { downloadBat('cOut', cBase); });
  $('mDownloadBat').addEventListener('click', function () { downloadBat('mOut', mBase); });
  $('cDownloadZip').addEventListener('click', function () { downloadZip('cOut', cBase); });
  $('mDownloadZip').addEventListener('click', function () { downloadZip('mOut', mBase); });

  // ---------- 设置 ----------
  function openSettings() {
    $('setRoot').value = settings.root;
    $('setDomain').value = settings.domain;
    $('setDns').value = settings.dns;
    if ($('setRequireAuth')) $('setRequireAuth').checked = settings.requireAuth !== false;
    showErrors('setErrors', []);
    openModal('settingsModal');
  }
  $('topSettings').addEventListener('click', openSettings);
  $('pillRoot').addEventListener('click', openSettings);
  $('pillDomain').addEventListener('click', openSettings);
  $('setCancel').addEventListener('click', function () { closeModal('settingsModal'); });
  $('setSave').addEventListener('click', function () {
    var root = $('setRoot').value.trim(), domain = $('setDomain').value.trim(), dns = $('setDns').value.trim();
    var reqAuth = $('setRequireAuth') ? $('setRequireAuth').checked : true;
    var errs = [];
    var nr = C.checkRoot(root, errs);
    if (domain && (!/^[A-Za-z0-9\-_]+$/.test(domain))) errs.push('NetBIOS 域名只能包含字母、数字、- _，不能含点号');
    if (domain.length > 15) errs.push('NetBIOS 域名最长 15 个字符');
    if (dns && (!/^[A-Za-z0-9\-.]+$/.test(dns) || dns.indexOf('.') < 0)) errs.push('DNS 域名格式不正确，例如 tpaicdom.com');
    if (errs.length) { showErrors('setErrors', errs); return; }
    syncAll();
    var oldRoot = settings.root, oldDomain = settings.domain;
    settings.root = nr; settings.domain = domain; settings.dns = dns; settings.requireAuth = reqAuth;
    saveSettingsToStorage();
    if (create.root === oldRoot || !create.root) create.root = settings.root;
    var remap = function (rows) {
      rows.forEach(function (r) {
        var a = r.account || '';
        if (oldDomain && a.toLowerCase().indexOf(oldDomain.toLowerCase() + '\\') === 0) a = a.slice(oldDomain.length + 1);
        if (domain && a && a.indexOf('\\') < 0 && /^(Dept-组名|Dept-管理员组|Domain Users)$/.test(a)) a = domain + '\\' + a;
        if (!domain && a === 'Domain Users' && create.template === 'archive') a = 'Users';
        if (domain && a === 'Users' && create.template === 'archive') a = domain + '\\Domain Users';
        r.account = a;
      });
    };
    remap(create.perms); remap(modify.perms); remap(create.subs); remap(modify.subs);
    writeCreateForm(); renderPerms('m'); renderSubs('m'); renderDiff(); updateHints(); renderAuth(); refreshSuggestions();
    closeModal('settingsModal'); toast('SMB 设置已保存');
  });

  // ---------- 使用须知 ----------
  $('noticeBtn').addEventListener('click', function () { openModal('noticeModal'); });
  $('noticeClose').addEventListener('click', function () { closeModal('noticeModal'); });

  // ---------- SMB 内部功能搜索 ----------
  var SEARCH = [
    { t: '新建共享', d: '打开新建共享页面', k: '新建 共享 create', go: function () { switchView('create'); } },
    { t: '新建共享 · 权限模板', d: '部门公共盘 / 只读归档盘', k: '模板 部门 公共盘 只读 归档', go: function () { switchView('create'); scrollToId('sec-template'); } },
    { t: '新建共享 · 基础信息', d: '共享名、文件夹名、根目录、隐藏共享、脱机缓存、AccessBased', k: '共享名 文件夹 隐藏 脱机缓存 manual none documents programs accessbased', go: function () { switchView('create'); scrollToId('sec-basic'); } },
    { t: '新建共享 · 根目录权限', d: '加一个人/组，只读/读写/完全控制', k: '根目录 权限 加一个人', go: function () { switchView('create'); scrollToId('sec-root'); } },
    { t: '新建共享 · 高级 NTFS', d: '展开 14 项 NTFS 权限', k: '高级 ntfs 14 遍历', go: function () { switchView('create'); setCollapseOpen('sec-adv', true); scrollToId('sec-adv'); } },
    { t: '新建共享 · 子文件夹特殊权限', d: '展开仅以下人可进 / 以下人禁止进', k: '子文件夹 禁止 仅可进', go: function () { switchView('create'); setCollapseOpen('sec-sub', true); scrollToId('sec-sub'); } },
    { t: '新建共享 · 共享清单', d: '多个盘一起合并生成', k: '清单 多盘 合并', go: function () { switchView('create'); scrollToId('sec-queue'); } },
    { t: '修改权限', d: '打开修改权限页面', k: '修改 权限 modify', go: function () { switchView('modify'); } },
    { t: '修改权限 · 根目录权限（加/改/删）', d: '选「改」一次改完共享和 NTFS 权限', k: '加 改 删 动作', go: function () { switchView('modify'); scrollToId('msec-root'); } },
    { t: '修改权限 · 高级 NTFS', d: '展开 14 项 NTFS 权限', k: '高级 ntfs 修改', go: function () { switchView('modify'); setCollapseOpen('msec-adv', true); scrollToId('msec-adv'); } },
    { t: '修改权限 · 子文件夹特殊权限', d: '展开子文件夹规则', k: '子文件夹 修改', go: function () { switchView('modify'); setCollapseOpen('msec-sub', true); scrollToId('msec-sub'); } },
    { t: '修改权限 · 变更对比与多盘清单', d: '原来 → 改为 · 多盘合并修改', k: '对比 原来 改为 清单 多盘 离职', go: function () { switchView('modify'); scrollToId('msec-diff'); } },
    { t: '设置 · 服务器根目录与域名', d: '配置根目录、NetBIOS/DNS 与前置验证开关', k: '设置 根目录 路径 域名 domain 本地组 验证', go: openSettings }
  ];
  function scrollToId(id) { setTimeout(function () { var el = $(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30); }
  var searchIdx = 0, searchHits = [];
  function renderSearch() {
    var q = $('searchInput').value.trim().toLowerCase();
    searchHits = SEARCH.filter(function (s) { return !q || (s.t + ' ' + s.d + ' ' + s.k).toLowerCase().indexOf(q) >= 0; });
    if (searchIdx >= searchHits.length) searchIdx = 0;
    $('searchList').innerHTML = searchHits.length ? searchHits.map(function (s, i) {
      return '<button type="button" class="search-item' + (i === searchIdx ? ' active' : '') + '" data-s="' + i + '"><span>' + esc(s.t) + '</span><small>' + esc(s.d) + '</small></button>';
    }).join('') : '<div class="empty">没有匹配的功能</div>';
  }
  function openSearch() { $('searchInput').value = ''; searchIdx = 0; renderSearch(); openModal('searchModal'); setTimeout(function () { $('searchInput').focus(); }, 30); }
  $('searchBtn').addEventListener('click', openSearch);
  $('searchInput').addEventListener('input', function () { searchIdx = 0; renderSearch(); });
  $('searchInput').addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); searchIdx = Math.min(searchIdx + 1, searchHits.length - 1); renderSearch(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); searchIdx = Math.max(searchIdx - 1, 0); renderSearch(); }
    else if (e.key === 'Enter' && searchHits[searchIdx]) { closeModal('searchModal'); searchHits[searchIdx].go(); }
  });
  $('searchList').addEventListener('click', function (e) { var b = e.target.closest('[data-s]'); if (!b) return; closeModal('searchModal'); searchHits[+b.getAttribute('data-s')].go(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.smb-overlay.show').forEach(function (o) {
        if (o.id === 'smb_authModal') pendingAction = null;
        o.classList.remove('show');
      });
    }
  });
  document.querySelectorAll('.smb-overlay').forEach(function (o) {
    o.addEventListener('mousedown', function (e) { if (e.target === o) { if (o.id === 'smb_authModal') pendingAction = null; o.classList.remove('show'); } });
  });

  // ---------- 公共盘台账 ↔ SMB 桥接 API ----------
  function mapDriveLevelToSmb(lv) {
    return lv === '管理员' ? 'full' : 'change';
  }
  window.SMBBridge = {
    refreshSuggestions: refreshSuggestions,
    getSettings: function () {
      return { root: settings.root, netbios: settings.domain, dns: settings.dns, requireAuth: settings.requireAuth !== false };
    },
    applySettings: function (obj) {
      if (!obj || typeof obj !== 'object') return;
      if (typeof obj.root === 'string' && obj.root.trim()) settings.root = obj.root.trim();
      if (typeof obj.netbios === 'string') settings.domain = obj.netbios.trim();
      if (typeof obj.dns === 'string') settings.dns = obj.dns.trim();
      if (typeof obj.requireAuth === 'boolean') settings.requireAuth = obj.requireAuth;
      saveSettingsToStorage();
      writeCreateForm(); renderAuth(); updateHints(); refreshSuggestions();
    },
    loadCreateFromDrive: function (driveName, rows, autoGenerate) {
      if (typeof window.navAction === 'function') window.navAction('drive-smb');
      switchView('create');
      create = newCreate('dept');
      create.shareName = driveName || '';
      create.folderName = driveName || '';
      folderTouched = false;
      var perms = [], seen = {};
      (rows || []).forEach(function (r) {
        var u = String(r['使用人'] || '').trim();
        var a = String(r['域账号'] || '').trim();
        if (u === 'Everyone') {
          if (!seen['everyone']) { seen['everyone'] = 1; perms.push({ account: 'Everyone', level: 'change' }); }
          return;
        }
        var acct = formatAcctWithDomain(a || u);
        if (!acct) return;
        var k = acct.toLowerCase();
        if (seen[k]) return;
        seen[k] = 1;
        perms.push({ account: acct, level: mapDriveLevelToSmb(String(r['权限级别'] || '').trim()) });
      });
      if (perms.length) create.perms = perms;
      writeCreateForm();
      if (autoGenerate && perms.length) {
        outputCreate(C.generateCreate([JSON.parse(JSON.stringify(readCreateForm()))], domainOpt()), '台账新建联动：' + driveName);
      } else {
        toast('已将公共盘「' + driveName + '」及 ' + perms.length + ' 条成员权限带入新建共享');
      }
    },
    loadModifyFromDrive: function (driveName, rows) {
      if (typeof window.navAction === 'function') window.navAction('drive-smb');
      switchView('modify');
      modify = newModify();
      modify.shareName = driveName || '';
      var perms = [], seen = {};
      (rows || []).forEach(function (r) {
        var u = String(r['使用人'] || '').trim();
        var a = String(r['域账号'] || '').trim();
        if (!u || u === 'Everyone') return;
        var acct = formatAcctWithDomain(a || u);
        if (!acct || seen[acct.toLowerCase()]) return;
        seen[acct.toLowerCase()] = 1;
        perms.push({ action: 'change', account: acct, before: '', level: mapDriveLevelToSmb(String(r['权限级别'] || '').trim()) });
      });
      modify.perms = perms;
      writeModifyForm();
      toast('已将公共盘「' + driveName + '」带入修改权限，请调整动作后生成脚本');
    },
    loadSingleModifyFromRecord: function (rec, action) {
      if (typeof window.navAction === 'function') window.navAction('drive-smb');
      switchView('modify');
      modify = newModify();
      modify.shareName = String(rec['公共盘名称'] || '').trim();
      var acct = formatAcctWithDomain(rec['域账号'] || rec['使用人'] || '');
      if (acct) {
        modify.perms = [{
          action: action || 'add',
          account: acct,
          before: '',
          level: mapDriveLevelToSmb(String(rec['权限级别'] || '').trim())
        }];
      }
      writeModifyForm();
      if (modify.shareName && modify.perms.length) {
        outputModify(C.generateModify(JSON.parse(JSON.stringify(readModifyForm())), domainOpt()), '台账授权联动：' + modify.shareName + ' · ' + acct);
      } else {
        toast('已带入修改权限，请补全域账号后生成脚本');
      }
    },
    loadOffboardRemoves: function (rows, label) {
      var byDrive = {}, order = [], skipped = 0;
      (rows || []).forEach(function (r) {
        var d = String(r['公共盘名称'] || '').trim();
        var a = String(r['域账号'] || '').trim();
        var u = String(r['使用人'] || '').trim();
        if (!d || u === 'Everyone') { skipped++; return; }
        var acct = formatAcctWithDomain(a || u);
        if (!acct) { skipped++; return; }
        var dk = d.toLowerCase();
        if (!byDrive[dk]) { byDrive[dk] = { shareName: d, subFolder: '', recurse: false, perms: [], adv: { enabled: false, account: '', keys: C.PRESETS.read.slice() }, subs: [], _seen: {} }; order.push(dk); }
        var g = byDrive[dk];
        if (!g._seen[acct.toLowerCase()]) {
          g._seen[acct.toLowerCase()] = 1;
          g.perms.push({ action: 'remove', account: acct, before: mapDriveLevelToSmb(String(r['权限级别'] || '').trim()), level: 'read' });
        }
      });
      if (!order.length) {
        toast('所选公共盘记录缺少有效共享名或域账号，无法生成删权脚本');
        return;
      }
      var tasks = order.map(function (k) { delete byDrive[k]._seen; return byDrive[k]; });
      if (typeof window.navAction === 'function') window.navAction('drive-smb');
      switchView('modify');
      modify = JSON.parse(JSON.stringify(tasks[0]));
      writeModifyForm();
      if (tasks.length === 1) {
        mQueue = [];
        renderModifyQueue();
        outputModify(C.generateModify(JSON.parse(JSON.stringify(tasks[0])), domainOpt()), '离职删权：' + (label || '') + '（' + tasks[0].shareName + '）');
      } else {
        mQueue = tasks;
        renderModifyQueue();
        outputModify(C.generateModifyBatch(JSON.parse(JSON.stringify(mQueue)), domainOpt()), '离职多盘删权：' + (label || '') + '（共 ' + tasks.length + ' 个共享）');
      }
      if (skipped) toast('已带入 ' + tasks.length + ' 个共享的删权脚本（跳过 ' + skipped + ' 条无账号/Everyone记录）');
    }
  };

  // ---------- 初始化 ----------
  writeCreateForm();
  writeModifyForm();
  renderQueue();
  renderModifyQueue();
  renderAuth();
  refreshSuggestions();
})();

