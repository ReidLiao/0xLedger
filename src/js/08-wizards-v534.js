/* =====================================================================
   v5.3.4 全站运维闭环增强套件：
   1. 全模块防抖自动保存（机房 / 公共盘 / 软件耗材）
   2. 多人协作盘点进度导出与按 SN 无损合并
   3. 新员工入职一键配发向导（库存出库 + 公共盘授权 + A4 领用签收单）
   4. 资产一键换机 / 调拨向导（以新换旧 / 移交他人 + 双向流转记录 + 交接单）
   5. 一键导出月度综合汇总 Excel（多 Sheet .xlsx 汇报包，纯前端零依赖）
   ===================================================================== */

// --- 1. 全模块防抖自动保存 ---
var _modAutoSaveTimers = {};
function scheduleModuleAutoSave(mod){
  if(!isAutoSaveEnabled()) return;
  if(_modAutoSaveTimers[mod]) clearTimeout(_modAutoSaveTimers[mod]);
  _modAutoSaveTimers[mod] = setTimeout(function(){
    delete _modAutoSaveTimers[mod];
    if(!isAutoSaveEnabled()) return;
    if(mod === 'rack' && typeof rackFileHandle !== 'undefined' && rackFileHandle && rackFileHandle.createWritable){
      saveRackToCsv(true);
    } else if(mod === 'drive' && typeof driveFileHandle !== 'undefined' && driveFileHandle && driveFileHandle.createWritable){
      saveDriveToCsv(true);
    } else if(mod === 'ops' && typeof opsFileHandle !== 'undefined' && opsFileHandle && opsFileHandle.createWritable){
      saveOpsToCsv(true);
    }
  }, 600);
}

// --- 2. 多人协作盘点进度导出与无损合并 ---
function exportInventoryProgressJson(){
  var recCnt = Object.keys((invState && invState.records) || {}).length;
  var extCnt = (invState && Array.isArray(invState.extras)) ? invState.extras.length : 0;
  if(!recCnt && !extCnt){
    showToast('当前还没有任何盘点打钩或盘盈记录可导出');
    return;
  }
  var op = (typeof getOperatorName === 'function' && getOperatorName()) ? getOperatorName() : '未署名';
  var payload = {
    type: '0xLedger_inventory_progress',
    version: 1,
    exportedAt: new Date().toISOString(),
    operator: op,
    records: invState.records || {},
    extras: invState.extras || []
  };
  var fname = '盘点进度_' + op.replace(/[\\/:*?"<>|\s]+/g, '') + '_' + stamp() + '.json';
  download(fname, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  if(typeof recordAuditLog === 'function') recordAuditLog('多人协作', '导出盘点进度', fname + '（已核对 ' + recCnt + ' 条，盘盈 ' + extCnt + ' 条）');
  showToast('✓ 已导出盘点进度（' + recCnt + ' 条核对，' + extCnt + ' 条盘盈）');
}

function mergeInventoryProgressPayload(payload){
  if(!payload || typeof payload !== 'object' || (!payload.records && !payload.extras)){
    return { ok: false, error: '无效的盘点进度 JSON 文件' };
  }
  var impRecs = (payload.records && typeof payload.records === 'object') ? payload.records : {};
  var impExtras = Array.isArray(payload.extras) ? payload.extras : [];
  if(!invState.records) invState.records = {};
  if(!Array.isArray(invState.extras)) invState.extras = [];

  var added = 0, updated = 0, kept = 0, extraAdded = 0;
  Object.keys(impRecs).forEach(function(k){
    var inc = impRecs[k];
    if(!inc || !inc.state) return;
    var cur = invState.records[k];
    if(!cur || !cur.state){
      invState.records[k] = { state: inc.state, note: String(inc.note || '').trim(), time: String(inc.time || '') };
      added++;
      return;
    }
    var curT = String(cur.time || '');
    var incT = String(inc.time || '');
    var curNote = String(cur.note || '').trim();
    var incNote = String(inc.note || '').trim();
    var mergedNote = curNote;
    if(incNote && curNote !== incNote){
      mergedNote = curNote ? (curNote.indexOf(incNote) >= 0 ? curNote : (curNote + '；' + incNote)) : incNote;
    }
    if(incT && (!curT || incT > curT)){
      invState.records[k] = { state: inc.state, note: mergedNote, time: incT };
      updated++;
    } else if(mergedNote !== curNote){
      cur.note = mergedNote;
      updated++;
    } else {
      kept++;
    }
  });

  var extSig = {};
  invState.extras.forEach(function(e){
    var sig = e.sn ? ('SN:' + String(e.sn).trim().toUpperCase()) : ('TXT:' + (e.cat||'') + '|' + (e.user||'') + '|' + (e.loc||'') + '|' + (e.note||''));
    extSig[sig] = true;
  });
  impExtras.forEach(function(e){
    if(!e || typeof e !== 'object') return;
    var sig = e.sn ? ('SN:' + String(e.sn).trim().toUpperCase()) : ('TXT:' + (e.cat||'') + '|' + (e.user||'') + '|' + (e.loc||'') + '|' + (e.note||''));
    if(!extSig[sig]){
      invState.extras.push(Object.assign({}, e));
      extSig[sig] = true;
      extraAdded++;
    }
  });

  saveInventoryState();
  return { ok: true, added: added, updated: updated, kept: kept, extraAdded: extraAdded, operator: payload.operator || '同事' };
}

function onImportInvProgressFile(ev){
  var f = ev && ev.target && ev.target.files ? ev.target.files[0] : null;
  if(!f) return;
  var rd = new FileReader();
  rd.onload = function(){
    try{
      var obj = JSON.parse(rd.result);
      var res = mergeInventoryProgressPayload(obj);
      if(!res.ok){ showToast(res.error); return; }
      renderInventory();
      var summary = '已合并「' + res.operator + '」的盘点进度：新增核对 ' + res.added + ' 条'
        + (res.updated ? ('，更新 ' + res.updated + ' 条') : '')
        + (res.extraAdded ? ('，合并盘盈 ' + res.extraAdded + ' 条') : '') + '。';
      if(typeof recordAuditLog === 'function') recordAuditLog('多人协作', '合并盘点进度', summary);
      showToast('✓ ' + summary);
    }catch(e){
      showToast('解析盘点进度 JSON 失败，请确认选择了正确的进度文件');
    }
  };
  rd.readAsText(f, 'utf-8');
  ev.target.value = '';
}

// --- 3. 新员工入职一键配发向导 ---
var _obSelectedNos = {};
var _obSelectedDrives = {};

function openOnboardModal(){
  var ov = document.getElementById('onboardModal');
  if(!ov) return;
  _obSelectedNos = {};
  _obSelectedDrives = {};
  document.getElementById('obUser').value = '';
  document.getElementById('obAccount').value = '';
  document.getElementById('obInst').value = '';
  document.getElementById('obLoc').value = '';
  document.getElementById('obDate').value = todayYmdLocal();
  document.getElementById('obNote').value = '';
  document.getElementById('obDevKw').value = '';
  document.getElementById('obOnlyIdle').checked = true;
  document.getElementById('obMsg').textContent = '';

  var dl = document.getElementById('obInstList');
  if(dl){
    var insts = uniq((OPTIONS.inst || []).concat((data || []).map(function(r){ return r['机构']; })));
    dl.innerHTML = insts.map(function(x){ return '<option value="' + esc(x) + '">'; }).join('');
  }
  renderOnboardDeviceList();
  renderOnboardDriveList();
  ov.style.display = 'flex';
  syncBodyModalLock();
  setTimeout(function(){ var inp = document.getElementById('obUser'); if(inp) inp.focus(); }, 30);
}
function closeOnboardModal(){
  var ov = document.getElementById('onboardModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}

function renderOnboardDeviceList(){
  var box = document.getElementById('obDevList');
  var cntEl = document.getElementById('obSelectedDevCnt');
  if(!box) return;
  var onlyIdle = !!(document.getElementById('obOnlyIdle') && document.getElementById('obOnlyIdle').checked);
  var kw = (document.getElementById('obDevKw') ? document.getElementById('obDevKw').value : '').trim().toLowerCase();

  var pool = (data || []).filter(function(r){
    var st = String(r['状态'] || '').trim();
    if(onlyIdle && st !== '闲置' && st !== '备用' && st !== '备机') return false;
    if(st === '退域') return false;
    if(kw){
      var hay = [r['类别'], r['品牌'], r['型号'], r['SN号'], r['计算机名'], r['机构'], r['位置'], r['使用人']].join(' ').toLowerCase();
      if(hay.indexOf(kw) < 0) return false;
    }
    return true;
  });

  if(cntEl) cntEl.textContent = String(Object.keys(_obSelectedNos).length);
  if(!pool.length){
    box.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12.5px">' + (onlyIdle ? '暂无符合条件的闲置 / 备用库存设备（可取消勾选「仅看闲置 / 备用」查看全部）' : '当前终端资产台账为空') + '</div>';
    return;
  }
  box.innerHTML = pool.slice(0, 120).map(function(r){
    var no = String(r['序号']);
    var checked = !!_obSelectedNos[no];
    var title = (r['类别'] || '设备') + ' · ' + formatBrandModel(r['品牌'], r['型号']);
    var meta = [r['SN号'] ? ('SN: ' + r['SN号']) : '', r['计算机名'] || '', r['内存'] || '', r['位置'] || '', '当前状态:' + (r['状态'] || '—') + (r['使用人'] ? (' (' + r['使用人'] + ')') : '')].filter(Boolean).join(' · ');
    return '<label class="wizard-pick-item' + (checked ? ' checked' : '') + '">'
      + '<input type="checkbox"' + (checked ? ' checked' : '') + ' onchange="toggleOnboardDev(\'' + escJs(no) + '\', this.checked)">'
      + '<div class="wizard-pick-main"><div class="wizard-pick-title">' + esc(title) + '</div><div class="wizard-pick-sub">' + esc(meta) + '</div></div>'
      + '</label>';
  }).join('');
}

function toggleOnboardDev(no, checked){
  if(checked) _obSelectedNos[String(no)] = true;
  else delete _obSelectedNos[String(no)];
  renderOnboardDeviceList();
}

function renderOnboardDriveList(){
  var sec = document.getElementById('obDriveSection');
  var box = document.getElementById('obDriveList');
  var cntEl = document.getElementById('obSelectedDriveCnt');
  if(!sec || !box) return;
  var canDrive = (typeof isModuleEnabled === 'function') ? isModuleEnabled('drive') : true;
  var drives = uniq((typeof driveData !== 'undefined' && Array.isArray(driveData) ? driveData : []).map(function(r){ return (r['公共盘名称'] || '').trim(); }));
  if(!canDrive || !drives.length){
    sec.style.display = 'none';
    return;
  }
  sec.style.display = 'block';
  if(cntEl) cntEl.textContent = String(Object.keys(_obSelectedDrives).length);
  box.innerHTML = drives.map(function(dName){
    var checked = !!_obSelectedDrives[dName];
    return '<label class="wizard-pick-item' + (checked ? ' checked' : '') + '">'
      + '<input type="checkbox"' + (checked ? ' checked' : '') + ' onchange="toggleOnboardDrive(\'' + escJs(dName) + '\', this.checked)">'
      + '<div class="wizard-pick-main"><div class="wizard-pick-title">' + esc(dName) + '</div></div>'
      + '</label>';
  }).join('');
}

function toggleOnboardDrive(dName, checked){
  if(checked) _obSelectedDrives[dName] = true;
  else delete _obSelectedDrives[dName];
  renderOnboardDriveList();
}

function executeOnboardWizard(printReceipt){
  var user = (document.getElementById('obUser').value || '').trim();
  var acct = (document.getElementById('obAccount').value || '').trim();
  var inst = (document.getElementById('obInst').value || '').trim();
  var loc = (document.getElementById('obLoc').value || '').trim();
  var dateStr = (document.getElementById('obDate').value || '').trim() || todayYmdLocal();
  var note = (document.getElementById('obNote').value || '').trim();
  var msgEl = document.getElementById('obMsg');
  var selNos = Object.keys(_obSelectedNos);
  var selDrives = Object.keys(_obSelectedDrives);

  if(!user){
    if(msgEl) msgEl.textContent = '请先填写新员工姓名';
    document.getElementById('obUser').focus();
    return;
  }
  if(!selNos.length && !selDrives.length){
    if(msgEl) msgEl.textContent = '请至少勾选 1 台要配发的设备或 1 个要开通的公共盘';
    return;
  }

  var assignedRows = [];
  if(selNos.length){
    pushUndo('asset', '新员工入职配发：' + user + ' (' + selNos.length + '台)');
    selNos.forEach(function(noStr){
      var rec = (data || []).find(function(x){ return String(x['序号']) === noStr; });
      if(!rec) return;
      rec['状态'] = '在用';
      rec['使用人'] = user;
      if(acct) rec['域账号'] = acct;
      if(inst) rec['机构'] = inst;
      if(loc) rec['位置'] = loc;
      appendHistoryLog(rec, dateStr + ' 新员工入职领用→' + user + (loc ? ('(' + loc + ')') : '') + (note ? ('：' + note) : ''));
      assignedRows.push(rec);
    });
    fillSelects();
    renderList();
    updateHeaderPills();
    updateKpiDashboard();
    markDirty('已为新员工「' + user + '」配发 ' + assignedRows.length + ' 台设备。');
    afterAssetMutated('', true);
  }

  var addedDrives = 0;
  if(selDrives.length && typeof driveData !== 'undefined'){
    var level = (document.getElementById('obDriveLevel') && document.getElementById('obDriveLevel').value) || '读写';
    var scope = (document.getElementById('obDriveScope') && document.getElementById('obDriveScope').value.trim()) || inst || '';
    pushUndo('drive', '新员工入职开通公共盘：' + user);
    selDrives.forEach(function(dName){
      var dup = driveData.some(function(r){
        return r['公共盘名称'] === dName && ((acct && r['域账号'] === acct) || r['使用人'] === user);
      });
      if(dup) return;
      driveData.push({
        '公共盘名称': dName,
        '使用人': user,
        '域账号': acct,
        '权限级别': level,
        '可见范围': scope,
        '备注': dateStr + ' 入职开通' + (note ? (' · ' + note) : '')
      });
      addedDrives++;
    });
    if(addedDrives){
      fillDriveSelects();
      renderDriveList();
      updateHeaderPills();
      markDriveDirty('已为新员工「' + user + '」开通 ' + addedDrives + ' 个公共盘权限。');
    }
  }

  var summary = '新员工「' + user + '」配发完成：设备 ' + assignedRows.length + ' 台' + (addedDrives ? ('、公共盘 ' + addedDrives + ' 个') : '');
  if(typeof recordAuditLog === 'function') recordAuditLog('终端资产', '入职一键配发', summary);
  closeOnboardModal();
  showToast('✓ ' + summary);

  if(printReceipt && assignedRows.length && typeof openReceiptModal === 'function'){
    openReceiptModal({
      rows: assignedRows,
      type: '领用',
      user: user,
      remark: note || '新员工入职资产领用配发'
    });
  }
}

// --- 4. 资产一键换机 / 调拨向导 ---
var _swapMode = 'swap';
var _swapSelectedCandNo = '';

function openSwapTransferModal(no){
  var rec = (data || []).find(function(x){ return String(x['序号']) === String(no); });
  if(!rec){ showToast('未找到该资产记录'); return; }
  var ov = document.getElementById('swapTransferModal');
  if(!ov) return;
  document.getElementById('swapSourceNo').value = String(rec['序号']);
  _swapSelectedCandNo = '';
  document.getElementById('swapCandKw').value = '';
  document.getElementById('swapDate').value = todayYmdLocal();
  document.getElementById('trfDate').value = todayYmdLocal();
  document.getElementById('swapNote').value = '';
  document.getElementById('trfNewUser').value = '';
  document.getElementById('trfNewAccount').value = '';
  document.getElementById('trfNewInst').value = rec['机构'] || '';
  document.getElementById('trfNewLoc').value = rec['位置'] || '';
  document.getElementById('trfNote').value = '';
  document.getElementById('swapMsg').textContent = '';

  var sumEl = document.getElementById('swapSourceSummary');
  if(sumEl){
    sumEl.innerHTML = '<b>当前设备：</b>' + esc((rec['类别'] || '设备') + ' · ' + formatBrandModel(rec['品牌'], rec['型号']))
      + (rec['SN号'] ? (' · <span class="mono-val">SN: ' + esc(rec['SN号']) + '</span>') : '')
      + (rec['计算机名'] ? (' · ' + esc(rec['计算机名'])) : '')
      + '<br><b>当前归属：</b>使用人 <b>' + esc(rec['使用人'] || '（空）') + '</b>'
      + (rec['域账号'] ? (' (' + esc(rec['域账号']) + ')') : '')
      + (rec['机构'] ? (' · ' + esc(rec['机构'])) : '')
      + (rec['位置'] ? (' · ' + esc(rec['位置'])) : '')
      + ' · 状态：' + esc(rec['状态'] || '—');
  }

  switchSwapTransferMode(rec['使用人'] ? 'swap' : 'transfer');
  renderSwapCandidateList();
  ov.style.display = 'flex';
  syncBodyModalLock();
}
function closeSwapTransferModal(){
  var ov = document.getElementById('swapTransferModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}
function switchSwapTransferMode(mode){
  _swapMode = (mode === 'transfer') ? 'transfer' : 'swap';
  var tS = document.getElementById('swapTabSwap'), tT = document.getElementById('swapTabTransfer');
  var pS = document.getElementById('swapPaneSwap'), pT = document.getElementById('swapPaneTransfer');
  if(tS) tS.classList.toggle('active', _swapMode === 'swap');
  if(tT) tT.classList.toggle('active', _swapMode === 'transfer');
  if(pS) pS.style.display = (_swapMode === 'swap') ? 'block' : 'none';
  if(pT) pT.style.display = (_swapMode === 'transfer') ? 'block' : 'none';
  var m = document.getElementById('swapMsg'); if(m) m.textContent = '';
}
function renderSwapCandidateList(){
  var box = document.getElementById('swapCandList');
  if(!box) return;
  var srcNo = document.getElementById('swapSourceNo') ? document.getElementById('swapSourceNo').value : '';
  var kw = (document.getElementById('swapCandKw') ? document.getElementById('swapCandKw').value : '').trim().toLowerCase();
  var pool = (data || []).filter(function(r){
    if(String(r['序号']) === String(srcNo)) return false;
    var st = String(r['状态'] || '').trim();
    if(st !== '闲置' && st !== '备用' && st !== '备机') return false;
    if(kw){
      var hay = [r['类别'], r['品牌'], r['型号'], r['SN号'], r['计算机名'], r['位置']].join(' ').toLowerCase();
      if(hay.indexOf(kw) < 0) return false;
    }
    return true;
  });
  if(!pool.length){
    box.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:12.5px">没有找到闲置或备用状态的接替设备</div>';
    return;
  }
  box.innerHTML = pool.slice(0, 80).map(function(r){
    var no = String(r['序号']);
    var sel = (_swapSelectedCandNo === no);
    var title = (r['类别'] || '设备') + ' · ' + formatBrandModel(r['品牌'], r['型号']);
    var sub = [r['SN号'] ? ('SN:' + r['SN号']) : '', r['计算机名'] || '', r['内存'] || '', r['位置'] || '', r['状态'] || ''].filter(Boolean).join(' · ');
    return '<label class="wizard-pick-item' + (sel ? ' checked' : '') + '">'
      + '<input type="radio" name="swapCandRadio"' + (sel ? ' checked' : '') + ' onchange="selectSwapCandidate(\'' + escJs(no) + '\')">'
      + '<div class="wizard-pick-main"><div class="wizard-pick-title">' + esc(title) + '</div><div class="wizard-pick-sub">' + esc(sub) + '</div></div>'
      + '</label>';
  }).join('');
}
function selectSwapCandidate(no){
  _swapSelectedCandNo = String(no);
  renderSwapCandidateList();
}
function executeSwapTransfer(printReceipt){
  var srcNo = document.getElementById('swapSourceNo') ? document.getElementById('swapSourceNo').value : '';
  var oldRec = (data || []).find(function(x){ return String(x['序号']) === String(srcNo); });
  var msgEl = document.getElementById('swapMsg');
  if(!oldRec){ if(msgEl) msgEl.textContent = '原设备不存在'; return; }

  if(_swapMode === 'swap'){
    if(!_swapSelectedCandNo){
      if(msgEl) msgEl.textContent = '请先从列表中选择 1 台接替的新设备';
      return;
    }
    var newRec = (data || []).find(function(x){ return String(x['序号']) === String(_swapSelectedCandNo); });
    if(!newRec){ if(msgEl) msgEl.textContent = '所选接替设备不存在'; return; }

    var oldUser = (oldRec['使用人'] || '').trim();
    var oldAcct = (oldRec['域账号'] || '').trim();
    var oldInst = (oldRec['机构'] || '').trim();
    var oldLoc = (oldRec['位置'] || '').trim();
    var nextSt = (document.getElementById('swapOldNextStatus') && document.getElementById('swapOldNextStatus').value) || '闲置';
    var nextLoc = (document.getElementById('swapOldNextLoc') && document.getElementById('swapOldNextLoc').value.trim()) || 'IT库房';
    var dStr = (document.getElementById('swapDate') && document.getElementById('swapDate').value) || todayYmdLocal();
    var note = (document.getElementById('swapNote') && document.getElementById('swapNote').value.trim()) || '';

    pushUndo('asset', '一键换机：' + (oldRec['SN号'] || ('#' + srcNo)) + ' → ' + (newRec['SN号'] || ('#' + _swapSelectedCandNo)));
    // 更新旧设备
    oldRec['状态'] = nextSt;
    oldRec['使用人'] = '';
    oldRec['域账号'] = '';
    oldRec['位置'] = nextLoc;
    appendHistoryLog(oldRec, dStr + ' 换机退回（原使用人:' + (oldUser || '无') + '，换用 ' + (newRec['SN号'] || formatBrandModel(newRec['品牌'], newRec['型号'])) + '）' + (note ? ('：' + note) : ''));
    // 更新新设备
    newRec['状态'] = '在用';
    newRec['使用人'] = oldUser;
    newRec['域账号'] = oldAcct;
    if(oldInst) newRec['机构'] = oldInst;
    if(oldLoc) newRec['位置'] = oldLoc;
    appendHistoryLog(newRec, dStr + ' 换机领用→' + (oldUser || '未填写') + '（替换原设备 ' + (oldRec['SN号'] || formatBrandModel(oldRec['品牌'], oldRec['型号'])) + '）' + (note ? ('：' + note) : ''));

    fillSelects(); renderList(); updateHeaderPills(); updateKpiDashboard();
    var sTxt = '已完成换机：旧设备(' + (oldRec['SN号'] || '#' + srcNo) + ')→' + nextSt + '，新设备(' + (newRec['SN号'] || '#' + _swapSelectedCandNo) + ')已分配给 ' + (oldUser || '原使用人');
    markDirty(sTxt);
    afterAssetMutated('', true);
    if(typeof recordAuditLog === 'function') recordAuditLog('终端资产', '一键换机', sTxt);
    closeSwapTransferModal();
    showToast('✓ ' + sTxt);
    if(printReceipt && typeof openReceiptModal === 'function'){
      openReceiptModal({
        rows: [newRec],
        type: '领用',
        user: oldUser,
        remark: '换机领用（替换原设备 SN:' + (oldRec['SN号'] || '—') + '）' + (note ? (' · ' + note) : '')
      });
    }
  } else {
    var newUser = (document.getElementById('trfNewUser').value || '').trim();
    if(!newUser){
      if(msgEl) msgEl.textContent = '请填写新使用人（接收人）姓名';
      document.getElementById('trfNewUser').focus();
      return;
    }
    var oldUserT = (oldRec['使用人'] || '').trim();
    var newAcct = (document.getElementById('trfNewAccount').value || '').trim();
    var newInst = (document.getElementById('trfNewInst').value || '').trim();
    var newLoc = (document.getElementById('trfNewLoc').value || '').trim();
    var dStrT = (document.getElementById('trfDate') && document.getElementById('trfDate').value) || todayYmdLocal();
    var noteT = (document.getElementById('trfNote') && document.getElementById('trfNote').value.trim()) || '';

    pushUndo('asset', '资产调拨：' + (oldRec['SN号'] || ('#' + srcNo)) + ' → ' + newUser);
    oldRec['状态'] = '在用';
    oldRec['使用人'] = newUser;
    oldRec['域账号'] = newAcct;
    if(newInst) oldRec['机构'] = newInst;
    if(newLoc) oldRec['位置'] = newLoc;
    appendHistoryLog(oldRec, dStrT + ' 资产调拨：' + (oldUserT || '库存') + ' → ' + newUser + (newLoc ? ('(' + newLoc + ')') : '') + (noteT ? ('：' + noteT) : ''));

    fillSelects(); renderList(); updateHeaderPills(); updateKpiDashboard();
    var tTxt = '已完成资产调拨：' + (oldRec['SN号'] || formatBrandModel(oldRec['品牌'], oldRec['型号'])) + ' 由 ' + (oldUserT || '库存') + ' 移交至 ' + newUser;
    markDirty(tTxt);
    afterAssetMutated('', true);
    if(typeof recordAuditLog === 'function') recordAuditLog('终端资产', '资产调拨', tTxt);
    closeSwapTransferModal();
    showToast('✓ ' + tTxt);
    if(printReceipt && typeof openReceiptModal === 'function'){
      openReceiptModal({
        rows: [oldRec],
        type: '交接',
        user: oldUserT || 'IT库房',
        receiver: newUser,
        remark: noteT || '内部资产调拨移交'
      });
    }
  }
}

// --- 5. 一键导出月度综合汇总 Excel（多 Sheet .xlsx 汇报包，纯前端零依赖） ---
function sanitizeSheetName(name, used){
  var clean = String(name || 'Sheet').replace(/[\[\]\*\/\\\?:]/g, '').trim().slice(0, 31) || 'Sheet';
  var out = clean, n = 2;
  while(used[out]){ out = clean.slice(0, 28) + '_' + (n++); }
  used[out] = true;
  return out;
}

function buildWorksheetXml(headers, rows, widths){
  var colCnt = Math.max(1, headers.length);
  var rowCnt = rows.length + 1;
  var xml = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:' + colLetter(colCnt) + rowCnt + '"/>'
    + '<sheetViews><sheetView><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'
    + '<sheetFormatPr defaultRowHeight="18"/><cols>';
  for(var i = 0; i < colCnt; i++){
    var w = (widths && widths[i]) ? widths[i] : 16;
    xml += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
  }
  xml += '</cols><sheetData><row r="1" ht="22" customHeight="1">';
  headers.forEach(function(h, ci){
    xml += '<c r="' + colLetter(ci + 1) + '1" s="1" t="inlineStr"><is><t>' + esc(h) + '</t></is></c>';
  });
  xml += '</row>';
  rows.forEach(function(rowArr, ri){
    var rn = ri + 2;
    xml += '<row r="' + rn + '">';
    for(var ci = 0; ci < colCnt; ci++){
      var v = rowArr[ci] == null ? '' : String(rowArr[ci]);
      xml += '<c r="' + colLetter(ci + 1) + rn + '" s="2" t="inlineStr"><is><t>' + esc(v) + '</t></is></c>';
    }
    xml += '</row>';
  });
  xml += '</sheetData><autoFilter ref="A1:' + colLetter(colCnt) + rowCnt + '"/></worksheet>';
  return xml;
}

function buildMultiSheetXlsxBytes(sheets){
  var enc = new TextEncoder();
  var usedNames = {};
  var normalized = (sheets || []).map(function(sh, idx){
    return {
      idx: idx + 1,
      name: sanitizeSheetName(sh.name, usedNames),
      headers: sh.headers || ['项目'],
      rows: sh.rows || [],
      widths: sh.widths || []
    };
  });
  var styles = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<fonts count="2"><font><sz val="11"/><name val="微软雅黑"/></font><font><b/><sz val="11"/><color rgb="FF09090B"/><name val="微软雅黑"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F4F5"/><bgColor rgb="FFF4F4F5"/></patternFill></fill></fills>'
    + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD4D4D8"/></left><right style="thin"><color rgb="FFD4D4D8"/></right><top style="thin"><color rgb="FFD4D4D8"/></top><bottom style="thin"><color rgb="FFD4D4D8"/></bottom><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="3">'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
    + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  var ctOverrides = normalized.map(function(s){
    return '<Override PartName="/xl/worksheets/sheet' + s.idx + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
  }).join('');
  var contentTypes = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + ctOverrides
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';

  var rels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  var wbRelItems = normalized.map(function(s){
    return '<Relationship Id="rId' + s.idx + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + s.idx + '.xml"/>';
  }).join('') + '<Relationship Id="rId' + (normalized.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';
  var wbRels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbRelItems + '</Relationships>';

  var wbSheets = normalized.map(function(s){
    return '<sheet name="' + esc(s.name) + '" sheetId="' + s.idx + '" r:id="rId' + s.idx + '"/>';
  }).join('');
  var wb = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + wbSheets + '</sheets></workbook>';

  var files = [
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: 'xl/workbook.xml', data: enc.encode(wb) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(wbRels) },
    { name: 'xl/styles.xml', data: enc.encode(styles) }
  ];
  normalized.forEach(function(s){
    files.push({
      name: 'xl/worksheets/sheet' + s.idx + '.xml',
      data: enc.encode('<?xml version="1.0" encoding="UTF-8"?>' + buildWorksheetXml(s.headers, s.rows, s.widths))
    });
  });
  return zipStore(files);
}

function exportMonthlySummaryExcel(){
  var hasAsset = Array.isArray(data) && data.length > 0;
  var hasRack = (typeof rackData !== 'undefined' && Array.isArray(rackData) && rackData.length > 0);
  var hasDrive = (typeof driveData !== 'undefined' && Array.isArray(driveData) && driveData.length > 0);
  var hasOps = (typeof opsData !== 'undefined' && Array.isArray(opsData) && opsData.length > 0);
  if(!hasAsset && !hasRack && !hasDrive && !hasOps){
    showToast('当前尚未加载任何台账数据，请先加载本地文件夹或体验演示沙箱');
    return;
  }

  var today = todayYmdLocal();
  var monthStr = today.slice(0, 7);
  var opName = (typeof getOperatorName === 'function' && getOperatorName()) ? getOperatorName() : '本机';
  var sheets = [];

  // Sheet 1: 综合概览
  var sumRows = [
    ['报表生成时间', formatTimeShortFromMs(Date.now()), '导出人：' + opName],
    ['结算/统计月份', monthStr, '0xLedger 综合月度汇总汇报包']
  ];
  var inUseA = (data || []).filter(function(r){ return r['状态'] === '在用'; }).length;
  var idleA = (data || []).filter(function(r){ return r['状态'] === '闲置' || r['状态'] === '备用' || r['状态'] === '备机'; }).length;
  var repairA = (data || []).filter(function(r){ return r['状态'] === '维修中'; }).length;
  var retiredA = (data || []).filter(function(r){ return r['状态'] === '退域'; }).length;
  sumRows.push(['终端资产总数', String((data || []).length) + ' 台', '在用 ' + inUseA + ' / 闲置备用 ' + idleA + ' / 维修 ' + repairA + ' / 退域 ' + retiredA]);
  if(hasRack){
    var cabCnt = uniq(rackData.map(function(r){ return r['机柜名称']; })).length;
    sumRows.push(['机房与机柜设备', String(rackData.length) + ' 台', '分布在 ' + cabCnt + ' 个机柜']);
  }
  if(hasDrive){
    var dCnt = uniq(driveData.map(function(r){ return r['公共盘名称']; })).length;
    sumRows.push(['公共盘权限记录', String(driveData.length) + ' 条', '涵盖 ' + dCnt + ' 个公共盘']);
  }
  var leaseEntries = (isFeatureEnabled('leaseBilling') && typeof getAllLeaseEntries === 'function') ? getAllLeaseEntries(monthStr) : [];
  if(leaseEntries.length){
    var monthFeeSum = leaseEntries.reduce(function(s, x){ return s + ((x.period && x.period.fee) || 0); }, 0);
    var activeLeaseN = leaseEntries.filter(function(x){ return !x.metrics.isReturned; }).length;
    sumRows.push(['租用设备（本月应付）', '¥' + formatMoney(monthFeeSum), '总计 ' + leaseEntries.length + ' 台（在租 ' + activeLeaseN + ' 台）']);
  }
  if(hasOps){
    sumRows.push(['软件证书与耗材', String(opsData.length) + ' 项', '详见「软件证书与耗材」Sheet']);
  }
  // 机构维度分布追加到概览底部
  if(hasAsset){
    sumRows.push(['', '', '']);
    sumRows.push(['【按机构终端分布】', '总台数', '在用 / 非在用']);
    var insts = uniq(data.map(function(r){ return r['机构'] || '未填写机构'; }));
    insts.forEach(function(ins){
      var list = data.filter(function(r){ return (r['机构'] || '未填写机构') === ins; });
      var u = list.filter(function(r){ return r['状态'] === '在用'; }).length;
      sumRows.push([ins, String(list.length) + ' 台', '在用 ' + u + ' / 其他 ' + (list.length - u)]);
    });
  }
  sheets.push({ name: '综合概览', headers: ['统计指标', '数值', '说明与明细'], rows: sumRows, widths: [24, 18, 48] });

  // Sheet 2: 异常与待处理清单
  var issueRows = [];
  if(hasAsset){
    var am = getAuditMaps();
    var wLim = getWarrantyWarnDays();
    var repYears = (typeof getReplaceYearsThreshold === 'function') ? getReplaceYearsThreshold() : 5;
    data.forEach(function(r){
      var sn = r['SN号'] || ('#' + r['序号']);
      var title = (r['类别'] || '') + ' ' + formatBrandModel(r['品牌'], r['型号']);
      if(r['状态'] !== '闲置' && r['状态'] !== '退域' && !(r['使用人'] || '').trim()){
        issueRows.push(['终端资产', '在用无使用人', sn, title, r['机构'] || '', '位置:' + (r['位置'] || '未填')]);
      }
      var cKey = String(r['计算机名'] || '').trim().toUpperCase();
      if(cKey && r['状态'] !== '退域' && am.compCnt[cKey] > 1){
        issueRows.push(['终端资产', '计算机名冲突', sn, title, r['使用人'] || '', '重复主机名:' + r['计算机名']]);
      }
      var sKey = String(r['SN号'] || '').trim().toUpperCase();
      if(sKey && am.snCnt[sKey] > 1){
        issueRows.push(['终端资产', 'SN号重复', sn, title, r['使用人'] || '', '请核对重复 SN']);
      }
      if(isFeatureEnabled('warrantyBorrow') && r['状态'] !== '退域'){
        var wd = daysUntilDateStr(r['保修到期']);
        if(wd !== null && wd < 0) issueRows.push(['终端资产', '保修已过期', sn, title, r['使用人'] || '', '到期日:' + fmtDate(r['保修到期'])]);
        else if(wd !== null && wLim > 0 && wd <= wLim) issueRows.push(['终端资产', '保修临期', sn, title, r['使用人'] || '', '剩余 ' + wd + ' 天']);
        var bd = daysUntilDateStr(r['借用归还日']);
        if(bd !== null && bd <= 7 && r['状态'] !== '闲置') issueRows.push(['终端资产', '借用逾期/临期', sn, title, r['使用人'] || '', '应归还:' + fmtDate(r['借用归还日'])]);
      }
      if(repYears > 0 && r['状态'] === '在用' && r['出厂日期']){
        var ageDays = daysUntilDateStr(r['出厂日期']);
        if(ageDays !== null && (-ageDays) >= repYears * 365){
          issueRows.push(['终端资产', '超期满' + repYears + '年待换机', sn, title, r['使用人'] || '', '出厂:' + fmtDate(r['出厂日期'])]);
        }
      }
    });
  }
  leaseEntries.forEach(function(x){
    if(!x.metrics.isReturned && (x.metrics.expireState === 'expired' || x.metrics.expireState === 'soon')){
      issueRows.push(['设备租赁', x.metrics.expireState === 'expired' ? '租期已到期未退' : '租期临期', x.sn || '', x.name || '', x.vendor || '', '到期日:' + (x.metrics.dueDate || '')]);
    }
  });
  if(hasOps && typeof getOpsAlertInfo === 'function'){
    opsData.forEach(function(r){
      var oi = getOpsAlertInfo(r);
      if(oi.level === 'err' || oi.level === 'warn'){
        issueRows.push(['软件耗材', oi.tag, r['分类'] || '', r['名称'] || '', r['负责人'] || '', '余量:' + (r['数量/余量'] || '') + (r['到期日'] ? (' / 到期:' + fmtDate(r['到期日'])) : '')]);
      }
    });
  }
  if(!issueRows.length) issueRows.push(['全站巡检', '无异常', '—', '各项核查指标健康', '—', '继续保持']);
  sheets.push({ name: '异常与待处理', headers: ['来源模块', '预警类型', 'SN / 分类', '设备或项目名称', '相关人员/单位', '详细说明'], rows: issueRows, widths: [14, 18, 22, 28, 16, 36] });

  // Sheet 3: 终端资产明细
  if(hasAsset){
    var aCols = getActiveAssetCols(data);
    var aHdrs = aCols.map(function(c){ return getFieldLabel('asset', c); });
    var aRows = data.map(function(r){ return aCols.map(function(c){ return isAssetDateCol(c) ? fmtDate(r[c]) : (r[c] != null ? String(r[c]) : ''); }); });
    sheets.push({ name: '终端资产明细', headers: aHdrs, rows: aRows, widths: aCols.map(function(c){ return c === '序号' ? 8 : (c === '流转记录' || c === '备注' ? 32 : 16); }) });
  }

  // Sheet 4: 机房设备明细
  if(hasRack){
    var rCols = getActiveRackCols(rackData);
    var rHdrs = rCols.map(function(c){ return getFieldLabel('rack', c); });
    var rRows = rackData.map(function(r){ return rCols.map(function(c){ return isRackDateCol(c) ? fmtDate(r[c]) : (r[c] != null ? String(r[c]) : ''); }); });
    sheets.push({ name: '机房设备明细', headers: rHdrs, rows: rRows, widths: rCols.map(function(c){ return c === '序号' ? 8 : (c === '备注' ? 32 : 16); }) });
  }

  // Sheet 5: 公共盘权限
  if(hasDrive){
    var dRows = driveData.map(function(r){ return DRIVE_COLS.map(function(c){ return r[c] != null ? String(r[c]) : ''; }); });
    sheets.push({ name: '公共盘权限', headers: DRIVE_COLS, rows: dRows, widths: [24, 14, 22, 12, 18, 34] });
  }

  // Sheet 6: 租赁月度对账
  if(leaseEntries.length){
    var lHdrs = ['来源', 'SN号', '设备名称', '所属机构', '租赁商', '配置档位', '计费方式', '单价', '起租日期', '租期到期日', '退租日期', '本月应付(元)', '累计总额(元)'];
    var lRows = leaseEntries.map(function(x){
      var m = x.metrics || {};
      var p = x.period || {};
      return [
        x.srcLabel || (x.src === 'rack' ? '机房服务器' : '终端资产'),
        x.sn || '',
        x.name || '',
        x.inst || '',
        x.vendor || '',
        x.tier || '',
        m.cycle || '',
        formatMoney(m.unitPrice),
        m.startDate || '',
        m.dueDate || '',
        m.returnDate || '在租',
        formatMoney(p.fee || 0),
        formatMoney(m.totalFee || 0)
      ];
    });
    sheets.push({ name: '租赁月度对账', headers: lHdrs, rows: lRows, widths: [12, 20, 26, 16, 16, 18, 10, 12, 13, 13, 13, 14, 14] });
  }

  // Sheet 7: 软件证书与耗材
  if(hasOps){
    var oRows = opsData.map(function(r){ return OPS_COLS.map(function(c){ return c === '到期日' ? fmtDate(r[c]) : (r[c] != null ? String(r[c]) : ''); }); });
    sheets.push({ name: '软件证书与耗材', headers: OPS_COLS, rows: oRows, widths: [8, 12, 26, 16, 14, 12, 10, 12, 32, 12] });
  }

  var bytes = buildMultiSheetXlsxBytes(sheets);
  var fname = '0xLedger_月度综合汇总报表_' + monthStr + '_' + stamp() + '.xlsx';
  download(fname, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  if(typeof recordAuditLog === 'function') recordAuditLog('系统备份', '导出月度综合报表', fname + '（共 ' + sheets.length + ' 个 Sheet）');
  showToast('✓ 已导出多 Sheet 综合报表：' + fname + '（' + sheets.length + ' 个工作表）');
}

/* ----- 4.5 打赏支持页（离线内嵌二维码 + 放大扫码 + 保存图片） ----- */
var DONATE_QR_SOURCES = {
  zfb: {
    name: '支付宝',
    filename: '0xLedger-支付宝打赏码.jpg',
    tip: '打开手机支付宝「扫一扫」，输入任意金额即可完成打赏',
    dataUrl: 'data:image/jpeg;base64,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'
  },
  wx: {
    name: '微信支付',
    filename: '0xLedger-微信打赏码.jpg',
    tip: '打开手机微信「扫一扫」，输入任意金额即可完成赞赏',
    dataUrl: 'data:image/jpeg;base64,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'
  }
};
var _activeDonateZoomPlat = 'zfb';
var _selectedDonateAmt = 'any';
var _selectedDonateLabel = '';

function initDonateQrImages(){
  var zfbEl = document.getElementById('donateQrZfbImg');
  var wxEl = document.getElementById('donateQrWxImg');
  if(zfbEl && !zfbEl.getAttribute('src')) zfbEl.src = DONATE_QR_SOURCES.zfb.dataUrl;
  if(wxEl && !wxEl.getAttribute('src')) wxEl.src = DONATE_QR_SOURCES.wx.dataUrl;
}

function selectDonateAmount(amt, label){
  _selectedDonateAmt = amt || 'any';
  _selectedDonateLabel = label || '';
  document.querySelectorAll('#donateAmountPills .donate-amt-btn').forEach(function(btn){
    btn.classList.toggle('active', btn.getAttribute('data-amt') === _selectedDonateAmt);
  });
  var hint = document.getElementById('donateAmtHint');
  if(hint){
    if(_selectedDonateAmt === 'any'){
      hint.innerHTML = '当前方式：<b>任意金额</b> — 使用手机扫码后输入你想打赏的金额即可，多谢支持！';
    } else {
      hint.innerHTML = '参考心意：<b>¥' + esc(_selectedDonateAmt) + (_selectedDonateLabel ? '（' + esc(_selectedDonateLabel) + '）' : '') + '</b> — 扫码后在支付宝 / 微信支付页手动输入对应或任意金额即可，感谢请喝咖啡！';
    }
  }
}

function openDonateQrZoom(plat){
  var item = DONATE_QR_SOURCES[plat];
  if(!item) return;
  initDonateQrImages();
  _activeDonateZoomPlat = plat;
  var ov = document.getElementById('donateQrModal');
  var titleEl = document.getElementById('donateZoomTitle');
  var imgEl = document.getElementById('donateZoomImg');
  var hintEl = document.getElementById('donateZoomHint');
  if(titleEl) titleEl.textContent = item.name + ' · 扫码打赏';
  if(imgEl){
    imgEl.src = item.dataUrl;
    imgEl.alt = item.name + '打赏二维码';
  }
  if(hintEl){
    var amtNote = (_selectedDonateAmt && _selectedDonateAmt !== 'any')
      ? '（参考心意 ¥' + _selectedDonateAmt + '，亦可输入任意金额）'
      : '（金额随意，感谢支持）';
    hintEl.textContent = item.tip + amtNote;
  }
  if(ov){
    ov.style.display = 'flex';
    if(typeof syncBodyModalLock === 'function') syncBodyModalLock();
  }
}

function closeDonateQrZoom(){
  var ov = document.getElementById('donateQrModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  if(typeof syncBodyModalLock === 'function') syncBodyModalLock();
}

function downloadDonateQr(plat){
  var item = DONATE_QR_SOURCES[plat];
  if(!item || !item.dataUrl) return;
  try{
    var a = document.createElement('a');
    a.href = item.dataUrl;
    a.download = item.filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){ if(a.parentNode) a.parentNode.removeChild(a); }, 100);
    if(typeof showToast === 'function') showToast('✓ 已保存 ' + item.name + ' 二维码：' + item.filename);
  }catch(e){
    if(typeof showToast === 'function') showToast('保存失败，请右键二维码图片另存为');
  }
}

function copyDonateUrl(){
  var url = 'https://reidliao.dev/donate';
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(url).then(function(){
      if(typeof showToast === 'function') showToast('✓ 已复制博客捐赠页链接：' + url);
    }).catch(function(){
      _fallbackCopyDonateUrl(url);
    });
  } else {
    _fallbackCopyDonateUrl(url);
  }
}

function _fallbackCopyDonateUrl(url){
  try{
    var ta = document.createElement('textarea');
    ta.value = url;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    if(typeof showToast === 'function') showToast('✓ 已复制博客捐赠页链接：' + url);
  }catch(e){
    if(typeof showToast === 'function') showToast('请手动复制：' + url);
  }
}

/* ----- 5. v5.3 启动同步初始化 ----- */
try{
  initDonateQrImages();
  populateLeaseTierSelects();
  renderDynamicCustomFieldsForm('asset');
  renderDynamicCustomFieldsForm('rack');
  renderAssetTableHead();
  renderCustomFieldsSettings();
  renderLeaseTierSettings();
  applyTextConfigToDOM();
  applyFieldOverridesToDOM();
  updateLeaseNavBadges();
  renderList();
  renderRackAll();
  updateKpiDashboard();
  initCollabSystem();
}catch(e){
  try{ console.error('v5.3 init error:', e); }catch(_){}
}
