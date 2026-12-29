

var BASE_COLS = ['序号','类别','机构','品牌','型号','SN号','使用人','域账号','计算机名','出厂日期','状态','系统','版本','内存','位置','MAC地址','备注','流转记录'];
var EXT_WARRANTY_COLS = ['保修到期','借用归还日'];
var EXT_PERF_COLS = ['CPU','硬盘','显卡'];
var EXT_LEASE_COLS = ['权属','租赁商','配置档位','计费方式','租赁单价','起租日期','租期到期日','退租日期'];
var EXT_REPAIR_COLS = ['维修记录'];
var EXT_FINANCE_COLS = ['财务资产编号','采购原值','采购日期','采购供应商','折旧年限','残值率'];
var RACK_PERF_COLS = ['规格配置'];
var COLS = BASE_COLS.slice();
var _csvHasWarrantyCols = false;
var _csvHasPerfCols = false;
var _csvHasLeaseCols = false;
var _csvHasRepairCols = false;
var _csvHasFinanceCols = false;
var _csvExtraAssetCols = [];
var _csvHasRackPerfCols = false;
var _csvHasRackLeaseCols = false;
var _csvExtraRackCols = [];

function formatMoney(v){
  var n = Number(v);
  if(isNaN(n) || !isFinite(n)) n = 0;
  return n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function getCustomFields(scope){
  var cf = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG && TEXT_CONFIG.customFields) ? TEXT_CONFIG.customFields : null;
  var arr = (cf && Array.isArray(cf[scope])) ? cf[scope] : [];
  return arr.filter(function(f){ return f && String(f.name||'').trim(); });
}
var ASSET_LOCKED_FIELDS = {'序号':1,'类别':1,'SN号':1,'状态':1};
var RACK_LOCKED_FIELDS = {'序号':1,'机柜名称':1,'起始U位':1,'占用U数':1,'设备类型':1,'品牌':1,'型号':1,'SN号':1};
function getFieldOverride(scope, rawName){
  var fo = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG && TEXT_CONFIG.fieldOverrides && TEXT_CONFIG.fieldOverrides[scope]) ? TEXT_CONFIG.fieldOverrides[scope] : null;
  return (fo && fo[rawName]) ? fo[rawName] : null;
}
function getFieldLabel(scope, rawName){
  var ov = getFieldOverride(scope, rawName);
  var lbl = ov && ov.label ? String(ov.label).trim() : '';
  return lbl || rawName;
}
function isFieldDisabled(scope, rawName){
  if(scope==='asset' && ASSET_LOCKED_FIELDS[rawName]) return false;
  if(scope==='rack' && RACK_LOCKED_FIELDS[rawName]) return false;
  var ov = getFieldOverride(scope, rawName);
  return !!(ov && ov.disabled);
}
function resolveImportColName(scope, headerCol){
  var h = String(headerCol || '').trim();
  if(!h) return '';
  var builtins = (scope==='rack') ? getAllBuiltinRackCols() : getAllBuiltinAssetCols();
  if(builtins.indexOf(h) >= 0) return h;
  var fo = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG && TEXT_CONFIG.fieldOverrides && TEXT_CONFIG.fieldOverrides[scope]) ? TEXT_CONFIG.fieldOverrides[scope] : null;
  if(fo){
    var keys = Object.keys(fo);
    for(var i=0; i<keys.length; i++){
      if(fo[keys[i]] && String(fo[keys[i]].label||'').trim() === h) return keys[i];
    }
  }
  return h;
}
function getAllBuiltinAssetCols(){
  return BASE_COLS.concat(EXT_WARRANTY_COLS, EXT_PERF_COLS, EXT_LEASE_COLS, EXT_REPAIR_COLS, EXT_FINANCE_COLS);
}
function getAllBuiltinRackCols(){
  var base = (typeof RACK_COLS!=='undefined' && Array.isArray(RACK_COLS)) ? RACK_COLS : ['序号','机柜名称','起始U位','占用U数','设备类型','设备名称','品牌','型号','SN号','所属机构','状态','备注'];
  return base.concat(RACK_PERF_COLS, EXT_LEASE_COLS);
}
function isAssetDateCol(colName){
  if(colName==='出厂日期'||colName==='保修到期'||colName==='借用归还日'||colName==='起租日期'||colName==='租期到期日'||colName==='退租日期'||colName==='采购日期') return true;
  var cf = getCustomFields('asset').find(function(f){ return f.name===colName; });
  return !!(cf && cf.type==='date');
}
function isRackDateCol(colName){
  if(colName==='起租日期'||colName==='租期到期日'||colName==='退租日期') return true;
  var cf = getCustomFields('rack').find(function(f){ return f.name===colName; });
  return !!(cf && cf.type==='date');
}
function getActiveAssetCols(rows){
  var list = rows || data || [];
  var cols = BASE_COLS.slice();
  var hasWarr = _csvHasWarrantyCols || list.some(function(r){ return !!(String(r['保修到期']||'').trim() || String(r['借用归还日']||'').trim()); });
  if(hasWarr) cols = cols.concat(EXT_WARRANTY_COLS);
  var hasPerf = _csvHasPerfCols || list.some(function(r){ return EXT_PERF_COLS.some(function(c){ return !!String(r[c]||'').trim(); }); });
  if(hasPerf) cols = cols.concat(EXT_PERF_COLS);
  var hasLease = _csvHasLeaseCols || list.some(function(r){
    return String(r['权属']||'').trim()==='租用' || EXT_LEASE_COLS.slice(1).some(function(c){ return !!String(r[c]||'').trim(); });
  });
  if(hasLease) cols = cols.concat(EXT_LEASE_COLS);
  var hasRepair = _csvHasRepairCols || list.some(function(r){ return !!String(r['维修记录']||'').trim(); });
  if(hasRepair) cols = cols.concat(EXT_REPAIR_COLS);
  var hasFinance = _csvHasFinanceCols || list.some(function(r){ return EXT_FINANCE_COLS.some(function(c){ return !!String(r[c]||'').trim(); }); });
  if(hasFinance) cols = cols.concat(EXT_FINANCE_COLS);
  getCustomFields('asset').forEach(function(f){
    if(cols.indexOf(f.name) < 0) cols.push(f.name);
  });
  (_csvExtraAssetCols || []).forEach(function(c){
    if(c && cols.indexOf(c) < 0) cols.push(c);
  });
  return cols;
}
function getActiveRackCols(rows){
  var list = rows || (typeof rackData!=='undefined' ? rackData : []) || [];
  var cols = RACK_COLS.slice();
  var hasPerf = _csvHasRackPerfCols || list.some(function(r){ return !!String(r['规格配置']||'').trim(); });
  if(hasPerf) cols = cols.concat(RACK_PERF_COLS);
  var hasLease = _csvHasRackLeaseCols || list.some(function(r){
    return String(r['权属']||'').trim()==='租用' || EXT_LEASE_COLS.slice(1).some(function(c){ return !!String(r[c]||'').trim(); });
  });
  if(hasLease) cols = cols.concat(EXT_LEASE_COLS);
  getCustomFields('rack').forEach(function(f){
    if(cols.indexOf(f.name) < 0) cols.push(f.name);
  });
  (_csvExtraRackCols || []).forEach(function(c){
    if(c && cols.indexOf(c) < 0) cols.push(c);
  });
  return cols;
}
function isFeatureEnabled(key){
  var f = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG && TEXT_CONFIG.features) ? TEXT_CONFIG.features : null;
  if(!f || f[key] == null) return key === 'financeDepreciation' ? false : true;
  return !!f[key];
}
function getWarrantyWarnDays(){
  var d = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG && TEXT_CONFIG.warrantyWarnDays != null) ? Number(TEXT_CONFIG.warrantyWarnDays) : 60;
  return isNaN(d) ? 60 : Math.max(0, Math.min(365, d));
}
function daysUntilDateStr(dateStr){
  var s = fmtDate(dateStr);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  var p = s.split('-');
  var target = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}
function syncBodyModalLock(){
  var anyOpen = false;
  document.querySelectorAll('.modal-overlay').forEach(function(el){
    if(el.style.display === 'flex') anyOpen = true;
  });
  var cmd = document.getElementById('cmdPaletteOverlay');
  if(cmd && cmd.classList.contains('open')) anyOpen = true;
  var lb = document.getElementById('photoLightboxOverlay');
  if(lb && lb.classList.contains('open')) anyOpen = true;
  document.body.classList.toggle('modal-open', anyOpen);
}
var data = [];
var filtered = [];
var fileHandle = null;
var dirHandle = null;
var fileLastMod = { asset: 0, rack: 0, drive: 0, ops: 0 };
var dupAllow = '';
var fileName = '固定资产台账-数据.csv';
var dirty = false;
var sortKey=''; var sortDir=1; var batchConfirm=''; var batchClearConfirm=''; var delConfirm=''; var batchNoteConfirm=''; var pendingImportJson='';
function isAutoSaveEnabled(){ return !!(typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG && TEXT_CONFIG.autoSaveCsv); }
function afterAssetMutated(modalMsg, suppressModal){
  if(isAutoSaveEnabled() && fileHandle && fileHandle.createWritable){
    saveToCsvFile(true);
    return;
  }
  if(!suppressModal && modalMsg) showSaveModal(modalMsg);
}
function formatTimeShortFromMs(ms){
  if(!ms) return '未知时间';
  var d = new Date(ms);
  function p(n){ return String(n).padStart(2,'0'); }
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
}
async function writeHandleWithConflictCheck(handle, modKey, content, displayName){
  // 1. 公共盘目录编辑软锁预检（不阻塞单人使用，仅当他人正持有有效编辑锁时提示）
  if(typeof checkCollabLockBeforeSave === 'function'){
    var lockOk = await checkCollabLockBeforeSave(displayName || (handle && handle.name) || modKey);
    if(!lockOk) return { status: 'cancelled' };
  }
  var knownMod = fileLastMod[modKey] || 0;
  var mergedFinalRows = null;
  var mergedExtraCols = null;
  var mergedSummary = '';
  if(knownMod > 0 && handle && handle.getFile){
    try{
      var diskFile = await handle.getFile();
      if(diskFile && diskFile.lastModified && diskFile.lastModified !== knownMod){
        var handledByMerge = false;
        if(typeof tryThreeWayMergeForSave === 'function' && isCollabAutoMergeEnabled()){
          var mergeOutcome = await tryThreeWayMergeForSave(modKey, diskFile, displayName || handle.name);
          if(mergeOutcome && mergeOutcome.status === 'cancelled'){
            return { status: 'cancelled' };
          }
          if(mergeOutcome && mergeOutcome.status === 'merged'){
            handledByMerge = true;
            mergedFinalRows = mergeOutcome.finalRows;
            mergedExtraCols = mergeOutcome.extraCols || null;
            mergedSummary = mergeOutcome.summary || '';
            content = buildModuleCsvContent(modKey, mergedFinalRows, mergedExtraCols);
          }
        }
        if(!handledByMerge){
          var ok = await confirmAsync(
            '检测到磁盘文件已被外部修改',
            '磁盘上的「'+(displayName||handle.name)+'」在 ' + formatTimeShortFromMs(diskFile.lastModified) + ' 被外部程序（如 Excel 或其他同事）修改过，晚于你打开时的版本（' + formatTimeShortFromMs(knownMod) + '）。\n直接保存会覆盖外部改动！建议点「取消」后先导出备份或重新加载文件；若确认以当前页面为准，请点「仍要强制覆盖」。',
            '仍要强制覆盖',
            true
          );
          if(!ok) return { status: 'cancelled' };
        }
      }
    }catch(e){}
  }
  // 2. 保存前自动生成本地目录历史快照（.0xledger_history/ 时光机）
  if(typeof createAutoHistorySnapshot === 'function'){
    try{ await createAutoHistorySnapshot(handle, modKey, displayName || (handle && handle.name) || modKey); }catch(e){}
  }
  var w = await handle.createWritable();
  await w.write(content);
  await w.close();
  // 写盘成功后，若经过三方合并，同步刷新内存数组与视图
  if(mergedFinalRows && typeof applyMergedModuleRows === 'function'){
    applyMergedModuleRows(modKey, mergedFinalRows, mergedExtraCols);
  }
  try{
    var afterFile = await handle.getFile();
    if(afterFile && afterFile.lastModified) fileLastMod[modKey] = afterFile.lastModified;
  }catch(e){}
  if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot(modKey);
  if(typeof touchCollabLockHeartbeat === 'function') touchCollabLockHeartbeat();
  if(typeof refreshExternalConflictBannerAfterChange==='function') refreshExternalConflictBannerAfterChange(modKey);
  if(mergedFinalRows){
    if(typeof recordAuditLog === 'function'){
      recordAuditLog('多人协作', '三方合并保存', (displayName || (handle && handle.name) || modKey) + ' · ' + (mergedSummary || '无冲突自动合并'));
    }
    return { status: 'merged', summary: mergedSummary };
  }
  return { status: 'saved' };
}
function updateUnsavedBar(){ var bar=document.getElementById('unsavedBar'); if(bar) bar.style.display = dirty ? 'block' : 'none'; }
function markDirty(msg){ dirty=true; updateUnsavedBar(); if(typeof scheduleDraftSave==='function') scheduleDraftSave('asset'); if(msg) document.getElementById('listMsg').textContent=msg; }
function clearDirty(){ dirty=false; updateUnsavedBar(); if(typeof clearSavedDraft==='function') clearSavedDraft('asset'); }
function showSaveModal(msg){ var m=document.getElementById('saveModalMsg'); if(m && msg) m.textContent=msg; var o=document.getElementById('saveModal'); if(o) o.style.display='flex'; syncBodyModalLock(); }
function hideSaveModal(){ var o=document.getElementById('saveModal'); if(o) o.style.display='none'; syncBodyModalLock(); }
function saveFromModal(){ hideSaveModal(); saveToCsvFile(); }
var _confirmModalCallback = null;
var _confirmModalCancelCallback = null;
function showConfirmModal(title, msg, confirmLabel, onConfirm, isDanger, onCancel){
  var t = document.getElementById('confirmModalTitle');
  var m = document.getElementById('confirmModalMsg');
  var okBtn = document.getElementById('confirmModalOkBtn');
  var ov = document.getElementById('confirmModal');
  if(!ov){ if(onConfirm) onConfirm(); return; }
  if(t) t.textContent = title || '请确认操作';
  if(m) m.textContent = msg || '';
  if(okBtn){
    okBtn.textContent = confirmLabel || '确认执行';
    okBtn.className = (isDanger === false) ? 'primary' : 'danger-btn';
  }
  _confirmModalCallback = onConfirm || null;
  _confirmModalCancelCallback = onCancel || null;
  ov.style.display = 'flex';
  syncBodyModalLock();
}
function confirmAsync(title, msg, confirmLabel, isDanger){
  return new Promise(function(resolve){
    showConfirmModal(title, msg, confirmLabel, function(){ resolve(true); }, isDanger, function(){ resolve(false); });
  });
}
function hideConfirmModal(){
  var ov = document.getElementById('confirmModal');
  if(ov) ov.style.display = 'none';
  syncBodyModalLock();
  var cancelCb = _confirmModalCancelCallback;
  _confirmModalCallback = null;
  _confirmModalCancelCallback = null;
  if(typeof cancelCb === 'function') cancelCb();
}
function executeConfirmModal(){
  var cb = _confirmModalCallback;
  _confirmModalCallback = null;
  _confirmModalCancelCallback = null;
  var ov = document.getElementById('confirmModal');
  if(ov) ov.style.display = 'none';
  syncBodyModalLock();
  if(typeof cb === 'function') cb();
}
function appendHistoryLog(rec, entry){
  if(!rec || !entry) return;
  rec['流转记录'] = rec['流转记录'] ? (rec['流转记录'] + '；' + entry) : entry;
}
function formatBrandModel(brand, model){
  var b = String(brand||'').trim();
  var m = String(model||'').trim();
  if(!b) return m || '—';
  if(!m) return b;
  if(m.toLowerCase().indexOf(b.toLowerCase()) === 0) return m;
  return b + ' ' + m;
}

window.addEventListener('beforeunload', function(e){ if(dirty || driveDirty || (typeof rackDirty!=='undefined' && rackDirty) || (typeof opsDirty!=='undefined' && opsDirty) || (typeof _collabLock!=='undefined' && _collabLock && _collabLock.state==='mine')){ e.preventDefault(); e.returnValue=''; } });
var loadedFromFile = false;
var DEFAULT_OPTIONS = {
  cat:['主机','显示器','笔记本'],
  inst:[],
  brand:['Lenovo','HP','Dell'],
  status:['在用','闲置','备用','维修中','退域'],
  sys:['Windows 11','Windows 10'],
  ver:['22H2','23H2','24H2','25H2'],
  mem:['8GB','16GB','24GB','32GB'],
  rackType:['交换机','防火墙','路由器','服务器','存储','UPS','配线架','其他'],
  rackBrand:['H3C','华为','深信服','Lenovo','Dell','群晖','山特','康普','Cisco','锐捷']
};
var OPTIONS = JSON.parse(JSON.stringify(DEFAULT_OPTIONS));

function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function escJs(s){ return esc(String(s==null?'':s).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r/g,'').replace(/\n/g,' ')); }
function debounceFn(fn, delay){
  var t = null;
  return function(){
    var ctx = this, args = arguments;
    if(t) clearTimeout(t);
    t = setTimeout(function(){ fn.apply(ctx, args); }, delay || 120);
  };
}
var debouncedRenderList = debounceFn(function(){ if(typeof renderList==='function') renderList(); }, 120);
var debouncedRenderRackAll = debounceFn(function(){ if(typeof renderRackAll==='function') renderRackAll(); }, 120);
var debouncedRenderInventory = debounceFn(function(){ if(typeof renderInventory==='function') renderInventory(); }, 120);
var debouncedRenderDriveList = debounceFn(function(){ if(typeof renderDriveList==='function') renderDriveList(); }, 120);
function isComputerCategory(cat){
  var c = String(cat||'').trim();
  if(!c) return true;
  if(c==='显示器' || c==='打印机' || c==='扫描仪' || c==='投影仪' || c==='扩展坞' || c==='平板' || c==='电话' || c==='座机' || c==='外设' || c==='键鼠') return false;
  return /(主机|笔记本|台式|一体机|工作站|服务器|电脑|PC|NB|Laptop|Mac|Mini)/i.test(c);
}
function fmtDate(v){ if(!v) return ''; return String(v).slice(0,10);}
function uniq(list){ var out=[]; list.forEach(function(x){ if(x && out.indexOf(x)<0) out.push(x);}); return out;}
var _fileStatusDismissed = false;
function dismissFileStatusBar(){
  _fileStatusDismissed = true;
  var fs = document.getElementById('fileStatus');
  if(fs) fs.style.display = 'none';
}
function setStatus(msg, opts){
  var fs = document.getElementById('fileStatus');
  if(!fs) return;
  if(_fileStatusDismissed && !(opts && opts.force)) return;
  var titleEl = document.getElementById('fileStatusTitle');
  var subEl = document.getElementById('fileStatusSub');
  var actsEl = document.getElementById('fileStatusActions');
  fs.style.display = 'flex';
  if(titleEl && subEl){
    if(opts && opts.mode === 'restore'){
      titleEl.textContent = '检测到上次打开的本地台账';
      subEl.innerHTML = msg || '点击右侧「恢复上次文件」即可继续编辑，原 CSV 数据安全保留';
      if(actsEl) actsEl.innerHTML = '<button type="button" class="fs-btn-primary" onclick="loadStoredHandle(true)">恢复上次文件</button><button type="button" class="fs-btn-sec" onclick="mountWorkspaceDir()">一键加载文件夹</button><button type="button" class="fs-btn-close" onclick="dismissFileStatusBar()" title="暂时收起引导" aria-label="暂时收起引导">×</button>';
    } else if(opts && opts.mode === 'empty'){
      titleEl.textContent = '尚未挂载本地台账目录';
      subEl.textContent = '选中存放 CSV 的文件夹即可一键载入并原地读写（纯本地离线，不上传任何数据）';
      if(actsEl) actsEl.innerHTML = '<button type="button" class="fs-btn-primary" onclick="mountWorkspaceDir()">一键加载文件夹</button><button type="button" class="fs-btn-sec" onclick="loadFullDemoSandbox()">体验演示沙箱</button><button type="button" class="fs-btn-sec" onclick="openDataFile()">仅打开单个 CSV</button><button type="button" class="fs-btn-sec" onclick="navAction(\'manage\')">下载空白模板</button><button type="button" class="fs-btn-close" onclick="dismissFileStatusBar()" title="暂时收起引导" aria-label="暂时收起引导">×</button>';
    } else {
      titleEl.innerHTML = msg || '台账状态提示';
      subEl.textContent = '';
    }
  } else {
    fs.innerHTML = msg;
  }
}
function parseCSV(text){
text = text.replace(/^\ufeff/, '');
var rows=[], cur=[], val='', inQ=false;
for(var i=0;i<text.length;i++){
var ch=text[i];
if(inQ){
if(ch==='"'){ if(text[i+1]==='"'){ val+='"'; i++;} else { inQ=false;}} else { val+=ch;}
} else {
if(ch==='"') inQ=true;
else if(ch===','){ cur.push(val); val='';}
else if(ch==='\n'){ cur.push(val); rows.push(cur); cur=[]; val='';}
else if(ch!=='\r'){ val+=ch;}
}
}
if(val!=='' || cur.length){ cur.push(val); rows.push(cur);}
return rows;
}
function decodeBufferAuto(buf){
  try{
    return new TextDecoder('utf-8', {fatal:true}).decode(buf);
  }catch(e){
    try{
      return new TextDecoder('gb18030').decode(buf);
    }catch(e2){
      return new TextDecoder('gbk').decode(buf);
    }
  }
}
function readCsvAutoEncoding(file){
  if(file && file.arrayBuffer){
    return file.arrayBuffer().then(decodeBufferAuto);
  }
  return new Promise(function(resolve, reject){
    var rd = new FileReader();
    rd.onload = function(){ resolve(decodeBufferAuto(rd.result)); };
    rd.onerror = function(){ reject(rd.error); };
    rd.readAsArrayBuffer(file);
  });
}
function updateHeaderPills(){
  var ap = document.getElementById('assetStatusPill');
  var at = document.getElementById('assetStatusText');
  var ac = document.getElementById('tabAssetCount');
  if(ac) ac.textContent = data ? data.length : 0;
  if(ap && at){
    if(data && data.length){
      ap.classList.add('ok');
      at.textContent = '资产：' + fileName + '（' + data.length + ' 条）';
    } else {
      ap.classList.remove('ok');
      at.textContent = '资产台账：未加载';
    }
  }
  var dp = document.getElementById('driveStatusPill');
  var dt = document.getElementById('driveStatusText');
  var dc = document.getElementById('tabDriveCount');
  if(dc) dc.textContent = (typeof driveData !== 'undefined' && driveData) ? driveData.length : 0;
  if(dp && dt && typeof driveData !== 'undefined'){
    if(driveData && driveData.length){
      dp.classList.add('ok');
      dt.textContent = '公共盘：' + driveFileName + '（' + driveData.length + ' 条）';
    } else {
      dp.classList.remove('ok');
      dt.textContent = '公共盘数据：未加载';
    }
  }
  if((data && data.length) || (typeof driveData !== 'undefined' && driveData && driveData.length)){
    var fs = document.getElementById('fileStatus');
    if(fs) fs.style.display = 'none';
  }
  // 同步顶栏合并状态按钮文案
  var hTxt = document.getElementById('headerStatusSummaryText');
  var hTrig = document.getElementById('headerStatusTrigger');
  if(hTxt && hTrig){
    var mods = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG && TEXT_CONFIG.modules) ? TEXT_CONFIG.modules : {asset:true,rack:true,drive:true,ops:false};
    var totalEnabled = 0, loadedCnt = 0;
    if(mods.asset !== false){ totalEnabled++; if(data && data.length) loadedCnt++; }
    if(mods.rack !== false){ totalEnabled++; if(typeof rackData!=='undefined' && rackData && rackData.length) loadedCnt++; }
    if(mods.drive !== false){ totalEnabled++; if(typeof driveData!=='undefined' && driveData && driveData.length) loadedCnt++; }
    if(mods.ops){ totalEnabled++; if(typeof opsData!=='undefined' && opsData && opsData.length) loadedCnt++; }
    if(mods.ipam){ totalEnabled++; if(typeof ipamData!=='undefined' && ipamData && ipamData.length) loadedCnt++; }
    hTxt.textContent = loadedCnt ? ('台账 ' + loadedCnt + '/' + totalEnabled + ' 已载入') : '台账未加载';
    hTrig.classList.toggle('all-ok', totalEnabled > 0 && loadedCnt >= totalEnabled);
  }
}
function loadCsvText(text, name){
var rows = parseCSV(text);
if(rows.length<2){ setStatus('这个文件里没有数据行，请确认选的是数据 CSV'); return; }
var header = rows[0].map(function(h){ return resolveImportColName('asset', h.trim());});
_csvHasWarrantyCols = header.indexOf('保修到期') >= 0 || header.indexOf('借用归还日') >= 0;
_csvHasPerfCols = EXT_PERF_COLS.some(function(c){ return header.indexOf(c) >= 0; });
_csvHasLeaseCols = EXT_LEASE_COLS.some(function(c){ return header.indexOf(c) >= 0; });
_csvHasRepairCols = EXT_REPAIR_COLS.some(function(c){ return header.indexOf(c) >= 0; });
_csvHasFinanceCols = EXT_FINANCE_COLS.some(function(c){ return header.indexOf(c) >= 0; });
var _knownAssetCols = getAllBuiltinAssetCols().concat(getCustomFields('asset').map(function(f){ return f.name; }));
_csvExtraAssetCols = header.filter(function(h){ return h && _knownAssetCols.indexOf(h) < 0; });
var arr = [];
rows.slice(1).forEach(function(cols){
if(!cols.join('').trim()) return;
var rec = {};
header.forEach(function(h, idx){ if(h) rec[h]=(cols[idx]||'').trim();});
if(!rec['序号'] &&!rec['SN号']) return;
var _parsedNo = parseInt(rec['序号'], 10);
rec['序号'] = isNaN(_parsedNo) ? (arr.length + 1) : _parsedNo;
getAllBuiltinAssetCols().forEach(function(c){ if(rec[c]==null) rec[c]='';});
getCustomFields('asset').forEach(function(f){ if(rec[f.name]==null) rec[f.name]='';});
arr.push(rec);
});
data = arr;
loadedFromFile = true;
if(name) fileName = name;
if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot('asset');
setStatus('已打开：<b>'+esc(fileName)+'</b>，共 '+data.length+' 条');
var fs2=document.getElementById('fileStatus'); if(fs2) fs2.style.display='none';
/* keep custom subtitle */
clearDirty();
updateHeaderPills();
fillSelects(); renderList(); showTab('tab-list');
}
function openHandleDB(){
  return new Promise(function(resolve, reject){
    if(!window.indexedDB){ reject(new Error('no indexedDB')); return; }
    var req = indexedDB.open('asset_ledger_db', 1);
    req.onupgradeneeded = function(){ try{ req.result.createObjectStore('handles'); }catch(e){} };
    req.onsuccess = function(){ resolve(req.result); };
    req.onerror = function(){ reject(req.error); };
  });
}
function saveHandleToDB(handle){
  if(!handle || !window.indexedDB) return;
  openHandleDB().then(function(db){
    var tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'mainCsv');
    tx.oncomplete = function(){ try{ db.close(); }catch(e){} };
    tx.onerror = function(){ try{ db.close(); }catch(e){} };
  }).catch(function(){});
}
async function loadStoredHandle(userGesture){
  if(!window.showOpenFilePicker || !window.indexedDB){
    setStatus('', { mode: 'empty' });
    return;
  }
  try{
    var db = await openHandleDB();
    var handle = await new Promise(function(resolve, reject){
      var tx = db.transaction('handles', 'readonly');
      var req = tx.objectStore('handles').get('mainCsv');
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error); };
    });
    try{ db.close(); }catch(e){}
    if(!handle){
      setStatus('', { mode: 'empty' });
      return;
    }
    var permRW = 'prompt';
    var permR = 'prompt';
    try{ permRW = await handle.queryPermission({mode:'readwrite'}); }catch(e){ permRW = 'prompt'; }
    try{ permR = await handle.queryPermission({mode:'read'}); }catch(e){ permR = 'prompt'; }
    if(permRW === 'granted' || permR === 'granted'){
      fileHandle = handle;
      var file = await handle.getFile();
      fileLastMod.asset = file.lastModified || 0;
      var text = await readCsvAutoEncoding(file);
      loadCsvText(text, handle.name);
      var btn = document.getElementById('loadLastBtn'); if(btn) btn.style.display='none';
      document.getElementById('listMsg').textContent = '已自动加载上次文件：'+handle.name;
    } else {
      var btn2 = document.getElementById('loadLastBtn');
      if(btn2){ btn2.style.display=''; try{ btn2.classList.remove('secondary'); }catch(e){} }
      setStatus('已记住上次文件 <b>' + esc(handle.name || '') + '</b>，点右侧「恢复上次文件」即可继续编辑', { mode: 'restore' });
      document.getElementById('listMsg').textContent = '已保存上次文件，点「恢复上次文件」即可继续编辑';
      if(userGesture){
        var p = await handle.requestPermission({mode:'readwrite'});
        if(p === 'granted'){
          fileHandle = handle;
          var file2 = await handle.getFile();
          fileLastMod.asset = file2.lastModified || 0;
          var text2 = await readCsvAutoEncoding(file2);
          loadCsvText(text2, handle.name);
          if(btn2) btn2.style.display='none';
        } else {
          document.getElementById('listMsg').textContent = '未获得上次文件的访问权限，请点打开文件重新选一次';
        }
      }
    }
  }catch(e){
    setStatus('', { mode: 'empty' });
  }
}

function openDataFile(){
if(window.showOpenFilePicker){
window.showOpenFilePicker({types:[{description:'CSV 数据', accept:{'text/csv':['.csv']}}], multiple:false}).then(function(handles){
fileHandle = handles[0];
return fileHandle.getFile();
}).then(function(file){
fileLastMod.asset = file.lastModified || 0;
return readCsvAutoEncoding(file);
}).then(function(text){
loadCsvText(text, fileHandle.name);
saveHandleToDB(fileHandle);
document.getElementById('listMsg').textContent = '已用直接写回方式打开，保存时会直接覆盖原文件（并自动校验外部修改冲突）。';
}).catch(function(e){
if(e && e.name==='AbortError') return;
document.getElementById('openCsv').click();
});
} else {
document.getElementById('openCsv').click();
}
}
function sanitizeCsvFormulaCell(v){
  var s = String(v == null ? '' : v);
  if(!s) return s;
  var ch = s.charAt(0);
  if(ch === '=' || ch === '+' || ch === '@' || ch === '\t' || ch === '\r'){
    return "'" + s;
  }
  if(ch === '-' && !/^-\d+(\.\d+)?$/.test(s.trim())){
    return "'" + s;
  }
  return s;
}
function csvEscape(v, opts){
  var s = String(v == null ? '' : v);
  var guard = (opts && typeof opts.formulaGuard === 'boolean')
    ? opts.formulaGuard
    : !!(typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.csvFormulaGuardOnSave);
  if(guard) s = sanitizeCsvFormulaCell(s);
  if(s.indexOf(',')>=0 || s.indexOf('"')>=0 || s.indexOf('\n')>=0 || s.indexOf('\r')>=0) return '"'+s.replace(/"/g,'""')+'"';
  return s;
}
function buildCsv(rows){
var activeCols = getActiveAssetCols(rows);
var lines=[activeCols.join(',')];
rows.forEach(function(r){ lines.push(activeCols.map(function(c){ return csvEscape(isAssetDateCol(c)? fmtDate(r[c]): r[c]);}).join(','));});
return '\ufeff'+lines.join('\r\n');
}
function download(name, content, type){
var blob=new Blob([content], {type:type||'text/plain;charset=utf-8'});
var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name;
document.body.appendChild(a); a.click(); document.body.removeChild(a);
setTimeout(function(){ URL.revokeObjectURL(a.href);}, 1000);
}
function saveToCsvFile(silent){
if(!data.length){ document.getElementById('listMsg').textContent='还没有数据，请先打开数据文件'; return; }
var csv = buildCsv(data);
if(fileHandle && fileHandle.createWritable){
return writeHandleWithConflictCheck(fileHandle, 'asset', csv, fileHandle.name).then(function(res){
if(res && res.status === 'cancelled'){
  document.getElementById('listMsg').textContent = '已取消覆盖保存，建议导出备份或重新打开最新 CSV。';
  return;
}
saveHandleToDB(fileHandle);
clearDirty();
if(res && res.status === 'merged'){
  var mTxt = '已智能合并同事修改（' + (res.summary || '无冲突自动合并') + '）并保存回原文件：' + fileHandle.name + '。';
  document.getElementById('listMsg').textContent = mTxt;
  showToast('✓ ' + mTxt);
} else {
  document.getElementById('listMsg').textContent = (silent ? '已自动保存回原文件：' : '已保存回原文件：') + fileHandle.name + '。';
  if(silent) showToast('已自动保存到 ' + fileHandle.name);
}
}).catch(function(){
if(silent){
  document.getElementById('listMsg').textContent = '自动写回未获权限，请点「保存到 Excel 数据」手动保存。';
  return;
}
download(fileName, csv, 'text/csv;charset=utf-8');
document.getElementById('listMsg').textContent = '直接写回失败，已改为下载，请在下载框里选同文件夹并覆盖原文件。';
});
} else if(window.showSaveFilePicker){
if(silent) return;
window.showSaveFilePicker({suggestedName: fileName, types:[{description:'CSV 数据', accept:{'text/csv':['.csv']}}]}).then(function(handle){
  fileHandle = handle; fileName = handle.name;
  saveHandleToDB(handle);
  return handle.createWritable().then(function(w){
    return w.write(csv).then(function(){ return w.close(); });
  }).then(function(){ return handle.getFile(); });
}).then(function(f){
  if(f && f.lastModified) fileLastMod.asset = f.lastModified;
  if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot('asset');
  clearDirty(); document.getElementById('listMsg').textContent = '已创建并保存到：'+fileName+'，下次保存会直接覆盖它。';
}).catch(function(e){
  if(e && e.name==='AbortError'){ document.getElementById('listMsg').textContent='已取消保存'; return; }
  download(fileName, csv, 'text/csv;charset=utf-8');
  document.getElementById('listMsg').textContent = '已下载 '+fileName+'，请选同文件夹覆盖原文件。';
});
} else {
if(silent) return;
download(fileName, csv, 'text/csv;charset=utf-8');
document.getElementById('listMsg').textContent = '已下载 '+fileName+'，请选同文件夹覆盖原文件。';
}
}
function fillBatch(id, arr){ var el=document.getElementById(id); if(!el) return; var cur=el.value; el.innerHTML='<option value="">不改</option>'+arr.map(function(x){ return '<option>'+esc(x)+'</option>'; }).join(''); if(cur && arr.indexOf(cur)>=0) el.value=cur; else el.value=''; }
function sortBy(key){ if(sortKey===key) sortDir=-sortDir; else { sortKey=key; sortDir=1; } renderList(); }
function toggleSelectAll(checked){ document.querySelectorAll('.row-check').forEach(function(cb){ cb.checked=checked; }); updateBatchBar(); }
function updateBatchBar(){ var checks=document.querySelectorAll('.row-check:checked'); var total=document.querySelectorAll('.row-check'); var bar=document.getElementById('batchBar'); var cnt=document.getElementById('batchCount'); if(cnt) cnt.textContent='已选 '+checks.length+' 条'; if(bar) bar.style.display = checks.length>0 ? 'block' : 'none'; var sa=document.getElementById('selectAll'); if(sa) sa.checked = total.length>0 && checks.length===total.length; }
function clearSelection(){ document.querySelectorAll('.row-check').forEach(function(cb){ cb.checked=false; }); var bs=document.getElementById('batchStatus'); if(bs) bs.value=''; var bi=document.getElementById('batchInst'); if(bi) bi.value=''; var bu=document.getElementById('batchUser'); if(bu) bu.value=''; var nb=document.getElementById('newBatchUser'); if(nb){ nb.style.display='none'; nb.value=''; } batchConfirm=''; batchClearConfirm=''; delConfirm=''; batchNoteConfirm=''; var _bn=document.getElementById('batchNote'); if(_bn) _bn.value=''; updateBatchBar(); }
function batchUserValue(){
var sel=document.getElementById('batchUser'); if(!sel) return '';
if(sel.value==='__new__'){ var ni2=document.getElementById('newBatchUser'); return ni2 ? ni2.value.trim() : ''; }
return sel.value;
}
function applyBatch(){
var checks=document.querySelectorAll('.row-check:checked'); if(!checks.length){ document.getElementById('listMsg').textContent='请先勾选要批量修改的行'; return; }
var ns=document.getElementById('batchStatus').value; var ni=document.getElementById('batchInst').value; var nu=batchUserValue();
if(document.getElementById('batchUser').value==='__new__' && !nu){ document.getElementById('listMsg').textContent='请填写新增的使用人'; return; }
if(!ns && !ni && !nu){ document.getElementById('listMsg').textContent='请选择要改的状态、机构或使用人'; return; }
var nos=[]; checks.forEach(function(cb){ nos.push(cb.getAttribute('data-no')); });
var msg='将把选中的 '+nos.length+' 条设备';
if(ns) msg+='：状态改为「'+ns+'」';
if(ni) msg+='，机构改为「'+ni+'」';
if(nu) msg+='，使用人改为「'+nu+'」（系统将在「流转记录」中自动记录交接日期，不影响手动备注）';
msg+='。确定应用批量修改吗？';
showConfirmModal('确认批量修改', msg, '确认应用修改', function(){
  pushUndo('asset', '批量修改 '+nos.length+' 条资产');
  var _today=new Date(); function _p2(n){ return String(n).padStart(2,'0'); } var _todayStr=_today.getFullYear()+'-'+_p2(_today.getMonth()+1)+'-'+_p2(_today.getDate());
  var _oldUser={}; data.forEach(function(r){ if(nos.indexOf(String(r['序号']))>=0){ _oldUser[String(r['序号'])]=r['使用人']||''; } });
  data.forEach(function(r){
    if(nos.indexOf(String(r['序号']))>=0){
      if(ns) r['状态']=ns;
      if(ni) r['机构']=ni;
      if(nu){
        var _oldU=_oldUser[String(r['序号'])];
        if(_oldU!==nu){
          appendHistoryLog(r, _todayStr+' '+(_oldU||'空')+'→'+nu);
        }
        r['使用人']=nu;
      }
    }
  });
  document.getElementById('batchStatus').value=''; document.getElementById('batchInst').value=''; document.getElementById('batchUser').value=''; var nb2=document.getElementById('newBatchUser'); if(nb2){ nb2.style.display='none'; nb2.value=''; }
  fillSelects(); renderList();
  markDirty('已批量修改 '+nos.length+' 条，有未保存的改动，点「保存到 Excel 数据」才真正写回 CSV，关掉网页就丢了。');
  afterAssetMutated('已批量修改 '+nos.length+' 条，有未保存的改动，是否立即保存到 CSV？');
}, false);
}
function clearBatchUser(){
var checks=document.querySelectorAll('.row-check:checked'); if(!checks.length){ document.getElementById('listMsg').textContent='请先勾选要清空使用人的行'; return; }
var nos=[]; checks.forEach(function(cb){ nos.push(cb.getAttribute('data-no')); });
showConfirmModal('确认批量退库改闲置', '确定将选中的 '+nos.length+' 台设备清空使用人并改为「闲置」吗？退库流水将自动写入「流转记录」，手动备注保持不变。', '确认批量退库', function(){
  pushUndo('asset', '批量退库 '+nos.length+' 台设备');
  var _today=new Date(); var _todayStr=_today.getFullYear()+'-'+String(_today.getMonth()+1).padStart(2,'0')+'-'+String(_today.getDate()).padStart(2,'0');
  var changed=0;
  data.forEach(function(r){
    if(nos.indexOf(String(r['序号']))>=0){
      var oldU = (r['使用人']||'').trim();
      if(oldU) appendHistoryLog(r, _todayStr+' '+oldU+'退库');
      r['使用人']=''; r['状态']='闲置'; changed++;
    }
  });
  fillSelects(); renderList();
  markDirty('已清空 '+changed+' 条的使用人并改为闲置（已记入流转记录），点「保存到 Excel 数据」才真正写回 CSV。');
  afterAssetMutated('已清空 '+changed+' 条的使用人并改为闲置，有未保存的改动，是否立即保存到 CSV？');
}, true);
}
function applyBatchNote(){
var checks=document.querySelectorAll('.row-check:checked'); if(!checks.length){ document.getElementById('listMsg').textContent='请先勾选要追加备注的行'; return; }
var note=document.getElementById('batchNote').value.trim();
if(!note){ document.getElementById('listMsg').textContent='请先在“追加备注”框里写一句话'; return; }
var nos=[]; checks.forEach(function(cb){ nos.push(cb.getAttribute('data-no')); });
showConfirmModal('确认批量追加备注', '确定给选中的 '+nos.length+' 条资产记录追加手动备注「'+note+'」吗？（原有备注后用分号连接）', '确认追加备注', function(){
  pushUndo('asset', '批量追加备注 '+nos.length+' 条');
  data.forEach(function(r){ if(nos.indexOf(String(r['序号']))>=0){ r['备注']=r['备注']? r['备注']+'；'+note : note; } });
  document.getElementById('batchNote').value='';
  fillSelects(); renderList();
  markDirty('已给 '+nos.length+' 条追加备注，有未保存的改动，点「保存到 Excel 数据」才真正写回 CSV。');
  afterAssetMutated('已给 '+nos.length+' 条追加备注，有未保存的改动，是否立即保存到 CSV？');
}, false);
}
function mergeDict(dictArr, dataField){
  return uniq(dictArr.concat(data.map(function(r){return r[dataField];})));
}
function fillSelects(){
var cats=mergeDict(OPTIONS.cat, '类别');
var insts=mergeDict(OPTIONS.inst, '机构');
var brands=mergeDict(OPTIONS.brand, '品牌');
var stats=mergeDict(OPTIONS.status, '状态');
function fill(id, arr){ var el=document.getElementById(id); var cur=el.value; el.innerHTML='<option value="">不限</option>'+arr.map(function(x){return '<option>'+esc(x)+'</option>';}).join(''); el.value=cur;}
fill('fCat', cats); fill('fInst', insts); fill('fBrand', brands); fill('fStatus', stats);
updateModelOptions();
var years=uniq(data.map(function(r){return String(r['出厂日期']||'').slice(0,4);}).filter(function(x){return x;})).sort();
fill('fYear', years);
fillBatch('batchStatus', stats);
fillBatch('batchInst', insts);
function fillDl(id, arr){ var el=document.getElementById(id); if(el) el.innerHTML=arr.map(function(x){return '<option value="'+esc(x)+'">';}).join('');}
fillDl('dlCat', cats); fillDl('dlInst', insts); fillDl('dlBrand', brands); fillDl('dlStatus', stats);
var models=uniq(data.map(function(r){return r['型号'];}).filter(function(x){return x;}));
models.sort(function(a,b){ return data.filter(function(r){return r['型号']===b;}).length - data.filter(function(r){return r['型号']===a;}).length; });
fillDl('dlModel', models);
var locs=uniq(data.map(function(r){return r['位置'];}).filter(function(x){return x;})).sort(function(a,b){ return a.localeCompare(b,'zh-CN'); });
fillDl('dlLoc', locs);
fillDl('dlCpu', uniq(['Intel i5','Intel i7','Intel i9','AMD Ryzen 5','AMD Ryzen 7','Apple M3'].concat(data.map(function(r){return r['CPU'];}).filter(Boolean))));
fillDl('dlDisk', uniq(['256GB SSD','512GB NVMe','1TB NVMe','2TB NVMe','512GB SSD + 1TB HDD'].concat(data.map(function(r){return r['硬盘'];}).filter(Boolean))));
fillDl('dlGpu', uniq(['核显','RTX 3060 12GB','RTX 4060 8GB','RTX 4070 12GB','RTX 4090 24GB'].concat(data.map(function(r){return r['显卡'];}).filter(Boolean))));
var leaseVendors = uniq(data.map(function(r){return r['租赁商'];}).concat((typeof rackData!=='undefined'?rackData:[]).map(function(r){return r['租赁商'];})).filter(Boolean));
fillDl('dlLeaseVendor', leaseVendors);
fillDl('dlSys', OPTIONS.sys); fillDl('dlVer', OPTIONS.ver); fillDl('dlMem', OPTIONS.mem);
var syss=mergeDict(OPTIONS.sys, '系统');
var vers=mergeDict(OPTIONS.ver, '版本');
var mems=mergeDict(OPTIONS.mem, '内存');
var comps=uniq(data.map(function(r){return r['计算机名'];}).filter(function(x){return x;})).sort();
var users=uniq(data.map(function(r){return r['使用人'];}).filter(function(x){return x;})).sort(function(a,b){ return a.localeCompare(b,'zh-CN'); });
function fillSel(id, arr){
  var el=document.getElementById(id); if(!el) return;
  var cur=el.value;
  el.innerHTML = '<option value=""></option>' + arr.map(function(x){ return '<option>'+esc(x)+'</option>'; }).join('') + '<option value="__new__">＋ 新增…</option>';
  if(cur==='__new__') el.value='__new__';
  else if(cur && arr.indexOf(cur)>=0) el.value=cur;
}
fillSel('inCat', cats); fillSel('inInst', insts); fillSel('inBrand', brands); fillSel('inStatus', stats); fillSel('inSys', syss); fillSel('inVer', vers); fillSel('inMem', mems); fillSel('inUser', users);
fill('fSys', syss); fill('fVer', vers); fill('fComp', comps); fill('fUser', users);
fillBatch('batchUser', users);
var _bu=document.getElementById('batchUser'); if(_bu){ var _opt=document.createElement('option'); _opt.value='__new__'; _opt.textContent='＋ 新增…'; _bu.appendChild(_opt); }

}
function toggleNewInput(selId, newId){ var sel=document.getElementById(selId); var inp=document.getElementById(newId); if(!sel||!inp) return; if(sel.value==='__new__'){ inp.style.display=''; inp.focus(); } else { inp.style.display='none'; inp.value=''; } }
function hideAllNewInputs(){ ['newInCat','newInInst','newInBrand','newInStatus','newInSys','newInVer','newInMem','newInUser'].forEach(function(id){ var el=document.getElementById(id); if(el){ el.style.display='none'; el.value=''; } }); }
function resolveSel(selId, newId, label){ var sel=document.getElementById(selId); if(sel.value==='__new__'){ var v=document.getElementById(newId).value.trim(); if(!v){ document.getElementById('formMsg').textContent='请填写新增的'+label; return null; } return v; } return sel.value.trim(); }
function formUserValue(){ var sel=document.getElementById('inUser'); if(sel && sel.value==='__new__'){ var ni=document.getElementById('newInUser'); return ni ? ni.value.trim() : ''; } return sel ? sel.value.trim() : ''; }
function updateModelOptions(){
var cat=document.getElementById('fCat').value;
var el=document.getElementById('fModel'); if(!el) return;
var cur=el.value;
var list=data.filter(function(r){ return !cat || r['类别']===cat; }).map(function(r){ return r['型号']; }).filter(function(x){ return x; });
var models=uniq(list);
models.sort(function(a,b){ return data.filter(function(r){return r['型号']===b;}).length - data.filter(function(r){return r['型号']===a;}).length; });
el.innerHTML='<option value="">不限</option>'+models.map(function(x){ return '<option>'+esc(x)+'</option>'; }).join('');
if(cur && models.indexOf(cur)>=0) el.value=cur; else el.value='';
}
function getFilters(){ return {cat:document.getElementById('fCat').value, inst:document.getElementById('fInst').value, brand:document.getElementById('fBrand').value, status:document.getElementById('fStatus').value, model:document.getElementById('fModel').value, sys:document.getElementById('fSys').value, ver:document.getElementById('fVer').value, year:document.getElementById('fYear').value, user:document.getElementById('fUser').value, sn:document.getElementById('fSn').value.trim().toLowerCase(), comp:document.getElementById('fComp').value, note:document.getElementById('fNote').value.trim().toLowerCase()};}
function getAuditMaps(){
  var userHostCnt={}, userMonCnt={}, compCnt={}, snCnt={};
  (data||[]).forEach(function(r){
    var u=(r['使用人']||'').trim();
    var c=(r['计算机名']||'').trim().toUpperCase();
    var s=(r['SN号']||'').trim().toUpperCase();
    var cat=r['类别']||'';
    var st=r['状态']||'';
    if(s) snCnt[s]=(snCnt[s]||0)+1;
    if(c && st!=='退域') compCnt[c]=(compCnt[c]||0)+1;
    if(u && st==='在用'){
      if(cat==='主机' || cat==='笔记本') userHostCnt[u]=(userHostCnt[u]||0)+1;
      else if(cat==='显示器') userMonCnt[u]=(userMonCnt[u]||0)+1;
    }
  });
  return {userHostCnt:userHostCnt, userMonCnt:userMonCnt, compCnt:compCnt, snCnt:snCnt};
}
function matchRow(r, f){
if(window._svOverAgeOnly){
  var _repLim = getReplaceYearsThreshold();
  var _yrStr = String(r['出厂日期']||'').slice(0,4);
  if(!(_repLim > 0 && r['状态']==='在用' && /^\d{4}$/.test(_yrStr) && (new Date().getFullYear() - Number(_yrStr)) >= _repLim)) return false;
}
var auditEl = document.getElementById('fAuditMode');
var auditMode = auditEl ? auditEl.value : '';
if(auditMode){
  var am = window._curAuditMaps || getAuditMaps();
  var u = (r['使用人']||'').trim();
  var c = (r['计算机名']||'').trim().toUpperCase();
  var s = (r['SN号']||'').trim().toUpperCase();
  var st = r['状态']||'';
  if(auditMode==='host_no_mon'){
    if(st!=='在用' || !u || !(am.userHostCnt[u]>0 && !am.userMonCnt[u])) return false;
  } else if(auditMode==='mon_no_host'){
    if(st!=='在用' || !u || !(am.userMonCnt[u]>0 && !am.userHostCnt[u])) return false;
  } else if(auditMode==='multi_host'){
    if(st!=='在用' || !u || !(am.userHostCnt[u]>1)) return false;
  } else if(auditMode==='blank_user'){
    if(st==='闲置' || st==='退域' || u!=='') return false;
  } else if(auditMode==='dup_comp'){
    if(!c || st==='退域' || !(am.compCnt[c]>1)) return false;
  } else if(auditMode==='dup_sn'){
    if(!s || !(am.snCnt[s]>1)) return false;
  } else if(auditMode==='warranty_expired'){
    var dw1 = daysUntilDateStr(r['保修到期']);
    if(dw1 === null || dw1 >= 0 || st==='退域') return false;
  } else if(auditMode==='warranty_soon'){
    var dw2 = daysUntilDateStr(r['保修到期']);
    var wLim = getWarrantyWarnDays();
    if(dw2 === null || wLim <= 0 || dw2 < 0 || dw2 > wLim || st==='退域') return false;
  } else if(auditMode==='borrow_overdue'){
    var db1 = daysUntilDateStr(r['借用归还日']);
    if(db1 === null || db1 > 7 || st==='退域' || st==='闲置') return false;
  } else if(auditMode==='lease_expired'){
    if(String(r['权属']||'').trim()!=='租用' || String(r['退租日期']||'').trim()) return false;
    var dl1 = daysUntilDateStr(r['租期到期日']);
    if(dl1 === null || dl1 >= 0) return false;
  } else if(auditMode==='lease_soon'){
    if(String(r['权属']||'').trim()!=='租用' || String(r['退租日期']||'').trim()) return false;
    var dl2 = daysUntilDateStr(r['租期到期日']);
    var lLim = (typeof getLeaseWarnDays==='function') ? getLeaseWarnDays() : 30;
    if(dl2 === null || lLim <= 0 || dl2 < 0 || dl2 > lLim) return false;
  }
}
var ownEl = document.getElementById('fOwnership');
var ownFilter = ownEl ? ownEl.value : '';
if(ownFilter){
  var recOwn = (String(r['权属']||'').trim()==='租用') ? '租用' : '自有';
  if(recOwn !== ownFilter) return false;
}
var qkwEl = document.getElementById('fQuickKw');
var qkw = qkwEl ? qkwEl.value.trim().toLowerCase() : '';
if(qkw){
  var extraSearchVals = getCustomFields('asset').filter(function(cf){ return cf.searchable !== false; }).map(function(cf){ return r[cf.name] || ''; }).join(' ');
  var hay = ((r['使用人']||'')+' '+(r['SN号']||'')+' '+(r['型号']||'')+' '+(r['品牌']||'')+' '+(r['域账号']||'')+' '+(r['计算机名']||'')+' '+(r['位置']||'')+' '+(r['MAC地址']||'')+' '+(r['CPU']||'')+' '+(r['硬盘']||'')+' '+(r['显卡']||'')+' '+(r['权属']||'')+' '+(r['租赁商']||'')+' '+(r['配置档位']||'')+' '+(r['保修到期']||'')+' '+(r['借用归还日']||'')+' '+(r['备注']||'')+' '+(r['流转记录']||'')+' '+(r['维修记录']||'')+' '+(r['机构']||'')+' '+extraSearchVals).toLowerCase();
  if(hay.indexOf(qkw)<0) return false;
}
if(f.cat && r['类别']!==f.cat) return false;
if(f.inst && r['机构']!==f.inst) return false;
if(f.brand && r['品牌']!==f.brand) return false;
if(f.status && r['状态']!==f.status) return false;
if(f.model && r['型号']!==f.model) return false;
if(f.sys && r['系统']!==f.sys) return false;
if(f.ver && r['版本']!==f.ver) return false;
if(f.year && String(r['出厂日期']||'').slice(0,4)!==f.year) return false;
if(f.user && r['使用人']!==f.user) return false;
if(f.sn && String(r['SN号']||'').toLowerCase().indexOf(f.sn)<0) return false;
if(f.comp && r['计算机名']!==f.comp) return false;
if(f.note && String(r['备注']||'').toLowerCase().indexOf(f.note)<0) return false;
return true;
}
async function saveDirHandleToDB(handle){
if(!handle || !window.indexedDB) return;
try{
var db=await openHandleDB();
var tx=db.transaction('handles','readwrite');
tx.objectStore('handles').put(handle,'attachDir');
tx.oncomplete=function(){ try{ db.close(); }catch(e){} };
}catch(e){}
}
function setAttachMsg(text){
var lm=document.getElementById('listMsg'); if(lm) lm.textContent=text;
var mm=document.getElementById('manageMsg'); if(mm) mm.textContent=text;
var fm=document.getElementById('formMsg'); if(fm) fm.textContent=text;
}
function clearAttachLoaded(){
try{ document.querySelectorAll('.attach-box').forEach(function(b){ b.removeAttribute('data-loaded'); }); }catch(e){}
}
function pickAttachDir(skipAutoScan){
if(!window.showDirectoryPicker){
  // Safari / 不支持 File System Access API 的浏览器：降级为 webkitdirectory 本地目录读取
  if(typeof pickAttachDirFallback === 'function'){
    return pickAttachDirFallback();
  }
  setAttachMsg('当前浏览器不支持目录挂载，已自动启用浏览器本地照片存储模式（上传与看图均可正常使用）');
  return Promise.resolve(false);
}
if(dirHandle){
return dirHandle.requestPermission({mode:'readwrite'}).then(function(p){
if(p==='granted'){
  setAttachMsg('已授权附件文件夹：'+dirHandle.name+'，正在刷新附件标记…');
  clearAttachLoaded();
  if(!skipAutoScan) scanAttachCounts(true);
  return true;
}
setAttachMsg('未获得附件文件夹权限，请再点一次并允许'); return false;
}).catch(function(e){
  dirHandle = null;
  return pickAttachDir(skipAutoScan);
});
}
return window.showDirectoryPicker({mode:'readwrite'}).then(function(picked){
dirHandle=picked;
saveDirHandleToDB(picked);
setAttachMsg('已授权附件文件夹：'+picked.name+'，正在刷新附件标记…');
clearAttachLoaded();
if(!skipAutoScan) scanAttachCounts(true);
return true;
}).catch(function(e){
if(e && e.name==='AbortError') return false;
setAttachMsg('授权失败：'+(e && e.message ? e.message : ''));
return false;
});
}
async function loadAttachDirHandle(){
try{
var db=await openHandleDB();
var stored=await new Promise(function(resolve,reject){
var tx=db.transaction('handles','readonly');
var req=tx.objectStore('handles').get('attachDir');
req.onsuccess=function(){ resolve(req.result); };
req.onerror=function(){ reject(req.error); };
});
try{ db.close(); }catch(e){}
if(stored) dirHandle=stored;
}catch(e){}
}
async function ensureAttachDir(){
if(dirHandle){
try{
var p=await dirHandle.queryPermission({mode:'readwrite'});
if(p==='granted') return dirHandle;
}catch(e){}
}
try{
var db=await openHandleDB();
var stored=await new Promise(function(resolve,reject){
var tx=db.transaction('handles','readonly');
var req=tx.objectStore('handles').get('attachDir');
req.onsuccess=function(){ resolve(req.result); };
req.onerror=function(){ reject(req.error); };
});
try{ db.close(); }catch(e){}
if(stored){
dirHandle=stored;
try{
var p2=await dirHandle.queryPermission({mode:'readwrite'});
if(p2==='granted') return dirHandle;
}catch(e){}
}
}catch(e){}
var needErr=new Error('need-auth'); needErr.name='NeedAuth'; throw needErr;
}
function reselectAttachDir(){
dirHandle=null;
pickAttachDir();
}
async function listPhotoFiles(assetDir){
var out=[];
try{
var iter=assetDir.values();
while(true){
var res=await iter.next();
if(res.done) break;
var h=res.value;
if(h && h.kind==='file' && /^photo\d+\.(jpg|jpeg|png|webp|gif|bmp|jfif)$/i.test(h.name)) out.push(h.name);
}
}catch(e){}
return out;
}
function resolveImageExt(file){
  if(!file) return '';
  var parts=String(file.name||'').split('.');
  var ext=parts.length>1 ? parts.pop().toLowerCase() : '';
  if(['jpg','jpeg','png','webp','gif','bmp','jfif'].indexOf(ext)>=0) return ext==='jfif' ? 'jpg' : ext;
  var tp=String(file.type||'').toLowerCase();
  if(tp==='image/png') return 'png';
  if(tp==='image/webp') return 'webp';
  if(tp==='image/gif') return 'gif';
  if(tp==='image/bmp') return 'bmp';
  if(tp==='image/jpeg' || tp==='image/jpg') return 'jpg';
  return '';
}
function pickPhotoFile(msgEl, onFile){
var input=document.createElement('input');
input.type='file';
input.accept='.jpg,.jpeg,.png,.webp,.gif,.bmp,.jfif,image/*';
input.onchange=function(){
var file=input.files && input.files[0];
if(!file) return;
var ext=resolveImageExt(file);
if(!ext){ msgEl.textContent='只支持 jpg、png、webp、gif、bmp 照片，请先转换格式再上传'; showToast('不支持该图片格式'); return; }
onFile(file, ext);
};
input.click();
}
function pickPhotoFiles(msgEl, onFiles){
var input=document.createElement('input');
input.type='file';
input.accept='.jpg,.jpeg,.png,.webp,.gif,.bmp,.jfif,image/*';
input.multiple=true;
input.onchange=function(){
var files=input.files ? Array.prototype.slice.call(input.files) : [];
if(!files.length) return;
var ok=[];
for(var i=0;i<files.length;i++){
var ext=resolveImageExt(files[i]);
if(!ext){ msgEl.textContent='只支持 jpg、png、webp、gif、bmp 照片（不支持的文件已跳过）'; continue; }
ok.push({file:files[i], ext:ext});
}
if(!ok.length){ showToast('未选择受支持的图片格式'); return; }
onFiles(ok);
};
input.click();
}
function uploadPhoto(no){
var r=data.find(function(x){ return Number(x['序号'])===Number(no); });
if(!r) return;
var sn=String(r['SN号']||'').trim();
if(!sn){ document.getElementById('listMsg').textContent='请先给这条记录填 SN 号再上传照片'; return; }
pickPhotoFiles(document.getElementById('listMsg'), function(files){ doUploadPhotoBatch(r, sn, files); });
}
function uploadPhotoFromForm(){
var catVal=document.getElementById('inCat').value;
if(catVal==='__new__'){ catVal=document.getElementById('newInCat').value.trim(); }
var sn=document.getElementById('inSn').value.trim();
var msgEl=document.getElementById('formMsg');
if(!catVal){ msgEl.textContent='请先选类别再上传照片'; return; }
if(!sn){ msgEl.textContent='请先填 SN 号再上传照片'; return; }
pickPhotoFiles(msgEl, function(files){ doUploadPhotoBatch({类别:catVal, 序号:'', 使用人:formUserValue()}, sn, files, msgEl); });
}
function sanitizeFolderName(name){
var s=String(name==null?'':name).trim().replace(/[\/\\:\*\?\"\<\>\|]/g,'_');
return s || '其他';
}
function attachFolderName(sn, user){
var s=String(sn==null?'':sn).trim();
var u=String(user==null?'':user).trim();
if(!u) return sanitizeFolderName(s);
return sanitizeFolderName(u)+'_'+sanitizeFolderName(s);
}
function parseSnFromFolder(folder){
var s=String(folder==null?'':folder);
var i=s.lastIndexOf('_');
if(i>0 && i<s.length-1) return s.slice(i+1);
return s;
}
async function getAttachRootDir(create){
var rootDir=await ensureAttachDir();
if(rootDir.name==='附件') return rootDir;
return await rootDir.getDirectoryHandle('附件',{create:!!create});
}
async function getAssetDir(sn, cat, user, create){
var attachRoot=await getAttachRootDir(create);
var catDir=await attachRoot.getDirectoryHandle(sanitizeFolderName(cat),{create:!!create});
return await catDir.getDirectoryHandle(attachFolderName(sn, user),{create:!!create});
}
async function resolveAssetDir(sn, cat, user, create){
var attachRoot=await getAttachRootDir(create);
var catDir=await attachRoot.getDirectoryHandle(sanitizeFolderName(cat),{create:!!create});
var newName=attachFolderName(sn, user);
try{ return await catDir.getDirectoryHandle(newName,{create:false}); }catch(e){}
try{ return await catDir.getDirectoryHandle(sanitizeFolderName(sn),{create:false}); }catch(e){}
try{
var iter=catDir.values();
while(true){ var res=await iter.next(); if(res.done) break; var h=res.value; if(h && h.kind==='directory' && parseSnFromFolder(h.name)===String(sn).trim()) return await catDir.getDirectoryHandle(h.name,{create:false}); }
}catch(e){}
if(create) return await catDir.getDirectoryHandle(newName,{create:true});
return null;
}
async function getLegacyAssetDir(sn){
try{
var attachRoot=await getAttachRootDir(false);
return await attachRoot.getDirectoryHandle(sanitizeFolderName(sn),{create:false});
}catch(e){ return null; }
}
async function listHandlePhotosFromDir(assetDir){
if(!assetDir) return null;
var files=[];
try{
var iter=assetDir.values();
while(true){
var res=await iter.next();
if(res.done) break;
var h=res.value;
if(h && h.kind==='file' && /^photo\d+\.(jpg|jpeg|png|webp|gif|bmp|jfif)$/i.test(h.name)) files.push(h);
}
}catch(e){ return null; }
files.sort(function(a,b){
var ma=a.name.match(/^photo(\d+)\./i); var mb=b.name.match(/^photo(\d+)\./i);
return (ma?Number(ma[1]):0)-(mb?Number(mb[1]):0);
});
return files;
}
async function migrateLegacyPhotos(sn, cat, newAssetDir){
try{
var legacyDir=await getLegacyAssetDir(sn);
if(!legacyDir) return;
var legacyFiles=await listHandlePhotosFromDir(legacyDir);
if(!legacyFiles || !legacyFiles.length) return;
var newFiles=await listHandlePhotosFromDir(newAssetDir);
var maxN=0;
if(newFiles) newFiles.forEach(function(h){ var m=h.name.match(/^photo(\d+)\./i); if(m && Number(m[1])>maxN) maxN=Number(m[1]); });
var newEmpty=!newFiles || !newFiles.length;
legacyFiles.sort(function(a,b){
var ma=a.name.match(/^photo(\d+)\./i); var mb=b.name.match(/^photo(\d+)\./i);
return (ma?Number(ma[1]):0)-(mb?Number(mb[1]):0);
});
for(var i=0;i<legacyFiles.length;i++){
var oldName=legacyFiles[i].name;
var oldSlotMatch=oldName.match(/^photo(\d+)\./i);
var oldSlot=oldSlotMatch ? Number(oldSlotMatch[1]) : 0;
var ext=oldName.split('.').pop().toLowerCase();
var newSlot=newEmpty ? oldSlot : (++maxN);
var newName='photo'+newSlot+'.'+ext;
var oldFh=await legacyDir.getFileHandle(oldName);
var oldFile=await oldFh.getFile();
var newFh=await newAssetDir.getFileHandle(newName,{create:true});
var w=await newFh.createWritable();
await w.write(oldFile);
await w.close();
try{ await legacyDir.removeEntry(oldName); }catch(e){}
}
try{
var attachRoot=await getAttachRootDir(false);
await attachRoot.removeEntry(sanitizeFolderName(sn),{recursive:true});
}catch(e){}
}catch(e){}
}
async function migrateCategoryOldPhotos(sn, cat, user, newAssetDir){
try{
var newName=attachFolderName(sn, user);
var attachRoot=await getAttachRootDir(false);
var catDir=await attachRoot.getDirectoryHandle(sanitizeFolderName(cat),{create:false});
var subs=[];
try{
var iter=catDir.values();
while(true){ var res=await iter.next(); if(res.done) break; if(res.value && res.value.kind==='directory') subs.push(res.value); }
}catch(e){ return; }
for(var si=0;si<subs.length;si++){
var sub=subs[si];
if(sub.name===newName) continue;
if(parseSnFromFolder(sub.name)!==String(sn).trim()) continue;
var oldDir=null;
try{ oldDir=await catDir.getDirectoryHandle(sub.name,{create:false}); }catch(e){ continue; }
var oldFiles=await listHandlePhotosFromDir(oldDir);
if(!oldFiles || !oldFiles.length) continue;
var newFiles=await listHandlePhotosFromDir(newAssetDir);
var maxN=0;
if(newFiles) newFiles.forEach(function(h){ var m=h.name.match(/^photo(\d+)\./i); if(m && Number(m[1])>maxN) maxN=Number(m[1]); });
var newEmpty=!newFiles || !newFiles.length;
for(var i=0;i<oldFiles.length;i++){
var oldName=oldFiles[i].name;
var oldSlotMatch=oldName.match(/^photo(\d+)\./i);
var oldSlot=oldSlotMatch ? Number(oldSlotMatch[1]) : 0;
var ext=oldName.split('.').pop().toLowerCase();
var newSlot=newEmpty ? oldSlot : (++maxN);
var newName2='photo'+newSlot+'.'+ext;
var oldFh=await oldDir.getFileHandle(oldName);
var oldFile=await oldFh.getFile();
var newFh=await newAssetDir.getFileHandle(newName2,{create:true});
var w=await newFh.createWritable();
await w.write(oldFile);
await w.close();
}
try{ await catDir.removeEntry(sub.name,{recursive:true}); }catch(e){}
}
}catch(e){}
}
async function deleteSlotFiles(assetDir, slot){
var names=await listPhotoFiles(assetDir);
var re=new RegExp('^photo'+slot+'\\.(jpg|jpeg|png|webp|gif|bmp|jfif)$','i');
for(var i=0;i<names.length;i++){ if(re.test(names[i])){ try{ await assetDir.removeEntry(names[i]); }catch(e){} } }
}
function showBusy(msgEl, text){
if(!msgEl) return null;
msgEl.innerHTML='';
var span=document.createElement('span'); span.textContent=text;
var prog=document.createElement('progress');
msgEl.appendChild(span); msgEl.appendChild(document.createTextNode(' ')); msgEl.appendChild(prog);
return prog;
}
async function writeFileChunks(fh, file, msgEl, label){
var writer=await fh.createWritable();
try{
var total=file.size;
var chunkSize=256*1024;
var prog=null, pctEl=null;
if(msgEl){
msgEl.innerHTML='';
var span=document.createElement('span'); span.textContent=label;
prog=document.createElement('progress'); prog.max=100; prog.value=0;
pctEl=document.createElement('span'); pctEl.textContent=' 0%';
msgEl.appendChild(span); msgEl.appendChild(document.createTextNode(' ')); msgEl.appendChild(prog); msgEl.appendChild(pctEl);
}
if(total===0){
await writer.write(new Uint8Array(0));
}else if(total<=16*1024*1024){
var fullBuf=await file.arrayBuffer();
await writer.write(fullBuf);
if(prog) prog.value=100;
if(pctEl) pctEl.textContent=' 100%';
}else{
var written=0;
for(var offset=0;offset<total;offset+=chunkSize){
var chunk=file.slice(offset, Math.min(offset+chunkSize, total));
var buf=await chunk.arrayBuffer();
await writer.write(buf);
written+=buf.byteLength;
var pct=Math.round(written/total*100);
if(prog) prog.value=pct;
if(pctEl) pctEl.textContent=' '+pct+'%';
}
}
await writer.close();
}catch(e){
try{ await writer.abort(); }catch(_){}
throw e;
}
}
async function doUploadPhoto(r, sn, file, ext, msgElOverride){
var msgEl=msgElOverride || document.getElementById('listMsg');
try{
if(!window.showDirectoryPicker && !dirHandle){ msgEl.textContent='请用 Chrome 或 Edge 打开本页再上传照片（查看照片不受影响）'; return; }
showBusy(msgEl, '正在准备上传...');
var assetDir=await getAssetDir(sn, r['类别'], r['使用人'], true);
await migrateLegacyPhotos(sn, r['类别'], assetDir);
await migrateCategoryOldPhotos(sn, r['类别'], r['使用人'], assetDir);
var existing=await listPhotoFiles(assetDir);
var isMonitor=r['类别']==='显示器';
var fileName='';
if(isMonitor){
if(existing.length){
if(!(await confirmAsync('覆盖显示器照片', '这台显示器已有 1 张照片，上传后会覆盖原图，确定继续上传吗？', '确认覆盖原图', true))) return;
for(var k=0;k<existing.length;k++){ try{ await assetDir.removeEntry(existing[k]); }catch(e){} }
}
fileName='photo1.'+ext;
}else{
var maxN=0;
existing.forEach(function(n){ var m=n.match(/^photo(\d+)\./i); if(m && Number(m[1])>maxN) maxN=Number(m[1]); });
if(maxN>=10){ msgEl.textContent='这台已传满 10 张照片，先在资源管理器里删掉旧照片再传'; return; }
fileName='photo'+(maxN+1)+'.'+ext;
}
var fh=await assetDir.getFileHandle(fileName,{create:true});
try{ await writeFileChunks(fh, file, msgEl, '正在上传照片...'); }catch(e){ try{ await assetDir.removeEntry(fileName); }catch(_){} throw e; }
var newListAfterUpload=await listPhotoFiles(assetDir);
var uploadKey=attachCountKey(r['类别'], sn);
if(newListAfterUpload.length) attachCounts[uploadKey]=newListAfterUpload.length; else delete attachCounts[uploadKey];
if(r['序号']){ msgEl.textContent='已上传照片：序号 '+r['序号']+'（'+sn+'），已存入 附件/'+r['类别']+'/'+attachFolderName(sn, r['使用人'])+'，点 SN 旁照片徽章即可高清看图'; renderList(); }
else { msgEl.textContent='已上传照片（'+sn+'），已存入 附件/'+r['类别']+'/'+attachFolderName(sn, r['使用人'])+'，保存记录后到列表点照片徽章即可查看'; }
}catch(e){
if(e && e.name==='AbortError') return;
if(e && e.name==='NeedAuth'){
if(!window.showDirectoryPicker){ msgEl.textContent='请用 Chrome 或 Edge 打开本页再上传照片（查看照片不受影响）'; }
else { msgEl.textContent='请先点“授权附件文件夹”，选一次台账文件夹，再回来上传照片'; showToast('请先点击「附件与照片 → 授权附件文件夹」后再上传'); }
return;
}
msgEl.textContent='上传失败：'+(e && e.message ? e.message : '请确认已选台账文件夹并重试');
}
}
async function doUploadPhotoBatch(r, sn, files, msgElOverride){
var msgEl=msgElOverride || document.getElementById('listMsg');
if(!files || !files.length) return;
var isMonitor=r['类别']==='显示器';
if(isMonitor && files.length>1){ files=files.slice(0,1); }
var diskOk=false;
var diskErrMsg='';
var uploaded=0, skipped=0;
// 1. 若支持且已授权本地目录，优先写入磁盘 附件/ 目录
if(window.showDirectoryPicker){
  try{
    showBusy(msgEl, '正在准备上传...');
    var assetDir=await getAssetDir(sn, r['类别'], r['使用人'], true);
    await migrateLegacyPhotos(sn, r['类别'], assetDir);
    await migrateCategoryOldPhotos(sn, r['类别'], r['使用人'], assetDir);
    var existing=await listPhotoFiles(assetDir);
    if(isMonitor && existing.length){
      if(!(await confirmAsync('覆盖显示器照片', '这台显示器已有 1 张照片，上传后会覆盖原图，确定继续上传吗？', '确认覆盖原图', true))) return;
      for(var k=0;k<existing.length;k++){ try{ await assetDir.removeEntry(existing[k]); }catch(e){} }
    }
    var maxN=0;
    existing.forEach(function(n){ var m=n.match(/^photo(\d+)\./i); if(m && Number(m[1])>maxN) maxN=Number(m[1]); });
    if(isMonitor) maxN=0;
    for(var i=0;i<files.length;i++){
      if(!isMonitor && maxN>=10){ skipped=files.length-i; break; }
      var slotNum=isMonitor ? 1 : (maxN+1);
      var fileName='photo'+slotNum+'.'+files[i].ext;
      var fh=await assetDir.getFileHandle(fileName,{create:true});
      try{
        await writeFileChunks(fh, files[i].file, msgEl, '正在上传第 '+(i+1)+' / '+files.length+' 张...');
        // 同步缓存到浏览器本地存储，保证在 Windows VM / Edge 下立即看图 100% 可打开
        if(typeof savePhotoToLocalStore==='function'){
          try{ await savePhotoToLocalStore(r['类别'], sn, slotNum, files[i].file, files[i].ext); }catch(_e){}
        }
        uploaded++;
        if(!isMonitor) maxN++;
      }catch(e){
        try{ await assetDir.removeEntry(fileName); }catch(_){}
        if(e && e.name==='AbortError') return;
        diskErrMsg = (e && e.message) ? e.message : String(e || '写入失败');
      }
    }
    if(uploaded > 0){
      diskOk = true;
      var newListAfterUpload=await listPhotoFiles(assetDir);
      var uploadKey=attachCountKey(r['类别'], sn);
      if(newListAfterUpload.length) attachCounts[uploadKey]=newListAfterUpload.length; else delete attachCounts[uploadKey];
      var tail='';
      if(isMonitor && files.length===1 && uploaded===1){ tail='（显示器只留 1 张）'; }
      if(skipped){ tail+='，已满 10 张，跳过 '+skipped+' 张'; }
      if(r['序号']){ msgEl.textContent='已上传 '+uploaded+' 张照片：序号 '+r['序号']+'（'+sn+'），已存入 附件/'+r['类别']+'/'+attachFolderName(sn, r['使用人'])+tail+'，点 SN 旁照片徽章即可高清看图'; renderList(); showToast('已上传 '+uploaded+' 张照片，点击照片徽章查看'); }
      else { msgEl.textContent='已上传 '+uploaded+' 张照片（'+sn+'）'+tail+'，保存记录后到列表点照片徽章即可查看'; showToast('已上传 '+uploaded+' 张照片'); }
      return;
    }
  }catch(e){
    if(e && e.name==='AbortError') return;
    diskErrMsg = (e && e.name==='NeedAuth') ? '未授权附件文件夹' : ((e && e.message) ? e.message : String(e || ''));
  }
}
// 2. Safari 或未授权/虚拟机共享目录不可写时：自动降级保存到浏览器本地 IndexedDB（确保上传与看图立即可用）
if(!diskOk && typeof savePhotosBatchToLocalStore==='function'){
  try{
    showBusy(msgEl, '正在保存到浏览器本地照片库...');
    var localRes = await savePhotosBatchToLocalStore(r, sn, files, isMonitor);
    if(localRes && localRes.cancelled) return;
    var cnt = (localRes && localRes.uploaded) ? localRes.uploaded : 0;
    if(cnt > 0){
      var reasonTip = !window.showDirectoryPicker
        ? '（Safari 浏览器本地存储模式，刷新不丢失，灯箱内可下载原图）'
        : (diskErrMsg ? ('（磁盘写入未就绪：' + diskErrMsg + '，已自动存入浏览器本地库，点照片徽章即可看图）') : '（已存入浏览器本地照片库，点照片徽章即可看图）');
      if(r['序号']){ msgEl.textContent='已上传 '+cnt+' 张照片：序号 '+r['序号']+'（'+sn+'）'+reasonTip; renderList(); }
      else { msgEl.textContent='已上传 '+cnt+' 张照片（'+sn+'）'+reasonTip; }
      showToast('已保存 '+cnt+' 张照片，点击照片徽章即可高清看图');
      return;
    }
  }catch(e2){
    msgEl.textContent='保存照片失败：'+(e2 && e2.message ? e2.message : '请检查浏览器存储空间');
    showToast('保存照片失败');
    return;
  }
}
msgEl.textContent='上传失败：'+(diskErrMsg || '请先授权附件文件夹后重试');
}
function reloadAttachments(detailRow){
var box=detailRow.querySelector('.attach-box');
if(box){ revokeViewerUrls(box); box._viewerFiles=null; box._viewerIdx=0; box._viewerUrls={}; box.removeAttribute('data-loaded'); }
loadAttachments(detailRow);
}
function replacePhoto(sn, slot, detailRow, baseCat){
var msgEl=document.getElementById('listMsg');
pickPhotoFile(msgEl, function(file, ext){
(async function(){
try{
var assetDir=baseCat ? await resolveAssetDir(sn, baseCat, detailRow.getAttribute('data-user')||'', true) : await getLegacyAssetDir(sn);
if(!assetDir){ msgEl.textContent='照片已不存在，请重新上传'; return; }
await deleteSlotFiles(assetDir, slot);
var fh=await assetDir.getFileHandle('photo'+slot+'.'+ext,{create:true});
await writeFileChunks(fh, file, msgEl, '正在替换照片...');
msgEl.textContent='已替换照片：'+sn+' 第 '+slot+' 张';
reloadAttachments(detailRow);
}catch(e){
if(e && e.name==='AbortError') return;
if(e && e.name==='NeedAuth'){ msgEl.textContent='请先点工具栏的“授权附件文件夹”，选一次台账文件夹，再回来替换照片'; return; }
msgEl.textContent='替换失败：'+(e && e.message ? e.message : '请确认已选台账文件夹并重试');
}
})();
});
}
function deletePhoto(sn, slot, detailRow, baseCat){
showConfirmModal('确认删除附件照片', '确定删除设备「'+sn+'」的第 '+slot+' 张附件照片吗？此操作将直接删除本地图片文件且不可恢复。', '确认删除照片', function(){
var msgEl=document.getElementById('listMsg');
(async function(){
try{
var assetDir=baseCat ? await resolveAssetDir(sn, baseCat, detailRow.getAttribute('data-user')||'', true) : await getLegacyAssetDir(sn);
if(!assetDir){ msgEl.textContent='照片已不存在'; reloadAttachments(detailRow); return; }
showBusy(msgEl, '正在删除照片...');
await deleteSlotFiles(assetDir, slot);
var remainingAfterDelete=await listPhotoFiles(assetDir);
var detailCat=detailRow.getAttribute('data-cat')||'';
var deleteKey=attachCountKey(detailCat, sn);
delete attachCounts[deleteKey]; delete attachCounts[attachCountKey('', sn)];
if(remainingAfterDelete.length) attachCounts[deleteKey]=remainingAfterDelete.length;
updateListMarkerForDetail(detailRow, sn, detailCat, remainingAfterDelete.length);
msgEl.textContent='已删除照片：'+sn+' 第 '+slot+' 张';
reloadAttachments(detailRow);
}catch(e){
if(e && e.name==='AbortError') return;
if(e && e.name==='NeedAuth'){ msgEl.textContent='请先点工具栏的“授权附件文件夹”，选一次台账文件夹，再回来删除照片'; return; }
msgEl.textContent='删除失败：'+(e && e.message ? e.message : '请确认已选台账文件夹并重试');
}
})();
}, true);
}
function attachButtons(item, sn, slot, detailRow, baseCat){
var btnWrap=document.createElement('div');
btnWrap.className='no-print';
var btnRep=document.createElement('button'); btnRep.textContent='替换';
btnRep.onclick=function(){ replacePhoto(sn, slot, detailRow, baseCat); };
var btnDel=document.createElement('button'); btnDel.textContent='删除';
btnDel.onclick=function(){ deletePhoto(sn, slot, detailRow, baseCat); };
btnWrap.appendChild(btnRep); btnWrap.appendChild(btnDel); item.appendChild(btnWrap);
}
function discoverPathPhotos(sn, cat, prefix, baseCat, folderName){
var folder=folderName || sanitizeFolderName(sn);
var max=(cat==='显示器') ? 1 : 10;
var exts=['jpg','png','jpeg','webp'];
var jobs=[];
for(var i=1;i<=max;i++){
(function(slot){
jobs.push(new Promise(function(resolve){
var extIdx=0;
var img=new Image();
img.onload=function(){ resolve({slot:slot, url:img.src, baseCat:baseCat}); };
img.onerror=function(){
if(extIdx>=exts.length){ resolve(null); return; }
var ext=exts[extIdx++];
img.src=prefix+'/'+encodeURIComponent(folder)+'/photo'+slot+'.'+ext;
};
var first=exts[extIdx++];
img.src=prefix+'/'+encodeURIComponent(folder)+'/photo'+slot+'.'+first;
}));
})(i);
}
return Promise.all(jobs).then(function(list){ return list.filter(function(x){ return !!x; }).sort(function(a,b){ return a.slot-b.slot; }); });
}
function revokeViewerUrls(box){
if(!box || !box._viewerUrls) return;
Object.keys(box._viewerUrls).forEach(function(k){ try{ URL.revokeObjectURL(box._viewerUrls[k]); }catch(e){} });
box._viewerUrls={};
}
async function renderViewerPhoto(detailRow){
var box=detailRow.querySelector('.attach-box'); if(!box) return;
var files=box._viewerFiles||[];
var sn=detailRow.getAttribute('data-sn')||'';
var noAttr=detailRow.getAttribute('data-no')||'';
var rowNo=noAttr ? Number(noAttr) : 0;
if(!rowNo && sn){
  var mRow=(data||[]).find(function(x){ return String(x['SN号']||'').trim()===sn; });
  if(mRow) rowNo=Number(mRow['序号']);
}
if(!files.length){
  box.innerHTML='<span style="color:var(--text-muted);font-size:12.5px">暂无附件照片</span>'+(rowNo ? ' <button type="button" class="attach-strip-act" style="margin-left:6px" onclick="uploadPhoto('+rowNo+')">＋ 上传照片</button>' : '');
  return;
}
var token=(box._viewerToken||0)+1; box._viewerToken=token;
box.innerHTML='';
var strip=document.createElement('div'); strip.className='attach-strip';
var label=document.createElement('span'); label.style.fontSize='12px'; label.style.color='var(--text-muted)'; label.textContent='附件照片（'+files.length+' 张，点击放大）：';
strip.appendChild(label);
box.appendChild(strip);
for(var i=0;i<files.length;i++){
  (function(idx, item){
    var btn=document.createElement('button');
    btn.type='button';
    btn.className='attach-thumb-btn';
    btn.title='点击打开高清灯箱查看第 '+(idx+1)+' 张';
    btn.onclick=function(){ if(rowNo) openPhotoLightbox(rowNo, idx); };
    var img=document.createElement('img');
    img.alt='照片'+(idx+1);
    var badge=document.createElement('span');
    badge.className='attach-thumb-idx';
    badge.textContent=String(idx+1);
    btn.appendChild(img);
    btn.appendChild(badge);
    strip.appendChild(btn);
    (async function(){
      try{
        var url='';
        if(item.dataUrl){ url=item.dataUrl; }
        else if(item.url){ url=item.url; }
        else if(box._viewerUrls && box._viewerUrls[item.slot]){ url=box._viewerUrls[item.slot]; }
        else if(item.file){
          url=await fileToDataUrl(item.file);
        }
        else if(item.fh){
          var file=await item.fh.getFile();
          url=await fileToDataUrl(file);
        }
        if(box._viewerToken!==token) return;
        if(url) img.src=url;
      }catch(e){}
    })();
  })(i, files[i]);
}
if(rowNo){
  var openBtn=document.createElement('button');
  openBtn.type='button';
  openBtn.className='attach-strip-act no-print';
  openBtn.textContent='灯箱查看大图';
  openBtn.onclick=function(){ openPhotoLightbox(rowNo, 0); };
  strip.appendChild(openBtn);
  var upBtn=document.createElement('button');
  upBtn.type='button';
  upBtn.className='attach-strip-act no-print';
  upBtn.textContent='＋ 上传';
  upBtn.onclick=function(){ uploadPhoto(rowNo); };
  strip.appendChild(upBtn);
}
}
async function loadAttachments(detailRow){
var box=detailRow.querySelector('.attach-box');
if(!box || box.getAttribute('data-loaded')) return;
box.setAttribute('data-loaded','1');
revokeViewerUrls(box);
var sn=detailRow.getAttribute('data-sn')||'';
var cat=detailRow.getAttribute('data-cat')||'';
var user=detailRow.getAttribute('data-user')||'';
if(!sn){ box.textContent='暂无附件照片'; return; }
if(typeof resolveRowPhotoFiles==='function'){
  var res=await resolveRowPhotoFiles({'SN号':sn, '类别':cat, '使用人':user});
  if(res && res.status==='ok' && res.files && res.files.length){
    box._viewerFiles=res.files; box._viewerIdx=0; box._viewerUrls={};
    await renderViewerPhoto(detailRow);
    return;
  }
  if(res && res.status==='need_auth'){
    box.innerHTML = '<span style="color:var(--text-muted)">附件文件夹权限尚未恢复，点右侧按钮一键恢复并显示照片：</span><button class="btn-inline-auth" onclick="restoreAttachAndReload(this)">恢复附件权限并显示照片</button>';
    return;
  }
}
box._viewerFiles=[];
await renderViewerPhoto(detailRow);
}
function restoreAttachAndReload(btnEl){
  var detailRow = btnEl ? btnEl.closest('.detail-row') : null;
  pickAttachDir(false).then(function(ok){
    if(ok && detailRow){
      reloadAttachments(detailRow);
    }
  });
}
var attachCounts={};
var attachScanned=false;
function attachCountKey(cat, sn){ return sanitizeFolderName(cat).toLowerCase()+'|'+sanitizeFolderName(sn).toLowerCase(); }
function getAttachCountForRow(cat, sn){
return attachCounts[attachCountKey(cat, sn)] || attachCounts[attachCountKey('', sn)] || 0;
}
var PHOTO_PILL_SVG = '<svg class="photo-pill-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>';
function buildPhotoPillHtml(no, count){
  if(!count) return '';
  return '<button type="button" class="photo-pill no-print" title="点击高清看图（共 '+count+' 张，悬停可快速预览）" onclick="event.stopPropagation();hidePhotoHoverPreview();openPhotoLightbox('+no+',0)" onmouseenter="schedulePhotoHoverPreview('+no+', this)" onmouseleave="hidePhotoHoverPreview()">'+PHOTO_PILL_SVG+'<span>'+count+'</span></button>';
}
function updateListMarkerForDetail(detailRow, sn, cat, count){
try{
var mainRow=detailRow.previousElementSibling;
if(!mainRow || !mainRow.cells || !mainRow.cells[7]) return;
var cell=mainRow.cells[7];
var noVal=detailRow.getAttribute('data-no') || (mainRow.querySelector('.row-check') ? mainRow.querySelector('.row-check').getAttribute('data-no') : '');
var snCopy='<span class="copyable sn-text" title="'+esc(sn)+'，点一下复制" data-copy="'+esc(sn)+'" onclick="copyText(this,\'SN号\')">'+esc(sn)+'</span>';
cell.innerHTML=count ? (snCopy + buildPhotoPillHtml(Number(noVal), count)) : snCopy;
}catch(e){}
}
async function scanAttachCounts(fromAuth){
var msgEl=document.getElementById('listMsg');
try{
if(!dirHandle){
  if(fromAuth){ msgEl.textContent='未选择附件文件夹'; return; }
  var pickedOk = await pickAttachDir(true);
  if(!pickedOk || !dirHandle) return;
}
var perm = 'prompt';
try{ perm = await dirHandle.queryPermission({mode:'readwrite'}); }catch(e){ perm='prompt'; }
if(perm!=='granted'){
  if(!fromAuth){
    try{ perm = await dirHandle.requestPermission({mode:'readwrite'}); }catch(e){ perm='denied'; }
  }
  if(perm!=='granted'){
    dirHandle = null;
    if(!fromAuth){
      var pickedOk2 = await pickAttachDir(true);
      if(!pickedOk2 || !dirHandle) return;
    } else {
      msgEl.textContent='未获得附件文件夹访问权限，请点「重新选择附件文件夹」'; return;
    }
  }
}
showBusy(msgEl, '正在扫描附件文件夹...');
var attachRoot;
try{ attachRoot=await getAttachRootDir(false); }catch(e){ attachCounts={}; attachScanned=true; msgEl.textContent='已刷新附件标记：附件文件夹里暂无照片'; renderList(); return; }
var newCounts={};
function addCount(cat, sn, n){ if(n>0) newCounts[attachCountKey(cat, sn)]=(newCounts[attachCountKey(cat, sn)]||0)+n; }
var rootEntries=[];
try{ var rit=attachRoot.values(); while(true){ var rr=await rit.next(); if(rr.done) break; rootEntries.push(rr.value); } }catch(e){}
for(var i=0;i<rootEntries.length;i++){
var entry=rootEntries[i];
if(!entry || entry.kind!=='directory') continue;
var subEntries=[];
try{ var sit=entry.values(); while(true){ var sr=await sit.next(); if(sr.done) break; subEntries.push(sr.value); } }catch(e){}
var hasSubDirs=subEntries.some(function(e){ return e.kind==='directory'; });
var hasPhotoFiles=subEntries.some(function(e){ return e.kind==='file' && /^photo\d+\.(jpg|jpeg|png|webp|gif|bmp|jfif)$/i.test(e.name); });
if(hasSubDirs && !hasPhotoFiles){
for(var j=0;j<subEntries.length;j++){
var sub=subEntries[j];
if(sub.kind!=='directory') continue;
var files=await listHandlePhotosFromDir(sub);
if(files && files.length) addCount(entry.name, parseSnFromFolder(sub.name), files.length);
}
}else if(hasPhotoFiles){
var legacyFiles=await listHandlePhotosFromDir(entry);
if(legacyFiles && legacyFiles.length){
var foundRow=null;
for(var k=0;k<data.length;k++){ if(String(data[k]['SN号']||'').trim()===entry.name){ foundRow=data[k]; break; } }
addCount(foundRow ? foundRow['类别'] : '', entry.name, legacyFiles.length);
}
}
}
attachCounts=newCounts;
if(typeof hydrateLocalPhotoCounts==='function'){ try{ await hydrateLocalPhotoCounts(); }catch(_e){} }
var withPhotos=Object.keys(attachCounts).length;
msgEl.textContent=withPhotos ? '已刷新附件标记：共 '+withPhotos+' 台有附件照片，点击 SN 旁照片徽章即可看图' : '已刷新附件标记：附件文件夹里暂无照片';
attachScanned=true; renderList();
}catch(e){
if(e && e.name==='NeedAuth'){ msgEl.textContent='请先点“授权附件文件夹”，选一次台账文件夹，再点“刷新附件标记”'; return; }
msgEl.textContent='刷新附件标记失败：'+(e && e.message ? e.message : '请确认已选台账文件夹并重试');
}
}
function fallbackCopy(v){ var t=document.createElement('textarea'); t.value=v; t.style.position='fixed'; t.style.opacity='0'; document.body.appendChild(t); t.select(); try{ document.execCommand('copy'); }catch(e){} document.body.removeChild(t); }
var _toastTimer=null;
function showToast(msg){
  var box=document.getElementById('globalToast');
  if(!box) return;
  box.textContent='✓ '+msg;
  box.style.display='flex';
  if(_toastTimer) clearTimeout(_toastTimer);
  _toastTimer=setTimeout(function(){ box.style.display='none'; }, 2400);
}
function copyText(el, label){
  var v=el.getAttribute('data-copy')||el.textContent;
  function done(){ showToast('已复制'+(label||'')+'：'+v); }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(v).then(done, function(){ fallbackCopy(v); done(); });
  } else {
    fallbackCopy(v); done();
  }
}
function toggleLongText(el){ el.classList.toggle('cut'); el.classList.toggle('full'); }
function renderList(){
if(typeof renderAssetTableHead==='function') renderAssetTableHead();
window._curAuditMaps = getAuditMaps();
var f=getFilters();
filtered=data.filter(function(r){ return matchRow(r, f);});
if(sortKey){
filtered.sort(function(a,b){
var av=a[sortKey]||'', bv=b[sortKey]||'';
if(av==='' && bv!=='') return 1;
if(bv==='' && av!=='') return -1;
if(sortKey==='序号'){ return (Number(av)-Number(bv))*sortDir; }
if(av===bv) return 0;
return (av<bv?-1:1)*sortDir;
});
}
document.getElementById('count').textContent='当前显示 '+filtered.length+' 条（共 '+data.length+' 条）';
var _inUse=filtered.filter(function(r){return r['状态']==='在用';}).length; var _idle=filtered.filter(function(r){return r['状态']==='闲置';}).length; var _blank=filtered.filter(function(r){return !String(r['使用人']||'').trim();}).length; var _leasedCnt=filtered.filter(function(r){return String(r['权属']||'').trim()==='租用';}).length; var _sum=document.getElementById('summary'); if(_sum){ _sum.innerHTML='<span>共 '+data.length+' 条</span><span>当前显示 '+filtered.length+' 条</span><span>在用 '+_inUse+' 条</span><span>闲置 '+_idle+' 条</span><span>使用人空缺 '+_blank+' 条</span>'+(isFeatureEnabled('leaseBilling') && _leasedCnt ? ('<span>租用 '+_leasedCnt+' 台</span>') : ''); }
var _pSize = (typeof getAssetPageSize==='function') ? getAssetPageSize() : 0;
var _totalPages = (_pSize > 0 && filtered.length > 0) ? Math.ceil(filtered.length / _pSize) : 1;
if(typeof assetCurrentPage === 'undefined') window.assetCurrentPage = 1;
if(assetCurrentPage > _totalPages) assetCurrentPage = _totalPages;
if(assetCurrentPage < 1) assetCurrentPage = 1;
var _pageRows = (_pSize > 0) ? filtered.slice((assetCurrentPage - 1) * _pSize, assetCurrentPage * _pSize) : filtered;
var tbody=document.getElementById('tbody'); var html='';
var _wWarnDays = getWarrantyWarnDays();
var _featWarrOn = isFeatureEnabled('warrantyBorrow');
var _featLeaseOn = isFeatureEnabled('leaseBilling');
var _customAssetFields = getCustomFields('asset');
var _totalColSpan = 21 + _customAssetFields.length;
_pageRows.forEach(function(r){
var st=r['状态']||''; var badge=st==='在用'?'badge-use':(st==='闲置'?'badge-idle':(st==='维修中'?'badge-repair':'badge'));
var userCell; if((r['使用人']||'')==='' && r['状态']==='闲置'){ userCell='<td style="color:var(--text-muted)">闲置</td>'; } else if((r['使用人']||'')===''){ userCell='<td class="blank-user"></td>'; } else { userCell='<td><span class="user-link" title="点击查看「'+esc(r['使用人'])+'」名下终端资产明细" onclick="openAssetUserProfile(\''+escJs(r['使用人'])+'\')">'+esc(r['使用人'])+'</span></td>'; }
var isCompCat=isComputerCategory(r['类别']);
var domVal=(r['域账号']||'').trim();
var compVal=(r['计算机名']||'').trim();
var locVal=(r['位置']||'').trim();
var macVal=(r['MAC地址']||'').trim();
var cpuVal=(r['CPU']||'').trim();
var diskVal=(r['硬盘']||'').trim();
var gpuVal=(r['显卡']||'').trim();
var memVal=(r['内存']||'').trim();
var warrVal=fmtDate(r['保修到期']);
var borrowVal=fmtDate(r['借用归还日']);
var domCell=!isCompCat ? '<td class="badge-plain">—</td>' : (domVal ? '<td><span class="copyable" title="点一下复制域账号" data-copy="'+esc(domVal)+'" onclick="copyText(this,\'域账号\')">'+esc(domVal)+'</span></td>' : '<td class="badge-plain">—</td>');
var compCell=!isCompCat ? '<td class="badge-plain">—</td>' : (compVal ? '<td><span class="copyable" title="点一下复制计算机名" data-copy="'+esc(compVal)+'" onclick="copyText(this,\'计算机名\')">'+esc(compVal)+'</span></td>' : '<td class="badge-plain">—</td>');
var locCell=locVal ? '<td style="white-space:nowrap">'+esc(locVal)+'</td>' : '<td class="badge-plain">—</td>';
var macCell=macVal ? '<td style="white-space:nowrap"><span class="copyable" title="点一下复制MAC地址" data-copy="'+esc(macVal)+'" onclick="copyText(this,\'MAC地址\')">'+esc(macVal)+'</span></td>' : '<td class="badge-plain">—</td>';
var warrTag='';
if(warrVal){
  var dw = daysUntilDateStr(warrVal);
  if(dw !== null && dw < 0) warrTag = '<span class="mini-tag err">已过保</span>';
  else if(dw !== null && _wWarnDays > 0 && dw <= _wWarnDays) warrTag = '<span class="mini-tag warn">剩'+dw+'天</span>';
}
var warrCell=warrVal ? '<td style="white-space:nowrap" class="mono-val">'+esc(warrVal)+warrTag+'</td>' : '<td class="badge-plain">—</td>';
var borrowTag='';
if(borrowVal && st!=='闲置' && st!=='退域'){
  var db = daysUntilDateStr(borrowVal);
  if(db !== null && db < 0) borrowTag = '<span class="mini-tag err">逾期'+Math.abs(db)+'天</span>';
  else if(db !== null && db <= 7) borrowTag = '<span class="mini-tag warn">'+(db===0?'今日归还':'剩'+db+'天')+'</span>';
}
var borrowCell=borrowVal ? '<td style="white-space:nowrap" class="mono-val">'+esc(borrowVal)+borrowTag+'</td>' : '<td class="badge-plain">—</td>';
var perfParts = [cpuVal, memVal, diskVal, gpuVal].filter(Boolean);
var perfText = perfParts.join(' / ');
var perfCell = perfText ? '<td style="max-width:170px"><span class="long-text cut" style="max-width:160px" title="'+esc(perfText)+'" onclick="toggleLongText(this)">'+esc(perfText)+'</span></td>' : '<td class="badge-plain">—</td>';
var leaseInfo = (typeof calcLeaseMetrics==='function') ? calcLeaseMetrics(r) : { isLeased: String(r['权属']||'').trim()==='租用' };
var leaseCell = '<td class="badge-plain">自有</td>';
var leaseDetailHtml = '';
if(leaseInfo.isLeased){
  var lCls = leaseInfo.isReturned ? 'returned' : (leaseInfo.expireState==='expired' ? 'err' : (leaseInfo.expireState==='soon' ? 'warn' : ''));
  var lStateTxt = leaseInfo.isReturned ? '已退租' : (leaseInfo.expireState==='expired' ? ('逾期'+Math.abs(leaseInfo.daysToExpire)+'天') : (leaseInfo.expireState==='soon' ? ('剩'+leaseInfo.daysToExpire+'天') : '在租'));
  var priceBrief = leaseInfo.unitPrice > 0 ? ('¥'+leaseInfo.unitPrice+'/'+leaseInfo.cycle.replace(/^按/,'')) : '未设单价';
  leaseCell = '<td style="white-space:nowrap"><span class="lease-badge '+lCls+'" title="'+esc((r['配置档位']||'')+' '+(r['租赁商']||'')+' 累计估算 ¥'+formatMoney(leaseInfo.totalFee))+'">'+esc(lStateTxt)+' · '+esc(priceBrief)+'</span></td>';
  leaseDetailHtml = '<div class="history-box" style="margin-top:6px"><b>租赁计费：</b><span class="lease-badge '+lCls+'" style="margin-right:6px">'+esc(lStateTxt)+'</span>'
    + (r['租赁商'] ? ('租赁商：<b>'+esc(r['租赁商'])+'</b> &nbsp;|&nbsp; ') : '')
    + (r['配置档位'] ? ('档位：<b>'+esc(r['配置档位'])+'</b> &nbsp;|&nbsp; ') : '')
    + '单价：<b>¥'+formatMoney(leaseInfo.unitPrice)+' / '+esc(leaseInfo.cycle)+'</b>'
    + (leaseInfo.startDate ? (' &nbsp;|&nbsp; 租期：<b>'+esc(leaseInfo.startDate)+' → '+esc(leaseInfo.isReturned ? (leaseInfo.endDate+'（已退租）') : (leaseInfo.dueDate||'未设到期日'))+'</b>') : '')
    + ' &nbsp;|&nbsp; 已租：<b>'+esc(leaseInfo.durationLabel)+'</b> &nbsp;|&nbsp; 累计估算：<b class="money-val">¥'+formatMoney(leaseInfo.totalFee)+'</b></div>';
}
var customCells = '';
var customDetailParts = [];
_customAssetFields.forEach(function(cf){
  var cv = (cf.type==='date') ? fmtDate(r[cf.name]) : String(r[cf.name]||'').trim();
  if(cv){
    customCells += '<td style="max-width:150px"><span class="long-text cut" style="max-width:140px" title="'+esc(cv)+'" onclick="toggleLongText(this)">'+esc(cv)+'</span></td>';
    customDetailParts.push(esc(cf.name)+'：<b>'+esc(cv)+'</b>');
  } else {
    customCells += '<td class="badge-plain">—</td>';
  }
});
var compCopy=compVal ? '<span class="copyable" title="点一下复制计算机名" data-copy="'+esc(compVal)+'" onclick="copyText(this,\'计算机名\')">'+esc(compVal)+'</span>' : '无';
var macCopy=macVal ? '<span class="copyable" title="点一下复制MAC地址" data-copy="'+esc(macVal)+'" onclick="copyText(this,\'MAC地址\')">'+esc(macVal)+'</span>' : '无';
var perfDetailExtra = (cpuVal?(' &nbsp;|&nbsp; CPU：<b>'+esc(cpuVal)+'</b>'):'')+(diskVal?(' &nbsp;|&nbsp; 硬盘：<b>'+esc(diskVal)+'</b>'):'')+(gpuVal?(' &nbsp;|&nbsp; 显卡：<b>'+esc(gpuVal)+'</b>'):'');
var extraDetail=' &nbsp;|&nbsp; 位置：<b>'+esc(locVal||'无')+'</b>'+(macVal ? (' &nbsp;|&nbsp; MAC：'+macCopy) : '')+(_featWarrOn && warrVal ? (' &nbsp;|&nbsp; 保修到期：<b>'+esc(warrVal)+'</b>'+warrTag) : '')+(_featWarrOn && borrowVal ? (' &nbsp;|&nbsp; 借用归还：<b>'+esc(borrowVal)+'</b>'+borrowTag) : '')+(customDetailParts.length ? (' &nbsp;|&nbsp; '+customDetailParts.join(' &nbsp;|&nbsp; ')) : '');
var detail=!isCompCat ? (esc(r['类别']||'外设')+'无系统/内存参数'+extraDetail) : ('系统：<b>'+esc(r['系统']||'无')+'</b> &nbsp;|&nbsp; 版本：<b>'+esc(r['版本']||'无')+'</b> &nbsp;|&nbsp; 内存：<b>'+esc(r['内存']||'无')+'</b>'+perfDetailExtra+' &nbsp;|&nbsp; 域账号：'+esc(domVal||'无')+' &nbsp;|&nbsp; 计算机名：'+compCopy+extraDetail);
var photoCount=getAttachCountForRow(r['类别'], r['SN号']);
var snCopy='<span class="copyable sn-text" title="'+esc(r['SN号'])+'，点一下复制" data-copy="'+esc(r['SN号'])+'" onclick="copyText(this,\'SN号\')">'+esc(r['SN号'])+'</span>';
var snCell='<td style="white-space:nowrap">'+snCopy+buildPhotoPillHtml(r['序号'], photoCount)+'</td>';
var _model=(r['型号']||'');
var modelCell=_model.length>14?'<td style="max-width:130px"><span class="long-text cut" style="max-width:110px" title="'+esc(_model)+'" onclick="toggleLongText(this)">'+esc(_model)+'</span></td>':'<td style="max-width:130px;white-space:nowrap">'+esc(_model)+'</td>';
var _note=(r['备注']||'');
var noteCell=_note?'<td><span class="long-text cut" title="'+esc(_note)+'" onclick="toggleLongText(this)">'+esc(_note)+'</span></td>':'<td></td>';
var _yr=String(r['出厂日期']||'').slice(0,4);
var _ageMark='';
var _repY = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG.replaceYears!=null) ? Number(TEXT_CONFIG.replaceYears) : 5;
if(_repY > 0 && r['状态']==='在用' && /^\d{4}$/.test(_yr)){ var _age=new Date().getFullYear()-Number(_yr); if(_age>=_repY){ _ageMark=' <span title="在用满 '+_repY+' 年，达到换机年限" style="color:var(--danger);font-weight:700">'+_repY+'年+</span>'; } }
var _dateVal=fmtDate(r['出厂日期']);
var _dateCell='<td style="white-space:nowrap">'+(_dateVal?esc(_dateVal):'<span style="color:var(--text-muted)">缺日期</span>')+_ageMark+'</td>';
html+='<tr><td class="no-print"><input type="checkbox" class="row-check" data-no="'+r['序号']+'" onchange="updateBatchBar()"></td><td class="detail-toggle no-print" title="展开查看性能配置、租赁信息、维修记录、自定义字段与附件照片">+</td><td>'+esc(r['序号'])+'</td><td>'+esc(r['类别'])+'</td><td>'+esc(r['机构'])+'</td><td>'+esc(r['品牌'])+'</td>'+modelCell+snCell+userCell+domCell+compCell+'<td><span class="'+badge+'">'+esc(st)+'</span></td>'+_dateCell+noteCell+locCell+macCell+warrCell+borrowCell+perfCell+leaseCell+customCells+'<td class="op no-print"><button onclick="openQuickEditDrawer('+r['序号']+')" title="右侧抽屉快速编辑">修改</button><button type="button" class="op-more" onclick="openRowActionMenu('+r['序号']+', this, event)" title="更多操作（完整编辑 / 退租 / 照片 / 复制 / 删除）" aria-label="更多操作">···</button></td></tr>';
var _hist=(r['流转记录']||'').trim();
var histHtml=_hist ? '<div class="history-box"><b>流转记录：</b>'+esc(_hist)+'</div>' : '';
var _rep=(r['维修记录']||'').trim();
var repHtml=_rep ? '<div class="history-box" style="margin-top:6px"><b>维修记录：</b>'+esc(_rep)+'</div>' : '';
html+='<tr class="detail-row" style="display:none" data-no="'+r['序号']+'" data-sn="'+esc(r['SN号'])+'" data-cat="'+esc(r['类别'])+'" data-user="'+esc(r['使用人'])+'"><td colspan="'+_totalColSpan+'"><div class="detail-box">'+detail+'</div>'+(_featLeaseOn ? leaseDetailHtml : '')+histHtml+repHtml+'<div class="attach-box"></div></td></tr>';
});
tbody.innerHTML=html || (typeof renderEmptyStateHtml==='function'
  ? renderEmptyStateHtml(_totalColSpan, data.length ? '没有符合当前筛选条件的设备' : '还没有加载终端资产数据', data.length ? '尝试清空筛选条件，或切换底部的快捷视图胶囊。' : '点击「一键加载文件夹」载入本地台账，或点「体验演示沙箱」零门槛预览全套功能。', data.length
      ? [{label:'清空全部筛选', cls:'primary', act:'clearFilters()'}]
      : [{label:'一键加载文件夹', cls:'primary', act:'mountWorkspaceDir()'}, {label:'体验演示沙箱', cls:'secondary', act:'loadFullDemoSandbox()'}, {label:'从 Excel 粘贴导入', cls:'secondary', act:'openExcelPasteImportModal()'}, {label:'＋ 新增录入', cls:'secondary', act:'goAdd()'}])
  : '<tr><td colspan="'+_totalColSpan+'" style="text-align:center;padding:24px;color:var(--text-muted)">还没有数据，请先点左上角「打开数据文件」，选同文件夹的资产 CSV。</td></tr>');
if(typeof renderAssetPagerBar==='function') renderAssetPagerBar(filtered.length, _pSize, assetCurrentPage, _totalPages);
try{ document.querySelectorAll('#tab-list thead th[data-sort]').forEach(function(th){ var k=th.getAttribute('data-sort'); var baseLbl=th.getAttribute('data-label') || getFieldLabel('asset', k); th.textContent = baseLbl + (sortKey===k ? (sortDir===1?' ▲':' ▼') : ''); }); }catch(e){}
if(typeof renderAssetFilterChips==='function') renderAssetFilterChips();
if(typeof renderSavedViewsBar==='function') renderSavedViewsBar();
updateBatchBar();
}
function showTab(id){
document.querySelectorAll('.tab').forEach(function(el){ el.style.display='none';});
var target=document.getElementById(id); if(target) target.style.display='block';
document.querySelectorAll('#tabs button').forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-tab')===id);});
if(id==='tab-list') renderList();
if(id==='tab-drive') renderDriveList();
if(id==='tab-rack' && typeof renderRackAll==='function') renderRackAll();
if(id==='tab-inventory' && typeof renderInventory==='function') renderInventory();
if(id==='tab-lease' && typeof renderLeasePage==='function') renderLeasePage();
if(id==='tab-finance' && typeof renderFinancePage==='function') renderFinancePage();
if(id==='tab-ops' && typeof renderOpsList==='function') renderOpsList();
if(id==='tab-ipam' && typeof renderIpamPage==='function') renderIpamPage();
}
function clearFilters(){ window._svOverAgeOnly = false; window._activeSavedViewId = 'builtin_all'; ['fQuickKw','fAuditMode','fOwnership','fCat','fInst','fBrand','fStatus','fModel','fSys','fVer','fYear','fUser','fSn','fComp','fNote'].forEach(function(id){ var el=document.getElementById(id); if(el) el.value='';}); updateModelOptions(); renderList();}
function toggleCategoryFields(){
var catVal=document.getElementById('inCat').value; if(catVal==='__new__'){ var ni=document.getElementById('newInCat'); if(ni) catVal=ni.value.trim(); }
var showCompFields = isComputerCategory(catVal);
[['inDomain','域账号'],['inComp','计算机名'],['inSys','系统'],['inVer','版本'],['inMem','内存'],['inCpu','CPU'],['inDisk','硬盘'],['inGpu','显卡']].forEach(function(pair){
var el=document.getElementById(pair[0]);
if(el && el.parentNode) el.parentNode.style.display = (showCompFields && !isFieldDisabled('asset', pair[1])) ? '' : 'none';
});
var macEl = document.getElementById('inMac');
if(macEl && macEl.parentNode) macEl.parentNode.style.display = (catVal==='显示器' || isFieldDisabled('asset','MAC地址')) ? 'none' : '';
}
var _returnToInvAfterForm = false;
var _assetFormDirty = false;
function goAdd(){
_returnToInvAfterForm = false;
document.getElementById('formTitle').textContent='新增录入';
document.getElementById('editNo').value='';
if(typeof populateLeaseTierSelects==='function') populateLeaseTierSelects();
if(typeof renderDynamicCustomFieldsForm==='function') renderDynamicCustomFieldsForm('asset');
resetFormFields(); toggleCategoryFields(); _assetFormDirty = false; showTab('tab-add');
var snEl = document.getElementById('inSn'); if(snEl) setTimeout(function(){ snEl.focus(); }, 50);
if(!data.length){ document.getElementById('formMsg').textContent='未打开数据文件，先打开数据文件再保存更稳妥。'; }
}
function resetFormFields(){
  ['inCat','inInst','inBrand','inModel','inSn','inUser','inDomain','inComp','inLoc','inDate','inStatus','inSys','inVer','inMem','inCpu','inDisk','inGpu','inMac','inWarranty','inBorrowDue','inVendor','inLeaseTier','inLeasePrice','inLeaseStart','inLeaseDue','inLeaseEnd','inFinAssetNo','inFinCost','inFinDate','inFinSupplier','inFinYears','inFinResidual','inNote','inHistory','inRepairLog','inRepairDesc','inRepairCost'].forEach(function(id){ var el=document.getElementById(id); if(el) el.value='';});
  if(document.getElementById('inRepairDate') && typeof todayYmdLocal==='function') document.getElementById('inRepairDate').value = todayYmdLocal();
  document.getElementById('inStatus').value='在用';
  document.getElementById('inSys').value='Windows 11';
  var ownEl=document.getElementById('inOwnership'); if(ownEl) ownEl.value='自有';
  var cycEl=document.getElementById('inLeaseCycle'); if(cycEl) cycEl.value='按月';
  if(typeof toggleAssetLeaseFields==='function') toggleAssetLeaseFields();
  if(typeof resetDynamicCustomFieldsForm==='function') resetDynamicCustomFieldsForm('asset');
  hideAllNewInputs();
}
function resetForm(){ resetFormFields(); toggleCategoryFields(); _assetFormDirty = false; document.getElementById('editNo').value=''; document.getElementById('formMsg').textContent='';}
function editRow(no){
var r=data.find(function(x){ return Number(x['序号'])===Number(no);}); if(!r) return;
if(typeof populateLeaseTierSelects==='function') populateLeaseTierSelects();
if(typeof renderDynamicCustomFieldsForm==='function') renderDynamicCustomFieldsForm('asset');
document.getElementById('formTitle').textContent='修改记录（序号 '+no+'）';
document.getElementById('editNo').value=no;
document.getElementById('inCat').value=r['类别']||''; document.getElementById('inInst').value=r['机构']||''; document.getElementById('inBrand').value=r['品牌']||''; document.getElementById('inModel').value=r['型号']||''; document.getElementById('inSn').value=r['SN号']||''; document.getElementById('inUser').value=r['使用人']||''; document.getElementById('inDomain').value=r['域账号']||''; document.getElementById('inComp').value=r['计算机名']||''; document.getElementById('inLoc').value=r['位置']||''; document.getElementById('inDate').value=fmtDate(r['出厂日期'])||''; document.getElementById('inStatus').value=r['状态']||''; document.getElementById('inSys').value=r['系统']||''; document.getElementById('inVer').value=r['版本']||''; document.getElementById('inMem').value=r['内存']||'';
if(document.getElementById('inCpu')) document.getElementById('inCpu').value=r['CPU']||'';
if(document.getElementById('inDisk')) document.getElementById('inDisk').value=r['硬盘']||'';
if(document.getElementById('inGpu')) document.getElementById('inGpu').value=r['显卡']||'';
document.getElementById('inMac').value=r['MAC地址']||''; var _wEl=document.getElementById('inWarranty'); if(_wEl) _wEl.value=fmtDate(r['保修到期'])||''; var _bEl=document.getElementById('inBorrowDue'); if(_bEl) _bEl.value=fmtDate(r['借用归还日'])||'';
if(document.getElementById('inOwnership')) document.getElementById('inOwnership').value=(String(r['权属']||'').trim()==='租用')?'租用':'自有';
if(document.getElementById('inVendor')) document.getElementById('inVendor').value=r['租赁商']||'';
if(document.getElementById('inLeaseTier')){
  var tSel = document.getElementById('inLeaseTier');
  var tVal = r['配置档位']||'';
  if(tVal && !Array.prototype.some.call(tSel.options, function(o){ return o.value===tVal; })){
    var opt = document.createElement('option'); opt.value = tVal; opt.textContent = tVal + '（自定义/历史档位）'; tSel.appendChild(opt);
  }
  tSel.value = tVal;
}
if(document.getElementById('inLeaseCycle')) document.getElementById('inLeaseCycle').value=r['计费方式']||'按月';
if(document.getElementById('inLeasePrice')) document.getElementById('inLeasePrice').value=r['租赁单价']||'';
if(document.getElementById('inLeaseStart')) document.getElementById('inLeaseStart').value=fmtDate(r['起租日期'])||'';
if(document.getElementById('inLeaseDue')) document.getElementById('inLeaseDue').value=fmtDate(r['租期到期日'])||'';
if(document.getElementById('inLeaseEnd')) document.getElementById('inLeaseEnd').value=fmtDate(r['退租日期'])||'';
if(document.getElementById('inFinAssetNo')) document.getElementById('inFinAssetNo').value=r['财务资产编号']||'';
if(document.getElementById('inFinCost')) document.getElementById('inFinCost').value=r['采购原值']||'';
if(document.getElementById('inFinDate')) document.getElementById('inFinDate').value=fmtDate(r['采购日期'])||'';
if(document.getElementById('inFinSupplier')) document.getElementById('inFinSupplier').value=r['采购供应商']||'';
if(document.getElementById('inFinYears')) document.getElementById('inFinYears').value=r['折旧年限']||'';
if(document.getElementById('inFinResidual')) document.getElementById('inFinResidual').value=r['残值率']||'';
if(typeof toggleAssetLeaseFields==='function') toggleAssetLeaseFields();
if(typeof fillDynamicCustomFieldsForm==='function') fillDynamicCustomFieldsForm('asset', r);
document.getElementById('inNote').value=r['备注']||''; document.getElementById('inHistory').value=r['流转记录']||'';
if(document.getElementById('inRepairLog')) document.getElementById('inRepairLog').value=r['维修记录']||'';
if(document.getElementById('inRepairDate') && typeof todayYmdLocal==='function') document.getElementById('inRepairDate').value=todayYmdLocal();
hideAllNewInputs(); toggleCategoryFields(); _assetFormDirty = false; showTab('tab-add'); window.scrollTo(0,0);
}
function cloneRow(no){
var r=data.find(function(x){ return Number(x['序号'])===Number(no);}); if(!r) return;
_returnToInvAfterForm = false;
if(typeof populateLeaseTierSelects==='function') populateLeaseTierSelects();
if(typeof renderDynamicCustomFieldsForm==='function') renderDynamicCustomFieldsForm('asset');
document.getElementById('formTitle').textContent='新增录入（复制自序号 '+no+' 同款模板）';
document.getElementById('editNo').value='';
document.getElementById('inCat').value=r['类别']||'';
document.getElementById('inInst').value=r['机构']||'';
document.getElementById('inBrand').value=r['品牌']||'';
document.getElementById('inModel').value=r['型号']||'';
document.getElementById('inSn').value='';
document.getElementById('inUser').value='';
document.getElementById('inDomain').value='';
document.getElementById('inComp').value='';
document.getElementById('inLoc').value=r['位置']||'';
document.getElementById('inDate').value=fmtDate(r['出厂日期'])||'';
document.getElementById('inStatus').value=r['状态']||'在用';
document.getElementById('inSys').value=r['系统']||'';
document.getElementById('inVer').value=r['版本']||'';
document.getElementById('inMem').value=r['内存']||'';
if(document.getElementById('inCpu')) document.getElementById('inCpu').value=r['CPU']||'';
if(document.getElementById('inDisk')) document.getElementById('inDisk').value=r['硬盘']||'';
if(document.getElementById('inGpu')) document.getElementById('inGpu').value=r['显卡']||'';
document.getElementById('inMac').value='';
var _wEl=document.getElementById('inWarranty'); if(_wEl) _wEl.value=fmtDate(r['保修到期'])||'';
var _bEl=document.getElementById('inBorrowDue'); if(_bEl) _bEl.value='';
if(document.getElementById('inOwnership')) document.getElementById('inOwnership').value=(String(r['权属']||'').trim()==='租用')?'租用':'自有';
if(document.getElementById('inVendor')) document.getElementById('inVendor').value=r['租赁商']||'';
if(document.getElementById('inLeaseTier')) document.getElementById('inLeaseTier').value=r['配置档位']||'';
if(document.getElementById('inLeaseCycle')) document.getElementById('inLeaseCycle').value=r['计费方式']||'按月';
if(document.getElementById('inLeasePrice')) document.getElementById('inLeasePrice').value=r['租赁单价']||'';
if(document.getElementById('inLeaseStart')) document.getElementById('inLeaseStart').value=fmtDate(r['起租日期'])||'';
if(document.getElementById('inLeaseDue')) document.getElementById('inLeaseDue').value=fmtDate(r['租期到期日'])||'';
if(document.getElementById('inLeaseEnd')) document.getElementById('inLeaseEnd').value='';
if(document.getElementById('inFinAssetNo')) document.getElementById('inFinAssetNo').value='';
if(document.getElementById('inFinCost')) document.getElementById('inFinCost').value=r['采购原值']||'';
if(document.getElementById('inFinDate')) document.getElementById('inFinDate').value=fmtDate(r['采购日期'])||'';
if(document.getElementById('inFinSupplier')) document.getElementById('inFinSupplier').value=r['采购供应商']||'';
if(document.getElementById('inFinYears')) document.getElementById('inFinYears').value=r['折旧年限']||'';
if(document.getElementById('inFinResidual')) document.getElementById('inFinResidual').value=r['残值率']||'';
if(typeof toggleAssetLeaseFields==='function') toggleAssetLeaseFields();
if(typeof fillDynamicCustomFieldsForm==='function') fillDynamicCustomFieldsForm('asset', r);
document.getElementById('inNote').value='';
document.getElementById('inHistory').value='';
hideAllNewInputs(); toggleCategoryFields(); _assetFormDirty = false; showTab('tab-add'); window.scrollTo(0,0);
document.getElementById('formMsg').textContent='已带入序号 '+no+' 的同型号配置，请填写或扫描新的 SN 号即可保存（可点「保存并继续录入」连录同批设备）。';
var snEl = document.getElementById('inSn'); if(snEl) setTimeout(function(){ snEl.focus(); }, 60);
}
function onAssetSnKeydown(ev){
  if(ev.key === 'Enter'){
    ev.preventDefault();
    var sn = (document.getElementById('inSn').value || '').trim();
    if(!sn) return;
    var cat = resolveSel('inCat','newInCat','类别');
    var inst = resolveSel('inInst','newInInst','机构');
    if(cat && inst && !document.getElementById('editNo').value){
      saveForm(true);
    } else {
      var uEl = document.getElementById('inUser');
      if(uEl) uEl.focus();
    }
  }
}
function renumber(){ data.forEach(function(r,i){ r['序号']=i+1; }); }
function delRow(no){
var r=data.find(function(x){ return Number(x['序号'])===Number(no);}); if(!r) return;
showConfirmModal('确认删除资产记录', '确定永久删除序号 '+no+'（'+formatBrandModel(r['品牌'], r['型号'])+' / SN: '+(r['SN号']||'无')+' / 使用人: '+(r['使用人']||'空')+'）吗？删除后若需找回只能重新打开未保存前的 CSV 文件。', '确认删除', function(){
  pushUndo('asset', '删除序号 '+no);
  data=data.filter(function(x){ return Number(x['序号'])!==Number(no);});
  renumber();
  fillSelects(); renderList();
  markDirty('已删除序号 '+no+'，有未保存的改动，点「保存到 Excel 数据」才真正写回 CSV。');
  afterAssetMutated('', true);
  showToast('已删除序号 '+no);
}, true);
}
function nextNo(){ var m=0; data.forEach(function(r){ var n=Number(r['序号']); if(n>m) m=n;}); return m+1;}
function tidyNumbers(){
if(!data.length){ document.getElementById('listMsg').textContent='还没有数据，请先打开数据文件。'; return; }
pushUndo('asset', '整理资产序号');
renumber();
fillSelects(); renderList();
markDirty('序号已按当前顺序重新整理为 1 到 '+data.length+'，有未保存的改动，点「保存到 Excel 数据」才真正写回 CSV，关掉网页就丢了。');
afterAssetMutated('序号已重新整理，是否立即保存到 CSV？');
}
function saveForm(keepBatch){
var editNo=document.getElementById('editNo').value;
var _cat=resolveSel('inCat','newInCat','类别'); if(_cat===null) return; var _inst=resolveSel('inInst','newInInst','机构'); if(_inst===null) return; var _brand=resolveSel('inBrand','newInBrand','品牌'); if(_brand===null) return; var _status=resolveSel('inStatus','newInStatus','状态'); if(_status===null) return; var _sys=resolveSel('inSys','newInSys','系统'); if(_sys===null) return; var _ver=resolveSel('inVer','newInVer','版本'); if(_ver===null) return; var _mem=resolveSel('inMem','newInMem','内存'); if(_mem===null) return;
var _ownVal = (document.getElementById('inOwnership') && document.getElementById('inOwnership').value==='租用') ? '租用' : '自有';
var rec={'类别':_cat,'机构':_inst,'品牌':_brand,'型号':document.getElementById('inModel').value.trim(),'SN号':document.getElementById('inSn').value.trim(),'使用人':formUserValue(),'域账号':document.getElementById('inDomain').value.trim(),'计算机名':document.getElementById('inComp').value.trim(),'出厂日期':document.getElementById('inDate').value.trim(),'状态':_status||'在用','系统':_sys,'版本':_ver,'内存':_mem,'CPU':(document.getElementById('inCpu')?document.getElementById('inCpu').value.trim():''),'硬盘':(document.getElementById('inDisk')?document.getElementById('inDisk').value.trim():''),'显卡':(document.getElementById('inGpu')?document.getElementById('inGpu').value.trim():''),'位置':document.getElementById('inLoc').value.trim(),'MAC地址':document.getElementById('inMac').value.trim().toUpperCase(),'保修到期':(document.getElementById('inWarranty')?document.getElementById('inWarranty').value.trim():''),'借用归还日':(document.getElementById('inBorrowDue')?document.getElementById('inBorrowDue').value.trim():''),'权属':_ownVal==='租用'?'租用':'','租赁商':(_ownVal==='租用'&&document.getElementById('inVendor'))?document.getElementById('inVendor').value.trim():'','配置档位':(_ownVal==='租用'&&document.getElementById('inLeaseTier'))?document.getElementById('inLeaseTier').value.trim():'','计费方式':(_ownVal==='租用'&&document.getElementById('inLeaseCycle'))?document.getElementById('inLeaseCycle').value.trim():'','租赁单价':(_ownVal==='租用'&&document.getElementById('inLeasePrice'))?document.getElementById('inLeasePrice').value.trim():'','起租日期':(_ownVal==='租用'&&document.getElementById('inLeaseStart'))?document.getElementById('inLeaseStart').value.trim():'','租期到期日':(_ownVal==='租用'&&document.getElementById('inLeaseDue'))?document.getElementById('inLeaseDue').value.trim():'','退租日期':(_ownVal==='租用'&&document.getElementById('inLeaseEnd'))?document.getElementById('inLeaseEnd').value.trim():'','财务资产编号':(document.getElementById('inFinAssetNo')?document.getElementById('inFinAssetNo').value.trim():''),'采购原值':(document.getElementById('inFinCost')?document.getElementById('inFinCost').value.trim():''),'采购日期':(document.getElementById('inFinDate')?document.getElementById('inFinDate').value.trim():''),'采购供应商':(document.getElementById('inFinSupplier')?document.getElementById('inFinSupplier').value.trim():''),'折旧年限':(document.getElementById('inFinYears')?document.getElementById('inFinYears').value.trim():''),'残值率':(document.getElementById('inFinResidual')?document.getElementById('inFinResidual').value.trim():''),'备注':document.getElementById('inNote').value.trim(),'流转记录':document.getElementById('inHistory').value.trim(),'维修记录':(document.getElementById('inRepairLog')?document.getElementById('inRepairLog').value.trim():'')};
if(typeof readDynamicCustomFieldsFromForm==='function'){
  var _cfVals = readDynamicCustomFieldsFromForm('asset');
  Object.keys(_cfVals).forEach(function(k){ rec[k] = _cfVals[k]; });
}
if(!isComputerCategory(rec['类别'])){ rec['域账号']=''; rec['计算机名']=''; rec['系统']=''; rec['版本']=''; rec['内存']=''; rec['CPU']=''; rec['硬盘']=''; rec['显卡']=''; }
if(rec['类别']==='显示器'){ rec['MAC地址']=''; }
if(!rec['类别']){ document.getElementById('formMsg').textContent='请选择类别'; return;}
if(!rec['机构']){ document.getElementById('formMsg').textContent='请选择机构'; return;}
if(!rec['SN号']){ document.getElementById('formMsg').textContent='请填写SN号'; return;}
if(rec['出厂日期'] && !/^\d{4}-\d{2}-\d{2}$/.test(rec['出厂日期'])){ document.getElementById('formMsg').textContent='出厂日期格式不对，请用 2024-10-15'; return;}
if(rec['保修到期'] && !/^\d{4}-\d{2}-\d{2}$/.test(rec['保修到期'])){ document.getElementById('formMsg').textContent='保修到期格式不对，请用 2028-10-15'; return;}
if(rec['借用归还日'] && !/^\d{4}-\d{2}-\d{2}$/.test(rec['借用归还日'])){ document.getElementById('formMsg').textContent='借用归还日格式不对，请用 2026-12-31'; return;}
if(rec['起租日期'] && !/^\d{4}-\d{2}-\d{2}$/.test(rec['起租日期'])){ document.getElementById('formMsg').textContent='起租日期格式不对，请用 2026-01-01'; return;}
if(rec['租期到期日'] && !/^\d{4}-\d{2}-\d{2}$/.test(rec['租期到期日'])){ document.getElementById('formMsg').textContent='租期到期日格式不对，请用 2027-01-01'; return;}
if(rec['退租日期'] && !/^\d{4}-\d{2}-\d{2}$/.test(rec['退租日期'])){ document.getElementById('formMsg').textContent='退租日期格式不对，请用 2026-12-31'; return;}
var dup=data.find(function(x){ return x['SN号']===rec['SN号'] && String(x['序号'])!==String(editNo);});
if(dup){ if(dupAllow !== rec['SN号']+'|'+editNo){ dupAllow = rec['SN号']+'|'+editNo; document.getElementById('formMsg').textContent='SN号已存在（序号 '+dup['序号']+'），再点一次保存可继续保存'; return; } else { dupAllow=''; } }
pushUndo('asset', editNo ? ('修改序号 '+editNo) : ('新增录入 '+rec['SN号']));
var savedDesc = '';
if(editNo){
  var old=data.find(function(x){ return String(x['序号'])===String(editNo);}); if(!old){ document.getElementById('formMsg').textContent='找不到这条记录'; return; }
  // 单条编辑变更使用人或退库时自动补记「流转记录」
  var oldU = (old['使用人']||'').trim();
  var newU = (rec['使用人']||'').trim();
  if(oldU !== newU){
    var _d = new Date();
    var _ts = _d.getFullYear()+'-'+String(_d.getMonth()+1).padStart(2,'0')+'-'+String(_d.getDate()).padStart(2,'0');
    var autoEntry = (!newU && (rec['状态']==='闲置' || rec['状态']==='退域')) ? (_ts + ' ' + oldU + '退库') : (_ts + ' ' + (oldU||'空') + '→' + (newU||'空'));
    if(!rec['流转记录'] || rec['流转记录'].indexOf(autoEntry) < 0){
      rec['流转记录'] = rec['流转记录'] ? (rec['流转记录'] + '；' + autoEntry) : autoEntry;
    }
  }
  Object.keys(rec).forEach(function(k){ old[k]=rec[k];});
  savedDesc = '已更新序号 '+editNo+'（'+rec['SN号']+'）';
  document.getElementById('formMsg').textContent = savedDesc + '。';
  markDirty(savedDesc + '，有未保存的改动，点「保存到 Excel 数据」才真正写回 CSV。');
  afterAssetMutated(savedDesc + '，是否立即保存到 CSV？', !!keepBatch);
} else {
  rec['序号']=nextNo(); data.push(rec);
  savedDesc = '录入成功，序号 '+rec['序号']+'（SN: '+rec['SN号']+'）';
  document.getElementById('formMsg').textContent = savedDesc + '。';
  markDirty(savedDesc + '，有未保存的改动，点「保存到 Excel 数据」才真正写回 CSV。');
  afterAssetMutated(savedDesc + '，是否立即保存到 CSV？', !!keepBatch);
}
fillSelects(); renderList();
_assetFormDirty = false;
if(keepBatch){
  // 保留本批次通用参数，仅清空单机唯一字段，方便连扫/连续录入
  document.getElementById('editNo').value = '';
  document.getElementById('formTitle').textContent = '新增录入（已保留同批参数，可直接录下一台）';
  document.getElementById('inCat').value = rec['类别'];
  document.getElementById('inInst').value = rec['机构'];
  document.getElementById('inBrand').value = rec['品牌'];
  document.getElementById('inModel').value = rec['型号'];
  document.getElementById('inDate').value = rec['出厂日期'];
  document.getElementById('inStatus').value = rec['状态'];
  document.getElementById('inSys').value = rec['系统'];
  document.getElementById('inVer').value = rec['版本'];
  document.getElementById('inMem').value = rec['内存'];
  if(document.getElementById('inCpu')) document.getElementById('inCpu').value = rec['CPU'] || '';
  if(document.getElementById('inDisk')) document.getElementById('inDisk').value = rec['硬盘'] || '';
  if(document.getElementById('inGpu')) document.getElementById('inGpu').value = rec['显卡'] || '';
  document.getElementById('inLoc').value = rec['位置'];
  var _wEl2 = document.getElementById('inWarranty'); if(_wEl2) _wEl2.value = rec['保修到期'] || '';
  var _bEl2 = document.getElementById('inBorrowDue'); if(_bEl2) _bEl2.value = '';
  if(document.getElementById('inOwnership')) document.getElementById('inOwnership').value = rec['权属']==='租用'?'租用':'自有';
  if(document.getElementById('inVendor')) document.getElementById('inVendor').value = rec['租赁商'] || '';
  if(document.getElementById('inLeaseTier')) document.getElementById('inLeaseTier').value = rec['配置档位'] || '';
  if(document.getElementById('inLeaseCycle')) document.getElementById('inLeaseCycle').value = rec['计费方式'] || '按月';
  if(document.getElementById('inLeasePrice')) document.getElementById('inLeasePrice').value = rec['租赁单价'] || '';
  if(document.getElementById('inLeaseStart')) document.getElementById('inLeaseStart').value = rec['起租日期'] || '';
  if(document.getElementById('inLeaseDue')) document.getElementById('inLeaseDue').value = rec['租期到期日'] || '';
  if(document.getElementById('inLeaseEnd')) document.getElementById('inLeaseEnd').value = '';
  if(typeof toggleAssetLeaseFields==='function') toggleAssetLeaseFields();
  document.getElementById('inSn').value = '';
  document.getElementById('inUser').value = '';
  document.getElementById('inDomain').value = '';
  document.getElementById('inComp').value = '';
  document.getElementById('inMac').value = '';
  document.getElementById('inHistory').value = '';
  hideAllNewInputs(); toggleCategoryFields(); _assetFormDirty = false;
  showToast('✓ ' + savedDesc + '，请继续录入下一台');
  var snInp = document.getElementById('inSn'); if(snInp) setTimeout(function(){ snInp.focus(); }, 30);
  return;
}
if(_returnToInvAfterForm){
  _returnToInvAfterForm = false;
  if(typeof renderInventory==='function') renderInventory();
  setTimeout(function(){ navAction('asset-inventory'); }, 350);
} else {
  setTimeout(function(){ navAction('asset-list'); }, 350);
}
}
function stamp(){ var d=new Date(); function p(n){return String(n).padStart(2,'0');} return d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'_'+p(d.getHours())+p(d.getMinutes());}
function exportBackup(){ if(!data.length){ document.getElementById('manageMsg').textContent='还没有数据'; return;} download('资产台账备份_'+stamp()+'.json', JSON.stringify(data, null, 2), 'application/json;charset=utf-8');}
function crc32Bytes(bytes){
var table=crc32Bytes._t; if(!table){ table=[]; for(var n=0;n<256;n++){ var c=n; for(var k=0;k<8;k++){ c=(c&1)? (0xEDB88320 ^ (c>>>1)) : (c>>>1); } table[n]=c>>>0; } crc32Bytes._t=table; }
var crc=0xFFFFFFFF; for(var i=0;i<bytes.length;i++){ crc=table[(crc ^ bytes[i]) & 0xFF] ^ (crc>>>8); } return (crc ^ 0xFFFFFFFF)>>>0;
}
function zipStore(files){
var enc=new TextEncoder();
var parts=[], central=[], offset=0;
files.forEach(function(f){
var nameBytes=enc.encode(f.name); var data=f.data; var crc=crc32Bytes(data);
var local=new Uint8Array(30+nameBytes.length+data.length); var dv=new DataView(local.buffer);
dv.setUint32(0,0x04034b50,true); dv.setUint16(4,20,true); dv.setUint16(6,0x0800,true); dv.setUint16(8,0,true); dv.setUint16(10,0,true); dv.setUint16(12,0x0021,true); dv.setUint32(14,crc,true); dv.setUint32(18,data.length,true); dv.setUint32(22,data.length,true); dv.setUint16(26,nameBytes.length,true); dv.setUint16(28,0,true);
local.set(nameBytes,30); local.set(data,30+nameBytes.length);
parts.push(local);
var cen=new Uint8Array(46+nameBytes.length); var cdv=new DataView(cen.buffer);
cdv.setUint32(0,0x02014b50,true); cdv.setUint16(4,20,true); cdv.setUint16(6,20,true); cdv.setUint16(8,0x0800,true); cdv.setUint16(10,0,true); cdv.setUint16(12,0,true); cdv.setUint16(14,0x0021,true); cdv.setUint32(16,crc,true); cdv.setUint32(20,data.length,true); cdv.setUint32(24,data.length,true); cdv.setUint16(28,nameBytes.length,true); cdv.setUint16(30,0,true); cdv.setUint16(32,0,true); cdv.setUint16(34,0,true); cdv.setUint16(36,0,true); cdv.setUint32(38,0,true); cdv.setUint32(42,offset,true);
cen.set(nameBytes,46);
central.push(cen);
offset+=local.length;
});
var centralSize=0; central.forEach(function(c){ centralSize+=c.length; });
var eocd=new Uint8Array(22); var edv=new DataView(eocd.buffer);
edv.setUint32(0,0x06054b50,true); edv.setUint16(4,0,true); edv.setUint16(6,0,true); edv.setUint16(8,files.length,true); edv.setUint16(10,files.length,true); edv.setUint32(12,centralSize,true); edv.setUint32(16,offset,true); edv.setUint16(20,0,true);
var total=offset+centralSize+22; var out=new Uint8Array(total); var pos=0;
parts.forEach(function(x){ out.set(x,pos); pos+=x.length; });
central.forEach(function(x){ out.set(x,pos); pos+=x.length; });
out.set(eocd,pos);
return out;
}
function colLetter(n){ var s=''; while(n>0){ var m=(n-1)%26; s=String.fromCharCode(65+m)+s; n=Math.floor((n-1)/26); } return s; }
function excelSerial(dateStr){ var parts=dateStr.split('-'); var y=Number(parts[0]), mo=Number(parts[1]), d=Number(parts[2]); return Math.round((Date.UTC(y,mo-1,d)-Date.UTC(1899,11,30))/86400000); }
function exportRows(rows, fnamePrefix){
if(!rows.length){ document.getElementById('listMsg').textContent='没有数据可导出'; return; }
var enc=new TextEncoder();
var cols=getActiveAssetCols(rows);
var widthsMap = {'序号':8,'类别':10,'机构':16,'品牌':12,'型号':20,'SN号':22,'使用人':12,'域账号':16,'计算机名':16,'出厂日期':12,'状态':10,'系统':14,'版本':10,'内存':10,'位置':18,'MAC地址':20,'备注':28,'流转记录':38,'保修到期':14,'借用归还日':14,'CPU':18,'硬盘':16,'显卡':18,'权属':10,'租赁商':16,'配置档位':18,'计费方式':10,'租赁单价':12,'起租日期':14,'租期到期日':14,'退租日期':14};
var widths=cols.map(function(h){ return widthsMap[h] || 16; });
var sheet='<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:'+colLetter(cols.length)+(rows.length+1)+'"/><sheetViews><sheetView><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>';
widths.forEach(function(w,i){ sheet+='<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'; });
sheet+='</cols><sheetData>';
sheet+='<row r="1">';
cols.forEach(function(h,i){ sheet+='<c r="'+colLetter(i+1)+'1" s="1" t="inlineStr"><is><t>'+esc(getFieldLabel('asset', h))+'</t></is></c>'; });
sheet+='</row>';
rows.forEach(function(r,ri){
var rn=ri+2; sheet+='<row r="'+rn+'">';
cols.forEach(function(h,ci){
var v=r[h]==null?'':String(r[h]); var ref=colLetter(ci+1)+rn;
var _hasPhoto=getAttachCountForRow(r['类别'], r['SN号'])>0;
if(h==='序号'){ sheet+='<c r="'+ref+'" s="2"><v>'+(v===''?'0':Number(v))+'</v></c>'; }
else if(h==='租赁单价' && v!=='' && !isNaN(Number(v))){ sheet+='<c r="'+ref+'" s="2"><v>'+Number(v)+'</v></c>'; }
else if(isAssetDateCol(h) && /^\d{4}-\d{2}-\d{2}$/.test(v)){ sheet+='<c r="'+ref+'" s="4"><v>'+excelSerial(v)+'</v></c>'; }
else if(h==='使用人' && v===''){ sheet+='<c r="'+ref+'" s="3" t="inlineStr"><is><t></t></is></c>'; }
else { var _v=v; if(h==='备注' && _hasPhoto) _v=v+' 📎'; sheet+='<c r="'+ref+'" s="2" t="inlineStr"><is><t>'+esc(_v)+'</t></is></c>'; }
});
sheet+='</row>';
});
sheet+='</sheetData><autoFilter ref="A1:'+colLetter(cols.length)+(rows.length+1)+'"/></worksheet>';
var styles='<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF2F5597"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/><bgColor rgb="FFD9E2F3"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor rgb="FFFFF2CC"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
var contentTypes='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
var rels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
var wbRels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
var wb='<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="资产台账" sheetId="1" r:id="rId1"/></sheets></workbook>';
var zip=zipStore([
{name:'[Content_Types].xml', data:enc.encode(contentTypes)},
{name:'_rels/.rels', data:enc.encode(rels)},
{name:'xl/workbook.xml', data:enc.encode(wb)},
{name:'xl/_rels/workbook.xml.rels', data:enc.encode(wbRels)},
{name:'xl/worksheets/sheet1.xml', data:enc.encode(sheet)},
{name:'xl/styles.xml', data:enc.encode(styles)}
]);
var fname=fnamePrefix+stamp()+'.xlsx';
download(fname, zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
document.getElementById('listMsg').textContent='已导出 Excel：'+fname+'，共 '+rows.length+' 条。';
}
function filterSuffix(){
var f=getFilters();
var parts=[];
[['类别',f.cat],['机构',f.inst],['品牌',f.brand],['状态',f.status],['型号',f.model],['系统',f.sys],['版本',f.ver],['年份',f.year],['使用人',f.user],['SN',f.sn],['计算机名',f.comp],['备注',f.note]].forEach(function(p){ if(p[1]) parts.push(String(p[1]).replace(/[\/\\:\*\?\"\<\>\|]/g,'_')); });
return parts.length ? '_'+parts.join('_') : '';
}
function exportExcel(){ exportRows(filtered.length?filtered:data, '资产台账_导出'+filterSuffix()+'_'); }
function exportIdle(){ var rows=data.filter(function(r){ return r['状态']==='闲置'; }); if(!rows.length){ document.getElementById('listMsg').textContent='没有闲置的设备，不用导出'; return; } exportRows(rows, '闲置清单_'); }
function exportNoDate(){ var rows=data.filter(function(r){ return !String(r['出厂日期']||'').trim(); }); if(!rows.length){ document.getElementById('listMsg').textContent='没有缺出厂日期的设备，不用导出'; return; } exportRows(rows, '缺日期清单_'); }
function getReplaceYearsThreshold(){
  var v = (typeof TEXT_CONFIG!=='undefined' && TEXT_CONFIG.replaceYears!=null) ? Number(TEXT_CONFIG.replaceYears) : 5;
  return (isNaN(v) || v < 0) ? 5 : v;
}
function isOver5(r){
  var lim = getReplaceYearsThreshold();
  if(lim <= 0) return false;
  var y=String(r['出厂日期']||'').slice(0,4);
  if(r['状态']!=='在用' || !/^\d{4}$/.test(y)) return false;
  return new Date().getFullYear()-Number(y)>=lim;
}
function exportOver5(){
  var lim = getReplaceYearsThreshold();
  if(lim <= 0){ document.getElementById('listMsg').textContent='当前已在系统设置中关闭超期换机提醒'; return; }
  var rows=data.filter(isOver5);
  if(!rows.length){ document.getElementById('listMsg').textContent='在用的设备里没有满 '+lim+' 年的，不用导出'; return; }
  exportRows(rows, '满'+lim+'年换机清单_');
}
async function downloadSelectedPhotos(){
var checks=document.querySelectorAll('.row-check:checked');
if(!checks.length){ document.getElementById('listMsg').textContent='请先勾选要打包照片的台'; return; }
var msgEl=document.getElementById('listMsg');
try{
if(!window.showDirectoryPicker && !dirHandle){ msgEl.textContent='请用 Chrome 或 Edge 打开本页再打包下载照片'; return; }
var dir=await ensureAttachDir();
if(!dir){ msgEl.textContent='请先点“授权附件文件夹”，选一次台账文件夹，再打包下载'; return; }
showBusy(msgEl, '正在打包照片...');
var files=[]; var rowsWithPhoto=0; var totalPhotos=0;
for(var ci=0;ci<checks.length;ci++){
var no=checks[ci].getAttribute('data-no');
var r=data.find(function(x){ return String(x['序号'])===String(no); });
if(!r) continue;
var sn=String(r['SN号']||'').trim(); if(!sn) continue;
var assetDir=null;
try{ assetDir=await resolveAssetDir(sn, r['类别'], r['使用人'], false); }catch(e){ assetDir=null; }
var list=await listHandlePhotosFromDir(assetDir);
if(!list || !list.length){
try{ var legacyDir=await getLegacyAssetDir(sn); list=await listHandlePhotosFromDir(legacyDir); }catch(e){ list=null; }
}
if(!list || !list.length) continue;
rowsWithPhoto++;
var folder=attachFolderName(sn, r['使用人']);
for(var fi=0;fi<list.length;fi++){
var f=await list[fi].getFile();
var buf=await f.arrayBuffer();
files.push({name:folder+'/'+list[fi].name, data:new Uint8Array(buf)});
totalPhotos++;
}
}
if(!files.length){ msgEl.textContent='选中的台都没有照片，先点“刷新附件标记”确认哪台有照片'; return; }
var zip=zipStore(files);
var fname='选中照片_'+stamp()+'.zip';
download(fname, zip, 'application/zip');
msgEl.textContent='已打包下载：'+rowsWithPhoto+' 台、共 '+totalPhotos+' 张照片（'+fname+'）';
}catch(e){
if(e && e.name==='AbortError') return;
if(e && e.name==='NeedAuth'){ msgEl.textContent='请先点“授权附件文件夹”，选一次台账文件夹，再打包下载'; return; }
msgEl.textContent='打包下载失败：'+(e && e.message ? e.message : '请确认已选台账文件夹并重试');
}
}

document.getElementById('tabs').addEventListener('click', function(e){ var b=e.target.closest('button[data-tab]'); if(b) showTab(b.getAttribute('data-tab'));});
document.getElementById('tbody').addEventListener('click', function(e){ var t=e.target.closest('.detail-toggle'); if(!t) return; var d=t.parentElement.nextElementSibling; if(d){ if(d.style.display==='none'){ d.style.display=''; t.textContent='-'; loadAttachments(d);} else { d.style.display='none'; t.textContent='+';}}});
['fInst','fBrand','fStatus','fModel','fSys','fVer','fYear','fUser','fSn','fComp','fNote'].forEach(function(id){ document.getElementById(id).addEventListener('input', renderList);});
document.getElementById('fCat').addEventListener('input', function(){ updateModelOptions(); renderList(); });
document.getElementById('openCsv').addEventListener('change', function(e){
var file=e.target.files[0]; if(!file) return;
readCsvAutoEncoding(file).then(function(text){ loadCsvText(text, file.name); });
e.target.value='';
});
document.getElementById('importCsv').addEventListener('change', function(e){
var file=e.target.files[0]; if(!file) return;
readCsvAutoEncoding(file).then(function(_csvText){
  if(typeof openCsvImportPreview === 'function'){
    openCsvImportPreview(_csvText, file.name);
  }
});
e.target.value='';
});
document.getElementById('importJson').addEventListener('change', function(e){
var file=e.target.files[0]; if(!file) return;
var rd=new FileReader();
rd.onload=function(){
try{
var txt=rd.result; var arr=JSON.parse(txt);
if(!Array.isArray(arr) ||!arr.length) throw new Error('空');
showConfirmModal('确认覆盖导入 JSON 备份', '备份文件内共 '+arr.length+' 条资产记录，当前内存中有 '+data.length+' 条。确认导入并覆盖当前全部终端资产数据吗？', '确认覆盖导入', function(){
  arr.forEach(function(r){ BASE_COLS.concat(EXT_WARRANTY_COLS).forEach(function(c){ if(r[c]==null) r[c]=''; }); });
  data=arr; fillSelects(); renderList(); updateHeaderPills();
  document.getElementById('manageMsg').textContent='已导入备份，共 '+data.length+' 条，记得点「保存到 Excel 数据」写回 CSV。';
  markDirty();
  showToast('已覆盖导入 '+data.length+' 条资产记录');
}, true);
}catch(err){ pendingImportJson=''; document.getElementById('manageMsg').textContent='备份文件不对，导入失败';}
};
rd.readAsText(file, 'utf-8'); e.target.value='';
});
fillSelects(); renderList();
try{ loadStoredHandle(false); }catch(e){}
try{ loadAttachDirHandle(); }catch(e){}

