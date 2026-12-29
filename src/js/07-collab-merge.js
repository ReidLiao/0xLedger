/* =====================================================================
   v5.3.3 轻量多人协作套件（无需账号密码登录）：
   1. 本机操作人署名 + 标签页唯一 ClientId（同机双开也能防自撞）
   2. 公共盘目录级编辑租约软锁（.0xledger.lock.json + 25s 心跳 + 超时防死锁）
   3. 全模块行级三方自动合并（3-Way Merge）+ 逐字段冲突解决弹窗
   ===================================================================== */
var COLLAB_OP_KEY = 'it_wb_operator_name_v54';
var COLLAB_CID_KEY = 'it_wb_tab_client_id_v54';
var COLLAB_LOCK_FILE = '.0xledger.lock.json';
var _collabBaseSnapshots = { asset: null, rack: null, drive: null, ops: null };
var _collabLock = { state: 'none', data: null, checkedAt: 0, error: '' };
var _collabHeartbeatTimer = null;
var _collabPollTimer = null;
var _collabLastCheckAt = 0;
var _collabLockReading = false;
var _operatorPromptResolve = null;
var _mergeConflictCtx = null;

function getCollabConfig(){
  var def = { softLock: true, autoMerge: true, lockTtlMin: 3 };
  var c = (typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.collab) ? TEXT_CONFIG.collab : null;
  if(!c) return def;
  var ttl = parseInt(c.lockTtlMin, 10);
  return {
    softLock: c.softLock !== false,
    autoMerge: c.autoMerge !== false,
    lockTtlMin: (isNaN(ttl) || ttl < 1) ? 3 : Math.min(30, ttl)
  };
}
function isCollabSoftLockEnabled(){ return getCollabConfig().softLock; }
function isCollabAutoMergeEnabled(){ return getCollabConfig().autoMerge; }
function getCollabLockTtlMs(){ return getCollabConfig().lockTtlMin * 60 * 1000; }

function getCollabClientId(){
  try{
    var cid = sessionStorage.getItem(COLLAB_CID_KEY);
    if(cid) return cid;
    cid = 'tab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    sessionStorage.setItem(COLLAB_CID_KEY, cid);
    return cid;
  }catch(e){
    if(!window._collabMemClientId){
      window._collabMemClientId = 'tab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    }
    return window._collabMemClientId;
  }
}

function getOperatorName(){
  try{ return String(localStorage.getItem(COLLAB_OP_KEY) || '').trim(); }catch(e){ return ''; }
}

function setOperatorName(name, silent){
  var clean = String(name || '').trim().slice(0, 32);
  try{
    if(clean) localStorage.setItem(COLLAB_OP_KEY, clean);
    else localStorage.removeItem(COLLAB_OP_KEY);
  }catch(e){}
  var cfgInp = document.getElementById('cfgOperatorName');
  if(cfgInp && cfgInp.value !== clean) cfgInp.value = clean;
  var modalInp = document.getElementById('collabOperatorInput');
  if(modalInp && modalInp.value !== clean) modalInp.value = clean;
  syncCollabUI();
  if(!silent && clean) showToast('已记住本机署名：' + clean);
  // 若当前已持有编辑锁，顺带更新锁文件中的署名
  if(clean && _collabLock.state === 'mine'){
    touchCollabLockHeartbeat();
  }
  return clean;
}

function formatAgoText(ts){
  if(!ts) return '未知时间';
  var sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if(sec < 10) return '刚刚';
  if(sec < 60) return sec + ' 秒前';
  var min = Math.floor(sec / 60);
  if(min < 60) return min + ' 分钟前';
  return formatTimeShortFromMs(ts);
}

function getHostHint(){
  try{
    var ua = navigator.userAgent || '';
    var os = /Win/i.test(ua) ? 'Win' : (/Mac/i.test(ua) ? 'macOS' : (/Linux/i.test(ua) ? 'Linux' : 'PC'));
    var br = /Edg\//i.test(ua) ? 'Edge' : (/Chrome\//i.test(ua) ? 'Chrome' : 'Browser');
    return os + '/' + br;
  }catch(e){ return 'Browser'; }
}

function promptOperatorNameIfNeeded(){
  var cur = getOperatorName();
  if(cur) return Promise.resolve(cur);
  return new Promise(function(resolve){
    var ov = document.getElementById('operatorPromptModal');
    var inp = document.getElementById('operatorPromptInput');
    if(!ov || !inp){
      resolve('未署名同事');
      return;
    }
    _operatorPromptResolve = resolve;
    inp.value = '';
    ov.style.display = 'flex';
    syncBodyModalLock();
    setTimeout(function(){ try{ inp.focus(); }catch(e){} }, 30);
  });
}

function confirmOperatorPromptModal(){
  var inp = document.getElementById('operatorPromptInput');
  var val = inp ? inp.value.trim() : '';
  if(!val){
    showToast('请先填写操作人称呼（如：张三）');
    if(inp) inp.focus();
    return;
  }
  setOperatorName(val, true);
  var cb = _operatorPromptResolve;
  _operatorPromptResolve = null;
  var ov = document.getElementById('operatorPromptModal');
  if(ov) ov.style.display = 'none';
  syncBodyModalLock();
  if(cb) cb(val);
}

function closeOperatorPromptModal(cancelled){
  var ov = document.getElementById('operatorPromptModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
  var cb = _operatorPromptResolve;
  _operatorPromptResolve = null;
  if(cb && cancelled) cb('');
}

/* ----- 1. 公共盘目录级编辑软锁引擎（.0xledger.lock.json） ----- */
function hasCollabDirAccess(){
  return !!(typeof dirHandle !== 'undefined' && dirHandle && typeof dirHandle.getFileHandle === 'function');
}

async function readCollabLockFile(){
  if(!hasCollabDirAccess()) return null;
  try{
    var fh = await dirHandle.getFileHandle(COLLAB_LOCK_FILE, { create: false });
    var f = await fh.getFile();
    var txt = await f.text();
    if(!txt || !txt.trim()) return null;
    var parsed = JSON.parse(txt);
    if(!parsed || typeof parsed !== 'object') return null;
    return parsed;
  }catch(e){
    return null;
  }
}

async function writeCollabLockFile(payload){
  if(!hasCollabDirAccess()) return false;
  var fh = await dirHandle.getFileHandle(COLLAB_LOCK_FILE, { create: true });
  var w = await fh.createWritable();
  await w.write(JSON.stringify(payload, null, 2));
  await w.close();
  return true;
}

async function clearCollabLockFile(operatorName){
  if(!hasCollabDirAccess()) return false;
  try{
    if(typeof dirHandle.removeEntry === 'function'){
      await dirHandle.removeEntry(COLLAB_LOCK_FILE);
      return true;
    }
  }catch(e){}
  try{
    await writeCollabLockFile({
      version: 1,
      released: true,
      clientId: getCollabClientId(),
      operator: operatorName || getOperatorName() || '未署名',
      releasedAt: Date.now()
    });
    return true;
  }catch(e){ return false; }
}

function classifyCollabLockData(lockData){
  if(!lockData || lockData.released || !lockData.clientId) return 'idle';
  var hb = Number(lockData.heartbeatAt || lockData.acquiredAt || 0);
  var ttl = Number(lockData.ttlMs || getCollabLockTtlMs() || 180000);
  if(!hb || (Date.now() - hb) > ttl) return 'expired';
  if(lockData.clientId === getCollabClientId()) return 'mine';
  return 'other';
}

async function refreshCollabLockState(force){
  if(!hasCollabDirAccess() || !isCollabSoftLockEnabled()){
    _collabLock = { state: hasCollabDirAccess() ? 'disabled' : 'none', data: null, checkedAt: Date.now(), error: '' };
    syncCollabUI();
    return _collabLock;
  }
  var now = Date.now();
  if(!force && _collabLockReading) return _collabLock;
  if(!force && (now - _collabLastCheckAt) < 4000) return _collabLock;
  _collabLockReading = true;
  _collabLastCheckAt = now;
  var prevState = _collabLock.state;
  var prevOwner = (_collabLock.data && _collabLock.data.operator) ? _collabLock.data.operator : '';
  try{
    var lockData = await readCollabLockFile();
    var st = classifyCollabLockData(lockData);
    _collabLock = { state: st, data: lockData, checkedAt: Date.now(), error: '' };
    if(prevState === 'other' && (st === 'idle' || st === 'expired')){
      showToast('同事「' + (prevOwner || '其他成员') + '」已释放编辑锁，正在检查最新台账…');
      if(typeof checkExternalCsvChanges === 'function') checkExternalCsvChanges(true);
    }
    if(prevState === 'mine' && st === 'other'){
      stopCollabHeartbeat();
      showToast('注意：编辑锁已被「' + ((lockData && lockData.operator) || '同事') + '」接管');
    }
  }catch(e){
    _collabLock = { state: 'error', data: null, checkedAt: Date.now(), error: (e && e.message) ? e.message : '读取失败' };
  }finally{
    _collabLockReading = false;
  }
  syncCollabUI();
  return _collabLock;
}

function startCollabHeartbeat(){
  stopCollabHeartbeat();
  _collabHeartbeatTimer = setInterval(function(){
    if(_collabLock.state !== 'mine' || !hasCollabDirAccess() || !isCollabSoftLockEnabled()){
      stopCollabHeartbeat();
      return;
    }
    touchCollabLockHeartbeat();
  }, 25000);
}

function stopCollabHeartbeat(){
  if(_collabHeartbeatTimer){
    clearInterval(_collabHeartbeatTimer);
    _collabHeartbeatTimer = null;
  }
}

async function touchCollabLockHeartbeat(){
  if(_collabLock.state !== 'mine' || !hasCollabDirAccess() || !isCollabSoftLockEnabled()) return;
  try{
    // 续期前先核对未被他人接管
    var cur = await readCollabLockFile();
    if(cur && !cur.released && cur.clientId && cur.clientId !== getCollabClientId() && classifyCollabLockData(cur) === 'other'){
      _collabLock = { state: 'other', data: cur, checkedAt: Date.now(), error: '' };
      stopCollabHeartbeat();
      syncCollabUI();
      return;
    }
    var payload = {
      version: 1,
      released: false,
      clientId: getCollabClientId(),
      operator: getOperatorName() || '未署名',
      acquiredAt: (_collabLock.data && _collabLock.data.acquiredAt) ? _collabLock.data.acquiredAt : Date.now(),
      heartbeatAt: Date.now(),
      ttlMs: getCollabLockTtlMs(),
      hostHint: getHostHint()
    };
    await writeCollabLockFile(payload);
    _collabLock = { state: 'mine', data: payload, checkedAt: Date.now(), error: '' };
    syncCollabUI();
  }catch(e){}
}

async function acquireCollabLock(forceTakeover){
  if(!hasCollabDirAccess()){
    showToast('请先点击右上角「一键加载文件夹」挂载公共盘目录');
    return false;
  }
  if(!isCollabSoftLockEnabled()){
    showToast('公共盘软锁已在系统设置中关闭，请先开启');
    return false;
  }
  var op = await promptOperatorNameIfNeeded();
  if(!op) return false;
  await refreshCollabLockState(true);
  if(_collabLock.state === 'other' && !forceTakeover){
    var owner = (_collabLock.data && _collabLock.data.operator) || '同事';
    var ago = formatAgoText(_collabLock.data && (_collabLock.data.heartbeatAt || _collabLock.data.acquiredAt));
    var ok = await confirmAsync(
      '目录当前正由同事编辑中',
      '同事「' + owner + '」正在持有编辑锁（上次活跃：' + ago + '）。\n建议等对方保存并释放后再编辑；若已确认对方离开或需要接管，可点「强行接管编辑锁」。',
      '强行接管编辑锁',
      true
    );
    if(!ok) return false;
  }
  try{
    var payload = {
      version: 1,
      released: false,
      clientId: getCollabClientId(),
      operator: op,
      acquiredAt: Date.now(),
      heartbeatAt: Date.now(),
      ttlMs: getCollabLockTtlMs(),
      hostHint: getHostHint()
    };
    await writeCollabLockFile(payload);
    _collabLock = { state: 'mine', data: payload, checkedAt: Date.now(), error: '' };
    startCollabHeartbeat();
    startCollabPolling();
    syncCollabUI();
    if(typeof recordAuditLog === 'function'){
      recordAuditLog('多人协作', forceTakeover ? '接管编辑软锁' : '申请编辑软锁', '目录：' + (dirHandle.name || '') + ' · 操作人：' + op);
    }
    showToast('✓ 已获取公共盘编辑锁（' + op + '），将自动保持续期');
    return true;
  }catch(e){
    showToast('写入目录锁文件失败：' + (e && e.message ? e.message : '请确认对共享文件夹有写入权限'));
    return false;
  }
}

async function releaseCollabLock(silent){
  stopCollabHeartbeat();
  if(!hasCollabDirAccess()) return;
  try{
    var cur = await readCollabLockFile();
    if(!cur || cur.clientId === getCollabClientId() || classifyCollabLockData(cur) !== 'other'){
      await clearCollabLockFile(getOperatorName());
    }
  }catch(e){}
  _collabLock = { state: 'idle', data: null, checkedAt: Date.now(), error: '' };
  syncCollabUI();
  if(!silent){
    if(typeof recordAuditLog === 'function'){
      recordAuditLog('多人协作', '释放编辑软锁', '目录：' + (dirHandle && dirHandle.name ? dirHandle.name : ''));
    }
    showToast('已释放公共盘编辑锁，同事可随时接力编辑');
  }
}

async function saveAllDirtyAndReleaseLock(){
  try{
    if(typeof dirty !== 'undefined' && dirty && typeof fileHandle !== 'undefined' && fileHandle) await saveToCsvFile(false);
    if(typeof rackDirty !== 'undefined' && rackDirty && typeof rackFileHandle !== 'undefined' && rackFileHandle) await saveRackToCsv();
    if(typeof driveDirty !== 'undefined' && driveDirty && typeof driveFileHandle !== 'undefined' && driveFileHandle) await saveDriveToCsv();
    if(typeof opsDirty !== 'undefined' && opsDirty && typeof opsFileHandle !== 'undefined' && opsFileHandle) await saveOpsToCsv();
  }catch(e){}
  var stillDirty = !!(
    (typeof dirty !== 'undefined' && dirty) ||
    (typeof rackDirty !== 'undefined' && rackDirty) ||
    (typeof driveDirty !== 'undefined' && driveDirty) ||
    (typeof opsDirty !== 'undefined' && opsDirty)
  );
  if(stillDirty){
    showToast('尚有未保存改动（可能已取消保存），已暂保留编辑锁');
    syncCollabUI();
    return;
  }
  await releaseCollabLock(false);
}

async function checkCollabLockBeforeSave(displayName){
  if(!hasCollabDirAccess() || !isCollabSoftLockEnabled()) return true;
  await refreshCollabLockState(true);
  if(_collabLock.state !== 'other') return true;
  var owner = (_collabLock.data && _collabLock.data.operator) || '同事';
  var ago = formatAgoText(_collabLock.data && (_collabLock.data.heartbeatAt || _collabLock.data.acquiredAt));
  return await confirmAsync(
    '同事「' + owner + '」正在编辑此目录',
    '检测到「' + owner + '」正持有公共盘编辑锁（上次活跃：' + ago + '）。\n建议等对方保存释放后再写回「' + displayName + '」；若确需现在保存，系统仍会自动执行行级三方合并（不覆盖对方不同行修改）。是否继续保存？',
    '继续保存（支持三方合并）',
    false
  );
}

function startCollabPolling(){
  if(_collabPollTimer) return;
  _collabPollTimer = setInterval(function(){
    if(document.visibilityState !== 'visible') return;
    if(hasCollabDirAccess() && isCollabSoftLockEnabled()){
      refreshCollabLockState(false);
    }
    if(typeof checkExternalCsvChanges === 'function'){
      checkExternalCsvChanges(false);
    }
  }, 15000);
}

function syncCollabUI(){
  var btn = document.getElementById('collabHeaderBtn');
  var txt = document.getElementById('collabHeaderText');
  var op = getOperatorName();
  var st = _collabLock.state;
  var owner = (_collabLock.data && _collabLock.data.operator) ? _collabLock.data.operator : '';

  if(btn && txt){
    btn.classList.remove('is-mine', 'is-other');
    if(st === 'mine'){
      btn.classList.add('is-mine');
      txt.textContent = '编辑中 · ' + (op || owner || '本机');
      btn.title = '你当前持有公共盘编辑软锁（每 25 秒自动续期），点击管理或释放';
    } else if(st === 'other'){
      btn.classList.add('is-other');
      txt.textContent = (owner || '同事') + ' 编辑中';
      btn.title = '同事「' + (owner || '其他成员') + '」正在编辑公共盘目录，点击查看详情';
    } else if(hasCollabDirAccess() && isCollabSoftLockEnabled()){
      txt.textContent = op ? ('空闲 · ' + op) : '协作 · 空闲';
      btn.title = '当前公共盘无人占锁，点击可设置署名或申请编辑锁';
    } else {
      txt.textContent = op ? ('署名 · ' + op) : '协作 · 未署名';
      btn.title = '点击设置本机操作人署名（用于审计日志与多人协作，无需密码）';
    }
  }

  // 顶部协作状态横幅：单人空闲时保持隐藏（零打扰），仅在“他人正在编辑”或“本人持有软锁”时显示
  var bar = document.getElementById('collabLockBar');
  var barTxt = document.getElementById('collabLockBarText');
  var barActs = document.getElementById('collabLockBarActions');
  if(bar && barTxt && barActs){
    bar.classList.remove('show', 'is-mine', 'is-other');
    if(st === 'other'){
      var agoOther = formatAgoText(_collabLock.data && (_collabLock.data.heartbeatAt || _collabLock.data.acquiredAt));
      var hintOther = (_collabLock.data && _collabLock.data.hostHint) ? (' · ' + _collabLock.data.hostHint) : '';
      bar.classList.add('show', 'is-other');
      barTxt.innerHTML = '<b>协作提醒：</b>同事 <b>' + esc(owner || '其他成员') + '</b> 正在编辑当前目录（' + esc(agoOther) + esc(hintOther) + '），建议当前以只读查看为主；如需同时保存，系统将自动进行行级三方合并。';
      barActs.innerHTML = '<button type="button" class="secondary" onclick="refreshCollabLockState(true)">刷新状态</button>'
        + '<button type="button" class="secondary" onclick="acquireCollabLock(true)">接管编辑锁</button>';
    } else if(st === 'mine'){
      var ttlMin = getCollabConfig().lockTtlMin;
      bar.classList.add('show', 'is-mine');
      barTxt.innerHTML = '<b>你正在持有编辑锁：</b>操作人 <b>' + esc(op || owner || '本机') + '</b>（已自动心跳续期，超时 ' + ttlMin + ' 分钟自动解锁）· 编辑完成后可一键释放给同事。';
      var hasAnyDirty = !!(
        (typeof dirty !== 'undefined' && dirty) ||
        (typeof rackDirty !== 'undefined' && rackDirty) ||
        (typeof driveDirty !== 'undefined' && driveDirty) ||
        (typeof opsDirty !== 'undefined' && opsDirty)
      );
      barActs.innerHTML = (hasAnyDirty ? '<button type="button" class="primary" onclick="saveAllDirtyAndReleaseLock()">保存并释放锁</button>' : '')
        + '<button type="button" class="secondary" onclick="releaseCollabLock(false)">释放编辑锁</button>';
    }
  }

  // 同步协作弹窗内部状态（如果弹窗正打开）
  renderCollabModalStatus();
}

function renderCollabModalStatus(){
  var card = document.getElementById('collabModalStatusCard');
  var title = document.getElementById('collabModalLockTitle');
  var badge = document.getElementById('collabModalLockBadge');
  var meta = document.getElementById('collabModalLockMeta');
  var btns = document.getElementById('collabModalLockBtns');
  if(!card || !title || !badge || !meta || !btns) return;
  card.classList.remove('is-mine', 'is-other');
  badge.className = 'merge-pill';

  if(!hasCollabDirAccess()){
    title.textContent = '公共盘目录软锁（未挂载文件夹）';
    badge.textContent = '单文件/未挂载';
    meta.innerHTML = '当前未通过「一键加载文件夹」挂载目录，目录软锁暂未激活；<b>打开单个 CSV 时，保存仍支持行级三方自动合并</b>。';
    btns.innerHTML = '<button type="button" class="primary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="closeCollabCenterModal();mountWorkspaceDir()">一键加载公共盘文件夹</button>';
    return;
  }
  if(!isCollabSoftLockEnabled()){
    title.textContent = '公共盘目录软锁（已关闭）';
    badge.textContent = '已停用';
    meta.textContent = '你已在「系统设置 → 通用与偏好」关闭了目录软锁；开启后将在挂载目录维护 .0xledger.lock.json。';
    btns.innerHTML = '<button type="button" class="secondary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="closeCollabCenterModal();navAction(\'settings\');switchSettingsTab(\'general\')">前往系统设置开启</button>';
    return;
  }
  var dirName = (dirHandle && dirHandle.name) ? dirHandle.name : '当前工作台目录';
  var st = _collabLock.state;
  var d = _collabLock.data || {};
  if(st === 'mine'){
    card.classList.add('is-mine');
    badge.classList.add('ok');
    title.textContent = '目录「' + dirName + '」— 由你持有编辑锁';
    badge.textContent = '编辑中（本人）';
    meta.innerHTML = '操作人：<b>' + esc(d.operator || getOperatorName() || '本机') + '</b> · 获取时间：' + esc(formatTimeShortFromMs(d.acquiredAt)) + ' · 上次心跳：' + esc(formatAgoText(d.heartbeatAt)) + ' · 超时租约：' + getCollabConfig().lockTtlMin + ' 分钟。';
    btns.innerHTML = '<button type="button" class="primary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="saveAllDirtyAndReleaseLock()">保存改动并释放锁</button>'
      + '<button type="button" class="secondary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="releaseCollabLock(false)">仅释放编辑锁</button>'
      + '<button type="button" class="secondary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="refreshCollabLockState(true)">刷新状态</button>';
  } else if(st === 'other'){
    card.classList.add('is-other');
    badge.classList.add('warn');
    title.textContent = '目录「' + dirName + '」— 同事正在编辑';
    badge.textContent = (d.operator || '同事') + ' 编辑中';
    meta.innerHTML = '当前编辑人：<b>' + esc(d.operator || '同事') + '</b>' + (d.hostHint ? ('（' + esc(d.hostHint) + '）') : '') + ' · 上次活跃：' + esc(formatAgoText(d.heartbeatAt || d.acquiredAt)) + ' · 若对方离开超过 ' + Math.round((d.ttlMs || getCollabLockTtlMs()) / 60000) + ' 分钟将自动解锁。';
    btns.innerHTML = '<button type="button" class="secondary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="refreshCollabLockState(true)">刷新锁状态</button>'
      + '<button type="button" class="danger" style="height:32px;padding:0 12px;font-size:12.5px" onclick="acquireCollabLock(true)">强行接管编辑锁</button>';
  } else {
    badge.classList.add('ok');
    title.textContent = '目录「' + dirName + '」— 当前空闲无人占锁';
    badge.textContent = (st === 'expired') ? '旧锁已超时释放' : '空闲可编辑';
    meta.innerHTML = '目前没有同事占用编辑锁。可直接开始编辑，或点击下方「申请编辑锁」提前告知其他打开此公共盘的同事。';
    btns.innerHTML = '<button type="button" class="primary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="acquireCollabLock(false)">申请编辑锁</button>'
      + '<button type="button" class="secondary" style="height:32px;padding:0 12px;font-size:12.5px" onclick="refreshCollabLockState(true)">刷新状态</button>';
  }
}

function openCollabCenterModal(){
  var ov = document.getElementById('collabCenterModal');
  if(!ov) return;
  var inp = document.getElementById('collabOperatorInput');
  if(inp) inp.value = getOperatorName();
  renderCollabModalStatus();
  ov.style.display = 'flex';
  syncBodyModalLock();
  if(hasCollabDirAccess() && isCollabSoftLockEnabled()){
    refreshCollabLockState(true);
  }
}
function closeCollabCenterModal(){
  var ov = document.getElementById('collabCenterModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}
function saveCollabOperatorFromModal(){
  var inp = document.getElementById('collabOperatorInput');
  var val = inp ? inp.value.trim() : '';
  setOperatorName(val, false);
  if(!val) showToast('已清空本机署名');
}

/* ----- 2. 全模块行级三方自动合并引擎（3-Way Merge） ----- */
function cloneRowList(rows){
  if(!Array.isArray(rows)) return [];
  return rows.map(function(r){ return Object.assign({}, r); });
}

function getModuleCurrentRows(modKey){
  if(modKey === 'asset') return Array.isArray(data) ? data : [];
  if(modKey === 'rack') return (typeof rackData !== 'undefined' && Array.isArray(rackData)) ? rackData : [];
  if(modKey === 'drive') return (typeof driveData !== 'undefined' && Array.isArray(driveData)) ? driveData : [];
  if(modKey === 'ops') return (typeof opsData !== 'undefined' && Array.isArray(opsData)) ? opsData : [];
  return [];
}

function captureCollabBaseSnapshot(modKey){
  if(!modKey) return;
  _collabBaseSnapshots[modKey] = cloneRowList(getModuleCurrentRows(modKey));
}

function parseModuleCsvRows(modKey, text){
  var rows = parseCSV(text || '');
  if(rows.length < 2) return { rows: [], extraCols: [] };
  if(modKey === 'asset'){
    var header = rows[0].map(function(h){ return resolveImportColName('asset', String(h || '').trim()); });
    var knownCols = getAllBuiltinAssetCols().concat(getCustomFields('asset').map(function(f){ return f.name; }));
    var extraCols = header.filter(function(h){ return h && knownCols.indexOf(h) < 0; });
    var arr = [];
    rows.slice(1).forEach(function(cols){
      if(!cols.join('').trim()) return;
      var rec = {};
      header.forEach(function(h, idx){ if(h) rec[h] = (cols[idx] || '').trim(); });
      if(!rec['序号'] && !rec['SN号']) return;
      var n = parseInt(rec['序号'], 10);
      rec['序号'] = isNaN(n) ? (arr.length + 1) : n;
      getAllBuiltinAssetCols().forEach(function(c){ if(rec[c] == null) rec[c] = ''; });
      getCustomFields('asset').forEach(function(f){ if(rec[f.name] == null) rec[f.name] = ''; });
      arr.push(rec);
    });
    return { rows: arr, extraCols: extraCols };
  }
  if(modKey === 'rack'){
    var rHeader = rows[0].map(function(h){ return resolveImportColName('rack', String(h || '').trim()); });
    var knownRack = getAllBuiltinRackCols().concat(getCustomFields('rack').map(function(f){ return f.name; }));
    var extraRack = rHeader.filter(function(h){ return h && knownRack.indexOf(h) < 0; });
    var rArr = [];
    rows.slice(1).forEach(function(cols){
      if(!cols.join('').trim()) return;
      var rec = {};
      rHeader.forEach(function(h, idx){ if(h) rec[h] = (cols[idx] || '').trim(); });
      if(!rec['机柜名称'] && !rec['SN号']) return;
      getAllBuiltinRackCols().forEach(function(c){ if(rec[c] == null) rec[c] = ''; });
      getCustomFields('rack').forEach(function(f){ if(rec[f.name] == null) rec[f.name] = ''; });
      rec['序号'] = parseInt(rec['序号'], 10) || (rArr.length + 1);
      rec['起始U位'] = parseInt(rec['起始U位'], 10) || 1;
      rec['占用U数'] = parseInt(rec['占用U数'], 10) || 1;
      rArr.push(rec);
    });
    return { rows: rArr, extraCols: extraRack };
  }
  if(modKey === 'drive'){
    var dHeader = rows[0].map(function(h){ return String(h || '').trim(); });
    var dArr = [];
    rows.slice(1).forEach(function(cols){
      if(!cols.join('').trim()) return;
      var rec = {};
      dHeader.forEach(function(h, idx){ if(h) rec[h] = (cols[idx] || '').trim(); });
      if(!rec['公共盘名称']) return;
      DRIVE_COLS.forEach(function(c){ if(rec[c] == null) rec[c] = ''; });
      dArr.push(rec);
    });
    return { rows: dArr, extraCols: [] };
  }
  if(modKey === 'ops'){
    var oHeader = rows[0].map(function(h){ return String(h || '').replace(/^\ufeff/, '').trim(); });
    var oArr = [];
    rows.slice(1).forEach(function(cols){
      if(!cols || cols.every(function(c){ return !String(c || '').trim(); })) return;
      var rec = {};
      OPS_COLS.forEach(function(k, idx){
        var hi = oHeader.indexOf(k);
        rec[k] = hi >= 0 ? String(cols[hi] || '').trim() : String(cols[idx] || '').trim();
      });
      if(!rec['序号']) rec['序号'] = oArr.length + 1;
      oArr.push(rec);
    });
    return { rows: oArr, extraCols: [] };
  }
  return { rows: [], extraCols: [] };
}

function getMergeRowRawKey(modKey, r){
  if(!r) return '';
  if(modKey === 'asset'){
    var sn = String(r['SN号'] || '').trim().toUpperCase();
    if(sn) return 'sn:' + sn;
    var comp = String(r['计算机名'] || '').trim().toUpperCase();
    if(comp) return 'comp:' + comp;
    var mac = String(r['MAC地址'] || '').trim().toUpperCase();
    if(mac) return 'mac:' + mac;
    return 'fallback:' + String(r['类别'] || '') + '|' + String(r['品牌'] || '') + '|' + String(r['型号'] || '') + '|' + String(r['使用人'] || '') + '|' + String(r['序号'] || '');
  }
  if(modKey === 'rack'){
    var rsn = String(r['SN号'] || '').trim().toUpperCase();
    if(rsn) return 'sn:' + rsn;
    return 'pos:' + String(r['机柜名称'] || '').trim().toUpperCase() + '@U' + String(r['起始U位'] || '') + '|' + String(r['设备名称'] || '').trim().toUpperCase();
  }
  if(modKey === 'drive'){
    var who = String(r['域账号'] || r['使用人'] || '').trim().toLowerCase();
    return 'drv:' + String(r['公共盘名称'] || '').trim().toLowerCase() + '|' + who + '|' + String(r['可见范围'] || '').trim().toLowerCase();
  }
  if(modKey === 'ops'){
    return 'ops:' + String(r['分类'] || '').trim().toLowerCase() + '|' + String(r['名称'] || '').trim().toLowerCase() + '|' + String(r['供应商/来源'] || '').trim().toLowerCase();
  }
  return String(r['序号'] || '');
}

function getMergeRowDisplayTitle(modKey, r){
  if(!r) return '未知条目';
  if(modKey === 'asset'){
    var parts = [];
    if(r['SN号']) parts.push('SN ' + r['SN号']);
    if(r['计算机名']) parts.push(r['计算机名']);
    if(r['类别'] || r['型号']) parts.push(((r['类别'] || '') + ' ' + (r['型号'] || '')).trim());
    if(r['使用人']) parts.push('使用人:' + r['使用人']);
    return parts.join(' · ') || ('资产 #' + (r['序号'] || ''));
  }
  if(modKey === 'rack'){
    return [r['机柜名称'] ? (r['机柜名称'] + ' U' + (r['起始U位'] || '')) : '', r['设备名称'], r['SN号'] ? ('SN ' + r['SN号']) : ''].filter(Boolean).join(' · ') || ('机房设备 #' + (r['序号'] || ''));
  }
  if(modKey === 'drive'){
    return [r['公共盘名称'], r['使用人'] || r['域账号'], r['可见范围']].filter(Boolean).join(' · ') || '公共盘权限条目';
  }
  if(modKey === 'ops'){
    return [r['分类'], r['名称']].filter(Boolean).join(' · ') || ('条目 #' + (r['序号'] || ''));
  }
  return '条目';
}

function buildUniqueRowKeyMap(modKey, rows){
  var map = {};
  var order = [];
  var dupCount = {};
  (rows || []).forEach(function(r){
    var raw = getMergeRowRawKey(modKey, r);
    dupCount[raw] = (dupCount[raw] || 0) + 1;
    var key = dupCount[raw] === 1 ? raw : (raw + '#' + dupCount[raw]);
    map[key] = r;
    order.push(key);
  });
  return { map: map, order: order };
}

function normalizeMergeVal(modKey, col, val){
  if(val == null) return '';
  if((modKey === 'asset' && isAssetDateCol(col)) || (modKey === 'rack' && isRackDateCol(col)) || (modKey === 'ops' && col === '到期日')){
    return fmtDate(val).trim();
  }
  return String(val).trim();
}

function getMergeCompareCols(modKey, baseRows, mineRows, theirsRows){
  var colSet = [];
  function addCol(c){ if(c && c !== '序号' && colSet.indexOf(c) < 0) colSet.push(c); }
  if(modKey === 'asset'){
    getAllBuiltinAssetCols().forEach(addCol);
    getCustomFields('asset').forEach(function(f){ addCol(f.name); });
  } else if(modKey === 'rack'){
    getAllBuiltinRackCols().forEach(addCol);
    getCustomFields('rack').forEach(function(f){ addCol(f.name); });
  } else if(modKey === 'drive'){
    DRIVE_COLS.forEach(addCol);
  } else if(modKey === 'ops'){
    OPS_COLS.forEach(addCol);
  }
  [baseRows, mineRows, theirsRows].forEach(function(list){
    (list || []).forEach(function(r){
      Object.keys(r || {}).forEach(addCol);
    });
  });
  return colSet;
}

function getMergeColLabel(modKey, col){
  if((modKey === 'asset' || modKey === 'rack') && typeof getFieldLabel === 'function'){
    return getFieldLabel(modKey, col);
  }
  return col;
}

function hasRowChanged(modKey, cols, rowA, rowB){
  for(var i = 0; i < cols.length; i++){
    var c = cols[i];
    if(normalizeMergeVal(modKey, c, rowA[c]) !== normalizeMergeVal(modKey, c, rowB[c])) return true;
  }
  return false;
}

function tryAutoMergeAppendLog(vb, vm, vt){
  // 若两边都在相同基准日志末尾追加了不同记录，自动无损拼接
  if(!vb){
    if(vm && vt && vm !== vt) return vt + '；' + vm;
    return null;
  }
  if(vm.indexOf(vb) === 0 && vt.indexOf(vb) === 0){
    var tailM = vm.slice(vb.length).replace(/^[；;\s]+/, '').trim();
    var tailT = vt.slice(vb.length).replace(/^[；;\s]+/, '').trim();
    if(tailM && tailT && tailM !== tailT){
      return (vb ? (vb + '；') : '') + tailT + '；' + tailM;
    }
  }
  return null;
}

function computeThreeWayMerge(modKey, baseRows, mineRows, theirsRows){
  var baseIdx = buildUniqueRowKeyMap(modKey, baseRows);
  var mineIdx = buildUniqueRowKeyMap(modKey, mineRows);
  var theirsIdx = buildUniqueRowKeyMap(modKey, theirsRows);
  var cols = getMergeCompareCols(modKey, baseRows, mineRows, theirsRows);

  // 合并顺序：以磁盘最新顺序为主干，再补上本机新增行
  var allKeys = [];
  var seen = {};
  function pushKey(k){ if(!seen[k]){ seen[k] = true; allKeys.push(k); } }
  theirsIdx.order.forEach(pushKey);
  mineIdx.order.forEach(pushKey);
  baseIdx.order.forEach(pushKey);

  var mergedEntries = []; // { key, row, deletedPlaceholder }
  var conflicts = [];
  var stats = {
    autoTakenTheirsFields: 0,
    autoKeptMineFields: 0,
    autoAddedTheirs: 0,
    autoAddedMine: 0,
    autoDeletedTheirs: 0,
    autoDeletedMine: 0,
    autoMergedLogs: 0
  };

  allKeys.forEach(function(k){
    var b = baseIdx.map[k] || null;
    var m = mineIdx.map[k] || null;
    var t = theirsIdx.map[k] || null;

    if(b && m && t){
      var out = Object.assign({}, t);
      cols.forEach(function(c){
        var vb = normalizeMergeVal(modKey, c, b[c]);
        var vm = normalizeMergeVal(modKey, c, m[c]);
        var vt = normalizeMergeVal(modKey, c, t[c]);
        if(vm === vt){
          out[c] = m[c] != null ? m[c] : '';
        } else if(vm === vb){
          out[c] = t[c] != null ? t[c] : '';
          stats.autoTakenTheirsFields++;
        } else if(vt === vb){
          out[c] = m[c] != null ? m[c] : '';
          stats.autoKeptMineFields++;
        } else {
          if(modKey === 'asset' && (c === '流转记录' || c === '维修记录')){
            var autoLog = tryAutoMergeAppendLog(vb, vm, vt);
            if(autoLog !== null){
              out[c] = autoLog;
              stats.autoMergedLogs++;
              return;
            }
          }
          out[c] = m[c] != null ? m[c] : '';
          conflicts.push({
            id: conflicts.length,
            type: 'field',
            rowKey: k,
            rowTitle: getMergeRowDisplayTitle(modKey, m),
            col: c,
            colLabel: getMergeColLabel(modKey, c),
            baseVal: vb,
            mineVal: vm,
            theirsVal: vt,
            choice: 'mine'
          });
        }
      });
      mergedEntries.push({ key: k, row: out });
    } else if(!b && m && !t){
      mergedEntries.push({ key: k, row: Object.assign({}, m) });
      stats.autoAddedMine++;
    } else if(!b && !m && t){
      mergedEntries.push({ key: k, row: Object.assign({}, t) });
      stats.autoAddedTheirs++;
    } else if(!b && m && t){
      var outNew = Object.assign({}, t);
      cols.forEach(function(c){
        var vm = normalizeMergeVal(modKey, c, m[c]);
        var vt = normalizeMergeVal(modKey, c, t[c]);
        if(vm === vt){
          outNew[c] = m[c] != null ? m[c] : '';
        } else if(!vm){
          outNew[c] = t[c] != null ? t[c] : '';
          stats.autoTakenTheirsFields++;
        } else if(!vt){
          outNew[c] = m[c] != null ? m[c] : '';
          stats.autoKeptMineFields++;
        } else {
          outNew[c] = m[c] != null ? m[c] : '';
          conflicts.push({
            id: conflicts.length,
            type: 'field',
            rowKey: k,
            rowTitle: getMergeRowDisplayTitle(modKey, m),
            col: c,
            colLabel: getMergeColLabel(modKey, c),
            baseVal: '',
            mineVal: vm,
            theirsVal: vt,
            choice: 'mine'
          });
        }
      });
      mergedEntries.push({ key: k, row: outNew });
    } else if(b && !m && t){
      if(!hasRowChanged(modKey, cols, b, t)){
        stats.autoDeletedMine++;
      } else {
        var diffCols = cols.filter(function(c){ return normalizeMergeVal(modKey, c, b[c]) !== normalizeMergeVal(modKey, c, t[c]); });
        var diffDesc = diffCols.map(function(c){ return getMergeColLabel(modKey, c) + '：' + (normalizeMergeVal(modKey, c, t[c]) || '（空）'); }).join('；');
        mergedEntries.push({ key: k, row: Object.assign({}, t), pendingDeleteKey: k });
        conflicts.push({
          id: conflicts.length,
          type: 'delete_vs_edit',
          rowKey: k,
          rowTitle: getMergeRowDisplayTitle(modKey, t),
          col: '__row__',
          colLabel: '整行删除 vs 同事修改',
          baseVal: '原记录存在',
          mineVal: '【删除该条记录】',
          theirsVal: '【保留并采纳同事修改】' + (diffDesc ? ('\n' + diffDesc) : ''),
          theirsRow: Object.assign({}, t),
          choice: 'theirs'
        });
      }
    } else if(b && m && !t){
      if(!hasRowChanged(modKey, cols, b, m)){
        stats.autoDeletedTheirs++;
      } else {
        var diffColsM = cols.filter(function(c){ return normalizeMergeVal(modKey, c, b[c]) !== normalizeMergeVal(modKey, c, m[c]); });
        var diffDescM = diffColsM.map(function(c){ return getMergeColLabel(modKey, c) + '：' + (normalizeMergeVal(modKey, c, m[c]) || '（空）'); }).join('；');
        mergedEntries.push({ key: k, row: Object.assign({}, m), pendingDeleteKey: k });
        conflicts.push({
          id: conflicts.length,
          type: 'edit_vs_delete',
          rowKey: k,
          rowTitle: getMergeRowDisplayTitle(modKey, m),
          col: '__row__',
          colLabel: '我的修改 vs 同事删除',
          baseVal: '原记录存在',
          mineVal: '【保留并采纳我的修改】' + (diffDescM ? ('\n' + diffDescM) : ''),
          theirsVal: '【跟随同事删除该记录】',
          mineRow: Object.assign({}, m),
          choice: 'mine'
        });
      }
    }
  });

  var mergedRows = finalizeMergedRows(modKey, mergedEntries, conflicts);
  return { mergedEntries: mergedEntries, mergedRows: mergedRows, conflicts: conflicts, stats: stats };
}

function finalizeMergedRows(modKey, mergedEntries, conflicts){
  var entryByKey = {};
  var cloned = mergedEntries.map(function(e){
    var copy = { key: e.key, row: Object.assign({}, e.row), keep: true };
    entryByKey[e.key] = copy;
    return copy;
  });
  (conflicts || []).forEach(function(cf){
    var ent = entryByKey[cf.rowKey];
    if(!ent) return;
    if(cf.type === 'field'){
      ent.row[cf.col] = (cf.choice === 'theirs') ? cf.theirsVal : cf.mineVal;
    } else if(cf.type === 'delete_vs_edit'){
      ent.keep = (cf.choice === 'theirs');
    } else if(cf.type === 'edit_vs_delete'){
      ent.keep = (cf.choice === 'mine');
    }
  });
  var out = cloned.filter(function(e){ return e.keep; }).map(function(e, idx){
    var r = e.row;
    if(modKey === 'asset' || modKey === 'rack' || modKey === 'ops'){
      r['序号'] = idx + 1;
    }
    if(modKey === 'rack'){
      r['起始U位'] = parseInt(r['起始U位'], 10) || 1;
      r['占用U数'] = parseInt(r['占用U数'], 10) || 1;
    }
    return r;
  });
  return out;
}

function formatMergeSummary(stats, conflictCount){
  if(!stats) return '已完成合并';
  var parts = [];
  if(stats.autoAddedTheirs) parts.push('纳入同事新增 ' + stats.autoAddedTheirs + ' 条');
  if(stats.autoTakenTheirsFields) parts.push('纳入同事修改 ' + stats.autoTakenTheirsFields + ' 处');
  if(stats.autoDeletedTheirs) parts.push('同步同事删除 ' + stats.autoDeletedTheirs + ' 条');
  if(stats.autoAddedMine) parts.push('保留本机新增 ' + stats.autoAddedMine + ' 条');
  if(stats.autoKeptMineFields) parts.push('保留本机修改 ' + stats.autoKeptMineFields + ' 处');
  if(stats.autoDeletedMine) parts.push('执行本机删除 ' + stats.autoDeletedMine + ' 条');
  if(stats.autoMergedLogs) parts.push('自动拼接日志 ' + stats.autoMergedLogs + ' 处');
  if(conflictCount) parts.push('人工裁决冲突 ' + conflictCount + ' 处');
  return parts.length ? parts.join('、') : '双方数据一致，已同步最新版本';
}

function buildModuleCsvContent(modKey, rows, extraCols){
  var list = rows || getModuleCurrentRows(modKey);
  if(modKey === 'asset'){
    var cols = getActiveAssetCols(list).slice();
    (extraCols || []).forEach(function(c){ if(c && cols.indexOf(c) < 0) cols.push(c); });
    var lines = [cols.join(',')];
    list.forEach(function(r){
      lines.push(cols.map(function(c){ return csvEscape(isAssetDateCol(c) ? fmtDate(r[c]) : r[c]); }).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  }
  if(modKey === 'rack'){
    var rCols = getActiveRackCols(list).slice();
    (extraCols || []).forEach(function(c){ if(c && rCols.indexOf(c) < 0) rCols.push(c); });
    var rLines = [rCols.join(',')];
    list.forEach(function(r){
      rLines.push(rCols.map(function(c){ return csvEscape(isRackDateCol(c) ? fmtDate(r[c]) : r[c]); }).join(','));
    });
    return '\ufeff' + rLines.join('\r\n');
  }
  if(modKey === 'drive'){
    var dLines = [DRIVE_COLS.join(',')];
    list.forEach(function(r){
      dLines.push(DRIVE_COLS.map(function(c){ return csvEscape(r[c]); }).join(','));
    });
    return '\ufeff' + dLines.join('\r\n');
  }
  if(modKey === 'ops'){
    var oLines = ['\ufeff' + OPS_COLS.join(',')];
    list.forEach(function(r, idx){
      oLines.push(OPS_COLS.map(function(k){
        var v = (k === '序号') ? (r[k] || (idx + 1)) : (r[k] != null ? r[k] : '');
        var s = String(v);
        return /[",\r\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s;
      }).join(','));
    });
    return oLines.join('\r\n') + '\r\n';
  }
  return '';
}

function applyMergedModuleRows(modKey, finalRows, extraCols){
  if(modKey === 'asset'){
    data = cloneRowList(finalRows);
    if(Array.isArray(extraCols)){
      extraCols.forEach(function(c){ if(c && _csvExtraAssetCols.indexOf(c) < 0) _csvExtraAssetCols.push(c); });
    }
    if(data.some(function(r){ return !!(r['保修到期'] || r['借用归还日']); })) _csvHasWarrantyCols = true;
    if(data.some(function(r){ return EXT_PERF_COLS.some(function(c){ return !!r[c]; }); })) _csvHasPerfCols = true;
    if(data.some(function(r){ return r['权属'] === '租用' || EXT_LEASE_COLS.slice(1).some(function(c){ return !!r[c]; }); })) _csvHasLeaseCols = true;
    if(data.some(function(r){ return !!r['维修记录']; })) _csvHasRepairCols = true;
    fillSelects();
    renderList();
    updateHeaderPills();
    if(typeof updateKpiDashboard === 'function') updateKpiDashboard();
  } else if(modKey === 'rack'){
    rackData = cloneRowList(finalRows);
    if(Array.isArray(extraCols)){
      extraCols.forEach(function(c){ if(c && _csvExtraRackCols.indexOf(c) < 0) _csvExtraRackCols.push(c); });
    }
    if(rackData.some(function(r){ return !!r['规格配置']; })) _csvHasRackPerfCols = true;
    if(rackData.some(function(r){ return r['权属'] === '租用' || EXT_LEASE_COLS.slice(1).some(function(c){ return !!r[c]; }); })) _csvHasRackLeaseCols = true;
    syncCabinetsFromData();
    renderRackAll();
    updateHeaderPills();
    if(typeof updateKpiDashboard === 'function') updateKpiDashboard();
  } else if(modKey === 'drive'){
    driveData = cloneRowList(finalRows);
    fillDriveSelects();
    renderDriveList();
    updateHeaderPills();
  } else if(modKey === 'ops'){
    opsData = cloneRowList(finalRows);
    renderOpsList();
    updateHeaderPills();
  }
}

async function tryThreeWayMergeForSave(modKey, diskFile, displayName){
  var baseRows = _collabBaseSnapshots[modKey];
  if(!Array.isArray(baseRows)) return { status: 'fallback' };
  try{
    var diskText = await readCsvAutoEncoding(diskFile);
    var parsedDisk = parseModuleCsvRows(modKey, diskText);
    if(!parsedDisk || !Array.isArray(parsedDisk.rows)) return { status: 'fallback' };
    var mineRows = getModuleCurrentRows(modKey);
    var res = computeThreeWayMerge(modKey, baseRows, mineRows, parsedDisk.rows);
    if(!res.conflicts.length){
      return {
        status: 'merged',
        finalRows: res.mergedRows,
        extraCols: parsedDisk.extraCols,
        summary: formatMergeSummary(res.stats, 0)
      };
    }
    var decision = await openMergeConflictModal(modKey, displayName, res, diskFile.lastModified, parsedDisk.extraCols);
    if(!decision || decision.action !== 'apply'){
      return { status: 'cancelled' };
    }
    return {
      status: 'merged',
      finalRows: decision.finalRows,
      extraCols: parsedDisk.extraCols,
      summary: formatMergeSummary(res.stats, res.conflicts.length)
    };
  }catch(e){
    return { status: 'fallback' };
  }
}

/* ----- 3. 冲突解决弹窗交互 ----- */
function openMergeConflictModal(modKey, displayName, mergeRes, diskModMs, extraCols){
  return new Promise(function(resolve){
    var ov = document.getElementById('mergeConflictModal');
    if(!ov){ resolve({ action: 'cancel' }); return; }
    _mergeConflictCtx = {
      modKey: modKey,
      displayName: displayName || modKey,
      mergeRes: mergeRes,
      extraCols: extraCols || [],
      resolve: resolve
    };
    var titleEl = document.getElementById('mergeConflictTitle');
    var subEl = document.getElementById('mergeConflictSub');
    if(titleEl) titleEl.textContent = '发现 ' + mergeRes.conflicts.length + ' 处字段冲突 — ' + (displayName || modKey);
    if(subEl) subEl.textContent = '磁盘文件于 ' + formatTimeShortFromMs(diskModMs) + ' 被外部修改。其余未冲突的行与字段已自动无损合并，仅需对以下冲突项二选一。';
    renderMergeConflictModalBody();
    ov.style.display = 'flex';
    syncBodyModalLock();
  });
}

function renderMergeConflictModalBody(){
  if(!_mergeConflictCtx) return;
  var mr = _mergeConflictCtx.mergeRes;
  var pillsEl = document.getElementById('mergeSummaryPills');
  var listEl = document.getElementById('mergeConflictList');
  if(pillsEl){
    var autoTotal = (mr.stats.autoAddedTheirs || 0) + (mr.stats.autoTakenTheirsFields || 0) + (mr.stats.autoDeletedTheirs || 0)
      + (mr.stats.autoAddedMine || 0) + (mr.stats.autoKeptMineFields || 0) + (mr.stats.autoDeletedMine || 0) + (mr.stats.autoMergedLogs || 0);
    pillsEl.innerHTML = '<span class="merge-pill ok">✓ 已自动合并 ' + autoTotal + ' 处变更</span>'
      + '<span class="merge-pill warn">⚠ 待选择冲突 ' + mr.conflicts.length + ' 处</span>';
  }
  if(listEl){
    listEl.innerHTML = mr.conflicts.map(function(cf, idx){
      var mSel = cf.choice !== 'theirs';
      var tSel = cf.choice === 'theirs';
      var mEmpty = !cf.mineVal;
      var tEmpty = !cf.theirsVal;
      return '<div class="merge-conflict-card">'
        + '<div class="merge-conflict-head">'
        + '<span class="merge-conflict-title">' + (idx + 1) + '. ' + esc(cf.rowTitle) + '</span>'
        + '<span class="merge-conflict-field">' + esc(cf.colLabel) + '</span>'
        + '</div>'
        + '<div class="merge-base-hint">打开时原值：' + (cf.baseVal ? esc(cf.baseVal) : '（空）') + '</div>'
        + '<div class="merge-choice-grid">'
        + '<button type="button" class="merge-choice-opt' + (mSel ? ' selected' : '') + '" onclick="selectMergeConflictChoice(' + idx + ',\'mine\')">'
        + '<div class="merge-choice-opt-head"><span>我的修改（本机）</span><span>' + (mSel ? '✓ 已选' : '选择') + '</span></div>'
        + '<div class="merge-choice-val' + (mEmpty ? ' empty' : '') + '">' + (mEmpty ? '（留空）' : esc(cf.mineVal)) + '</div>'
        + '</button>'
        + '<button type="button" class="merge-choice-opt' + (tSel ? ' selected' : '') + '" onclick="selectMergeConflictChoice(' + idx + ',\'theirs\')">'
        + '<div class="merge-choice-opt-head"><span>磁盘最新（同事）</span><span>' + (tSel ? '✓ 已选' : '选择') + '</span></div>'
        + '<div class="merge-choice-val' + (tEmpty ? ' empty' : '') + '">' + (tEmpty ? '（留空）' : esc(cf.theirsVal)) + '</div>'
        + '</button>'
        + '</div></div>';
    }).join('');
  }
}

function selectMergeConflictChoice(idx, side){
  if(!_mergeConflictCtx || !_mergeConflictCtx.mergeRes.conflicts[idx]) return;
  _mergeConflictCtx.mergeRes.conflicts[idx].choice = (side === 'theirs') ? 'theirs' : 'mine';
  renderMergeConflictModalBody();
}

function selectAllMergeChoices(side){
  if(!_mergeConflictCtx) return;
  var target = (side === 'theirs') ? 'theirs' : 'mine';
  _mergeConflictCtx.mergeRes.conflicts.forEach(function(cf){ cf.choice = target; });
  renderMergeConflictModalBody();
}

function exportMineBackupFromConflict(){
  if(!_mergeConflictCtx) return;
  var mk = _mergeConflictCtx.modKey;
  var csv = buildModuleCsvContent(mk, getModuleCurrentRows(mk));
  var fname = (mk === 'asset' ? '资产' : (mk === 'rack' ? '机房' : (mk === 'drive' ? '公共盘' : '软件耗材'))) + '_冲突前本机备份_' + stamp() + '.csv';
  download(fname, csv, 'text/csv;charset=utf-8');
  showToast('已导出本机备份：' + fname);
}

function confirmMergeConflictModal(){
  if(!_mergeConflictCtx) return;
  var ctx = _mergeConflictCtx;
  _mergeConflictCtx = null;
  var ov = document.getElementById('mergeConflictModal');
  if(ov) ov.style.display = 'none';
  syncBodyModalLock();
  var finalRows = finalizeMergedRows(ctx.modKey, ctx.mergeRes.mergedEntries, ctx.mergeRes.conflicts);
  if(ctx.resolve) ctx.resolve({ action: 'apply', finalRows: finalRows });
}

function cancelMergeConflictModal(){
  var ov = document.getElementById('mergeConflictModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
  var ctx = _mergeConflictCtx;
  _mergeConflictCtx = null;
  if(ctx && ctx.resolve) ctx.resolve({ action: 'cancel' });
}

async function smartMergeExternallyChangedFiles(){
  var keys = Object.keys(_extChangedMods);
  if(!keys.length){
    dismissExternalConflictBanner();
    return;
  }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    var isModDirty = (k === 'asset' && typeof dirty !== 'undefined' && dirty)
      || (k === 'rack' && typeof rackDirty !== 'undefined' && rackDirty)
      || (k === 'drive' && typeof driveDirty !== 'undefined' && driveDirty)
      || (k === 'ops' && typeof opsDirty !== 'undefined' && opsDirty);
    if(isModDirty){
      if(k === 'asset') await saveToCsvFile(false);
      else if(k === 'rack') await saveRackToCsv();
      else if(k === 'drive') await saveDriveToCsv();
      else if(k === 'ops') await saveOpsToCsv();
    } else {
      // 该模块本地没改动，直接静默重载最新即可
      var info = _extChangedMods[k];
      if(info && info.handle && info.handle.getFile){
        try{
          var f = await info.handle.getFile();
          var txt = await readCsvAutoEncoding(f);
          fileLastMod[k] = f.lastModified || 0;
          if(k === 'asset') loadCsvText(txt, info.handle.name);
          else if(k === 'rack') loadRackCsvText(txt, info.handle.name);
          else if(k === 'drive') loadDriveCsvText(txt, info.handle.name);
          else if(k === 'ops') loadOpsCsvText(txt, info.handle.name);
          delete _extChangedMods[k];
        }catch(e){}
      }
    }
  }
  renderExternalConflictBanner();
}

function initCollabSystem(){
  getCollabClientId();
  syncCollabUI();
  startCollabPolling();
  // 当标脏状态变化时，同步顶部编辑锁条的「保存并释放锁」按钮显示
  ['markDirty','clearDirty','markRackDirty','clearRackDirty','markDriveDirty','clearDriveDirty','markOpsDirty','clearOpsDirty'].forEach(function(fnName){
    if(typeof window[fnName] === 'function' && !window[fnName]._collabWrapped){
      var orig = window[fnName];
      var wrapped = function(){
        var ret = orig.apply(this, arguments);
        if(_collabLock.state === 'mine') syncCollabUI();
        return ret;
      };
      wrapped._collabWrapped = true;
      window[fnName] = wrapped;
    }
  });
}

