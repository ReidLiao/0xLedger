/* =====================================================================
   v6.0 企业级完整套件：
   1. 离线 AES-256-GCM 加密归档与解密恢复（Web Crypto PBKDF2 200k + AES-GCM）
   2. 固定资产批量报废向导 + A4 报废审批单（联动轻财务折旧净值）
   3. 轻量可选 IP / VLAN 地址池（IPAM）+ 256 格 /24 网段矩阵与冲突检测
   ===================================================================== */

/* ----- 1. 离线 Web Crypto AES-256-GCM 加密归档与解密恢复 ----- */
var _encPendingFileText = '';
var _encDecryptedPayload = null;

function u8ToBase64(bytes){
  var bin = '';
  var chunk = 0x8000;
  for(var i=0; i<bytes.length; i+=chunk){
    bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i+chunk, bytes.length)));
  }
  return btoa(bin);
}

function base64ToU8(b64){
  var bin = atob(b64);
  var out = new Uint8Array(bin.length);
  for(var i=0; i<bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesGcmKey(passphrase, saltBytes, iterations){
  if(!window.crypto || !window.crypto.subtle){
    throw new Error('当前浏览器环境未开放 Web Crypto API（请使用 Chrome / Edge / Safari 现代版本）');
  }
  var enc = new TextEncoder();
  var keyMat = await window.crypto.subtle.importKey('raw', enc.encode(passphrase), { name: 'PBKDF2' }, false, ['deriveKey']);
  return window.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: iterations || 200000, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptLedgerPayloadJson(payloadObj, passphrase){
  var salt = window.crypto.getRandomValues(new Uint8Array(16));
  var iv = window.crypto.getRandomValues(new Uint8Array(12));
  var iter = 200000;
  var key = await deriveAesGcmKey(passphrase, salt, iter);
  var plainBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  var cipherBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, plainBytes);
  return JSON.stringify({
    format: '0xLedger-Encrypted-Backup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: iter,
    cipher: 'AES-256-GCM',
    createdAt: new Date().toISOString(),
    salt: u8ToBase64(salt),
    iv: u8ToBase64(iv),
    ciphertext: u8ToBase64(new Uint8Array(cipherBuf))
  }, null, 2);
}

async function decryptLedgerEnvelopeJson(envelopeText, passphrase){
  var env = JSON.parse(envelopeText);
  if(!env || env.format !== '0xLedger-Encrypted-Backup' || !env.salt || !env.iv || !env.ciphertext){
    throw new Error('不是有效的 0xLedger 加密归档文件（.0xledger.enc）');
  }
  var salt = base64ToU8(env.salt);
  var iv = base64ToU8(env.iv);
  var cipherBytes = base64ToU8(env.ciphertext);
  var key = await deriveAesGcmKey(passphrase, salt, env.iterations || 200000);
  try{
    var plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, cipherBytes);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }catch(e){
    throw new Error('解密失败：口令错误或归档文件已损坏被篡改');
  }
}

function openEncryptedBackupModal(mode){
  var ov = document.getElementById('encryptedBackupModal');
  if(!ov) return;
  _encPendingFileText = '';
  _encDecryptedPayload = null;
  if(document.getElementById('encPass1')) document.getElementById('encPass1').value = '';
  if(document.getElementById('encPass2')) document.getElementById('encPass2').value = '';
  if(document.getElementById('encImportPass')) document.getElementById('encImportPass').value = '';
  if(document.getElementById('encImportFile')) document.getElementById('encImportFile').value = '';
  if(document.getElementById('encExportMsg')) document.getElementById('encExportMsg').textContent = '';
  if(document.getElementById('encImportMsg')) document.getElementById('encImportMsg').textContent = '';
  if(document.getElementById('encDecryptPreview')) document.getElementById('encDecryptPreview').style.display = 'none';
  if(document.getElementById('btnEncApplyRestore')) document.getElementById('btnEncApplyRestore').style.display = 'none';

  var sumEl = document.getElementById('encExportSummary');
  if(sumEl){
    var parts = [
      '终端资产 ' + (data ? data.length : 0) + ' 条',
      '机房设备 ' + (typeof rackData !== 'undefined' ? rackData.length : 0) + ' 台',
      '公共盘 ' + (typeof driveData !== 'undefined' ? driveData.length : 0) + ' 条',
      '软件耗材 ' + (typeof opsData !== 'undefined' ? opsData.length : 0) + ' 条',
      'IP 地址池 ' + (typeof ipamData !== 'undefined' ? ipamData.length : 0) + ' 条',
      '系统配置与操作审计日志'
    ];
    sumEl.innerHTML = '<b>本次将被 AES-256-GCM 加密打包的内容：</b><br>' + esc(parts.join(' · ')) + '<br><span style="color:var(--text-muted);font-size:12px">加密完全在本地浏览器内存完成，不联网上传；口令不保存，请妥善保管口令。</span>';
  }
  switchEncryptedBackupMode(mode === 'import' ? 'import' : 'export');
  ov.style.display = 'flex';
  syncBodyModalLock();
}

function closeEncryptedBackupModal(){
  var ov = document.getElementById('encryptedBackupModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  _encPendingFileText = '';
  _encDecryptedPayload = null;
  syncBodyModalLock();
}

function switchEncryptedBackupMode(mode){
  var isImp = (mode === 'import');
  var tE = document.getElementById('encTabExport'), tI = document.getElementById('encTabImport');
  var pE = document.getElementById('encPaneExport'), pI = document.getElementById('encPaneImport');
  if(tE) tE.classList.toggle('active', !isImp);
  if(tI) tI.classList.toggle('active', isImp);
  if(pE) pE.style.display = isImp ? 'none' : '';
  if(pI) pI.style.display = isImp ? '' : 'none';
}

async function runEncryptedExport(){
  var p1 = (document.getElementById('encPass1') ? document.getElementById('encPass1').value : '');
  var p2 = (document.getElementById('encPass2') ? document.getElementById('encPass2').value : '');
  var msg = document.getElementById('encExportMsg');
  if(p1.length < 6){
    if(msg) msg.textContent = '为了保证安全，加密口令长度请至少 6 位。';
    return;
  }
  if(p1 !== p2){
    if(msg) msg.textContent = '两次输入的加密口令不一致，请重新核对。';
    return;
  }
  if(msg) msg.textContent = '正在执行 PBKDF2 密钥派生与 AES-256-GCM 加密…';
  try{
    var payload = {
      app: '0xLedger',
      version: 'v6.0.1',
      exportedAt: new Date().toISOString(),
      operator: (typeof getOperatorName === 'function') ? getOperatorName() : '',
      asset: data || [],
      rack: (typeof rackData !== 'undefined') ? rackData : [],
      rackCabinets: (typeof rackCabinets !== 'undefined') ? rackCabinets : [],
      drive: (typeof driveData !== 'undefined') ? driveData : [],
      ops: (typeof opsData !== 'undefined') ? opsData : [],
      ipam: (typeof ipamData !== 'undefined') ? ipamData : [],
      ipamSubnets: _ipamCustomSubnets || [],
      config: TEXT_CONFIG || {},
      auditLogs: (typeof loadAuditLogs === 'function') ? loadAuditLogs() : []
    };
    var encJson = await encryptLedgerPayloadJson(payload, p1);
    var fname = '0xLedger_加密归档_' + stamp() + '.0xledger.enc';
    download(fname, encJson, 'application/octet-stream');
    if(typeof recordAuditLog === 'function') recordAuditLog('系统备份', '导出 AES-256 加密归档', fname);
    closeEncryptedBackupModal();
    showToast('✓ 已导出 AES-256-GCM 加密归档：' + fname);
  }catch(e){
    if(msg) msg.textContent = '加密失败：' + (e && e.message ? e.message : String(e));
  }
}

function onEncImportFilePicked(ev){
  var file = ev && ev.target && ev.target.files && ev.target.files[0];
  var msg = document.getElementById('encImportMsg');
  _encPendingFileText = '';
  _encDecryptedPayload = null;
  if(document.getElementById('encDecryptPreview')) document.getElementById('encDecryptPreview').style.display = 'none';
  if(document.getElementById('btnEncApplyRestore')) document.getElementById('btnEncApplyRestore').style.display = 'none';
  if(!file) return;
  var rd = new FileReader();
  rd.onload = function(){
    _encPendingFileText = String(rd.result || '');
    if(msg) msg.textContent = '已读取文件「' + file.name + '」，请输入口令并点击「校验并解密预览」。';
  };
  rd.readAsText(file, 'utf-8');
}

async function runEncryptedDecryptPreview(){
  var msg = document.getElementById('encImportMsg');
  var pass = document.getElementById('encImportPass') ? document.getElementById('encImportPass').value : '';
  if(!_encPendingFileText){
    if(msg) msg.textContent = '请先选择 .0xledger.enc 加密归档文件。';
    return;
  }
  if(!pass){
    if(msg) msg.textContent = '请输入解密口令。';
    return;
  }
  if(msg) msg.textContent = '正在校验密文完整性并解密…';
  try{
    var obj = await decryptLedgerEnvelopeJson(_encPendingFileText, pass);
    _encDecryptedPayload = obj;
    var pv = document.getElementById('encDecryptPreview');
    if(pv){
      pv.style.display = 'block';
      pv.innerHTML = '<b>✓ AES-256-GCM 解密与完整性校验通过！</b><br>'
        + '归档时间：<code>' + esc(String(obj.exportedAt || '').replace('T',' ').slice(0,19)) + '</code>'
        + (obj.operator ? (' · 导出人：<b>' + esc(obj.operator) + '</b>') : '') + '<br>'
        + '包含数据：终端资产 <b>' + ((obj.asset||[]).length) + '</b> 条 · 机房设备 <b>' + ((obj.rack||[]).length) + '</b> 台 · 公共盘 <b>' + ((obj.drive||[]).length) + '</b> 条 · 软件耗材 <b>' + ((obj.ops||[]).length) + '</b> 条 · IPAM <b>' + ((obj.ipam||[]).length) + '</b> 条';
    }
    var btnApply = document.getElementById('btnEncApplyRestore');
    if(btnApply) btnApply.style.display = '';
    if(msg) msg.textContent = '核对无误后点击「确认恢复到工作台」（恢复到页面内存，按 Ctrl+S 才覆盖磁盘 CSV）。';
  }catch(e){
    _encDecryptedPayload = null;
    if(msg) msg.textContent = e && e.message ? e.message : '解密失败';
  }
}

function applyDecryptedBackupRestore(){
  var obj = _encDecryptedPayload;
  if(!obj) return;
  if(Array.isArray(obj.asset) && obj.asset.length){
    pushUndo('asset', '从加密归档恢复终端资产');
    data = obj.asset;
    fillSelects(); renderList(); markDirty('已从加密归档恢复终端资产，请核对后按 Ctrl+S 保存。');
  }
  if(Array.isArray(obj.rack) && obj.rack.length){
    pushUndo('rack', '从加密归档恢复机房设备');
    rackData = obj.rack;
    if(Array.isArray(obj.rackCabinets) && obj.rackCabinets.length) rackCabinets = obj.rackCabinets;
    renderRackAll(); markRackDirty('已从加密归档恢复机房设备，请核对后保存。');
  }
  if(Array.isArray(obj.drive) && obj.drive.length && typeof fillDriveSelects === 'function'){
    pushUndo('drive', '从加密归档恢复公共盘');
    driveData = obj.drive;
    fillDriveSelects(); renderDriveList(); markDriveDirty('已从加密归档恢复公共盘权限，请核对后保存。');
  }
  if(Array.isArray(obj.ops) && obj.ops.length && typeof renderOpsList === 'function'){
    opsData = obj.ops;
    renderOpsList(); markOpsDirty('已从加密归档恢复软件耗材，请核对后保存。');
  }
  if(Array.isArray(obj.ipam) && obj.ipam.length){
    ipamData = obj.ipam;
    if(Array.isArray(obj.ipamSubnets)) _ipamCustomSubnets = obj.ipamSubnets;
    renderIpamPage(); markIpamDirty('已从加密归档恢复 IP 地址池。');
  }
  updateHeaderPills();
  updateKpiDashboard();
  if(typeof renderFinancePage === 'function') renderFinancePage();
  if(typeof recordAuditLog === 'function') recordAuditLog('系统备份', '解密恢复加密归档', '恢复归档时间：' + String(obj.exportedAt || '').slice(0, 19));
  closeEncryptedBackupModal();
  showToast('✓ 已从加密归档恢复全部台账到工作台（确认后请按 Ctrl+S 保存）');
}

/* ----- 2. 固定资产批量报废向导与 A4 报废审批单（联动财务折旧净值） ----- */
var _scrapPreset = 'all';
var _scrapCheckedSet = {};

function openScrapDisposalModal(preset){
  var ov = document.getElementById('scrapDisposalModal');
  if(!ov) return;
  _scrapPreset = preset || 'all';
  _scrapCheckedSet = {};
  if(_scrapPreset === 'selected'){
    document.querySelectorAll('.row-check:checked').forEach(function(cb){
      _scrapCheckedSet[String(cb.value)] = true;
    });
  }
  var dEl = document.getElementById('scrapDate');
  if(dEl) dEl.value = todayYmdLocal();
  var hEl = document.getElementById('scrapHandler');
  if(hEl && !hEl.value) hEl.value = (typeof getOperatorName === 'function') ? getOperatorName() : '';
  var kwEl = document.getElementById('scrapSearchKw');
  if(kwEl) kwEl.value = '';
  setScrapPresetFilter(_scrapPreset);
  ov.style.display = 'flex';
  syncBodyModalLock();
}

function closeScrapDisposalModal(){
  var ov = document.getElementById('scrapDisposalModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}

function setScrapPresetFilter(preset){
  _scrapPreset = preset || 'all';
  var seg = document.getElementById('scrapFilterSeg');
  if(seg){
    seg.querySelectorAll('button').forEach(function(b){
      b.classList.toggle('active', b.getAttribute('data-sf') === _scrapPreset);
    });
  }
  if(_scrapPreset === 'selected'){
    document.querySelectorAll('.row-check:checked').forEach(function(cb){ _scrapCheckedSet[String(cb.value)] = true; });
  }
  renderScrapCandidateList();
}

function getScrapCandidates(){
  var kw = (document.getElementById('scrapSearchKw') ? document.getElementById('scrapSearchKw').value : '').trim().toLowerCase();
  var limYears = (typeof getReplaceYearsThreshold === 'function') ? (getReplaceYearsThreshold() || 5) : 5;
  var nowY = new Date().getFullYear();
  var checkedRows = {};
  document.querySelectorAll('.row-check:checked').forEach(function(cb){ checkedRows[String(cb.value)] = true; });

  return (data || []).filter(function(r){
    if(String(r['权属']||'').trim() === '租用') return false;
    if(String(r['状态']||'').trim() === '已报废') return false;
    var dep = (typeof calcAssetDepreciation === 'function') ? calcAssetDepreciation(r) : { hasCost:false, fullyDepreciated:false, cost:0, accumDep:0, netValue:0 };
    if(_scrapPreset === 'overage'){
      var dt = String(r['出厂日期'] || r['采购日期'] || '').slice(0,4);
      if(!/^\d{4}$/.test(dt) || (nowY - Number(dt)) < limYears) return false;
    } else if(_scrapPreset === 'done'){
      if(!dep.hasCost || !dep.fullyDepreciated) return false;
    } else if(_scrapPreset === 'repair'){
      if(String(r['状态']||'').trim() !== '维修中') return false;
    } else if(_scrapPreset === 'selected'){
      if(!checkedRows[String(r['序号'])]) return false;
    }
    if(kw){
      var hay = [r['SN号'], r['品牌'], r['型号'], r['机构'], r['使用人'], r['财务资产编号'], r['类别']].join(' ').toLowerCase();
      if(hay.indexOf(kw) < 0) return false;
    }
    return true;
  });
}

function renderScrapCandidateList(){
  var listEl = document.getElementById('scrapPickList');
  if(!listEl) return;
  var cands = getScrapCandidates();
  if(!cands.length){
    listEl.innerHTML = '<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted)">当前筛选条件下暂无可报废的自有设备</div>';
    updateScrapSummaryBar();
    return;
  }
  listEl.innerHTML = cands.map(function(r){
    var noKey = String(r['序号']);
    var ck = !!_scrapCheckedSet[noKey];
    var dep = (typeof calcAssetDepreciation === 'function') ? calcAssetDepreciation(r) : { hasCost:false };
    var finTxt = dep.hasCost
      ? ('原值 ¥' + formatMoney(dep.cost) + ' · 净值 ¥' + formatMoney(dep.netValue) + (dep.fullyDepreciated ? '（已提足）' : ''))
      : '未填采购原值';
    return '<label class="wizard-pick-item' + (ck ? ' checked' : '') + '">'
      + '<input type="checkbox"' + (ck ? ' checked' : '') + ' onchange="toggleScrapOne(\'' + escJs(noKey) + '\', this.checked)">'
      + '<div class="wizard-pick-main">'
      + '<div class="wizard-pick-title">' + esc((r['类别']||'') + ' · ' + formatBrandModel(r['品牌'], r['型号'])) + ' <span style="font-weight:400;color:var(--text-muted)">（' + esc(r['机构']||'') + (r['使用人'] ? (' / ' + esc(r['使用人'])) : ' / 闲置') + '）</span></div>'
      + '<div class="wizard-pick-sub">SN: ' + esc(r['SN号']||'—') + (r['财务资产编号'] ? (' · 财务号: ' + esc(r['财务资产编号'])) : '') + ' · 出厂/入账: ' + esc(fmtDate(r['采购日期']||r['出厂日期'])||'—') + ' · ' + esc(finTxt) + '</div>'
      + '</div></label>';
  }).join('');
  updateScrapSummaryBar();
}

function toggleScrapOne(noKey, checked){
  if(checked) _scrapCheckedSet[noKey] = true;
  else delete _scrapCheckedSet[noKey];
  renderScrapCandidateList();
}

function toggleScrapCheckAll(checkAll){
  var cands = getScrapCandidates();
  cands.forEach(function(r){
    var k = String(r['序号']);
    if(checkAll) _scrapCheckedSet[k] = true;
    else delete _scrapCheckedSet[k];
  });
  renderScrapCandidateList();
}

function getSelectedScrapRows(){
  return (data || []).filter(function(r){ return !!_scrapCheckedSet[String(r['序号'])]; });
}

function updateScrapSummaryBar(){
  var el = document.getElementById('scrapSummaryBar');
  if(!el) return;
  var picked = getSelectedScrapRows();
  var totCost = 0, totAccum = 0, totNet = 0;
  picked.forEach(function(r){
    var d = (typeof calcAssetDepreciation === 'function') ? calcAssetDepreciation(r) : { hasCost:false };
    if(d.hasCost){ totCost += d.cost; totAccum += d.accumDep; totNet += d.netValue; }
  });
  el.innerHTML = '已勾选拟报废设备：<b>' + picked.length + '</b> 台 &nbsp;｜&nbsp; 采购原值合计：<b>¥' + formatMoney(totCost) + '</b> &nbsp;｜&nbsp; 累计折旧：<b>¥' + formatMoney(totAccum) + '</b> &nbsp;｜&nbsp; 当前账面净值合计：<b style="color:var(--primary)">¥' + formatMoney(totNet) + '</b>';
}

function printScrapApprovalSheet(rows, meta){
  var org = (TEXT_CONFIG && TEXT_CONFIG.receiptOrgTitle) ? TEXT_CONFIG.receiptOrgTitle : ((TEXT_CONFIG && TEXT_CONFIG.mainTitle) || '0xLedger');
  var win = window.open('', '_blank');
  if(!win){ showToast('浏览器拦截了打印窗口，请允许弹窗后重试'); return; }
  var totCost = 0, totAccum = 0, totNet = 0;
  var trHtml = rows.map(function(r, idx){
    var d = (typeof calcAssetDepreciation === 'function') ? calcAssetDepreciation(r) : { hasCost:false };
    if(d.hasCost){ totCost += d.cost; totAccum += d.accumDep; totNet += d.netValue; }
    return '<tr>'
      + '<td style="text-align:center">' + (idx + 1) + '</td>'
      + '<td class="mono">' + esc(r['财务资产编号'] || '—') + '</td>'
      + '<td>' + esc((r['类别']||'') + ' / ' + formatBrandModel(r['品牌'], r['型号'])) + '</td>'
      + '<td class="mono">' + esc(r['SN号'] || '—') + '</td>'
      + '<td>' + esc(r['机构'] || '—') + '</td>'
      + '<td class="mono">' + esc(fmtDate(r['采购日期'] || r['出厂日期']) || '—') + '</td>'
      + '<td class="mono" style="text-align:right">' + (d.hasCost ? formatMoney(d.cost) : '—') + '</td>'
      + '<td class="mono" style="text-align:right">' + (d.hasCost ? formatMoney(d.accumDep) : '—') + '</td>'
      + '<td class="mono" style="text-align:right">' + (d.hasCost ? formatMoney(d.netValue) : '—') + '</td>'
      + '</tr>';
  }).join('');
  var html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>固定资产报废/处置审批单 - ' + esc(meta.date) + '</title>'
    + '<style>body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#111;margin:0;padding:24px 30px;font-size:12px;line-height:1.6}'
    + 'h1{text-align:center;font-size:19px;margin:0 0 4px}.sub{text-align:center;color:#555;font-size:12px;margin-bottom:14px}'
    + '.meta-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:6px 18px;border:1px solid #333;padding:8px 12px;margin-bottom:12px;background:#fafafa}'
    + 'table{width:100%;border-collapse:collapse;margin:10px 0}th,td{border:1px solid #333;padding:6px 7px;text-align:left;vertical-align:middle}th{background:#f4f4f5;font-weight:600;text-align:center}'
    + '.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.note-box{border:1px solid #333;padding:8px 12px;margin-top:10px}'
    + '.signs{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:26px}.sign-card{border:1px solid #333;padding:8px 10px;min-height:82px;display:flex;flex-direction:column;justify-content:space-between}'
    + '@media print{.no-print{display:none!important}}</style></head><body>'
    + '<div class="no-print" style="text-align:right;margin-bottom:10px"><button onclick="window.print()" style="padding:6px 14px;cursor:pointer">立即打印 / 另存 PDF</button></div>'
    + '<h1>' + esc(org) + ' · IT 固定资产报废 / 处置审批单</h1>'
    + '<div class="sub">单号：SCRAP-' + esc(meta.date.replace(/-/g,'')) + '-' + String(rows.length).padStart(2,'0') + ' &nbsp;｜&nbsp; 申请日期：' + esc(meta.date) + ' &nbsp;｜&nbsp; 拟报废台数：' + rows.length + ' 台</div>'
    + '<div class="meta-grid">'
    + '<div><b>报废原因：</b>' + esc(meta.reason) + '</div>'
    + '<div><b>建议处置方式：</b>' + esc(meta.method) + '</div>'
    + '<div><b>IT 经办人：</b>' + esc(meta.handler || '—') + '</div>'
    + '<div><b>财务净值合计：</b><span class="mono">¥' + formatMoney(totNet) + '</span>（原值 ¥' + formatMoney(totCost) + '）</div>'
    + '</div>'
    + '<table><thead><tr><th style="width:34px">序</th><th style="width:94px">财务编号</th><th>类别与品牌型号</th><th style="width:120px">序列号 SN</th><th style="width:82px">原所属机构</th><th style="width:76px">入账日期</th><th style="width:74px">采购原值</th><th style="width:74px">累计折旧</th><th style="width:74px">账面净值</th></tr></thead><tbody>'
    + trHtml
    + '<tr style="font-weight:700;background:#f4f4f5"><td colspan="6" style="text-align:right">合计（共 ' + rows.length + ' 台）</td><td class="mono" style="text-align:right">' + formatMoney(totCost) + '</td><td class="mono" style="text-align:right">' + formatMoney(totAccum) + '</td><td class="mono" style="text-align:right">' + formatMoney(totNet) + '</td></tr>'
    + '</tbody></table>'
    + '<div class="note-box"><b>技术鉴定与数据安全说明：</b>' + esc(meta.note || '—') + '</div>'
    + '<div class="signs">'
    + '<div class="sign-card"><div><b>IT 运维鉴定</b></div><div style="color:#555;font-size:11px">签字 / 日期：</div></div>'
    + '<div class="sign-card"><div><b>使用部门确认</b></div><div style="color:#555;font-size:11px">签字 / 日期：</div></div>'
    + '<div class="sign-card"><div><b>财务部核销</b></div><div style="color:#555;font-size:11px">签字 / 日期：</div></div>'
    + '<div class="sign-card"><div><b>公司领导审批</b></div><div style="color:#555;font-size:11px">签字 / 日期：</div></div>'
    + '</div></body></html>';
  win.document.open();
  win.document.write(html);
  win.document.close();
}

function executeScrapDisposal(commitChanges){
  var picked = getSelectedScrapRows();
  if(!picked.length){
    showToast('请至少勾选 1 台拟报废设备');
    return;
  }
  var meta = {
    reason: document.getElementById('scrapReason') ? document.getElementById('scrapReason').value : '超期服役性能淘汰',
    method: document.getElementById('scrapMethod') ? document.getElementById('scrapMethod').value : '交财务统一回收处置',
    handler: document.getElementById('scrapHandler') ? document.getElementById('scrapHandler').value.trim() : '',
    date: (document.getElementById('scrapDate') && document.getElementById('scrapDate').value) || todayYmdLocal(),
    note: document.getElementById('scrapNote') ? document.getElementById('scrapNote').value.trim() : ''
  };
  if(!commitChanges){
    printScrapApprovalSheet(picked, meta);
    return;
  }
  showConfirmModal(
    '确认执行批量报废',
    '即将把已勾选的 ' + picked.length + ' 台自有设备状态变更为「已报废」，清空原使用人与域账号，并写入流转记录（可按 Ctrl+Z 撤销）。确认执行并打印 A4 审批单吗？',
    '确认报废并打印',
    function(){
      pushUndo('asset', '批量报废 ' + picked.length + ' 台设备');
      var logEntry = meta.date + ' 办理报废（' + meta.reason + ' / ' + meta.method + (meta.handler ? (' / 经办:' + meta.handler) : '') + '）';
      picked.forEach(function(r){
        r['状态'] = '已报废';
        r['使用人'] = '';
        r['域账号'] = '';
        r['流转记录'] = r['流转记录'] ? (r['流转记录'] + '；' + logEntry) : logEntry;
      });
      fillSelects();
      renderList();
      if(typeof renderFinancePage === 'function') renderFinancePage();
      updateKpiDashboard();
      markDirty('已完成 ' + picked.length + ' 台设备批量报废，请按 Ctrl+S 保存回 CSV。');
      afterAssetMutated('', true);
      if(typeof recordAuditLog === 'function') recordAuditLog('终端资产', '批量报废处置', '共 ' + picked.length + ' 台 · 原因：' + meta.reason);
      closeScrapDisposalModal();
      showToast('✓ 已完成 ' + picked.length + ' 台设备报废，正在打开 A4 审批单');
      printScrapApprovalSheet(picked, meta);
    },
    true
  );
}

/* ----- 3. 轻量可选 IP / VLAN 地址池（IPAM）模块 ----- */
var IPAM_COLS = ['序号','网段','IP地址','VLAN','状态','设备名称','设备类型','MAC地址','关联SN','所属机构','负责人','备注'];
var ipamData = [];
var ipamFileHandle = null;
var ipamFileName = 'IP地址池.csv';
var ipamDirty = false;
var _ipamCustomSubnets = [];

function parseIpv4Info(ipStr){
  var s = String(ipStr || '').trim();
  var m = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if(!m) return null;
  var octs = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if(octs.some(function(n){ return n < 0 || n > 255; })) return null;
  return {
    ip: octs.join('.'),
    octets: octs,
    prefix: octs[0] + '.' + octs[1] + '.' + octs[2],
    subnet24: octs[0] + '.' + octs[1] + '.' + octs[2] + '.0/24',
    host: octs[3],
    num: ((octs[0] * 16777216) + (octs[1] * 65536) + (octs[2] * 256) + octs[3])
  };
}

function markIpamDirty(msg){
  ipamDirty = true;
  var bar = document.getElementById('ipamUnsavedBar'); if(bar) bar.style.display = 'block';
  if(msg && document.getElementById('ipamMsg')) document.getElementById('ipamMsg').textContent = msg;
}

function clearIpamDirty(){
  ipamDirty = false;
  var bar = document.getElementById('ipamUnsavedBar'); if(bar) bar.style.display = 'none';
}

function buildIpamCsv(){
  var lines = [IPAM_COLS.join(',')];
  (ipamData || []).forEach(function(r, idx){
    lines.push(IPAM_COLS.map(function(c){
      return csvEscape(c === '序号' ? (r[c] || (idx + 1)) : (r[c] || ''));
    }).join(','));
  });
  return '\ufeff' + lines.join('\r\n');
}

function loadIpamCsvText(text, name){
  var rows = parseCSV(text);
  if(rows.length < 2){ showToast('IPAM CSV 中没有有效数据行'); return; }
  var hdr = rows[0].map(function(h){ return h.trim(); });
  var arr = [];
  rows.slice(1).forEach(function(cols){
    if(!cols.join('').trim()) return;
    var r = {};
    IPAM_COLS.forEach(function(c){ r[c] = ''; });
    hdr.forEach(function(h, idx){ if(h) r[h] = (cols[idx] || '').trim(); });
    var info = parseIpv4Info(r['IP地址']);
    if(!info) return;
    r['IP地址'] = info.ip;
    if(!r['网段']) r['网段'] = info.subnet24;
    if(!r['状态']) r['状态'] = '已用';
    r['序号'] = parseInt(r['序号'], 10) || (arr.length + 1);
    arr.push(r);
  });
  ipamData = arr;
  if(name) ipamFileName = name;
  clearIpamDirty();
  renderIpamPage();
  updateHeaderPills();
}

function openIpamFile(){
  if(window.showOpenFilePicker){
    window.showOpenFilePicker({ types: [{ description: 'IPAM CSV', accept: { 'text/csv': ['.csv'] } }] }).then(function(list){
      ipamFileHandle = list[0];
      return ipamFileHandle.getFile().then(function(f){
        if(typeof fileLastMod === 'object') fileLastMod.ipam = f.lastModified || 0;
        return readCsvAutoEncoding(f).then(function(txt){
          loadIpamCsvText(txt, ipamFileHandle.name);
          showToast('已打开 IP 地址池：' + ipamFileHandle.name + '（' + ipamData.length + ' 条）');
        });
      });
    }).catch(function(e){ if(e && e.name !== 'AbortError'){ var inp = document.getElementById('openIpamCsv'); if(inp) inp.click(); } });
  } else {
    var inp = document.getElementById('openIpamCsv'); if(inp) inp.click();
  }
}

function saveIpamToCsv(){
  if(!ipamData.length){ showToast('当前暂无 IP 地址分配记录'); return; }
  var csv = buildIpamCsv();
  if(ipamFileHandle && ipamFileHandle.createWritable){
    writeHandleWithConflictCheck(ipamFileHandle, 'ipam', csv, ipamFileHandle.name).then(function(res){
      if(res && res.status === 'cancelled') return;
      clearIpamDirty();
      if(typeof recordAuditLog === 'function') recordAuditLog('IP地址池', '保存 IPAM CSV', ipamFileHandle.name + '（' + ipamData.length + ' 条）');
      showToast('✓ 已保存 IP 地址池回原文件：' + ipamFileHandle.name);
    }).catch(function(){
      download(ipamFileName || 'IP地址池.csv', csv, 'text/csv;charset=utf-8');
      clearIpamDirty();
      showToast('已下载 ' + (ipamFileName || 'IP地址池.csv'));
    });
  } else {
    download(ipamFileName || 'IP地址池.csv', csv, 'text/csv;charset=utf-8');
    clearIpamDirty();
    if(typeof recordAuditLog === 'function') recordAuditLog('IP地址池', '导出保存 IPAM CSV', ipamFileName + '（' + ipamData.length + ' 条）');
    showToast('已下载 ' + (ipamFileName || 'IP地址池.csv'));
  }
}

function loadIpamDemoData(silent){
  ipamData = [
    {'序号':1,'网段':'192.168.10.0/24','IP地址':'192.168.10.1','VLAN':'VLAN 10','状态':'网关','设备名称':'核心三层交换机网关','设备类型':'交换机','MAC地址':'00-1A-2B-10-00-01','关联SN':'H3C-SW-001','所属机构':'信息中心','负责人':'网络组','备注':'办公网段默认网关'},
    {'序号':2,'网段':'192.168.10.0/24','IP地址':'192.168.10.2','VLAN':'VLAN 10','状态':'网关','设备名称':'出口下一代防火墙','设备类型':'防火墙','MAC地址':'00-1A-2B-10-00-02','关联SN':'SANGFOR-FW-01','所属机构':'信息中心','负责人':'网络组','备注':'主出口策略控制'},
    {'序号':3,'网段':'192.168.10.0/24','IP地址':'192.168.10.10','VLAN':'VLAN 10','状态':'已用','设备名称':'AD域控主服务器','设备类型':'服务器','MAC地址':'3C-7C-3F-10-00-10','关联SN':'SRV-AD-001','所属机构':'信息中心','负责人':'张明','备注':'DNS + Active Directory'},
    {'序号':4,'网段':'192.168.10.0/24','IP地址':'192.168.10.11','VLAN':'VLAN 10','状态':'已用','设备名称':'SMB共享文件服务器','设备类型':'服务器','MAC地址':'3C-7C-3F-10-00-11','关联SN':'SRV-FS-001','所属机构':'信息中心','负责人':'张明','备注':'挂载公共盘权限目录'},
    {'序号':5,'网段':'192.168.10.0/24','IP地址':'192.168.10.20','VLAN':'VLAN 10','状态':'已用','设备名称':'3F 彩色激光复合机','设备类型':'打印机','MAC地址':'A4-5E-60-10-00-20','关联SN':'PRT-3F-001','所属机构':'行政部','负责人':'赵敏','备注':'静态打印 IP'},
    {'序号':6,'网段':'192.168.10.0/24','IP地址':'192.168.10.50','VLAN':'VLAN 10','状态':'已用','设备名称':'MD24RD0001（开发工作站）','设备类型':'终端电脑','MAC地址':'3C-7C-3F-10-24-01','关联SN':'DEMO-PC-24001','所属机构':'研发中心','负责人':'张明','备注':'固定调试绑定'},
    {'序号':7,'网段':'192.168.10.0/24','IP地址':'192.168.10.51','VLAN':'VLAN 10','状态':'已用','设备名称':'MD25AI0001（AI工作站）','设备类型':'终端电脑','MAC地址':'50-9A-4C-88-25-01','关联SN':'DEMO-WS-25001','所属机构':'AI 实验室','负责人':'林涛','备注':'内网推理服务端口'},
    {'序号':8,'网段':'192.168.10.0/24','IP地址':'192.168.10.100','VLAN':'VLAN 10','状态':'预留','设备名称':'办公区 DHCP 动态池起始','设备类型':'DHCP池','MAC地址':'','关联SN':'','所属机构':'信息中心','负责人':'网络组','备注':'100~200 保留给 DHCP 分配'},
    {'序号':9,'网段':'10.10.20.0/24','IP地址':'10.10.20.1','VLAN':'VLAN 20','状态':'网关','设备名称':'机房管理网段网关','设备类型':'交换机','MAC地址':'00-1A-2B-20-00-01','关联SN':'H3C-MGMT-01','所属机构':'机房','负责人':'运维组','备注':'带外管理口专用'},
    {'序号':10,'网段':'10.10.20.0/24','IP地址':'10.10.20.10','VLAN':'VLAN 20','状态':'已用','设备名称':'2U 高密虚拟化宿主机 iDRAC','设备类型':'服务器','MAC地址':'D4-BE-D9-20-00-10','关联SN':'RACK-GPU-09','所属机构':'AI 实验室','负责人':'运维组','备注':'IPMI/iDRAC 带外管理'}
  ];
  ipamFileName = '演示沙箱-IP地址池.csv';
  clearIpamDirty();
  renderIpamPage();
  if(!silent) showToast('✓ 已载入 2 个示例 /24 网段（共 10 条记录）');
}

function getAllIpamSubnets(){
  var map = {};
  (ipamData || []).forEach(function(r){
    var info = parseIpv4Info(r['IP地址']);
    var sub = (r['网段'] || (info ? info.subnet24 : '')).trim();
    if(sub) map[sub] = true;
  });
  (_ipamCustomSubnets || []).forEach(function(s){ if(s) map[s] = true; });
  var arr = Object.keys(map).sort();
  if(!arr.length) arr.push('192.168.10.0/24');
  return arr;
}

function renderIpamPage(){
  var sideCnt = document.getElementById('sideIpamCount');
  var tabCnt = document.getElementById('tabIpamCount');
  var pill = document.getElementById('ipamStatusPill');
  var pillTxt = document.getElementById('ipamStatusText');
  if(sideCnt) sideCnt.textContent = String(ipamData.length);
  if(tabCnt) tabCnt.textContent = String(ipamData.length);
  if(pill && pillTxt){
    pill.classList.toggle('ok', ipamData.length > 0);
    pillTxt.textContent = ipamData.length ? ('IP 地址池：' + ipamData.length + ' 条') : 'IP 地址池：未加载';
  }

  var subSel = document.getElementById('ipamSubnetSel');
  var subnets = getAllIpamSubnets();
  var curSub = subSel ? subSel.value : '';
  if(subSel){
    subSel.innerHTML = subnets.map(function(s){ return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');
    subSel.value = (curSub && subnets.indexOf(curSub) >= 0) ? curSub : subnets[0];
    curSub = subSel.value;
  } else {
    curSub = subnets[0];
  }

  var badge = document.getElementById('ipamGridSubnetBadge');
  if(badge) badge.textContent = curSub;

  // 统计当前网段内的 IP 分配与冲突检测
  var subPrefix = curSub.replace(/\.0\/24$/, '');
  var subRows = (ipamData || []).filter(function(r){
    var info = parseIpv4Info(r['IP地址']);
    return (r['网段'] === curSub) || (info && info.subnet24 === curSub);
  });

  var byIp = {};
  subRows.forEach(function(r){
    var ip = String(r['IP地址']||'').trim();
    if(!byIp[ip]) byIp[ip] = [];
    byIp[ip].push(r);
  });

  var usedCnt = 0, resCnt = 0, gwCnt = 0, dupCnt = 0;
  var hostMap = {};
  Object.keys(byIp).forEach(function(ip){
    var list = byIp[ip];
    var info = parseIpv4Info(ip);
    if(list.length > 1) dupCnt++;
    if(info) hostMap[info.host] = list;
    var st = list[0]['状态'] || '已用';
    if(st === '网关') gwCnt++;
    else if(st === '预留') resCnt++;
    else usedCnt++;
  });
  var totalAlloc = Object.keys(byIp).length;
  var freeCnt = Math.max(0, 254 - totalAlloc);

  var kpi = document.getElementById('ipamKpiRow');
  if(kpi){
    kpi.innerHTML = ''
      + '<div class="ops-kpi-card"><span class="ops-kpi-label">当前网段已分配</span><span class="ops-kpi-val">' + totalAlloc + ' <span style="font-size:12px;color:var(--text-muted)">/ 254</span></span></div>'
      + '<div class="ops-kpi-card"><span class="ops-kpi-label">已用 / 网关核心</span><span class="ops-kpi-val" style="color:var(--lime)">' + usedCnt + ' / ' + gwCnt + '</span></div>'
      + '<div class="ops-kpi-card"><span class="ops-kpi-label">预留 / 剩余可用</span><span class="ops-kpi-val">' + resCnt + ' / ' + freeCnt + '</span></div>'
      + '<div class="ops-kpi-card"><span class="ops-kpi-label">IP 重复冲突</span><span class="ops-kpi-val ' + (dupCnt > 0 ? 'err' : '') + '">' + dupCnt + ' 处</span></div>';
  }

  // 渲染 254 格 /24 矩阵（.1 ~ .254）
  var gridEl = document.getElementById('ipamGridBox');
  if(gridEl){
    var cells = [];
    for(var h=1; h<=254; h++){
      var fullIp = subPrefix + '.' + h;
      var entries = hostMap[h];
      var cls = 'ipam-cell';
      var tip = fullIp + ' · 空闲可用（点击分配）';
      var clickArg = 'null,\'' + escJs(fullIp) + '\',\'' + escJs(curSub) + '\'';
      if(entries && entries.length){
        if(entries.length > 1){
          cls += ' st-dup';
          tip = fullIp + ' · ⚠ IP冲突（' + entries.length + '条记录：' + entries.map(function(x){ return x['设备名称']||x['关联SN']||'未命名'; }).join(' / ') + '）';
        } else {
          var st = entries[0]['状态'] || '已用';
          cls += (st === '网关' ? ' st-gw' : (st === '预留' ? ' st-res' : ' st-used'));
          tip = fullIp + ' · ' + st + ' · ' + (entries[0]['设备名称'] || '未命名') + (entries[0]['VLAN'] ? (' · ' + entries[0]['VLAN']) : '') + (entries[0]['负责人'] ? (' · ' + entries[0]['负责人']) : '');
        }
        clickArg = Number(entries[0]['序号']);
      }
      cells.push('<div class="' + cls + '" title="' + esc(tip) + '" onclick="openIpamEditModal(' + clickArg + ')">.' + h + '</div>');
    }
    gridEl.innerHTML = cells.join('');
  }

  // VLAN 下拉
  var vlanSel = document.getElementById('ipamFVlan');
  if(vlanSel){
    var curV = vlanSel.value;
    var vlans = uniq(subRows.map(function(r){ return r['VLAN']; }));
    vlanSel.innerHTML = '<option value="">全部 VLAN</option>' + vlans.map(function(v){ return '<option>' + esc(v) + '</option>'; }).join('');
    vlanSel.value = curV;
  }

  var fSt = document.getElementById('ipamFStatus') ? document.getElementById('ipamFStatus').value : '';
  var fVl = vlanSel ? vlanSel.value : '';
  var fKw = (document.getElementById('ipamFKw') ? document.getElementById('ipamFKw').value : '').trim().toLowerCase();

  var filtered = subRows.filter(function(r){
    var isDup = (byIp[r['IP地址']] && byIp[r['IP地址']].length > 1);
    if(fSt === '冲突' && !isDup) return false;
    if(fSt && fSt !== '冲突' && (r['状态'] || '已用') !== fSt) return false;
    if(fVl && r['VLAN'] !== fVl) return false;
    if(fKw){
      var hay = IPAM_COLS.map(function(c){ return r[c] || ''; }).join(' ').toLowerCase();
      if(hay.indexOf(fKw) < 0) return false;
    }
    return true;
  }).sort(function(a,b){
    var ia = parseIpv4Info(a['IP地址']), ib = parseIpv4Info(b['IP地址']);
    return (ia ? ia.num : 0) - (ib ? ib.num : 0);
  });

  var metaEl = document.getElementById('ipamTableMeta');
  if(metaEl) metaEl.textContent = '当前网段 ' + curSub + ' 共显示 ' + filtered.length + ' / ' + subRows.length + ' 条记录';

  var tb = document.getElementById('ipamTbody');
  if(tb){
    tb.innerHTML = filtered.length ? filtered.map(function(r){
      var isDup = (byIp[r['IP地址']] && byIp[r['IP地址']].length > 1);
      var st = r['状态'] || '已用';
      var stHtml = isDup
        ? '<span class="tag" style="background:var(--danger-bg);color:var(--danger)">⚠ 冲突</span>'
        : (st === '网关' ? '<span class="tag" style="background:var(--info-bg);color:var(--info)">网关</span>'
          : (st === '预留' ? '<span class="tag" style="background:var(--warn-bg);color:var(--warn)">预留</span>' : '<span class="tag ok">已用</span>'));
      return '<tr>'
        + '<td class="mono-val" style="font-weight:600">' + esc(r['IP地址']) + '</td>'
        + '<td class="mono-val">' + esc(r['VLAN'] || '—') + '</td>'
        + '<td>' + stHtml + '</td>'
        + '<td><div><b>' + esc(r['设备名称'] || '—') + '</b></div><div style="font-size:11.5px;color:var(--text-muted)">' + esc(r['设备类型'] || '') + '</div></td>'
        + '<td class="mono-val" style="font-size:12px">' + esc(r['MAC地址'] || '—') + '</td>'
        + '<td class="mono-val" style="font-size:12px">' + esc(r['关联SN'] || '—') + '</td>'
        + '<td><div>' + esc(r['所属机构'] || '—') + '</div><div style="font-size:11.5px;color:var(--text-muted)">' + esc(r['负责人'] || '') + '</div></td>'
        + '<td style="font-size:12px;color:var(--text-sub)">' + esc(r['备注'] || '') + '</td>'
        + '<td class="no-print" style="white-space:nowrap"><button type="button" class="secondary" style="padding:3px 8px;font-size:12px;margin-right:4px" onclick="openIpamEditModal(' + Number(r['序号']) + ')">编辑</button>'
        + '<button type="button" class="danger" style="padding:3px 8px;font-size:12px" onclick="deleteIpamRow(' + Number(r['序号']) + ')">释放</button></td>'
        + '</tr>';
    }).join('') : renderEmptyStateHtml(9, '当前网段暂无 IP 分配记录', '点击上方 256 格网段矩阵中的任意空闲格子即可快速分配，或点击「载入示例网段」体验。', []);
  }
}

function clearIpamFilters(){
  if(document.getElementById('ipamFStatus')) document.getElementById('ipamFStatus').value = '';
  if(document.getElementById('ipamFVlan')) document.getElementById('ipamFVlan').value = '';
  if(document.getElementById('ipamFKw')) document.getElementById('ipamFKw').value = '';
  renderIpamPage();
}

function populateIpamLinkDatalist(){
  var dl = document.getElementById('dlIpamLinkDevices');
  if(!dl) return;
  var opts = [];
  (data || []).forEach(function(r){
    if(r['SN号']) opts.push('[终端] ' + (r['计算机名'] || r['型号'] || r['类别']) + ' | SN:' + r['SN号']);
  });
  (typeof rackData !== 'undefined' ? rackData : []).forEach(function(r){
    if(r['SN号'] || r['设备名称']) opts.push('[机房] ' + (r['设备名称'] || r['型号'] || r['设备类型']) + ' | SN:' + (r['SN号'] || '无'));
  });
  dl.innerHTML = opts.slice(0, 400).map(function(o){ return '<option value="' + esc(o) + '">'; }).join('');
}

function onIpamDevicePicked(val){
  var m = String(val || '').match(/SN:([^\s|]+)/);
  if(!m) return;
  var sn = m[1].trim();
  var a = (data || []).find(function(r){ return String(r['SN号']||'').trim() === sn; });
  if(a){
    document.getElementById('ipamInDevName').value = a['计算机名'] || formatBrandModel(a['品牌'], a['型号']);
    document.getElementById('ipamInDevType').value = a['类别'] || '终端电脑';
    document.getElementById('ipamInMac').value = a['MAC地址'] || '';
    document.getElementById('ipamInSn').value = a['SN号'] || '';
    document.getElementById('ipamInInst').value = a['机构'] || '';
    document.getElementById('ipamInOwner').value = a['使用人'] || '';
    return;
  }
  var rk = (typeof rackData !== 'undefined' ? rackData : []).find(function(r){ return String(r['SN号']||'').trim() === sn; });
  if(rk){
    document.getElementById('ipamInDevName').value = rk['设备名称'] || formatBrandModel(rk['品牌'], rk['型号']);
    document.getElementById('ipamInDevType').value = rk['设备类型'] || '服务器';
    document.getElementById('ipamInSn').value = rk['SN号'] || '';
    document.getElementById('ipamInInst').value = rk['所属机构'] || '';
  }
}

function autoFillIpamSubnetFromIp(){
  var ipEl = document.getElementById('ipamInIp');
  var subEl = document.getElementById('ipamInSubnet');
  if(!ipEl || !subEl) return;
  var info = parseIpv4Info(ipEl.value);
  if(info) subEl.value = info.subnet24;
}

function openIpamEditModal(no, presetIp, presetSubnet){
  populateIpamLinkDatalist();
  var ov = document.getElementById('ipamEditModal');
  if(!ov) return;
  var r = (no != null) ? (ipamData || []).find(function(x){ return Number(x['序号']) === Number(no); }) : null;
  document.getElementById('ipamEditNo').value = r ? String(r['序号']) : '';
  document.getElementById('ipamModalTitle').textContent = r ? ('编辑 IP 分配：' + r['IP地址']) : '分配新的 IP 地址';
  document.getElementById('ipamInIp').value = r ? (r['IP地址'] || '') : (presetIp || '');
  var curSub = presetSubnet || (document.getElementById('ipamSubnetSel') ? document.getElementById('ipamSubnetSel').value : '192.168.10.0/24');
  document.getElementById('ipamInSubnet').value = r ? (r['网段'] || curSub) : curSub;
  document.getElementById('ipamInVlan').value = r ? (r['VLAN'] || '') : '';
  document.getElementById('ipamInStatus').value = r ? (r['状态'] || '已用') : '已用';
  document.getElementById('ipamInLinkPick').value = '';
  document.getElementById('ipamInDevName').value = r ? (r['设备名称'] || '') : '';
  document.getElementById('ipamInDevType').value = r ? (r['设备类型'] || '') : '';
  document.getElementById('ipamInMac').value = r ? (r['MAC地址'] || '') : '';
  document.getElementById('ipamInSn').value = r ? (r['关联SN'] || '') : '';
  document.getElementById('ipamInInst').value = r ? (r['所属机构'] || '') : '';
  document.getElementById('ipamInOwner').value = r ? (r['负责人'] || '') : '';
  document.getElementById('ipamInNote').value = r ? (r['备注'] || '') : '';
  document.getElementById('ipamEditMsg').textContent = '';
  var delBtn = document.getElementById('btnIpamDeleteInModal');
  if(delBtn) delBtn.style.display = r ? '' : 'none';
  ov.style.display = 'flex';
  syncBodyModalLock();
}

function closeIpamEditModal(){
  var ov = document.getElementById('ipamEditModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}

function saveIpamEditModal(){
  var editNo = document.getElementById('ipamEditNo').value;
  var ipInfo = parseIpv4Info(document.getElementById('ipamInIp').value);
  var msg = document.getElementById('ipamEditMsg');
  if(!ipInfo){
    if(msg) msg.textContent = '请输入合法的 IPv4 地址（例如 192.168.10.25）';
    return;
  }
  var rec = {
    '网段': document.getElementById('ipamInSubnet').value.trim() || ipInfo.subnet24,
    'IP地址': ipInfo.ip,
    'VLAN': document.getElementById('ipamInVlan').value.trim(),
    '状态': document.getElementById('ipamInStatus').value || '已用',
    '设备名称': document.getElementById('ipamInDevName').value.trim(),
    '设备类型': document.getElementById('ipamInDevType').value.trim(),
    'MAC地址': document.getElementById('ipamInMac').value.trim().toUpperCase(),
    '关联SN': document.getElementById('ipamInSn').value.trim(),
    '所属机构': document.getElementById('ipamInInst').value.trim(),
    '负责人': document.getElementById('ipamInOwner').value.trim(),
    '备注': document.getElementById('ipamInNote').value.trim()
  };
  if(editNo){
    var old = ipamData.find(function(x){ return String(x['序号']) === String(editNo); });
    if(old) Object.assign(old, rec);
  } else {
    var maxNo = ipamData.reduce(function(m, x){ return Math.max(m, Number(x['序号']) || 0); }, 0);
    rec['序号'] = maxNo + 1;
    ipamData.push(rec);
  }
  markIpamDirty('已更新 IP ' + rec['IP地址'] + '，请点「保存 IPAM CSV」写回磁盘。');
  if(typeof recordAuditLog === 'function') recordAuditLog('IP地址池', editNo ? '修改 IP 分配' : '新增 IP 分配', rec['IP地址'] + ' → ' + (rec['设备名称'] || '未命名'));
  closeIpamEditModal();
  renderIpamPage();
  showToast('✓ 已保存 IP 分配：' + rec['IP地址']);
}

function deleteIpamRow(no){
  var r = ipamData.find(function(x){ return Number(x['序号']) === Number(no); });
  if(!r) return;
  showConfirmModal('释放 IP 地址', '确定释放 IP「' + r['IP地址'] + '」（' + (r['设备名称'] || '未命名') + '）回到空闲池吗？', '确认释放', function(){
    ipamData = ipamData.filter(function(x){ return Number(x['序号']) !== Number(no); });
    markIpamDirty('已释放 IP ' + r['IP地址'] + '。');
    if(typeof recordAuditLog === 'function') recordAuditLog('IP地址池', '释放 IP', r['IP地址']);
    renderIpamPage();
    showToast('已释放 IP：' + r['IP地址']);
  }, true);
}

function deleteIpamFromModal(){
  var editNo = document.getElementById('ipamEditNo').value;
  if(!editNo) return;
  closeIpamEditModal();
  deleteIpamRow(Number(editNo));
}

function promptAddIpamSubnet(){
  var ov = document.getElementById('ipamAddSubnetModal');
  if(!ov) return;
  document.getElementById('ipamNewSubCidr').value = '';
  document.getElementById('ipamNewSubVlan').value = '';
  document.getElementById('ipamNewSubNote').value = '';
  document.getElementById('ipamNewSubMsg').textContent = '';
  ov.style.display = 'flex';
  syncBodyModalLock();
}

function closeAddIpamSubnetModal(){
  var ov = document.getElementById('ipamAddSubnetModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}

function confirmAddIpamSubnet(){
  var raw = (document.getElementById('ipamNewSubCidr').value || '').trim();
  var msg = document.getElementById('ipamNewSubMsg');
  var m = raw.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\.\d{1,3})?(?:\/24)?$/);
  if(!m || [m[1],m[2],m[3]].some(function(x){ return Number(x) < 0 || Number(x) > 255; })){
    if(msg) msg.textContent = '请输入合法的 /24 网段，例如 192.168.20.0/24';
    return;
  }
  var prefix = Number(m[1]) + '.' + Number(m[2]) + '.' + Number(m[3]);
  var cidr = prefix + '.0/24';
  if(_ipamCustomSubnets.indexOf(cidr) < 0) _ipamCustomSubnets.push(cidr);
  var vlan = document.getElementById('ipamNewSubVlan').value.trim();
  var note = document.getElementById('ipamNewSubNote').value.trim();
  var addGw = document.getElementById('ipamNewSubGw').value === '1';
  if(addGw && !ipamData.some(function(x){ return x['IP地址'] === prefix + '.1'; })){
    var maxNo = ipamData.reduce(function(mx, x){ return Math.max(mx, Number(x['序号']) || 0); }, 0);
    ipamData.push({
      '序号': maxNo + 1, '网段': cidr, 'IP地址': prefix + '.1', 'VLAN': vlan,
      '状态': '网关', '设备名称': cidr + ' 默认网关', '设备类型': '交换机',
      'MAC地址': '', '关联SN': '', '所属机构': '', '负责人': '', '备注': note || '新建网段自动预置网关'
    });
    markIpamDirty('已创建网段 ' + cidr + ' 并预置 .1 网关。');
  }
  closeAddIpamSubnetModal();
  renderIpamPage();
  var sel = document.getElementById('ipamSubnetSel');
  if(sel){ sel.value = cidr; renderIpamPage(); }
  showToast('✓ 已新建网段：' + cidr);
}

function exportIpamExcel(){
  if(!ipamData.length){ showToast('当前暂无 IP 地址记录可导出'); return; }
  var sorted = ipamData.slice().sort(function(a,b){
    var ia = parseIpv4Info(a['IP地址']), ib = parseIpv4Info(b['IP地址']);
    return (ia ? ia.num : 0) - (ib ? ib.num : 0);
  });
  var rows = sorted.map(function(r){ return IPAM_COLS.map(function(c){ return r[c] != null ? String(r[c]) : ''; }); });
  if(typeof buildMultiSheetXlsxBytes === 'function'){
    var bytes = buildMultiSheetXlsxBytes([{ name: 'IP地址池明细', headers: IPAM_COLS, rows: rows, widths: [8, 18, 16, 10, 10, 22, 12, 18, 16, 14, 12, 26] }]);
    var fname = '0xLedger_IP地址池_' + stamp() + '.xlsx';
    download(fname, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    if(typeof recordAuditLog === 'function') recordAuditLog('IP地址池', '导出 IPAM Excel', fname);
    showToast('✓ 已导出 IP 地址池 Excel：' + fname);
  }
}

// 绑定 file input 打开 IPAM CSV
(function bindIpamFileInput(){
  var inp = document.getElementById('openIpamCsv');
  if(!inp) return;
  inp.addEventListener('change', function(e){
    var f = e.target.files && e.target.files[0];
    if(!f) return;
    ipamFileHandle = null;
    readCsvAutoEncoding(f).then(function(txt){
      loadIpamCsvText(txt, f.name);
      showToast('已打开 IP 地址池：' + f.name + '（' + ipamData.length + ' 条）');
    });
    e.target.value = '';
  });
})();

// 统一 Esc 关闭 v6.0 新增弹窗
document.addEventListener('keydown', function(e){
  if(e.key !== 'Escape') return;
  if(document.getElementById('encryptedBackupModal') && document.getElementById('encryptedBackupModal').style.display === 'flex'){ closeEncryptedBackupModal(); return; }
  if(document.getElementById('scrapDisposalModal') && document.getElementById('scrapDisposalModal').style.display === 'flex'){ closeScrapDisposalModal(); return; }
  if(document.getElementById('ipamEditModal') && document.getElementById('ipamEditModal').style.display === 'flex'){ closeIpamEditModal(); return; }
  if(document.getElementById('ipamAddSubnetModal') && document.getElementById('ipamAddSubnetModal').style.display === 'flex'){ closeAddIpamSubnetModal(); return; }
});

// 扩展 Ctrl+K 命令面板：加密归档 / 批量报废审批 / IPAM 地址池
(function hookV60CmdPalette(){
  if(typeof window.buildCommandPaletteGroups === 'function'){
    var _orig = window.buildCommandPaletteGroups;
    window.buildCommandPaletteGroups = function(query){
      var groups = _orig.apply(this, arguments) || [];
      var q = String(query || '').trim().toLowerCase();
      var extra = [
        { icon: '密', title: '导出离线加密归档（AES-256-GCM .enc）', sub: '使用 Web Crypto 设口令本地加密全部台账，安全合规备份', meta: '加密', kw: '加密 归档 密码 aes encrypt backup enc 安全', run: function(){ openEncryptedBackupModal('export'); } },
        { icon: '解', title: '解密恢复加密归档（.0xledger.enc）', sub: '校验完整性并输入口令恢复加密备份到工作台', meta: '加密', kw: '解密 恢复 decrypt restore enc', run: function(){ openEncryptedBackupModal('import'); } },
        { icon: '废', title: '固定资产批量报废 / A4 报废审批单', sub: '筛选超期或已提足折旧自有设备，批量报废并打印 A4 审批表', meta: '报废', kw: '报废 处置 淘汰 审批 scrap disposal', run: function(){ openScrapDisposalModal('all'); } }
      ];
      if(TEXT_CONFIG && TEXT_CONFIG.modules && TEXT_CONFIG.modules.ipam){
        extra.push({ icon: '网', title: 'IP 与 VLAN 地址池（IPAM 网段矩阵）', sub: '256 格 /24 网段可视化占用、预留与 IP 冲突排查', meta: 'IPAM', kw: 'ip ipam vlan 网段 子网 地址池 冲突', run: function(){ navAction('ipam-list'); } });
      }
      var matched = extra.filter(function(item){
        return !q || (item.title + ' ' + item.sub + ' ' + item.kw).toLowerCase().indexOf(q) >= 0;
      });
      if(matched.length){
        groups.push({ title: '加密归档、资产报废与 IPAM', items: matched });
      }
      return groups;
    };
  }
})();

// 在线演示沙箱自动入口：检测 ?demo=1 或 https: 托管环境时自动载入全功能演示数据
(function bootOnlineDemoSandbox(){
  if(typeof isOnlineDemoLaunch !== 'function' || !isOnlineDemoLaunch()) return;
  setTimeout(function(){
    try{
      if(typeof closeUsageNoticeModal === 'function') closeUsageNoticeModal(false);
      if(typeof closeOnboardingWizard === 'function') closeOnboardingWizard(false);
      if(typeof loadFullDemoSandbox === 'function') loadFullDemoSandbox(true);
    }catch(e){}
  }, 60);
})();
