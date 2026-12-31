/* =====================================================================
   v5.4 架构与安全加固 + 高频运维实战套件：
   1. IndexedDB 草稿与审计日志持久化（突破 5MB localStorage 限制 + 溢出提示）
   2. 挂载目录自动历史快照（.0xledger_history/ 时光机与一键回滚）
   3. 共享目录团队级审计日志（.0xledger.audit.csv）
   4. 跨平台本机采集（Windows PowerShell / macOS zsh / Linux bash）
   5. 多工作区 / 多公司账套快速切换（IndexedDB DirectoryHandle 记忆 + 状态隔离）
   6. 自有资产轻财务字段与简易直线折旧统计（按需开关 + Excel 导出）
   7. 移动端 / 桌面端摄像头实时扫码 & 离线拍照识码盘点
   8. 首次打开 15 秒场景定制向导 + 企业内网信任与 Ctrl+K / Esc 联动
   ===================================================================== */

/* ----- 1. IndexedDB KV 存储引擎 + 草稿与审计日志迁移（防 5MB 溢出） ----- */
var LEDGER_KV_DB_NAME = '0xLedgerStoreDB_v54';
var LEDGER_KV_DB_VER = 1;
var _v54DraftCache = {};
var _v54AuditCache = null;
var _v54IdbAvailable = true;
var _v54CurrentWsKey = 'default';

function getWorkspaceScopeKey(){
  try{
    if(typeof dirHandle !== 'undefined' && dirHandle && dirHandle.name){
      return 'ws_' + encodeURIComponent(String(dirHandle.name).trim()).slice(0, 64);
    }
  }catch(e){}
  return _v54CurrentWsKey || 'default';
}

function openLedgerKvDB(){
  return new Promise(function(resolve, reject){
    if(typeof indexedDB === 'undefined' || !indexedDB){
      _v54IdbAvailable = false;
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    var settled = false;
    var timer = setTimeout(function(){
      if(!settled){ settled = true; reject(new Error('IndexedDB open timeout')); }
    }, 900);
    try{
      var req = indexedDB.open(LEDGER_KV_DB_NAME, LEDGER_KV_DB_VER);
      req.onupgradeneeded = function(ev){
        var db = ev.target.result;
        if(!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if(!db.objectStoreNames.contains('workspaces')) db.createObjectStore('workspaces', { keyPath: 'id' });
      };
      req.onblocked = function(){
        if(!settled){ settled = true; clearTimeout(timer); reject(new Error('IndexedDB blocked')); }
      };
      req.onsuccess = function(){
        if(!settled){ settled = true; clearTimeout(timer); resolve(req.result); }
        else { try{ req.result.close(); }catch(e){} }
      };
      req.onerror = function(){
        if(!settled){ settled = true; clearTimeout(timer); reject(req.error || new Error('IndexedDB error')); }
      };
    }catch(err){
      if(!settled){ settled = true; clearTimeout(timer); reject(err); }
    }
  });
}

async function kvGet(key){
  var db = await openLedgerKvDB();
  return new Promise(function(resolve, reject){
    try{
      var tx = db.transaction('kv', 'readonly');
      var req = tx.objectStore('kv').get(key);
      req.onsuccess = function(){ try{ db.close(); }catch(e){} resolve(req.result); };
      req.onerror = function(){ try{ db.close(); }catch(e){} reject(req.error); };
    }catch(e){ try{ db.close(); }catch(e2){} reject(e); }
  });
}

async function kvSet(key, val){
  var db = await openLedgerKvDB();
  return new Promise(function(resolve, reject){
    try{
      var tx = db.transaction('kv', 'readwrite');
      var req = tx.objectStore('kv').put(val, key);
      tx.oncomplete = function(){ try{ db.close(); }catch(e){} resolve(true); };
      tx.onerror = function(){ try{ db.close(); }catch(e){} reject(tx.error || req.error); };
    }catch(e){ try{ db.close(); }catch(e2){} reject(e); }
  });
}

async function kvDel(key){
  var db = await openLedgerKvDB();
  return new Promise(function(resolve, reject){
    try{
      var tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete(key);
      tx.oncomplete = function(){ try{ db.close(); }catch(e){} resolve(true); };
      tx.onerror = function(){ try{ db.close(); }catch(e){} reject(tx.error); };
    }catch(e){ try{ db.close(); }catch(e2){} reject(e); }
  });
}

function v54DraftKey(mod){
  return 'draft::' + getWorkspaceScopeKey() + '::' + mod;
}

function v54SafeLocalSet(key, strVal, label){
  try{
    localStorage.setItem(key, strVal);
    return true;
  }catch(e){
    if(e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014)){
      if(typeof showToast === 'function'){
        showToast('⚠ 本地存储空间接近上限（' + (label || '草稿') + '未能写入 localStorage），请按 Ctrl+S 尽快保存到磁盘 CSV');
      }
    }
    return false;
  }
}

async function hydrateIdbDraftsAndAudit(){
  var mods = ['asset','rack','drive','ops'];
  var scope = getWorkspaceScopeKey();
  // 1. 尝试从 IndexedDB 读取当前工作区草稿，并平滑迁移旧 localStorage 草稿
  for(var i=0; i<mods.length; i++){
    var m = mods[i];
    var idbKey = 'draft::' + scope + '::' + m;
    var foundObj = null;
    try{
      foundObj = await kvGet(idbKey);
    }catch(e){ _v54IdbAvailable = false; }
    if(!foundObj && scope === 'default'){
      try{
        var legacyRaw = localStorage.getItem('workbench_draft_v39_' + m);
        if(legacyRaw){
          foundObj = JSON.parse(legacyRaw);
          if(foundObj && _v54IdbAvailable){
            try{
              await kvSet(idbKey, foundObj);
              localStorage.removeItem('workbench_draft_v39_' + m);
            }catch(e2){}
          }
        }
      }catch(e3){}
    }
    if(foundObj && Array.isArray(foundObj.rows) && foundObj.rows.length){
      _v54DraftCache[idbKey] = foundObj;
    } else {
      delete _v54DraftCache[idbKey];
    }
  }
  // 2. 审计日志迁移与水合（从 IndexedDB 读取，兼容旧 localStorage 迁移）
  try{
    var idbAudit = await kvGet('audit_logs_v54');
    if(Array.isArray(idbAudit) && idbAudit.length){
      _v54AuditCache = idbAudit;
    } else {
      var legAuditRaw = localStorage.getItem('workbench_audit_log_v52');
      if(legAuditRaw){
        var parsedAud = JSON.parse(legAuditRaw);
        if(Array.isArray(parsedAud)){
          _v54AuditCache = parsedAud;
          try{
            await kvSet('audit_logs_v54', parsedAud);
            localStorage.removeItem('workbench_audit_log_v52');
          }catch(e4){}
        }
      }
    }
  }catch(e5){
    _v54IdbAvailable = false;
  }
  if(typeof checkSavedDraftsBanner === 'function') checkSavedDraftsBanner();
}

// 升级全局草稿函数：主存 IndexedDB（无 5MB 瓶颈）+ 内存镜像 + localStorage 异常兜底提示
window.scheduleDraftSave = function(mod){
  if(typeof _draftTimers === 'undefined') window._draftTimers = {};
  if(_draftTimers[mod]) clearTimeout(_draftTimers[mod]);
  _draftTimers[mod] = setTimeout(function(){
    try{
      var rows = mod==='asset' ? data : (mod==='rack' ? rackData : (mod==='drive' ? driveData : (typeof opsData!=='undefined' ? opsData : [])));
      var fname = mod==='asset' ? fileName : (mod==='rack' ? rackFileName : (mod==='drive' ? driveFileName : (typeof opsFileName!=='undefined' ? opsFileName : '软件证书与耗材.csv')));
      var now = new Date();
      var hhmm = String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
      var payload = { ts: Date.now(), timeStr: hhmm, fileName: fname, rows: rows || [] };
      var k = v54DraftKey(mod);
      _v54DraftCache[k] = payload;
      kvSet(k, payload).catch(function(){
        v54SafeLocalSet('workbench_draft_v39_' + mod, JSON.stringify(payload), '未保存草稿');
      });
    }catch(e){}
  }, 300);
};

window.clearSavedDraft = function(mod){
  if(typeof _draftTimers !== 'undefined' && _draftTimers[mod]){ clearTimeout(_draftTimers[mod]); delete _draftTimers[mod]; }
  var k = v54DraftKey(mod);
  delete _v54DraftCache[k];
  kvDel(k).catch(function(){});
  try{ localStorage.removeItem('workbench_draft_v39_' + mod); }catch(e){}
  if(typeof checkSavedDraftsBanner === 'function') checkSavedDraftsBanner();
};

window.checkSavedDraftsBanner = function(){
  var bar = document.getElementById('draftRecoveryBar');
  var txt = document.getElementById('draftRecoveryText');
  if(!bar || !txt) return;
  var found = [];
  [['asset','终端资产'],['rack','机房设备'],['drive','公共盘'],['ops','软件证书与耗材']].forEach(function(pair){
    try{
      var obj = _v54DraftCache[v54DraftKey(pair[0])];
      if(!obj){
        var raw = localStorage.getItem('workbench_draft_v39_' + pair[0]);
        if(raw) obj = JSON.parse(raw);
      }
      if(obj && Array.isArray(obj.rows) && obj.rows.length){
        found.push(pair[1] + ' ' + obj.rows.length + ' 条（' + (obj.timeStr || '') + '）');
      }
    }catch(e){}
  });
  if(found.length){
    var wsTag = (typeof dirHandle !== 'undefined' && dirHandle && dirHandle.name) ? ('［工作区：' + dirHandle.name + '］') : '';
    txt.innerHTML = '<b>检测到上次未保存的本地草稿' + esc(wsTag) + '：</b>' + esc(found.join('、')) + '。如上次浏览器意外关闭，可一键恢复。';
    bar.style.display = 'flex';
  } else {
    bar.style.display = 'none';
  }
};

window.restoreSavedDrafts = function(){
  var restored = [];
  function readDraftObj(mod){
    var obj = _v54DraftCache[v54DraftKey(mod)];
    if(obj) return obj;
    try{
      var raw = localStorage.getItem('workbench_draft_v39_' + mod);
      return raw ? JSON.parse(raw) : null;
    }catch(e){ return null; }
  }
  try{
    var aObj = readDraftObj('asset');
    if(aObj && Array.isArray(aObj.rows) && aObj.rows.length){
      data = aObj.rows;
      if(aObj.fileName) fileName = aObj.fileName;
      fillSelects(); renderList(); markDirty();
      restored.push('终端资产(' + data.length + '条)');
    }
    var rObj = readDraftObj('rack');
    if(rObj && Array.isArray(rObj.rows) && rObj.rows.length){
      rackData = rObj.rows;
      if(rObj.fileName) rackFileName = rObj.fileName;
      renderRackAll(); markRackDirty('', true);
      restored.push('机房(' + rackData.length + '台)');
    }
    var dObj = readDraftObj('drive');
    if(dObj && Array.isArray(dObj.rows) && dObj.rows.length){
      driveData = dObj.rows;
      if(dObj.fileName) driveFileName = dObj.fileName;
      fillDriveSelects(); renderDriveList(); markDriveDirty('', true);
      restored.push('公共盘(' + driveData.length + '条)');
    }
    var oObj = readDraftObj('ops');
    if(oObj && Array.isArray(oObj.rows) && oObj.rows.length && typeof renderOpsList === 'function'){
      opsData = oObj.rows;
      if(oObj.fileName) opsFileName = oObj.fileName;
      renderOpsList(); markOpsDirty('', true);
      restored.push('软件耗材(' + opsData.length + '条)');
    }
  }catch(e){}
  var bar = document.getElementById('draftRecoveryBar');
  if(bar) bar.style.display = 'none';
  updateHeaderPills();
  if(restored.length){
    showToast('已从 IndexedDB 恢复草稿：' + restored.join('、') + '，核对无误请按 Ctrl+S 保存');
  }
};

window.discardSavedDrafts = function(){
  ['asset','rack','drive','ops'].forEach(function(m){
    var k = v54DraftKey(m);
    delete _v54DraftCache[k];
    kvDel(k).catch(function(){});
    try{ localStorage.removeItem('workbench_draft_v39_' + m); }catch(e){}
  });
  var bar = document.getElementById('draftRecoveryBar');
  if(bar) bar.style.display = 'none';
  showToast('已清除未保存的本地草稿');
};

/* ----- 2. 审计日志 IndexedDB 升级（支持 2000 条）+ 共享目录团队日志 (.0xledger.audit.csv) ----- */
var SHARED_AUDIT_FILE = '.0xledger.audit.csv';
var _auditViewSource = 'local';
var _sharedAuditRowsCache = [];
var _sharedAuditQueue = Promise.resolve();

window.loadAuditLogs = function(){
  if(Array.isArray(_v54AuditCache)) return _v54AuditCache.slice();
  try{
    var raw = localStorage.getItem('workbench_audit_log_v52');
    var arr = raw ? JSON.parse(raw) : [];
    _v54AuditCache = Array.isArray(arr) ? arr : [];
    return _v54AuditCache.slice();
  }catch(e){ return []; }
};

function appendSharedAuditLogEntry(entry){
  if(typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.sharedAuditCsv === false) return;
  if(typeof dirHandle === 'undefined' || !dirHandle || !dirHandle.getFileHandle) return;
  _sharedAuditQueue = _sharedAuditQueue.then(async function(){
    try{
      var existing = '';
      var fh = await dirHandle.getFileHandle(SHARED_AUDIT_FILE, { create: true });
      try{
        var f = await fh.getFile();
        if(f && f.size > 0) existing = await readCsvAutoEncoding(f);
      }catch(e){}
      var guard = !(typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.csvFormulaGuard === false);
      var line = [entry.time, entry.operator || '', entry.mod, entry.action, entry.detail].map(function(v){
        return csvEscape(v, { formulaGuard: guard });
      }).join(',');
      var out = existing && existing.trim()
        ? (existing.replace(/\r?\n$/, '') + '\r\n' + line + '\r\n')
        : ('\ufeff时间,操作人,模块,操作,明细说明\r\n' + line + '\r\n');
      var w = await fh.createWritable();
      await w.write(out);
      await w.close();
    }catch(e){}
  });
}

window.recordAuditLog = function(mod, action, detail){
  if(typeof isFeatureEnabled === 'function' && !isFeatureEnabled('auditLog')) return;
  try{
    var logs = loadAuditLogs();
    var opName = (typeof getOperatorName === 'function') ? getOperatorName() : '';
    var entry = {
      time: formatTimeShortFromMs(Date.now()),
      operator: opName || '本机未署名',
      mod: String(mod || '系统'),
      action: String(action || ''),
      detail: String(detail || '')
    };
    logs.unshift(entry);
    if(logs.length > 2000) logs.length = 2000;
    _v54AuditCache = logs;
    kvSet('audit_logs_v54', logs).catch(function(){
      v54SafeLocalSet('workbench_audit_log_v52', JSON.stringify(logs.slice(0, 500)), '审计日志');
    });
    appendSharedAuditLogEntry(entry);
  }catch(e){}
};

async function loadSharedAuditLogsFromDir(){
  if(typeof dirHandle === 'undefined' || !dirHandle || !dirHandle.getFileHandle){
    _sharedAuditRowsCache = [];
    return { mounted: false, rows: [] };
  }
  try{
    var fh = await dirHandle.getFileHandle(SHARED_AUDIT_FILE);
    var f = await fh.getFile();
    var txt = await readCsvAutoEncoding(f);
    var parsed = parseCSV(txt);
    var out = [];
    for(var i=1; i<parsed.length; i++){
      var cols = parsed[i];
      if(!cols || !cols.join('').trim()) continue;
      out.push({
        time: (cols[0] || '').trim(),
        operator: (cols[1] || '').trim(),
        mod: (cols[2] || '').trim(),
        action: (cols[3] || '').trim(),
        detail: (cols[4] || '').trim()
      });
    }
    out.reverse(); // 最新在前
    _sharedAuditRowsCache = out;
    return { mounted: true, rows: out };
  }catch(e){
    _sharedAuditRowsCache = [];
    return { mounted: true, rows: [] };
  }
}

async function switchAuditLogSource(src){
  _auditViewSource = (src === 'shared') ? 'shared' : 'local';
  var bLoc = document.getElementById('auditSrcLocalBtn');
  var bSh = document.getElementById('auditSrcSharedBtn');
  var clrBtn = document.getElementById('auditClearBtn');
  if(bLoc) bLoc.classList.toggle('active', _auditViewSource === 'local');
  if(bSh) bSh.classList.toggle('active', _auditViewSource === 'shared');
  if(clrBtn) clrBtn.style.display = _auditViewSource === 'local' ? '' : 'none';
  if(_auditViewSource === 'shared'){
    await loadSharedAuditLogsFromDir();
  }
  renderAuditLogTable();
}

window.openAuditLogModal = function(){
  var ov = document.getElementById('auditLogModal');
  if(!ov) return;
  if(_auditViewSource === 'shared'){
    loadSharedAuditLogsFromDir().then(function(){ renderAuditLogTable(); });
  } else {
    renderAuditLogTable();
  }
  ov.style.display = 'flex';
  syncBodyModalLock();
};

window.renderAuditLogTable = function(){
  var tbody = document.getElementById('auditLogBody');
  var meta = document.getElementById('auditLogMeta');
  if(!tbody) return;
  var isShared = (_auditViewSource === 'shared');
  var logs = isShared ? _sharedAuditRowsCache : loadAuditLogs();
  var kw = (document.getElementById('auditKw') ? document.getElementById('auditKw').value : '').trim().toLowerCase();
  var modF = document.getElementById('auditModFilter') ? document.getElementById('auditModFilter').value : '';
  var rows = logs.filter(function(item){
    if(modF && item.mod !== modF) return false;
    if(kw && (item.action + ' ' + item.detail + ' ' + item.mod + ' ' + item.time + ' ' + (item.operator || '')).toLowerCase().indexOf(kw) < 0) return false;
    return true;
  });
  if(meta){
    if(isShared){
      var hasDir = (typeof dirHandle !== 'undefined' && !!dirHandle);
      meta.textContent = hasDir
        ? ('共享目录团队日志（' + dirHandle.name + '/' + SHARED_AUDIT_FILE + '）：共 ' + logs.length + ' 条，当前显示 ' + rows.length + ' 条')
        : '尚未挂载共享目录：点击右上角「一键加载文件夹」后可汇总读取团队审计日志 (.0xledger.audit.csv)';
    } else {
      meta.textContent = '本机 IndexedDB 持久化审计日志：共记录 ' + logs.length + ' 条（当前显示 ' + rows.length + ' 条，上限 2000 条）';
    }
  }
  tbody.innerHTML = rows.length ? rows.map(function(item){
    return '<tr><td class="mono-val" style="white-space:nowrap;color:var(--text-muted)">' + esc(item.time) + '</td>'
      + '<td style="white-space:nowrap;color:var(--text-sub)">' + esc(item.operator || '—') + '</td>'
      + '<td><span class="ops-cat-tag">' + esc(item.mod) + '</span></td>'
      + '<td style="font-weight:600;white-space:nowrap">' + esc(item.action) + '</td>'
      + '<td>' + esc(item.detail) + '</td></tr>';
  }).join('') : renderEmptyStateHtml(5, isShared ? '暂无共享目录团队审计日志' : '暂无操作审计日志', isShared ? '挂载共享目录并执行保存、新增或协作操作后，系统将自动追加至 .0xledger.audit.csv。' : '当你执行新增、批量入库、保存 CSV、导出备份或修改配置后，系统将自动在此记录时间线。', []);
};

window.buildAuditLogCsvText = function(){
  var logs = (_auditViewSource === 'shared') ? _sharedAuditRowsCache : loadAuditLogs();
  var lines = ['\ufeff时间,操作人,模块,操作,明细说明'];
  var guard = !(typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.csvFormulaGuard === false);
  logs.forEach(function(item){
    lines.push([item.time, item.operator || '', item.mod, item.action, item.detail].map(function(v){
      return csvEscape(v, { formulaGuard: guard });
    }).join(','));
  });
  return lines.join('\r\n') + '\r\n';
};

window.clearAuditLog = function(){
  showConfirmModal('确认清空本机审计日志', '清空后将移除本机 IndexedDB 中存储的历史操作流水（不会删除共享目录的 .0xledger.audit.csv），是否继续？', '确认清空', function(){
    _v54AuditCache = [];
    kvDel('audit_logs_v54').catch(function(){});
    try{ localStorage.removeItem('workbench_audit_log_v52'); }catch(e){}
    renderAuditLogTable();
    showToast('已清空本机操作审计日志');
  }, true);
};

/* ----- 3. 挂载目录自动历史快照（.0xledger_history/ 本地时光机） ----- */
var HISTORY_DIR_NAME = '.0xledger_history';
var _histSnapItems = [];

function formatBytesHuman(n){
  var b = Number(n) || 0;
  if(b < 1024) return b + ' B';
  if(b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / (1024 * 1024)).toFixed(2) + ' MB';
}

function historyModLabel(mod){
  return mod==='asset' ? '终端资产' : (mod==='rack' ? '机房机柜' : (mod==='drive' ? '公共盘' : (mod==='ops' ? '软件耗材' : mod)));
}

function makeSnapshotStamp(){
  var d = new Date();
  function p(n){ return String(n).padStart(2,'0'); }
  return d.getFullYear() + p(d.getMonth()+1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

async function createAutoHistorySnapshot(handle, modKey, displayName){
  if(typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.autoHistorySnapshot === false) return false;
  if(typeof dirHandle === 'undefined' || !dirHandle || !dirHandle.getDirectoryHandle) return false;
  if(!handle || !handle.getFile) return false;
  try{
    var oldFile = await handle.getFile();
    if(!oldFile || oldFile.size === 0) return false;
    var oldBuf = await oldFile.arrayBuffer();
    var histDir = await dirHandle.getDirectoryHandle(HISTORY_DIR_NAME, { create: true });
    var safeBase = String(displayName || modKey).replace(/\.csv$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
    var snapName = modKey + '_' + makeSnapshotStamp() + '_' + safeBase + '.csv';
    var snapHandle = await histDir.getFileHandle(snapName, { create: true });
    var w = await snapHandle.createWritable();
    await w.write(oldBuf);
    await w.close();
    // 按模块清理超出上限的旧快照
    var limit = (typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && Number(TEXT_CONFIG.historySnapshotLimit)) || 10;
    limit = Math.max(1, Math.min(50, limit));
    var sameMod = [];
    for await (var entry of histDir.values()){
      if(entry.kind === 'file' && entry.name.indexOf(modKey + '_') === 0 && /\.csv$/i.test(entry.name)){
        sameMod.push(entry.name);
      }
    }
    sameMod.sort().reverse();
    for(var i = limit; i < sameMod.length; i++){
      try{ await histDir.removeEntry(sameMod[i]); }catch(eDel){}
    }
    return true;
  }catch(e){
    return false;
  }
}

async function openHistorySnapshotModal(){
  var ov = document.getElementById('historySnapshotModal');
  if(!ov) return;
  ov.style.display = 'flex';
  syncBodyModalLock();
  await refreshHistorySnapshotList();
}

function closeHistorySnapshotModal(){
  var ov = document.getElementById('historySnapshotModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}

async function refreshHistorySnapshotList(){
  var meta = document.getElementById('histSnapMeta');
  _histSnapItems = [];
  if(typeof dirHandle === 'undefined' || !dirHandle || !dirHandle.getDirectoryHandle){
    if(meta) meta.textContent = '尚未挂载本地工作区目录：请先点击右上角「一键加载文件夹」以启用目录历史快照时光机。';
    renderHistorySnapshotList();
    return;
  }
  try{
    var histDir = await dirHandle.getDirectoryHandle(HISTORY_DIR_NAME);
    var list = [];
    for await (var entry of histDir.values()){
      if(entry.kind !== 'file' || !/\.csv$/i.test(entry.name)) continue;
      var f = await entry.getFile();
      var m = entry.name.match(/^(asset|rack|drive|ops)_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})_/);
      var mod = m ? m[1] : 'asset';
      var timeStr = m ? (m[2]+'-'+m[3]+'-'+m[4]+' '+m[5]+':'+m[6]+':'+m[7]) : formatTimeShortFromMs(f.lastModified);
      list.push({
        name: entry.name,
        mod: mod,
        timeStr: timeStr,
        size: f.size,
        lastModified: f.lastModified || 0,
        handle: entry
      });
    }
    list.sort(function(a,b){ return b.name.localeCompare(a.name); });
    _histSnapItems = list;
    if(meta) meta.textContent = '目录「' + dirHandle.name + '/' + HISTORY_DIR_NAME + '/」共保留 ' + list.length + ' 份历史快照（每个模块保留最近 ' + ((TEXT_CONFIG && TEXT_CONFIG.historySnapshotLimit) || 10) + ' 份）';
  }catch(e){
    if(meta) meta.textContent = '目录「' + dirHandle.name + '」尚无历史快照（每次写回 CSV 前会自动生成，也可点右侧按钮立即拍一份）。';
  }
  renderHistorySnapshotList();
}

function renderHistorySnapshotList(){
  var tbody = document.getElementById('histSnapBody');
  if(!tbody) return;
  var mf = document.getElementById('histModFilter') ? document.getElementById('histModFilter').value : '';
  var rows = _histSnapItems.filter(function(it){ return !mf || it.mod === mf; });
  if(!rows.length){
    tbody.innerHTML = renderEmptyStateHtml(5, '暂无可恢复的历史快照', '挂载目录后，每次保存正式 CSV 前都会自动留档一份上一版本快照到 .0xledger_history/ 目录。', []);
    return;
  }
  tbody.innerHTML = rows.map(function(it){
    var idx = _histSnapItems.indexOf(it);
    return '<tr>'
      + '<td class="mono-val" style="white-space:nowrap;color:var(--text-muted)">' + esc(it.timeStr) + '</td>'
      + '<td><span class="ops-cat-tag">' + esc(historyModLabel(it.mod)) + '</span></td>'
      + '<td class="mono-val" style="font-size:12px">' + esc(it.name) + '</td>'
      + '<td class="mono-val" style="color:var(--text-muted)">' + esc(formatBytesHuman(it.size)) + '</td>'
      + '<td style="white-space:nowrap"><button type="button" class="soft-primary" style="padding:3px 9px;font-size:12px;margin-right:6px" onclick="restoreHistorySnapshot(' + idx + ')">回滚载入</button>'
      + '<button type="button" class="secondary" style="padding:3px 9px;font-size:12px" onclick="downloadHistorySnapshot(' + idx + ')">下载</button></td>'
      + '</tr>';
  }).join('');
}

async function createManualHistorySnapshotNow(){
  if(typeof dirHandle === 'undefined' || !dirHandle || !dirHandle.getDirectoryHandle){
    showToast('请先点击右上角「一键加载文件夹」挂载目录');
    return;
  }
  var cnt = 0;
  try{
    var histDir = await dirHandle.getDirectoryHandle(HISTORY_DIR_NAME, { create: true });
    var stampStr = makeSnapshotStamp();
    var targets = [
      { mod:'asset', has: data && data.length, content: function(){ return buildCsv(data); }, name: fileName || '资产台账' },
      { mod:'rack', has: typeof rackData!=='undefined' && rackData.length, content: function(){ return buildRackCsv(); }, name: (typeof rackFileName!=='undefined' && rackFileName) || '机房设备' },
      { mod:'drive', has: typeof driveData!=='undefined' && driveData.length, content: function(){ return buildDriveCsv(); }, name: (typeof driveFileName!=='undefined' && driveFileName) || '公共盘权限' },
      { mod:'ops', has: typeof opsData!=='undefined' && opsData.length && typeof buildOpsCsv==='function', content: function(){ return buildOpsCsv(); }, name: (typeof opsFileName!=='undefined' && opsFileName) || '软件耗材' }
    ];
    for(var i=0; i<targets.length; i++){
      var t = targets[i];
      if(!t.has) continue;
      var safeBase = String(t.name).replace(/\.csv$/i,'').replace(/[\\/:*?"<>|]/g,'_').slice(0, 36);
      var fh = await histDir.getFileHandle(t.mod + '_' + stampStr + '_manual_' + safeBase + '.csv', { create: true });
      var w = await fh.createWritable();
      await w.write(t.content());
      await w.close();
      cnt++;
    }
    if(cnt > 0){
      if(typeof recordAuditLog === 'function') recordAuditLog('系统备份', '手动创建历史快照', '已留档 ' + cnt + ' 个模块快照至 ' + HISTORY_DIR_NAME);
      showToast('✓ 已为 ' + cnt + ' 个已加载模块拍摄历史快照');
      await refreshHistorySnapshotList();
    } else {
      showToast('当前尚无已加载的台账数据可拍快照');
    }
  }catch(e){
    showToast('创建快照失败：' + (e && e.message ? e.message : '请检查目录写入权限'));
  }
}

async function downloadHistorySnapshot(idx){
  var it = _histSnapItems[idx];
  if(!it || !it.handle) return;
  try{
    var f = await it.handle.getFile();
    var txt = await readCsvAutoEncoding(f);
    download(it.name, txt, 'text/csv;charset=utf-8');
  }catch(e){ showToast('下载快照失败'); }
}

function restoreHistorySnapshot(idx){
  var it = _histSnapItems[idx];
  if(!it || !it.handle) return;
  showConfirmModal(
    '确认从历史快照回滚',
    '将把快照「' + it.name + '」（' + it.timeStr + '）载入到当前页面的【' + historyModLabel(it.mod) + '】台账。\n载入后不会立即覆盖磁盘原文件，核对无误后按 Ctrl+S 保存即可真正回滚。',
    '确认回滚载入',
    async function(){
      try{
        var f = await it.handle.getFile();
        var txt = await readCsvAutoEncoding(f);
        if(it.mod === 'asset'){
          pushUndo('asset', '回滚历史快照 ' + it.timeStr);
          loadCsvText(txt, fileName || '资产台账.csv');
          markDirty('已从历史快照 ' + it.timeStr + ' 回滚到内存，核对无误后请按 Ctrl+S 写回原 CSV。');
        } else if(it.mod === 'rack'){
          pushUndo('rack', '回滚历史快照 ' + it.timeStr);
          loadRackCsvText(txt, rackFileName || '机房设备.csv');
          markRackDirty('已从历史快照 ' + it.timeStr + ' 回滚机房台账，请核对后保存。');
        } else if(it.mod === 'drive'){
          pushUndo('drive', '回滚历史快照 ' + it.timeStr);
          loadDriveCsvText(txt, driveFileName || '公共盘权限.csv');
          markDriveDirty('已从历史快照 ' + it.timeStr + ' 回滚公共盘台账，请核对后保存。');
        } else if(it.mod === 'ops' && typeof loadOpsCsvText === 'function'){
          pushUndo('ops', '回滚历史快照 ' + it.timeStr);
          loadOpsCsvText(txt, opsFileName || '软件证书与耗材.csv');
          markOpsDirty('已从历史快照 ' + it.timeStr + ' 回滚软件耗材台账，请核对后保存。');
        }
        if(typeof recordAuditLog === 'function') recordAuditLog('系统备份', '回滚历史快照', historyModLabel(it.mod) + ' ← ' + it.name);
        closeHistorySnapshotModal();
        showToast('✓ 已回滚载入历史快照（' + it.timeStr + '），确认无误请按 Ctrl+S 保存');
      }catch(e){
        showToast('读取快照失败：' + (e && e.message ? e.message : ''));
      }
    }
  );
}

/* ----- 4. 跨平台本机硬件采集（Windows / macOS / Linux + 统一解析引擎） ----- */
var _curCollectOs = 'win';
var MAC_COLLECT_CMD = "bash -c 'hw=$(system_profiler SPHardwareDataType 2>/dev/null);model=$(echo \"$hw\"|awk -F\": \" \"/Model Identifier/{print \\$2;exit}\");sn=$(echo \"$hw\"|awk -F\": \" \"/Serial Number/{print \\$2;exit}\");cpu=$(echo \"$hw\"|awk -F\": \" \"/Chip|Processor Name/{print \\$2;exit}\");mem=$(echo \"$hw\"|awk -F\": \" \"/Memory:/{print \\$2;exit}\"|tr -d \" \");gpu=$(system_profiler SPDisplaysDataType 2>/dev/null|awk -F\": \" \"/Chipset Model/{print \\$2;exit}\");disk=$(df -H /|awk \"NR==2{print \\$2}\");mac=$(ifconfig en0 2>/dev/null|awk \"/ether/{print \\$2;exit}\");ver=$(sw_vers -productVersion 2>/dev/null);cat=\"主机\";echo \"$model\"|grep -qi book&&cat=\"笔记本\";printf \"OSPlatform=macOS\\nCAT=%s\\nBRAND=Apple\\nMODEL=%s\\nSN=%s\\nCOMP=%s\\nDOMAIN=%s\\nOS=macOS\\nVER=%s\\nMEM=%s\\nCPU=%s\\nDISK=%s\\nGPU=%s\\nMAC=%s\\n\" \"$cat\" \"$model\" \"$sn\" \"$(scutil --get ComputerName 2>/dev/null||hostname -s)\" \"$(whoami)\" \"$ver\" \"$mem\" \"$cpu\" \"$disk\" \"$gpu\" \"$mac\"|pbcopy&&echo \"已复制到剪贴板，请切回 0xLedger 点一键填入！\"'";
var LINUX_COLLECT_CMD = "bash -c 'brand=$(cat /sys/class/dmi/id/sys_vendor 2>/dev/null);model=$(cat /sys/class/dmi/id/product_name 2>/dev/null);sn=$(cat /sys/class/dmi/id/product_serial 2>/dev/null||echo \"需sudo查看SN\");os=$(. /etc/os-release 2>/dev/null&&echo \"$NAME\");ver=$(. /etc/os-release 2>/dev/null&&echo \"$VERSION_ID\");cpu=$(lscpu 2>/dev/null|awk -F: \"/Model name/{gsub(/^ +/,\\\"\\\",\\$2);print \\$2;exit}\");mem=$(awk \"/MemTotal/{printf \\\"%dGB\\\",(\\$2/1024/1024+0.5)}\" /proc/meminfo);disk=$(lsblk -bdno SIZE 2>/dev/null|awk \"{s+=\\$1}END{printf \\\"%dGB\\\",s/1024/1024/1024}\");mac=$(ip -o link 2>/dev/null|awk \"!/LOOPBACK/{for(i=1;i<=NF;i++)if(\\$i==\\\"link/ether\\\"){print \\$(i+1);exit}}\");ct=$(cat /sys/class/dmi/id/chassis_type 2>/dev/null);cat=\"主机\";echo \"$ct\"|grep -Eq \"^(8|9|10|14|31)$\"&&cat=\"笔记本\";out=$(printf \"OSPlatform=Linux\\nCAT=%s\\nBRAND=%s\\nMODEL=%s\\nSN=%s\\nCOMP=%s\\nDOMAIN=%s\\nOS=%s\\nVER=%s\\nMEM=%s\\nCPU=%s\\nDISK=%s\\nMAC=%s\\n\" \"$cat\" \"$brand\" \"$model\" \"$sn\" \"$(hostname -s)\" \"$(whoami)\" \"$os\" \"$ver\" \"$mem\" \"$cpu\" \"$disk\" \"$mac\");echo \"$out\";(command -v wl-copy >/dev/null&&printf \"%s\" \"$out\"|wl-copy)||(command -v xclip >/dev/null&&printf \"%s\" \"$out\"|xclip -selection clipboard)||true'";

function getCollectCmdByPlatform(osKey){
  if(osKey === 'mac') return MAC_COLLECT_CMD;
  if(osKey === 'linux') return LINUX_COLLECT_CMD;
  return (typeof PS_COLLECT_CMD !== 'undefined') ? PS_COLLECT_CMD : '';
}

function switchCollectPlatform(osKey){
  _curCollectOs = (osKey === 'mac' || osKey === 'linux') ? osKey : 'win';
  var seg = document.getElementById('collectOsSeg');
  if(seg){
    seg.querySelectorAll('button').forEach(function(b){
      b.classList.toggle('active', b.getAttribute('data-os') === _curCollectOs);
    });
  }
  var btn = document.getElementById('btnCopyCollectCmd');
  var guide = document.getElementById('psCmdGuide');
  var pre = document.getElementById('psCmdPreview');
  if(_curCollectOs === 'mac'){
    if(btn) btn.textContent = '1. 复制 macOS 采集命令';
    if(guide) guide.innerHTML = '在目标 Mac 打开 <b>终端（Terminal）</b>（无需密码）粘贴执行以下命令，结果会自动通过 <code>pbcopy</code> 写入剪贴板：';
  } else if(_curCollectOs === 'linux'){
    if(btn) btn.textContent = '1. 复制 Linux 采集命令';
    if(guide) guide.innerHTML = '在目标 Linux 终端执行以下命令（无剪贴板工具时直接复制终端输出，如需读取 DMI SN 可加 <code>sudo</code>）：';
  } else {
    if(btn) btn.textContent = '1. 复制 PowerShell 命令';
    if(guide) guide.innerHTML = '在目标 Windows 电脑打开 <b>PowerShell</b>（无需管理员权限）粘贴执行以下命令，结果会自动写入剪贴板：';
  }
  if(pre) pre.textContent = getCollectCmdByPlatform(_curCollectOs);
}

function copyPlatformCollectCmd(){
  var cmd = getCollectCmdByPlatform(_curCollectOs);
  var label = _curCollectOs === 'mac' ? 'macOS 终端' : (_curCollectOs === 'linux' ? 'Linux Bash' : 'Windows PowerShell');
  function done(){
    showToast('已复制 ' + label + ' 采集命令，去目标电脑运行即可');
    var m = document.getElementById('formMsg');
    if(m) m.textContent = '✓ 已复制 ' + label + ' 采集命令：运行后回来点「从剪贴板一键填入」或展开手动粘贴。';
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(cmd).then(done, function(){ fallbackCopy(cmd); done(); });
  } else {
    fallbackCopy(cmd); done();
  }
}

// 统一跨平台采集解析纯函数（供工作台与自动化单元测试复用）
function parseMultiPlatformCollectText(raw){
  var out = {};
  function normBrand(s){
    var x = String(s || '').trim();
    if(!x) return '';
    if(/lenovo/i.test(x)) return 'Lenovo';
    if(/dell/i.test(x)) return 'Dell';
    if(/hewlett|hp\b/i.test(x)) return 'HP';
    if(/huawei/i.test(x)) return '华为';
    if(/asus/i.test(x)) return 'ASUS';
    if(/apple/i.test(x)) return 'Apple';
    if(/acer/i.test(x)) return 'Acer';
    if(/microsoft/i.test(x)) return 'Microsoft';
    return x;
  }
  function normOs(s){
    var x = String(s || '').trim();
    if(!x) return '';
    if(/windows\s*11/i.test(x)) return 'Windows 11';
    if(/windows\s*10/i.test(x)) return 'Windows 10';
    if(/windows\s*7/i.test(x)) return 'Windows 7';
    if(/macos|mac\s*os/i.test(x)) return 'macOS';
    if(/ubuntu/i.test(x)) return 'Ubuntu';
    if(/debian/i.test(x)) return 'Debian';
    if(/centos|rocky|alma/i.test(x)) return x.split(/\s+/)[0];
    if(/uos|统信/i.test(x)) return '统信UOS';
    if(/kylin|麒麟/i.test(x)) return '银河麒麟';
    return x;
  }
  String(raw || '').split(/\r?\n/).forEach(function(line){
    var s = line.trim();
    if(!s) return;
    var m = s.match(/^([A-Za-z\u4e00-\u9fa5_\s]+?)\s*[:：=]\s*(.+)$/);
    if(!m) return;
    var k = m[1].trim().toUpperCase();
    var v = m[2].trim();
    if(!v) return;
    if(k==='CAT' || k==='类别' || k==='类型') out.cat = v;
    else if(k==='BRAND' || k==='品牌' || k==='制造商' || k==='MANUFACTURER') out.brand = normBrand(v);
    else if(k==='MODEL' || k==='型号') out.model = v;
    else if(k==='SN' || k==='SERIAL' || k==='SERIALNUMBER' || k==='SN号' || k==='序列号') out.sn = v;
    else if(k==='COMP' || k==='HOST' || k==='COMPUTERNAME' || k==='HOSTNAME' || k==='计算机名' || k==='主机名') out.comp = v;
    else if(k==='DOMAIN' || k==='USERNAME' || k==='域账号' || k==='账号') out.domain = v;
    else if(k==='USER' || k==='使用人' || k==='姓名') out.user = v;
    else if(k==='OS' || k==='系统' || k==='操作系统'){
      out.os = v;
      out.sys = normOs(v);
      var vm = v.match(/(?:macOS|Ubuntu|Debian|Fedora|CentOS|Rocky)\s+([0-9][0-9.\-A-Za-z]*)/i);
      if(vm && !out.ver) out.ver = vm[1];
    }
    else if(k==='VER' || k==='VERSION' || k==='DISPLAYVERSION' || k==='版本') out.ver = v;
    else if(k==='MEM' || k==='MEMORY' || k==='RAM' || k==='内存') out.mem = /^\d+$/.test(v) ? (v + 'GB') : v.replace(/\s+/g,'').toUpperCase();
    else if(k==='CPU' || k==='PROCESSOR' || k==='处理器') out.cpu = v.replace(/\s+/g,' ');
    else if(k==='DISK' || k==='SSD' || k==='HDD' || k==='STORAGE' || k==='硬盘') out.disk = v;
    else if(k==='GPU' || k==='VGA' || k==='GRAPHICS' || k==='显卡') out.gpu = v;
    else if(k==='MAC' || k==='MACADDRESS' || k==='MAC地址') out.mac = v.toUpperCase();
    else if(k==='LOC' || k==='LOCATION' || k==='位置' || k==='工位') out.loc = v;
  });
  if(!out.cat && out.model){
    if(/macbook|thinkpad|latitude|elitebook|matebook|laptop|notebook|xps\s*13|xps\s*15/i.test(out.model)) out.cat = '笔记本';
    else out.cat = '主机';
  }
  return out;
}

// 统一替换旧 parsePsPasteText，兼容 Windows/macOS/Linux
window.parsePsPasteText = function(raw){
  return parseMultiPlatformCollectText(raw);
};

/* ----- 5. 多工作区 / 多公司账套快速切换（IndexedDB DirectoryHandle 记忆） ----- */
var _rememberedWorkspaces = [];

async function loadRememberedWorkspaces(){
  try{
    var db = await openLedgerKvDB();
    var items = await new Promise(function(resolve, reject){
      var tx = db.transaction('workspaces', 'readonly');
      var req = tx.objectStore('workspaces').getAll();
      req.onsuccess = function(){ resolve(req.result || []); };
      req.onerror = function(){ reject(req.error); };
    });
    try{ db.close(); }catch(e){}
    items.sort(function(a,b){ return (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0); });
    _rememberedWorkspaces = items;
    return items;
  }catch(e){
    _rememberedWorkspaces = [];
    return [];
  }
}

async function rememberWorkspaceHandle(wsHandle){
  if(!wsHandle || !wsHandle.name) return;
  try{
    var id = 'ws_' + encodeURIComponent(wsHandle.name).slice(0, 64);
    var rec = { id: id, name: wsHandle.name, lastOpenedAt: Date.now(), handle: wsHandle };
    var db = await openLedgerKvDB();
    await new Promise(function(resolve, reject){
      var tx = db.transaction('workspaces', 'readwrite');
      tx.objectStore('workspaces').put(rec);
      tx.oncomplete = function(){ resolve(true); };
      tx.onerror = function(){ reject(tx.error); };
    });
    try{ db.close(); }catch(e){}
    await loadRememberedWorkspaces();
    syncWorkspaceHeaderLabel();
  }catch(e){}
}

function syncWorkspaceHeaderLabel(){
  var lbl = document.getElementById('workspaceSwitchLabel');
  if(!lbl) return;
  if(typeof dirHandle !== 'undefined' && dirHandle && dirHandle.name){
    var n = String(dirHandle.name);
    lbl.textContent = '账套：' + (n.length > 12 ? (n.slice(0, 11) + '…') : n);
  } else if(_rememberedWorkspaces.length){
    lbl.textContent = '工作区 (' + _rememberedWorkspaces.length + ')';
  } else {
    lbl.textContent = '一键加载文件夹';
  }
}

async function toggleWorkspaceSwitchMenu(ev){
  if(ev) ev.stopPropagation();
  await loadRememberedWorkspaces();
  if(!_rememberedWorkspaces.length && (typeof dirHandle === 'undefined' || !dirHandle)){
    mountWorkspaceDir();
    return;
  }
  renderWorkspaceSwitcherList();
  toggleDropMenu('dropWorkspaceSwitch', ev);
}

function renderWorkspaceSwitcherList(){
  var box = document.getElementById('workspaceRecentList');
  if(!box) return;
  if(!_rememberedWorkspaces.length){
    box.innerHTML = '<div style="padding:10px;font-size:12px;color:var(--text-muted);text-align:center">暂无历史工作区，点击下方按钮挂载目录</div>';
    return;
  }
  var curName = (typeof dirHandle !== 'undefined' && dirHandle && dirHandle.name) ? dirHandle.name : '';
  box.innerHTML = _rememberedWorkspaces.map(function(ws){
    var isCur = curName && ws.name === curName;
    var timeTxt = ws.lastOpenedAt ? formatTimeShortFromMs(ws.lastOpenedAt) : '';
    return '<div class="ws-item' + (isCur ? ' active' : '') + '" onclick="switchToRememberedWorkspace(\'' + escJs(ws.id) + '\')" title="' + esc(ws.name) + '">'
      + '<div class="ws-item-main">'
      + '<div class="ws-item-name">'
      + '<span class="ws-item-dot" aria-hidden="true"></span>'
      + '<span class="ws-item-name-text">' + esc(ws.name) + '</span>'
      + (isCur ? '<span class="ws-item-badge">当前</span>' : '')
      + '</div>'
      + '<div class="ws-item-meta">' + (isCur ? ('当前已挂载' + (timeTxt ? ' · ' + esc(timeTxt) : '')) : ('上次打开：' + esc(timeTxt || '未知'))) + '</div>'
      + '</div>'
      + '<button type="button" class="ws-item-del" title="从快捷列表移除（不删本地文件）" aria-label="移除 ' + esc(ws.name) + '" onclick="removeRememberedWorkspace(\'' + escJs(ws.id) + '\', event)">×</button>'
      + '</div>';
  }).join('');
}

async function switchToRememberedWorkspace(wsId){
  var drop = document.getElementById('dropWorkspaceSwitch');
  if(drop) drop.classList.remove('open');
  var target = _rememberedWorkspaces.find(function(x){ return x.id === wsId; });
  if(!target || !target.handle){ showToast('未找到该工作区句柄，请重新挂载'); return; }
  // 切换前检查当前是否有未保存改动
  var hasUnsaved = (typeof dirty !== 'undefined' && dirty) || (typeof rackDirty !== 'undefined' && rackDirty) || (typeof driveDirty !== 'undefined' && driveDirty) || (typeof opsDirty !== 'undefined' && opsDirty);
  if(hasUnsaved){
    var ok = await confirmAsync('切换工作区提醒', '当前工作区有尚未保存回 CSV 的改动，直接切换到「' + target.name + '」会以新目录数据覆盖当前页面内容（原草稿已按工作区隔离缓存）。确认切换吗？', '确认切换', true);
    if(!ok) return;
  }
  try{
    var perm = await target.handle.queryPermission({ mode: 'readwrite' });
    if(perm !== 'granted'){
      perm = await target.handle.requestPermission({ mode: 'readwrite' });
    }
    if(perm !== 'granted'){
      showToast('未获得目录读写权限，切换已取消');
      return;
    }
    await scanAndLoadWorkspaceHandle(target.handle);
    if(typeof recordAuditLog === 'function') recordAuditLog('工作区', '切换工作区账套', '切换至目录：' + target.name);
  }catch(e){
    showToast('切换工作区失败（目录可能已移动或重命名），请重新挂载');
  }
}

async function removeRememberedWorkspace(wsId, ev){
  if(ev) ev.stopPropagation();
  try{
    var db = await openLedgerKvDB();
    await new Promise(function(resolve, reject){
      var tx = db.transaction('workspaces', 'readwrite');
      tx.objectStore('workspaces').delete(wsId);
      tx.oncomplete = function(){ resolve(true); };
      tx.onerror = function(){ reject(tx.error); };
    });
    try{ db.close(); }catch(e){}
    await loadRememberedWorkspaces();
    renderWorkspaceSwitcherList();
    syncWorkspaceHeaderLabel();
    showToast('已从快捷列表移除该工作区记录');
  }catch(e){}
}

// 钩子包装 scanAndLoadWorkspaceHandle，自动记忆工作区并切换隔离作用域
(function hookWorkspaceMount(){
  if(typeof window.scanAndLoadWorkspaceHandle === 'function'){
    var _origScan = window.scanAndLoadWorkspaceHandle;
    window.scanAndLoadWorkspaceHandle = async function(wsHandle){
      var ret = await _origScan.apply(this, arguments);
      if(wsHandle && wsHandle.name){
        _v54CurrentWsKey = 'ws_' + encodeURIComponent(wsHandle.name).slice(0, 64);
        await rememberWorkspaceHandle(wsHandle);
        await hydrateIdbDraftsAndAudit();
      }
      return ret;
    };
  }
})();

/* ----- 6. 自有资产轻财务与简易直线折旧计算与视图（按需开关） ----- */
function calcAssetDepreciation(row, asOfDateObj){
  var cost = Number(String(row && row['采购原值'] || '').replace(/[,，￥¥\s]/g, ''));
  if(!isFinite(cost) || cost <= 0){
    return { hasCost: false, cost: 0, residual: 0, monthsUsed: 0, totalMonths: 0, monthlyDep: 0, accumDep: 0, netValue: 0, fullyDepreciated: false };
  }
  var defYears = (typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.financeConfig && Number(TEXT_CONFIG.financeConfig.defaultYears)) || 3;
  var defRes = (typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.financeConfig && TEXT_CONFIG.financeConfig.defaultResidualPct != null) ? Number(TEXT_CONFIG.financeConfig.defaultResidualPct) : 5;
  var years = Number(row['折旧年限']);
  if(!isFinite(years) || years <= 0) years = defYears;
  var resPct = row['残值率'] !== '' && row['残值率'] != null ? Number(row['残值率']) : defRes;
  if(!isFinite(resPct) || resPct < 0) resPct = defRes;
  if(resPct > 100) resPct = 100;
  var totalMonths = Math.max(1, Math.round(years * 12));
  var residual = cost * (resPct / 100);
  var depreciable = Math.max(0, cost - residual);
  var monthlyDep = depreciable / totalMonths;

  var dateStr = String(row['采购日期'] || row['出厂日期'] || '').trim().slice(0, 10);
  var monthsUsed = 0;
  var m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(m){
    var ref = (asOfDateObj instanceof Date && !isNaN(asOfDateObj.getTime())) ? asOfDateObj : new Date();
    var sy = parseInt(m[1], 10), sm = parseInt(m[2], 10) - 1, sd = parseInt(m[3], 10);
    monthsUsed = (ref.getFullYear() - sy) * 12 + (ref.getMonth() - sm);
    if(ref.getDate() < sd) monthsUsed -= 1;
    if(monthsUsed < 0) monthsUsed = 0;
  }
  var cappedMonths = Math.min(monthsUsed, totalMonths);
  var accumDep = Math.min(depreciable, monthlyDep * cappedMonths);
  var netValue = Math.max(residual, cost - accumDep);
  var fullyDepreciated = (monthsUsed >= totalMonths);
  return {
    hasCost: true,
    cost: cost,
    residual: residual,
    residualPct: resPct,
    years: years,
    monthsUsed: monthsUsed,
    cappedMonths: cappedMonths,
    totalMonths: totalMonths,
    monthlyDep: monthlyDep,
    accumDep: accumDep,
    netValue: netValue,
    fullyDepreciated: fullyDepreciated,
    startDate: dateStr
  };
}

function setFinanceDateToday(){
  var inp = document.getElementById('finAsOfDate');
  if(inp) inp.value = (typeof todayYmdLocal === 'function') ? todayYmdLocal() : new Date().toISOString().slice(0, 10);
  renderFinancePage();
}

function getFinanceAsOfDateObj(){
  var inp = document.getElementById('finAsOfDate');
  var v = inp ? inp.value.trim() : '';
  if(!v){
    v = (typeof todayYmdLocal === 'function') ? todayYmdLocal() : new Date().toISOString().slice(0, 10);
    if(inp) inp.value = v;
  }
  var p = v.split('-');
  if(p.length === 3) return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return new Date();
}

function renderFinancePage(){
  var asOf = getFinanceAsOfDateObj();
  var owned = (data || []).filter(function(r){ return String(r['权属'] || '').trim() !== '租用'; });
  var sideCnt = document.getElementById('sideFinanceCount');
  var tabCnt = document.getElementById('tabFinanceCount');
  var pricedCntAll = owned.filter(function(r){ return Number(String(r['采购原值']||'').replace(/[,，￥¥\s]/g,'')) > 0; }).length;
  if(sideCnt) sideCnt.textContent = String(pricedCntAll);
  if(tabCnt) tabCnt.textContent = String(pricedCntAll);

  // 同步供应商 datalist 与机构/类别筛选下拉
  var dlSup = document.getElementById('dlFinSupplier');
  if(dlSup){
    var sups = uniq(owned.map(function(r){ return String(r['采购供应商']||'').trim(); }));
    dlSup.innerHTML = sups.map(function(s){ return '<option value="' + esc(s) + '">'; }).join('');
  }
  var selInst = document.getElementById('finFInst');
  var selCat = document.getElementById('finFCat');
  if(selInst){
    var curI = selInst.value;
    var insts = uniq(owned.map(function(r){ return r['机构']; }));
    selInst.innerHTML = '<option value="">全部机构</option>' + insts.map(function(x){ return '<option>' + esc(x) + '</option>'; }).join('');
    selInst.value = curI;
  }
  if(selCat){
    var curC = selCat.value;
    var cats = uniq(owned.map(function(r){ return r['类别']; }));
    selCat.innerHTML = '<option value="">全部类别</option>' + cats.map(function(x){ return '<option>' + esc(x) + '</option>'; }).join('');
    selCat.value = curC;
  }

  var fInst = selInst ? selInst.value : '';
  var fCat = selCat ? selCat.value : '';
  var fState = document.getElementById('finFState') ? document.getElementById('finFState').value : '';
  var fKw = (document.getElementById('finFKw') ? document.getElementById('finFKw').value : '').trim().toLowerCase();

  var enriched = owned.map(function(r){
    return { row: r, dep: calcAssetDepreciation(r, asOf) };
  }).filter(function(item){
    var r = item.row, d = item.dep;
    if(fInst && r['机构'] !== fInst) return false;
    if(fCat && r['类别'] !== fCat) return false;
    if(fState === 'active' && (!d.hasCost || d.fullyDepreciated)) return false;
    if(fState === 'done' && (!d.hasCost || !d.fullyDepreciated)) return false;
    if(fState === 'nocost' && d.hasCost) return false;
    if(fKw){
      var hay = [r['财务资产编号'], r['SN号'], r['品牌'], r['型号'], r['使用人'], r['机构'], r['采购供应商']].join(' ').toLowerCase();
      if(hay.indexOf(fKw) < 0) return false;
    }
    return true;
  });

  var totalCost = 0, totalAccum = 0, totalNet = 0, pricedCount = 0, doneCount = 0;
  var byInst = {};
  enriched.forEach(function(item){
    var r = item.row, d = item.dep;
    var inst = r['机构'] || '未分配机构';
    if(!byInst[inst]) byInst[inst] = { inst: inst, total: 0, priced: 0, cost: 0, accum: 0, net: 0 };
    byInst[inst].total++;
    if(d.hasCost){
      pricedCount++;
      if(d.fullyDepreciated) doneCount++;
      totalCost += d.cost;
      totalAccum += d.accumDep;
      totalNet += d.netValue;
      byInst[inst].priced++;
      byInst[inst].cost += d.cost;
      byInst[inst].accum += d.accumDep;
      byInst[inst].net += d.netValue;
    }
  });

  var kpiEl = document.getElementById('finKpiGrid');
  if(kpiEl){
    var netRatio = totalCost > 0 ? ((totalNet / totalCost) * 100).toFixed(1) + '%' : '—';
    kpiEl.innerHTML = ''
      + '<div class="lease-kpi-card"><div class="lk-label">筛选自有设备 / 已填原值</div><div class="lk-val">' + enriched.length + ' <span style="font-size:13px;font-weight:500;color:var(--text-muted)">/ ' + pricedCount + ' 台</span></div><div class="lk-sub">已提足折旧：' + doneCount + ' 台</div></div>'
      + '<div class="lease-kpi-card"><div class="lk-label">采购原值合计（元）</div><div class="lk-val">¥' + formatMoney(totalCost) + '</div><div class="lk-sub">按年限平均法（直线法）核算</div></div>'
      + '<div class="lease-kpi-card"><div class="lk-label">累计已提折旧（元）</div><div class="lk-val" style="color:#d97706">¥' + formatMoney(totalAccum) + '</div><div class="lk-sub">截至 ' + esc(document.getElementById('finAsOfDate') ? document.getElementById('finAsOfDate').value : '') + '</div></div>'
      + '<div class="lease-kpi-card"><div class="lk-label">当前账面净值（元）</div><div class="lk-val" style="color:var(--primary)">¥' + formatMoney(totalNet) + '</div><div class="lk-sub">当前净值率：' + netRatio + '</div></div>';
  }

  var sumTb = document.getElementById('finSummaryTbody');
  if(sumTb){
    var instArr = Object.keys(byInst).map(function(k){ return byInst[k]; }).sort(function(a,b){ return b.net - a.net; });
    sumTb.innerHTML = instArr.length ? instArr.map(function(g){
      var pct = g.cost > 0 ? ((g.net / g.cost) * 100).toFixed(1) + '%' : '—';
      return '<tr><td><b>' + esc(g.inst) + '</b></td>'
        + '<td class="mono-val">' + g.total + '</td>'
        + '<td class="mono-val">' + g.priced + '</td>'
        + '<td class="mono-val" style="text-align:right">¥' + formatMoney(g.cost) + '</td>'
        + '<td class="mono-val" style="text-align:right;color:#d97706">¥' + formatMoney(g.accum) + '</td>'
        + '<td class="mono-val" style="text-align:right;font-weight:700;color:var(--primary)">¥' + formatMoney(g.net) + '</td>'
        + '<td class="mono-val">' + pct + '</td></tr>';
    }).join('') + '<tr style="font-weight:700;background:var(--subtle-bg)"><td>合计</td><td class="mono-val">' + enriched.length + '</td><td class="mono-val">' + pricedCount + '</td><td class="mono-val" style="text-align:right">¥' + formatMoney(totalCost) + '</td><td class="mono-val" style="text-align:right">¥' + formatMoney(totalAccum) + '</td><td class="mono-val" style="text-align:right">¥' + formatMoney(totalNet) + '</td><td class="mono-val">' + (totalCost > 0 ? ((totalNet/totalCost)*100).toFixed(1)+'%' : '—') + '</td></tr>'
      : '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:18px">暂无符合条件的自有设备数据</td></tr>';
  }

  var detTb = document.getElementById('finDetailTbody');
  if(detTb){
    detTb.innerHTML = enriched.length ? enriched.slice(0, 500).map(function(item){
      var r = item.row, d = item.dep;
      var stBadge = !d.hasCost
        ? '<span class="tag" style="background:var(--subtle-bg);color:var(--text-muted)">未填原值</span>'
        : (d.fullyDepreciated ? '<span class="tag" style="background:rgba(245,158,11,.15);color:#d97706">已提足折旧</span>' : '<span class="tag ok">折旧中</span>');
      return '<tr>'
        + '<td class="mono-val">' + esc(r['财务资产编号'] || '—') + '</td>'
        + '<td>' + esc(r['类别'] || '') + '</td>'
        + '<td><div><b>' + esc((r['品牌']||'') + ' ' + (r['型号']||'')) + '</b></div><div class="mono-val" style="font-size:11.5px;color:var(--text-muted)">' + esc(r['SN号'] || '') + '</div></td>'
        + '<td><div>' + esc(r['机构'] || '') + '</div><div style="font-size:12px;color:var(--text-muted)">' + esc(r['使用人'] || '库房/闲置') + '</div></td>'
        + '<td class="mono-val">' + esc(d.startDate || '—') + '</td>'
        + '<td>' + esc(r['采购供应商'] || '—') + '</td>'
        + '<td class="mono-val" style="text-align:right">' + (d.hasCost ? ('¥' + formatMoney(d.cost)) : '—') + '</td>'
        + '<td class="mono-val">' + (d.hasCost ? (d.cappedMonths + ' / ' + d.totalMonths + ' 月') : '—') + '</td>'
        + '<td class="mono-val" style="text-align:right">' + (d.hasCost ? ('¥' + formatMoney(d.accumDep)) : '—') + '</td>'
        + '<td class="mono-val" style="text-align:right;font-weight:700">' + (d.hasCost ? ('¥' + formatMoney(d.netValue)) : '—') + '</td>'
        + '<td>' + stBadge + '</td>'
        + '<td><button type="button" class="secondary" style="padding:3px 8px;font-size:12px" onclick="editRow(' + Number(r['序号']) + ')">补录</button></td>'
        + '</tr>';
    }).join('') : renderEmptyStateHtml(12, '暂无自有资产财务折旧记录', '在资产编辑表单的「财务采购与折旧信息」中填写采购原值后，将自动核算账面净值。', []);
  }
}

function exportFinanceExcel(){
  var asOf = getFinanceAsOfDateObj();
  var asOfStr = document.getElementById('finAsOfDate') ? document.getElementById('finAsOfDate').value : '';
  var owned = (data || []).filter(function(r){ return String(r['权属'] || '').trim() !== '租用'; });
  if(!owned.length){ showToast('暂无自有设备可导出'); return; }
  var byInst = {};
  var detailRows = [['财务资产编号','类别','品牌','型号','SN号','所属机构','使用人','入账日期','采购供应商','采购原值(元)','折旧年限(年)','残值率(%)','已折月数','总月数','累计折旧(元)','当前账面净值(元)','折旧状态']];
  var totC = 0, totA = 0, totN = 0;
  owned.forEach(function(r){
    var d = calcAssetDepreciation(r, asOf);
    var inst = r['机构'] || '未分配机构';
    if(!byInst[inst]) byInst[inst] = { total:0, priced:0, cost:0, accum:0, net:0 };
    byInst[inst].total++;
    if(d.hasCost){
      byInst[inst].priced++;
      byInst[inst].cost += d.cost;
      byInst[inst].accum += d.accumDep;
      byInst[inst].net += d.netValue;
      totC += d.cost; totA += d.accumDep; totN += d.netValue;
    }
    detailRows.push([
      r['财务资产编号'] || '', r['类别'] || '', r['品牌'] || '', r['型号'] || '', r['SN号'] || '',
      r['机构'] || '', r['使用人'] || '', d.startDate || '', r['采购供应商'] || '',
      d.hasCost ? Number(d.cost.toFixed(2)) : '',
      d.hasCost ? d.years : '',
      d.hasCost ? d.residualPct : '',
      d.hasCost ? d.cappedMonths : '',
      d.hasCost ? d.totalMonths : '',
      d.hasCost ? Number(d.accumDep.toFixed(2)) : '',
      d.hasCost ? Number(d.netValue.toFixed(2)) : '',
      !d.hasCost ? '未填原值' : (d.fullyDepreciated ? '已提足折旧' : '折旧中')
    ]);
  });
  var sumRows = [['所属机构','自有台数','已填原值台数','采购原值合计(元)','累计折旧合计(元)','当前账面净值(元)','净值率']];
  Object.keys(byInst).forEach(function(inst){
    var g = byInst[inst];
    sumRows.push([inst, g.total, g.priced, Number(g.cost.toFixed(2)), Number(g.accum.toFixed(2)), Number(g.net.toFixed(2)), g.cost > 0 ? ((g.net/g.cost)*100).toFixed(1)+'%' : '—']);
  });
  sumRows.push(['合计', owned.length, owned.filter(function(r){ return calcAssetDepreciation(r, asOf).hasCost; }).length, Number(totC.toFixed(2)), Number(totA.toFixed(2)), Number(totN.toFixed(2)), totC > 0 ? ((totN/totC)*100).toFixed(1)+'%' : '—']);

  if(typeof buildMultiSheetXlsxBytes === 'function'){
    var bytes = buildMultiSheetXlsxBytes([
      { name: '机构财务汇总', headers: sumRows[0], rows: sumRows.slice(1), widths: [20, 12, 14, 18, 18, 18, 12] },
      { name: '自有资产折旧明细', headers: detailRows[0], rows: detailRows.slice(1), widths: [16, 10, 14, 22, 22, 16, 12, 14, 16, 14, 12, 10, 10, 10, 14, 14, 12] }
    ]);
    var fname = '0xLedger_自有资产折旧对账_' + (asOfStr || stamp()) + '.xlsx';
    download(fname, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    if(typeof recordAuditLog === 'function') recordAuditLog('终端资产', '导出财务折旧表', fname + '（' + owned.length + ' 台自有设备）');
    showToast('✓ 已导出财务折旧对账 Excel：' + fname);
  } else {
    var guard = !(typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.csvFormulaGuard === false);
    var csv = '\ufeff' + detailRows.map(function(row){ return row.map(function(v){ return csvEscape(v, { formulaGuard: guard }); }).join(','); }).join('\r\n');
    download('0xLedger_自有资产折旧明细_' + (asOfStr || stamp()) + '.csv', csv, 'text/csv;charset=utf-8');
    showToast('✓ 已导出财务折旧 CSV');
  }
}

/* ----- 7. 移动端 / 桌面端摄像头实时扫码 & 离线拍照识码盘点 ----- */
var _scannerMode = 'inventory';
var _scannerStream = null;
var _scannerRafId = 0;
var _scannerDetector = null;
var _scannerLastCode = '';
var _scannerLastTs = 0;

function extractSnFromScanText(raw){
  var s = String(raw || '').trim();
  if(!s) return '';
  // 兼容 0xLedger 自生成的 QR 标签多行内容（如 "SN: PC20260001\n型号: ..."）
  var m = s.match(/(?:^|\n)\s*(?:SN|SN号|序列号|Serial)\s*[:：=]\s*([^\s\r\n]+)/i);
  if(m && m[1]) return m[1].trim();
  // 单行或条码直接返回首行
  return s.split(/\r?\n/)[0].trim();
}

function openMobileScannerModal(mode){
  _scannerMode = mode || 'inventory';
  var ov = document.getElementById('mobileScannerModal');
  if(!ov) return;
  var hint = document.getElementById('scannerEnvHint');
  var hasLiveCam = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  var hasDetector = (typeof window.BarcodeDetector === 'function');
  var isFileProto = (location && location.protocol === 'file:');
  if(hint){
    if(hasLiveCam && hasDetector){
      hint.innerHTML = '当前浏览器已支持原生 <b>BarcodeDetector + 实时摄像头</b>（QR / Code-128），点「开启实时摄像头扫码」即可连续扫码自动打钩。';
    } else if(isFileProto){
      hint.innerHTML = '当前以本地 <code>file://</code> 打开：部分手机浏览器会限制实时摄像头流，可直接使用<b>「拍照 / 选图识码」</b>或在电脑端用扫码枪直扫。';
    } else if(!hasDetector){
      hint.innerHTML = '当前浏览器暂未开放原生 <code>BarcodeDetector</code> 图像解码（推荐使用 Chrome / Edge / Android Chrome）；也可使用外接扫码枪或下方快速输入框。';
    } else {
      hint.innerHTML = '支持 HTTPS / localhost 环境下的实时摄像头扫码，以及任意离线环境的拍照/选图识码。';
    }
  }
  var resBox = document.getElementById('scannerLastResult');
  if(resBox) resBox.style.display = 'none';
  ov.style.display = 'flex';
  syncBodyModalLock();
}

function stopLiveCameraScan(){
  if(_scannerRafId){ cancelAnimationFrame(_scannerRafId); _scannerRafId = 0; }
  if(_scannerStream){
    try{ _scannerStream.getTracks().forEach(function(t){ t.stop(); }); }catch(e){}
    _scannerStream = null;
  }
  var vid = document.getElementById('scannerVideo');
  if(vid){ try{ vid.pause(); vid.srcObject = null; }catch(e){} vid.style.display = 'none'; }
  var ph = document.getElementById('scannerPlaceholder'); if(ph) ph.style.display = '';
  var ret = document.getElementById('scannerReticle'); if(ret) ret.style.display = 'none';
  var bStart = document.getElementById('btnStartLiveScan'); if(bStart) bStart.style.display = '';
  var bStop = document.getElementById('btnStopLiveScan'); if(bStop) bStop.style.display = 'none';
}

function closeMobileScannerModal(){
  stopLiveCameraScan();
  var ov = document.getElementById('mobileScannerModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}

function getOrCreateBarcodeDetector(){
  if(typeof window.BarcodeDetector !== 'function') return null;
  if(!_scannerDetector){
    try{
      _scannerDetector = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'data_matrix'] });
    }catch(e){
      try{ _scannerDetector = new window.BarcodeDetector(); }catch(e2){ _scannerDetector = null; }
    }
  }
  return _scannerDetector;
}

async function startLiveCameraScan(){
  var detector = getOrCreateBarcodeDetector();
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    showToast('当前环境未开放实时摄像头接口（file:// 或非 HTTPS 局域网），请点「拍照 / 选图识码」');
    return;
  }
  if(!detector){
    showToast('当前浏览器未内置 BarcodeDetector，建议使用 Chrome/Edge 或外接扫码枪');
    return;
  }
  try{
    _scannerStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    var vid = document.getElementById('scannerVideo');
    vid.srcObject = _scannerStream;
    vid.style.display = 'block';
    await vid.play();
    var ph = document.getElementById('scannerPlaceholder'); if(ph) ph.style.display = 'none';
    var ret = document.getElementById('scannerReticle'); if(ret) ret.style.display = 'block';
    var bStart = document.getElementById('btnStartLiveScan'); if(bStart) bStart.style.display = 'none';
    var bStop = document.getElementById('btnStopLiveScan'); if(bStop) bStop.style.display = '';

    var busy = false;
    function tick(){
      if(!_scannerStream) return;
      if(!busy && vid.readyState >= 2){
        busy = true;
        detector.detect(vid).then(function(codes){
          if(codes && codes.length && codes[0].rawValue){
            handleDecodedScanText(codes[0].rawValue, false);
          }
          busy = false;
        }).catch(function(){ busy = false; });
      }
      _scannerRafId = requestAnimationFrame(tick);
    }
    _scannerRafId = requestAnimationFrame(tick);
  }catch(e){
    showToast('无法打开摄像头：' + (e && e.message ? e.message : '请检查摄像头权限或改用拍照识码'));
  }
}

async function onScannerPhotoSelected(ev){
  var file = ev && ev.target && ev.target.files && ev.target.files[0];
  if(ev && ev.target) ev.target.value = '';
  if(!file) return;
  var detector = getOrCreateBarcodeDetector();
  if(!detector){
    showToast('当前浏览器未内置 BarcodeDetector 解码器（推荐 Chrome/Edge），请在下方手动输入或使用扫码枪');
    return;
  }
  try{
    var bmp = (typeof createImageBitmap === 'function') ? await createImageBitmap(file) : null;
    if(!bmp){
      showToast('当前浏览器不支持离线图像解码');
      return;
    }
    var codes = await detector.detect(bmp);
    try{ bmp.close(); }catch(e){}
    if(codes && codes.length && codes[0].rawValue){
      handleDecodedScanText(codes[0].rawValue, true);
    } else {
      showToast('未在照片中识别到清晰的 QR 二维码或条码，请对焦贴纸重新拍摄');
    }
  }catch(e){
    showToast('图片识码失败：' + (e && e.message ? e.message : ''));
  }
}

function handleDecodedScanText(raw, force){
  var code = extractSnFromScanText(raw);
  if(!code) return;
  var now = Date.now();
  if(!force && code === _scannerLastCode && (now - _scannerLastTs) < 1800) return;
  _scannerLastCode = code;
  _scannerLastTs = now;
  var inpMan = document.getElementById('scannerManualInput');
  if(inpMan) inpMan.value = '';

  var resBox = document.getElementById('scannerLastResult');
  var matched = (data || []).find(function(r){
    var sn = String(r['SN号'] || '').trim().toLowerCase();
    var comp = String(r['计算机名'] || '').trim().toLowerCase();
    var q = code.toLowerCase();
    return (sn && sn === q) || (comp && comp === q);
  });

  if(_scannerMode === 'inventory'){
    var qInp = document.getElementById('invQuickVerify');
    if(qInp) qInp.value = code;
    if(typeof runInvQuickVerify === 'function') runInvQuickVerify();
    if(resBox){
      resBox.style.display = 'block';
      resBox.innerHTML = matched
        ? ('<b>✓ 扫码命中并标为相符：</b><code>' + esc(code) + '</code> — ' + esc((matched['品牌']||'') + ' ' + (matched['型号']||'')) + '（使用人：' + esc(matched['使用人'] || '闲置') + ' · ' + esc(matched['机构'] || '') + '）')
        : ('<b>未在当前台账中找到 SN：</b><code>' + esc(code) + '</code> — <a href="javascript:void(0)" onclick="closeMobileScannerModal();document.getElementById(\'invExSn\').value=\'' + escJs(code) + '\';focusInvExtraAdd()" style="color:var(--primary);font-weight:600">点击记入现场漏录设备 →</a>');
    }
  } else {
    if(resBox){
      resBox.style.display = 'block';
      resBox.innerHTML = matched
        ? ('<b>✓ 查到设备：</b><code>' + esc(code) + '</code> — ' + esc((matched['品牌']||'') + ' ' + (matched['型号']||'')) + ' · <a href="javascript:void(0)" onclick="closeMobileScannerModal();editRow(' + Number(matched['序号']) + ')" style="color:var(--primary);font-weight:600">打开编辑 →</a>')
        : ('<b>未找到对应设备：</b><code>' + esc(code) + '</code>');
    }
  }
}

/* ----- 8. 首次打开 15 秒场景定制向导 + Esc 键 & Ctrl+K 命令扩展 ----- */
var ONBOARDING_DONE_KEY = '0xledger_onboarding_done_v54';

function openOnboardingWizard(force){
  var ov = document.getElementById('onboardingWizardModal');
  if(!ov) return;
  if(!force){
    if(typeof isOnlineDemoLaunch === 'function' && isOnlineDemoLaunch()) return;
    try{
      if(localStorage.getItem(ONBOARDING_DONE_KEY) === '1') return;
      if(localStorage.getItem('workbench_app_cfg_v40')) return; // 老用户已有配置不打扰
    }catch(e){}
  }
  var mods = (TEXT_CONFIG && TEXT_CONFIG.modules) || DEFAULT_TEXT_CONFIG.modules;
  var feats = (TEXT_CONFIG && TEXT_CONFIG.features) || DEFAULT_TEXT_CONFIG.features;
  function setCb(id, val){
    var el = document.getElementById(id);
    if(el){ el.checked = !!val; var c = el.closest('.ob-card'); if(c) c.classList.toggle('is-checked', !!val); }
  }
  setCb('obModAsset', mods.asset !== false);
  setCb('obModRack', mods.rack !== false);
  setCb('obModDrive', mods.drive !== false);
  setCb('obFeatLease', !!feats.leaseBilling);
  setCb('obFeatFinance', !!feats.financeDepreciation);
  setCb('obModOps', !!mods.ops);
  setCb('obModIpam', !!mods.ipam);
  var op = document.getElementById('obOperatorName');
  if(op && typeof getOperatorName === 'function') op.value = getOperatorName() || '';
  var org = document.getElementById('obOrgTitle');
  if(org) org.value = (TEXT_CONFIG && TEXT_CONFIG.receiptOrgTitle) || '';
  ov.style.display = 'flex';
  syncBodyModalLock();
}

function closeOnboardingWizard(markDone){
  var ov = document.getElementById('onboardingWizardModal');
  if(ov && ov.style.display === 'flex'){
    ov.style.display = 'none';
    syncBodyModalLock();
  }
  if(markDone){
    try{ localStorage.setItem(ONBOARDING_DONE_KEY, '1'); }catch(e){}
  }
}

function applyOnboardingWizard(){
  var mAsset = !!(document.getElementById('obModAsset') && document.getElementById('obModAsset').checked);
  var mRack = !!(document.getElementById('obModRack') && document.getElementById('obModRack').checked);
  var mDrive = !!(document.getElementById('obModDrive') && document.getElementById('obModDrive').checked);
  var mOps = !!(document.getElementById('obModOps') && document.getElementById('obModOps').checked);
  var mIpam = !!(document.getElementById('obModIpam') && document.getElementById('obModIpam').checked);
  var fLease = !!(document.getElementById('obFeatLease') && document.getElementById('obFeatLease').checked);
  var fFin = !!(document.getElementById('obFeatFinance') && document.getElementById('obFeatFinance').checked);
  if(!mAsset && !mRack && !mDrive && !mOps && !mIpam){
    showToast('请至少勾选一个台账模块');
    return;
  }
  TEXT_CONFIG.modules = { home: true, asset: mAsset, inventory: mAsset, rack: mRack, drive: mDrive, ops: mOps, ipam: mIpam };
  TEXT_CONFIG.features = Object.assign(cloneDefaultConfig().features, TEXT_CONFIG.features || {}, {
    leaseBilling: fLease,
    financeDepreciation: fFin
  });
  var orgVal = document.getElementById('obOrgTitle') ? document.getElementById('obOrgTitle').value.trim() : '';
  if(orgVal) TEXT_CONFIG.receiptOrgTitle = orgVal;
  var opVal = document.getElementById('obOperatorName') ? document.getElementById('obOperatorName').value.trim() : '';
  if(opVal && typeof setOperatorName === 'function') setOperatorName(opVal, true);

  persistAppSettings();
  applyTextConfigToDOM();
  syncModuleSwitchCards();
  syncFeatureSwitchCards();
  updateKpiDashboard();
  closeOnboardingWizard(true);
  showToast('✓ 已完成工作台个性化定制（随时可在系统设置修改）');
}

// 统一 Esc 关闭 v5.4 新增弹窗
document.addEventListener('keydown', function(e){
  if(e.key !== 'Escape') return;
  var hm = document.getElementById('historySnapshotModal');
  if(hm && hm.style.display === 'flex'){ closeHistorySnapshotModal(); return; }
  var sm = document.getElementById('mobileScannerModal');
  if(sm && sm.style.display === 'flex'){ closeMobileScannerModal(); return; }
  var om = document.getElementById('onboardingWizardModal');
  if(om && om.style.display === 'flex'){ closeOnboardingWizard(false); return; }
});

// 扩展 Ctrl+K 全局命令面板，注入 v5.4 高频命令
(function hookV54CmdPalette(){
  if(typeof window.buildCommandPaletteGroups === 'function'){
    var _origBuildGroups = window.buildCommandPaletteGroups;
    window.buildCommandPaletteGroups = function(query){
      var groups = _origBuildGroups.apply(this, arguments) || [];
      var q = String(query || '').trim().toLowerCase();
      var extra = [
        { icon: '时', title: '查看历史快照（本地时光机）', sub: '从 .0xledger_history/ 预览或一键回滚任意历史版本 CSV', meta: '安全', kw: '历史快照 时光机 回滚 备份 history snapshot', run: function(){ openHistorySnapshotModal(); } },
        { icon: '扫', title: '摄像头实时扫码 / 离线拍照识码盘点', sub: '支持手机/平板/电脑识别 QR 与条码并自动标为相符', meta: '盘点', kw: '扫码 摄像头 拍照 二维码 盘点 scan camera qr', run: function(){ navAction('asset-inventory'); openMobileScannerModal('inventory'); } },
        { icon: '导', title: '打开 15 秒场景定制向导', sub: '快速按角色开关模块与设置单位抬头', meta: '向导', kw: '向导 定制 模块 onboarding wizard', run: function(){ openOnboardingWizard(true); } }
      ];
      if(isFeatureEnabled('financeDepreciation')){
        extra.push({ icon: '财', title: '自有资产净值与直线折旧对账', sub: '查看采购原值、累计折旧与当前账面净值并导出 Excel', meta: '财务', kw: '财务 折旧 净值 原值 供应商 finance depreciation', run: function(){ navAction('finance-list'); } });
      }
      var matched = extra.filter(function(item){
        return !q || (item.title + ' ' + item.sub + ' ' + item.kw).toLowerCase().indexOf(q) >= 0;
      });
      if(matched.length){
        groups.push({ title: '安全时光机、扫码与场景向导', items: matched });
      }
      return groups;
    };
  }
})();

// 启动初始化：水合 IndexedDB、加载历史工作区、同步跨平台采集 UI、检查首次场景向导
(function bootV54Upgrades(){
  try{ switchCollectPlatform('win'); }catch(e){}
  hydrateIdbDraftsAndAudit().catch(function(){});
  loadRememberedWorkspaces().then(function(){ syncWorkspaceHeaderLabel(); }).catch(function(){});
  setTimeout(function(){
    try{
      // 若老的使用须知弹窗正在显示，等用户关掉后再展示定制向导；否则全新用户直接弹出 15 秒定制向导
      var noticeEl = document.getElementById('usageNoticeModal');
      var noticeOpen = noticeEl && noticeEl.style.display === 'flex';
      if(!noticeOpen){
        openOnboardingWizard(false);
      }
    }catch(e){}
  }, 450);
})();
