/* ===== 公共盘（工作台新增 + 新增公共盘增强） ===== */
var DRIVE_COLS = ['公共盘名称','使用人','域账号','权限级别','可见范围','备注'];
var driveData = [];
var driveFiltered = [];
var driveFileHandle = null;
var driveFileName = '公共盘-数据.csv';
var driveDirty = false;
var driveSortKey=''; var driveSortDir=1; var driveDelConfirm='';
function updateDriveUnsavedBar(){ var bar=document.getElementById('driveUnsavedBar'); if(bar) bar.style.display = driveDirty ? 'block' : 'none'; }
function markDriveDirty(msg, noAutoSave){ driveDirty=true; updateDriveUnsavedBar(); updateHeaderPills(); if(typeof scheduleDraftSave==='function') scheduleDraftSave('drive'); if(msg) document.getElementById('driveMsg').textContent=msg; if(!noAutoSave && typeof scheduleModuleAutoSave==='function') scheduleModuleAutoSave('drive'); }
function clearDriveDirty(){ driveDirty=false; updateDriveUnsavedBar(); if(typeof clearSavedDraft==='function') clearSavedDraft('drive'); }
function buildDriveCsv(){ var lines=[DRIVE_COLS.join(',')]; driveData.forEach(function(r){ lines.push(DRIVE_COLS.map(function(c){ return csvEscape(r[c]); }).join(',')); }); return '\ufeff'+lines.join('\r\n'); }
function openDriveFile(){
if(window.showOpenFilePicker){
window.showOpenFilePicker({types:[{description:'CSV 数据', accept:{'text/csv':['.csv']}}], multiple:false}).then(function(handles){
driveFileHandle = handles[0];
return driveFileHandle.getFile();
}).then(function(file){
fileLastMod.drive = file.lastModified || 0;
return readCsvAutoEncoding(file);
}).then(function(text){
loadDriveCsvText(text, driveFileHandle.name);
saveDriveHandleToDB(driveFileHandle);
document.getElementById('driveMsg').textContent = '已打开 '+driveFileHandle.name+'（共 '+driveData.length+' 条，支持直接写回覆盖原文件并自动校验冲突）。';
}).catch(function(e){
if(e && e.name==='AbortError') return;
document.getElementById('openDriveCsv').click();
});
} else {
document.getElementById('openDriveCsv').click();
}
}
function loadDriveCsvText(text, name){
var rows = parseCSV(text);
if(rows.length<2){ document.getElementById('driveMsg').textContent='这个文件里没有数据行，请确认选的是公共盘数据 CSV'; return; }
var header = rows[0].map(function(h){ return h.trim(); });
var arr = [];
rows.slice(1).forEach(function(cols){
if(!cols.join('').trim()) return;
var rec = {};
header.forEach(function(h, idx){ rec[h]=(cols[idx]||'').trim(); });
if(!rec['公共盘名称']) return;
DRIVE_COLS.forEach(function(c){ if(rec[c]==null) rec[c]=''; });
arr.push(rec);
});
driveData = arr;
if(name) driveFileName = name;
if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot('drive');
clearDriveDirty();
updateHeaderPills();
fillDriveSelects(); renderDriveList(); showTab('tab-drive');
document.getElementById('driveMsg').textContent='已打开：'+driveFileName+'，共 '+driveData.length+' 条记录（自动识别 UTF-8 / GBK 编码）';
}
function saveDriveToCsv(silent){
if(!driveData.length){ if(!silent) document.getElementById('driveMsg').textContent='还没有数据，请先打开公共盘数据文件或新增公共盘'; return; }
var csv = buildDriveCsv();
if(driveFileHandle && driveFileHandle.createWritable){
return writeHandleWithConflictCheck(driveFileHandle, 'drive', csv, driveFileHandle.name).then(function(res){
if(res && res.status === 'cancelled'){
  document.getElementById('driveMsg').textContent = '已取消覆盖保存，建议先导出备份或重新打开最新 CSV。';
  return;
}
clearDriveDirty();
if(res && res.status === 'merged'){
  var dmTxt = '已智能合并同事修改（' + (res.summary || '无冲突自动合并') + '）并保存回原文件：' + driveFileHandle.name;
  document.getElementById('driveMsg').textContent = dmTxt;
  showToast('✓ ' + dmTxt);
} else {
  document.getElementById('driveMsg').textContent = (silent ? '已自动保存回原文件：' : '已保存回原文件：') + driveFileHandle.name + '（UTF-8 编码）。';
  if(silent) showToast('已自动保存到 ' + driveFileHandle.name);
}
if(typeof recordAuditLog === 'function') recordAuditLog('公共盘', silent ? '自动保存CSV' : '保存台账CSV', driveFileHandle.name + '（共 ' + driveData.length + ' 条）');
}).catch(function(){
if(silent){
  document.getElementById('driveMsg').textContent = '自动写回未获权限，请点「保存 CSV」手动保存。';
  return;
}
download(driveFileName, csv, 'text/csv;charset=utf-8');
document.getElementById('driveMsg').textContent = '直接写回失败，已改为下载，请在下载框里选同文件夹并覆盖原文件。';
});
} else if(window.showSaveFilePicker){
if(silent) return;
window.showSaveFilePicker({suggestedName: driveFileName, types:[{description:'CSV 数据', accept:{'text/csv':['.csv']}}]}).then(function(handle){
driveFileHandle = handle; driveFileName = handle.name;
saveDriveHandleToDB(handle);
return handle.createWritable().then(function(w){
  return w.write(csv).then(function(){ return w.close(); });
}).then(function(){ return handle.getFile(); });
}).then(function(f){
if(f && f.lastModified) fileLastMod.drive = f.lastModified;
if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot('drive');
clearDriveDirty(); updateHeaderPills(); document.getElementById('driveMsg').textContent = '已创建并保存到：'+driveFileName+'，下次保存会直接覆盖它。';
}).catch(function(e){
if(e && e.name==='AbortError'){ document.getElementById('driveMsg').textContent='已取消保存'; return; }
download(driveFileName, csv, 'text/csv;charset=utf-8');
document.getElementById('driveMsg').textContent = '已下载 '+driveFileName+'，请选同文件夹覆盖原文件。';
});
} else {
download(driveFileName, csv, 'text/csv;charset=utf-8');
document.getElementById('driveMsg').textContent = '已下载 '+driveFileName+'，请选同文件夹覆盖原文件。';
}
}
function getDriveFilters(){ return {drive:document.getElementById('fDrive').value, level:document.getElementById('fLevel').value, scope:document.getElementById('fScope').value, kw:document.getElementById('fDriveKw').value.trim().toLowerCase()}; }
function matchDriveRow(r, f){
if(f.drive && r['公共盘名称']!==f.drive) return false;
if(f.level==='__plain__'){ if((r['权限级别']||'')!=='') return false; }
else if(f.level && r['权限级别']!==f.level) return false;
if(f.scope && r['可见范围']!==f.scope) return false;
if(f.kw){ var hay=((r['使用人']||'')+' '+(r['域账号']||'')+' '+(r['备注']||'')+' '+(r['公共盘名称']||'')).toLowerCase(); if(hay.indexOf(f.kw)<0) return false; }
return true;
}
function driveSortBy(key){ if(driveSortKey===key) driveSortDir=-driveSortDir; else { driveSortKey=key; driveSortDir=1; } renderDriveList(); }
function renderDriveList(){
var f=getDriveFilters();
driveFiltered=[];
driveData.forEach(function(r, idx){ if(matchDriveRow(r, f)) driveFiltered.push(idx); });
if(driveSortKey){
driveFiltered.sort(function(a, b){
var av=driveData[a][driveSortKey]||'', bv=driveData[b][driveSortKey]||'';
if(av==='' && bv!=='') return 1;
if(bv==='' && av!=='') return -1;
if(av===bv) return 0;
return (av<bv?-1:1)*driveSortDir;
});
}
var adminN=driveFiltered.filter(function(i){ return driveData[i]['权限级别']==='管理员'; }).length;
var normalN=driveFiltered.filter(function(i){ return driveData[i]['权限级别']==='普通'; }).length;
var driveN=uniq(driveFiltered.map(function(i){ return driveData[i]['公共盘名称']; })).length;
document.getElementById('driveCount').textContent='当前显示 '+driveFiltered.length+' 条（共 '+driveData.length+' 条）';
var _drivesWithPerson={};
driveData.forEach(function(r){ if((r['使用人']||'').trim()!=='') _drivesWithPerson[r['公共盘名称']]=1; });
var _allDrives=uniq(driveData.map(function(r){ return r['公共盘名称']; }));
var emptyDriveN=_allDrives.filter(function(d){ return !_drivesWithPerson[d]; }).length;
var _sum=document.getElementById('driveSummary'); if(_sum){ _sum.innerHTML='<span>共 '+driveData.length+' 条记录</span><span>当前显示 '+driveFiltered.length+' 条</span><span>共 '+_allDrives.length+' 个公共盘（当前 '+driveN+' 个）</span><span>管理员 '+adminN+' 条</span><span>普通 '+normalN+' 条</span><span>空盘 '+emptyDriveN+' 个</span>'; }
var html='';
driveFiltered.forEach(function(idx){
var r=driveData[idx];
var uVal=(r['使用人']||'').trim();
var userDisplay='';
if(uVal==='Everyone'){ userDisplay='<span class="badge-everyone">Everyone（全员）</span>'; }
else if(!uVal){ userDisplay='<span class="badge-empty-drive">（空盘待加人）</span>'; }
else { userDisplay='<span class="user-link" title="点击查看或删除「'+esc(uVal)+'」的公共盘权限" onclick="openDriveUserProfile(\''+escJs(uVal)+'\')">'+esc(uVal)+'</span>'; }
var lvVal=(r['权限级别']||'').trim();
var lvDisplay='';
if(lvVal==='管理员'){ lvDisplay='<span class="badge-admin">管理员</span>'; }
else if(lvVal==='普通'){ lvDisplay='<span class="badge-normal">普通</span>'; }
else { lvDisplay='<span class="badge-plain">不分</span>'; }
var acctVal=(r['域账号']||'').trim();
var acctDisplay=acctVal ? '<span class="copyable" title="点一下复制域账号" data-copy="'+esc(acctVal)+'" onclick="copyText(this,\'域账号\')">'+esc(acctVal)+'</span>' : '<span class="badge-plain">—</span>';
html+='<tr><td style="font-weight:600">'+esc(r['公共盘名称'])+'</td><td>'+userDisplay+'</td><td>'+acctDisplay+'</td><td>'+lvDisplay+'</td><td>'+esc(r['可见范围']||'不限')+'</td><td>'+esc(r['备注'])+'</td><td class="op no-print"><button class="op-add" onclick="goDriveAddByIdx('+idx+')" title="往「'+esc(r['公共盘名称'])+'」继续添加人员">＋加人</button><button onclick="editDriveRow('+idx+')">修改</button><button class="op-del" onclick="delDriveRow('+idx+')">删除</button></td></tr>';
});
document.getElementById('driveTbody').innerHTML=html || (typeof renderEmptyStateHtml==='function'
  ? renderEmptyStateHtml(7, driveData.length ? '没有匹配的公共盘权限记录' : '尚未加载公共盘权限台账', driveData.length ? '请调整筛选条件或清空搜索关键字。' : '点击「打开公共盘数据」加载本地 CSV，或直接新增公共盘开始记录。', driveData.length
      ? [{label:'清空条件', cls:'primary', act:'clearDriveFilters()'}]
      : [{label:'打开公共盘 CSV', cls:'primary', act:'openDriveFile()'}, {label:'＋ 新增公共盘', cls:'secondary', act:'goAddDrive()'}])
  : '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text-muted)">还没有公共盘数据</td></tr>');
try{ document.querySelectorAll('#tab-drive thead th[data-sort]').forEach(function(th){ var k=th.getAttribute('data-sort'); th.textContent = k + (driveSortKey===k ? (driveSortDir===1?' ▲':' ▼') : ''); }); }catch(e){}
renderDriveCards();
updateHeaderPills();
if(window.SMBBridge && typeof window.SMBBridge.refreshSuggestions==='function') window.SMBBridge.refreshSuggestions();
}
var driveViewMode = 'table';
try{ if(localStorage.getItem('workbench_drive_view_v52')==='cards') driveViewMode='cards'; }catch(e){}
function setDriveViewMode(mode){
  driveViewMode = (mode === 'cards') ? 'cards' : 'table';
  try{ localStorage.setItem('workbench_drive_view_v52', driveViewMode); }catch(e){}
  var bT = document.getElementById('btnDriveViewTable'), bC = document.getElementById('btnDriveViewCards');
  var wT = document.getElementById('driveTableWrap'), wC = document.getElementById('driveCardWrap');
  if(bT) bT.classList.toggle('active', driveViewMode==='table');
  if(bC) bC.classList.toggle('active', driveViewMode==='cards');
  if(wT) wT.style.display = (driveViewMode==='table') ? '' : 'none';
  if(wC) wC.style.display = (driveViewMode==='cards') ? 'grid' : 'none';
  if(driveViewMode==='cards') renderDriveCards();
}
function renderDriveCards(){
  var wrap = document.getElementById('driveCardWrap');
  if(!wrap) return;
  var bT = document.getElementById('btnDriveViewTable'), bC = document.getElementById('btnDriveViewCards');
  var wT = document.getElementById('driveTableWrap');
  if(bT) bT.classList.toggle('active', driveViewMode==='table');
  if(bC) bC.classList.toggle('active', driveViewMode==='cards');
  if(wT) wT.style.display = (driveViewMode==='table') ? '' : 'none';
  wrap.style.display = (driveViewMode==='cards') ? 'grid' : 'none';
  if(driveViewMode !== 'cards') return;
  var groups = {}, order = [];
  driveFiltered.forEach(function(idx){
    var r = driveData[idx];
    var d = (r['公共盘名称'] || '').trim() || '未命名公共盘';
    if(!groups[d]){ groups[d] = { name: d, rows: [] }; order.push(d); }
    groups[d].rows.push({ idx: idx, r: r });
  });
  if(!order.length){
    wrap.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:30px;color:var(--text-muted);border:1px dashed var(--border);border-radius:12px">' + (driveData.length ? '当前筛选条件下没有匹配的公共盘' : '尚未加载公共盘权限台账，请先打开 CSV 或新增公共盘') + '</div>';
    return;
  }
  wrap.innerHTML = order.map(function(name){
    var g = groups[name];
    var admins = 0, normals = 0, everyone = false, members = [];
    g.rows.forEach(function(it){
      var u = (it.r['使用人'] || '').trim();
      var lv = (it.r['权限级别'] || '').trim();
      if(u === 'Everyone') everyone = true;
      if(u){
        if(lv === '管理员') admins++;
        else normals++;
        members.push(it);
      }
    });
    var chipsHtml = !members.length
      ? '<span class="badge-empty-drive">（空盘待加人）</span>'
      : members.slice(0, 16).map(function(it){
          var u = (it.r['使用人'] || '').trim();
          var a = (it.r['域账号'] || '').trim();
          var lv = (it.r['权限级别'] || '').trim();
          var isAdm = lv === '管理员';
          if(u === 'Everyone') return '<span class="drive-mem-chip"><b>Everyone</b><span class="dm-role">全员</span></span>';
          return '<button type="button" class="drive-mem-chip' + (isAdm ? ' is-admin' : '') + '" onclick="openDriveUserProfile(\'' + escJs(u) + '\')" title="' + esc(u + (a ? ' · ' + a : '') + (lv ? ' · ' + lv : '')) + '"><span>' + esc(u) + '</span>' + (lv ? '<span class="dm-role">' + esc(lv) + '</span>' : '') + '</button>';
        }).join('') + (members.length > 16 ? '<span class="drive-mem-chip" style="cursor:default;color:var(--text-muted)">+' + (members.length - 16) + ' 人</span>' : '');
    var firstIdx = g.rows[0].idx;
    return '<div class="drive-card">'
      + '<div class="drive-card-top"><div class="drive-card-title">'
      + '<span class="drive-card-ico"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg></span>'
      + '<div><div class="drive-card-name">' + esc(name) + '</div>'
      + '<div class="drive-card-meta"><span>共 ' + members.length + ' 人</span>'
      + (admins ? '<span>· 管理员 ' + admins + '</span>' : '')
      + (normals ? '<span>· 普通/未分级 ' + normals + '</span>' : '')
      + (everyone ? '<span>· 全员开放</span>' : '')
      + '</div></div></div></div>'
      + '<div class="drive-card-members">' + chipsHtml + '</div>'
      + '<div class="drive-card-foot"><div class="drive-card-acts">'
      + '<button type="button" onclick="goDriveAddByIdx(' + firstIdx + ')">＋ 加人</button>'
      + '<button type="button" class="is-smb" onclick="sendDriveCardToSmb(\'' + escJs(name) + '\',\'create\')" title="将该盘及全部成员带入 SMB 新建共享脚本">建盘脚本</button>'
      + '<button type="button" class="is-smb" onclick="sendDriveCardToSmb(\'' + escJs(name) + '\',\'modify\')" title="将该盘带入 SMB 修改权限脚本">改权脚本</button>'
      + '</div></div></div>';
  }).join('');
}
function sendDriveCardToSmb(driveName, mode){
  if(!window.SMBBridge){ showToast('SMB 权限脚本模块未就绪'); return; }
  var rows = (driveData || []).filter(function(r){ return (r['公共盘名称'] || '').trim() === driveName; });
  if(mode === 'create'){
    window.SMBBridge.loadCreateFromDrive(driveName, rows);
  } else {
    window.SMBBridge.loadModifyFromDrive(driveName, rows);
  }
}
function fillDriveSel(id, arr){ var el=document.getElementById(id); if(!el) return; var cur=el.value; el.innerHTML='<option value="">不限</option>'+arr.map(function(x){ return '<option>'+esc(x)+'</option>'; }).join(''); if(cur && arr.indexOf(cur)>=0) el.value=cur; else el.value=''; }
function fillDriveDl(id, arr){ var el=document.getElementById(id); if(el) el.innerHTML=arr.map(function(x){return '<option value="'+esc(x)+'">';}).join('');}
function getKnownUsersMap(){
var map={};
if(driveData){
driveData.forEach(function(r){
var u=(r['使用人']||'').trim(), a=(r['域账号']||'').trim();
if(!u || u==='Everyone') return;
if(!map[u]) map[u]=[];
if(a && map[u].indexOf(a)<0) map[u].push(a);
});
}
return map;
}
function fillDriveSelects(){
var drives=uniq(driveData.map(function(r){ return r['公共盘名称']; }));
var scopes=uniq(driveData.map(function(r){ return r['可见范围']; }));
fillDriveSel('fDrive', drives);
fillDriveSel('fScope', scopes);
fillDriveDl('dlDrive', drives);
var uMap=getKnownUsersMap();
var allUsers=Object.keys(uMap).sort(function(a,b){ return a.localeCompare(b,'zh-CN'); });
fillDriveDl('dlDriveUser', allUsers);
fillDriveDl('dlDriveScope', scopes);
var dSel=document.getElementById('dDriveSel');
if(dSel){
var curD=dSel.value;
dSel.innerHTML='<option value="">-- 请选择公共盘 --</option>'+drives.map(function(d){ return '<option value="'+esc(d)+'">'+esc(d)+'</option>'; }).join('')+'<option value="__new__">＋ 输入新公共盘名称…</option>';
if(curD==='__new__' || drives.indexOf(curD)>=0) dSel.value=curD;
}
var uPick=document.getElementById('newDriveUserSelect');
if(uPick){
uPick.innerHTML='<option value="">-- 点选已有人员自动加入下方清单（共 '+allUsers.length+' 人） --</option>'+allUsers.map(function(u){
var accts=uMap[u];
var acctLabel=accts.length===1 ? accts[0] : (accts.length>1 ? accts[0]+' 等'+accts.length+'个账号' : '无域账号');
return '<option value="'+esc(u)+'|'+esc(accts[0]||'')+'">'+esc(u)+'（'+esc(acctLabel)+'）</option>';
}).join('');
}
}
function onDriveSelChange(){
var sel=document.getElementById('dDriveSel');
var inp=document.getElementById('dDrive');
if(!sel || !inp) return;
if(sel.value==='__new__'){
inp.style.display='';
inp.value='';
inp.focus();
} else {
inp.style.display='none';
inp.value=sel.value;
}
}
function setDriveFormTarget(driveName){
var sel=document.getElementById('dDriveSel');
var inp=document.getElementById('dDrive');
var drives=uniq(driveData.map(function(r){ return r['公共盘名称']; }));
if(sel && inp){
if(driveName && drives.indexOf(driveName)>=0){
sel.value=driveName;
inp.style.display='none';
inp.value=driveName;
} else if(driveName){
sel.value='__new__';
inp.style.display='';
inp.value=driveName;
} else {
sel.value=drives.length ? '' : '__new__';
inp.style.display=drives.length ? 'none' : '';
inp.value='';
}
}
}
function clearDriveFilters(){ ['fDrive','fLevel','fScope','fDriveKw'].forEach(function(id){ document.getElementById(id).value=''; }); renderDriveList(); }

/* ===== 新增公共盘独立面板逻辑 ===== */
function goAddDrive(){
hideDriveForm();
hideLeavePanel();
fillDriveSelects();
document.getElementById('newDriveName').value='';
document.getElementById('newDriveMode').value='members';
document.getElementById('newDriveScope').value='';
document.getElementById('newDriveLevel').value='';
document.getElementById('newDriveMembers').value='';
document.getElementById('newDriveNote').value='';
document.getElementById('addDriveMsg').textContent = driveData.length ? '' : '提示：当前尚未打开公共盘 CSV，创建后点「保存到公共盘数据」可直接生成或覆盖 CSV 文件。';
toggleNewDriveMode();
var p=document.getElementById('addDrivePanel');
p.style.display='block';
document.getElementById('newDriveName').focus();
window.scrollTo({top: p.offsetTop - 20, behavior: 'smooth'});
}
function hideAddDrivePanel(){
var p=document.getElementById('addDrivePanel');
if(p) p.style.display='none';
var m=document.getElementById('addDriveMsg');
if(m) m.textContent='';
}
function toggleNewDriveMode(){
var mode=document.getElementById('newDriveMode').value;
var isMembers=(mode==='members');
document.getElementById('newDriveLevelWrap').style.display = isMembers ? '' : 'none';
document.getElementById('newDriveQuickPickWrap').style.display = isMembers ? '' : 'none';
document.getElementById('newDriveBatchWrap').style.display = isMembers ? '' : 'none';
}
function quickPickDriveMember(){
var sel=document.getElementById('newDriveUserSelect');
if(!sel || !sel.value) return;
var parts=sel.value.split('|');
var u=parts[0]||'', a=parts[1]||'';
var lv=document.getElementById('newDriveLevel').value;
var sc=document.getElementById('newDriveScope').value.trim();
var line=u + (a ? ','+a : '') + (lv ? ','+lv : (sc ? ',' : '')) + (sc ? ','+sc : '');
var ta=document.getElementById('newDriveMembers');
var cur=ta.value.trim();
ta.value = cur ? (cur + '\n' + line) : line;
sel.value='';
}
function lookupSingleAccount(userName){
var uMap=getKnownUsersMap();
var accts=uMap[userName];
return (accts && accts.length===1) ? accts[0] : '';
}
function saveNewDrive(alsoSmb){
var name=document.getElementById('newDriveName').value.trim();
var msgEl=document.getElementById('addDriveMsg');
if(!name){ msgEl.textContent='请填写新公共盘名称'; document.getElementById('newDriveName').focus(); return; }
var exists=driveData.some(function(r){ return r['公共盘名称']===name; });
if(exists){
msgEl.textContent='公共盘「'+name+'」已经存在！如需往该盘加人，请直接点列表中的「＋加人」或「＋ 新增人员」。';
return;
}
var mode=document.getElementById('newDriveMode').value;
var defaultScope=document.getElementById('newDriveScope').value.trim();
var defaultLevel=document.getElementById('newDriveLevel').value;
var note=document.getElementById('newDriveNote').value.trim();
var toAdd=[];
if(mode==='empty'){
toAdd.push({'公共盘名称':name,'使用人':'','域账号':'','权限级别':'','可见范围':defaultScope,'备注':note});
} else if(mode==='everyone'){
toAdd.push({'公共盘名称':name,'使用人':'Everyone','域账号':'','权限级别':'','可见范围':defaultScope,'备注':note});
} else {
var rawLines=document.getElementById('newDriveMembers').value.split(/\r?\n/);
var seenKey={};
for(var i=0;i<rawLines.length;i++){
var ln=rawLines[i].trim();
if(!ln) continue;
var cols=ln.split(/[，,；;\t]+/).map(function(s){ return s.trim(); });
if(cols.length===1 && ln.indexOf(' ')>0){
cols=ln.split(/\s+/);
}
var u=cols[0]||'';
if(!u) continue;
var a=cols[1]||'';
var lv=cols[2]||defaultLevel||'';
var sc=cols[3]||defaultScope||'';
if(lv && lv!=='管理员' && lv!=='普通' && !cols[3]){
sc=lv; lv=defaultLevel||'';
}
if(!a && u!=='Everyone'){
a=lookupSingleAccount(u);
}
var k=a || ('user:'+u);
if(seenKey[k]) continue;
seenKey[k]=1;
toAdd.push({'公共盘名称':name,'使用人':u,'域账号':a,'权限级别':lv,'可见范围':sc,'备注':note});
}
if(!toAdd.length){
toAdd.push({'公共盘名称':name,'使用人':'','域账号':'','权限级别':'','可见范围':defaultScope,'备注':note});
}
}
pushUndo('drive', '新增公共盘「'+name+'」');
toAdd.forEach(function(r){ driveData.push(r); });
fillDriveSelects();
document.getElementById('fDrive').value=name;
renderDriveList();
var desc = (mode==='empty' || (toAdd.length===1 && !toAdd[0]['使用人'])) ? '空盘 1 个' : (mode==='everyone' ? 'Everyone 全员盘' : ('含 '+toAdd.length+' 名初始人员'));
markDriveDirty('已创建新公共盘「'+name+'」（'+desc+'），目前筛选已定位到该盘。请记得点「保存到公共盘数据」写回 CSV！');
hideAddDrivePanel();
if(alsoSmb && window.SMBBridge){
  window.SMBBridge.loadCreateFromDrive(name, toAdd, true);
}
}

function goDriveAdd(){
hideAddDrivePanel();
hideLeavePanel();
fillDriveSelects();
document.getElementById('driveFormTitle').textContent='＋ 新增人员';
document.getElementById('driveEditIdx').value='-1';
resetDriveFormFields();
var curFilterDrive=document.getElementById('fDrive').value;
setDriveFormTarget(curFilterDrive || '');
document.getElementById('driveFormPanel').style.display='block';
document.getElementById('driveFormMsg').textContent = driveData.length ? '' : '未打开公共盘数据文件，先打开数据文件再保存更稳妥。';
window.scrollTo({top: document.getElementById('driveFormPanel').offsetTop - 20, behavior: 'smooth'});
}
function goDriveAddByIdx(idx){
var r=driveData[idx];
var dName=r ? r['公共盘名称'] : '';
hideAddDrivePanel();
hideLeavePanel();
fillDriveSelects();
document.getElementById('driveFormTitle').textContent='往「'+dName+'」新增人员';
document.getElementById('driveEditIdx').value='-1';
resetDriveFormFields();
setDriveFormTarget(dName);
document.getElementById('driveFormPanel').style.display='block';
document.getElementById('driveFormMsg').textContent='';
document.getElementById('dUser').focus();
window.scrollTo({top: document.getElementById('driveFormPanel').offsetTop - 20, behavior: 'smooth'});
}
function resetDriveFormFields(){ ['dDrive','dUser','dAcct','dLevel','dScope','dNote'].forEach(function(id){ var el=document.getElementById(id); if(el) el.value=''; }); }
function hideDriveForm(){ document.getElementById('driveFormPanel').style.display='none'; document.getElementById('driveFormMsg').textContent=''; }
function editDriveRow(idx){
var r=driveData[idx]; if(!r) return;
hideAddDrivePanel();
hideLeavePanel();
fillDriveSelects();
document.getElementById('driveFormTitle').textContent='修改人员（'+(r['公共盘名称']||'')+' · '+(r['使用人']||'空盘记录')+'）';
document.getElementById('driveEditIdx').value=idx;
setDriveFormTarget(r['公共盘名称']||'');
document.getElementById('dUser').value=r['使用人']||'';
document.getElementById('dAcct').value=r['域账号']||'';
document.getElementById('dLevel').value=r['权限级别']||'';
document.getElementById('dScope').value=r['可见范围']||'';
document.getElementById('dNote').value=r['备注']||'';
document.getElementById('driveFormPanel').style.display='block';
window.scrollTo({top: document.getElementById('driveFormPanel').offsetTop - 20, behavior: 'smooth'});
}
function saveDriveForm(alsoSmb){
var idx=Number(document.getElementById('driveEditIdx').value);
var sel=document.getElementById('dDriveSel');
var dVal = (sel && sel.value && sel.value!=='__new__') ? sel.value.trim() : document.getElementById('dDrive').value.trim();
var rec={'公共盘名称':dVal,'使用人':document.getElementById('dUser').value.trim(),'域账号':document.getElementById('dAcct').value.trim(),'权限级别':document.getElementById('dLevel').value,'可见范围':document.getElementById('dScope').value.trim(),'备注':document.getElementById('dNote').value.trim()};
if(!rec['公共盘名称']){ document.getElementById('driveFormMsg').textContent='请选择或输入公共盘名称'; return; }
if(rec['域账号'] && !rec['使用人']){ document.getElementById('driveFormMsg').textContent='填了域账号就要填使用人'; return; }
var dup=-1;
driveData.forEach(function(x, i){
if(i===idx) return;
if(x['公共盘名称']!==rec['公共盘名称']) return;
if(rec['域账号'] && x['域账号']===rec['域账号']) dup=i;
if(!rec['域账号'] && rec['使用人'] && x['使用人']===rec['使用人']) dup=i;
});
if(dup>=0){ document.getElementById('driveFormMsg').textContent='这个人已经在这个盘里了，不用重复加'; return; }
pushUndo('drive', idx>=0 ? '修改公共盘记录' : '新增公共盘人员');
if(idx>=0){
driveData[idx]=rec;
document.getElementById('driveFormMsg').textContent='已更新。';
markDriveDirty('已更新 1 条，有未保存的改动，点「保存到公共盘数据」才真正写回 CSV，关掉网页就丢了。');
} else {
// 如果原先这个盘只有一条空盘占位记录，且现在新增了具体人员，则自动替换掉空盘占位行
var emptyIdx = -1;
if(rec['使用人']){
  var sameDriveRows = [];
  driveData.forEach(function(x, i){ if(x['公共盘名称']===rec['公共盘名称']) sameDriveRows.push({r:x, i:i}); });
  if(sameDriveRows.length===1 && !sameDriveRows[0].r['使用人'] && !sameDriveRows[0].r['域账号']){
    emptyIdx = sameDriveRows[0].i;
  }
}
if(emptyIdx>=0){
  if(!rec['备注'] && driveData[emptyIdx]['备注']) rec['备注']=driveData[emptyIdx]['备注'];
  driveData[emptyIdx]=rec;
} else {
  driveData.push(rec);
}
document.getElementById('driveFormMsg').textContent='已新增 1 条。';
markDriveDirty('已往「'+rec['公共盘名称']+'」新增人员，有未保存的改动，点「保存到公共盘数据」才真正写回 CSV。');
}
fillDriveSelects(); renderDriveList();
setTimeout(function(){ hideDriveForm(); }, 350);
if(alsoSmb && window.SMBBridge){
  window.SMBBridge.loadSingleModifyFromRecord(rec, idx >= 0 ? 'change' : 'add');
}
}
function delDriveRow(idx){
var r=driveData[idx]; if(!r) return;
showConfirmModal('确认删除公共盘权限', '确定删除公共盘「'+(r['公共盘名称']||'')+'」中 '+(r['使用人']||'空盘占位记录')+'（'+(r['域账号']||'无账号')+'）的记录吗？', '确认删除', function(){
  pushUndo('drive', '删除公共盘记录');
  driveData.splice(idx, 1);
  fillDriveSelects(); renderDriveList();
  markDriveDirty('已删除 1 条公共盘记录，请记得点「保存到公共盘数据」写回 CSV。');
  showToast('已删除公共盘权限记录');
}, true);
}
function driveAccountsText(rows){
var order=[]; var byDrive={};
rows.forEach(function(r){
var d=r['公共盘名称']||'';
if(!byDrive[d]){ byDrive[d]={admin:[], normal:[], plain:[], everyone:false}; order.push(d); }
var g=byDrive[d];
if((r['使用人']||'')==='Everyone'){ g.everyone=true; return; }
if(!(r['域账号']||'')) return;
if(r['权限级别']==='管理员') g.admin.push(r['域账号']);
else if(r['权限级别']==='普通') g.normal.push(r['域账号']);
else g.plain.push(r['域账号']);
});
var lines=[];
var now=new Date();
function p(n){ return String(n).padStart(2,'0'); }
lines.push('公共盘域账号清单');
lines.push('导出时间：'+now.getFullYear()+'-'+p(now.getMonth()+1)+'-'+p(now.getDate())+' '+p(now.getHours())+':'+p(now.getMinutes()));
lines.push('');
order.forEach(function(d){
var g=byDrive[d];
lines.push('【'+d+'】');
if(g.admin.length) lines.push('管理员：'+g.admin.join(';'));
if(g.normal.length) lines.push('普通：'+g.normal.join(';'));
if(g.plain.length) lines.push((g.admin.length||g.normal.length) ? '未分级：'+g.plain.join(';') : '域账号：'+g.plain.join(';'));
if(g.everyone) lines.push('使用人：Everyone（无域账号）');
if(!g.admin.length && !g.normal.length && !g.plain.length && !g.everyone) lines.push('（暂无人员）');
lines.push('');
});
return lines.join('\r\n');
}
function exportDriveAccounts(all){
if(!driveData.length){ document.getElementById('driveMsg').textContent='还没有数据，请先打开公共盘数据文件'; return; }
var rows = all ? driveData : driveFiltered.map(function(i){ return driveData[i]; });
if(!rows.length){ document.getElementById('driveMsg').textContent='当前筛选结果是空的，没有可导出的账号'; return; }
var fname='公共盘域账号_'+(all?'全部':'当前结果')+'_'+stamp()+'.txt';
download(fname, driveAccountsText(rows), 'text/plain;charset=utf-8');
document.getElementById('driveMsg').textContent='已导出 '+fname+'，共 '+rows.length+' 条记录。';
}
['fDrive','fLevel','fScope'].forEach(function(id){ document.getElementById(id).addEventListener('input', renderDriveList); });
document.getElementById('fDriveKw').addEventListener('input', debouncedRenderDriveList);
document.getElementById('openDriveCsv').addEventListener('change', function(e){
var file=e.target.files[0]; if(!file) return;
readCsvAutoEncoding(file).then(function(text){ loadDriveCsvText(text, file.name); });
e.target.value='';
});
fillDriveSelects(); renderDriveList(); updateDriveUnsavedBar();

/* ===== 公共盘 v1.1 新增：上次文件、离职批量移除、对账、备份 ===== */
function saveDriveHandleToDB(handle){
if(!handle || !window.indexedDB) return;
openHandleDB().then(function(db){
var tx = db.transaction('handles', 'readwrite');
tx.objectStore('handles').put(handle, 'driveCsv');
tx.oncomplete = function(){ try{ db.close(); }catch(e){} };
tx.onerror = function(){ try{ db.close(); }catch(e){} };
}).catch(function(){});
}
async function loadStoredDriveHandle(userGesture){
if(!window.showOpenFilePicker || !window.indexedDB){
document.getElementById('driveMsg').textContent='未打开公共盘数据文件，请点「打开公共盘数据」选 CSV';
return;
}
try{
var db = await openHandleDB();
var handle = await new Promise(function(resolve, reject){
var tx = db.transaction('handles', 'readonly');
var req = tx.objectStore('handles').get('driveCsv');
req.onsuccess = function(){ resolve(req.result); };
req.onerror = function(){ reject(req.error); };
});
try{ db.close(); }catch(e){}
if(!handle){
document.getElementById('driveMsg').textContent='未打开公共盘数据文件，请点「打开公共盘数据」选 CSV';
return;
}
var permRW = 'prompt';
var permR = 'prompt';
try{ permRW = await handle.queryPermission({mode:'readwrite'}); }catch(e){ permRW = 'prompt'; }
try{ permR = await handle.queryPermission({mode:'read'}); }catch(e){ permR = 'prompt'; }
if(permRW === 'granted' || permR === 'granted'){
driveFileHandle = handle;
var file = await handle.getFile();
fileLastMod.drive = file.lastModified || 0;
var text = await readCsvAutoEncoding(file);
loadDriveCsvText(text, handle.name);
var btn = document.getElementById('driveLoadLastBtn'); if(btn) btn.style.display='none';
document.getElementById('driveMsg').textContent = '已自动加载上次文件：'+handle.name;
} else {
var btn2 = document.getElementById('driveLoadLastBtn');
if(btn2){ btn2.style.display=''; }
document.getElementById('driveMsg').textContent = '已保存上次文件，点「加载上次文件」即可恢复';
if(userGesture){
var p = await handle.requestPermission({mode:'readwrite'});
if(p === 'granted'){
driveFileHandle = handle;
var file2 = await handle.getFile();
fileLastMod.drive = file2.lastModified || 0;
var text2 = await readCsvAutoEncoding(file2);
loadDriveCsvText(text2, handle.name);
if(btn2) btn2.style.display='none';
} else {
document.getElementById('driveMsg').textContent = '未获得上次文件的访问权限，请点打开公共盘数据重新选一次';
}
}
}
}catch(e){
document.getElementById('driveMsg').textContent='未打开公共盘数据文件，请点「打开公共盘数据」选 CSV';
}
}
var leaveMatches=[];
var leaveConfirm='';
var leaveMode='person';
function showLeavePanel(mode){
hideAddDrivePanel();
hideDriveForm();
leaveMode = mode || 'person';
var isDrive = leaveMode==='drive';
document.getElementById('leaveTitle').textContent = isDrive ? '删除整盘' : '离职批量移除';
document.getElementById('leaveNote').textContent = isDrive ? '输入盘名，先列出这个盘的全部人员，核对后再整盘删除。删除后记得点「保存到公共盘数据」。' : '输入离职人员的姓名或域账号，先列出他所有盘的权限，核对后再一键移除。移除后记得点「保存到公共盘数据」。';
document.getElementById('leaveKw').placeholder = isDrive ? '如：财务部' : '如：张三 / zhangsan';
document.getElementById('leaveConfirmBtn').textContent = isDrive ? '确认删除整盘' : '确认全部移除';
var p=document.getElementById('leavePanel');
p.style.display='block';
leaveMatches=[]; leaveConfirm='';
document.getElementById('leaveList').innerHTML='';
document.getElementById('leaveMsg').textContent='';
document.getElementById('leaveConfirmBtn').style.display='none';
document.getElementById('leaveKw').focus();
window.scrollTo({top: p.offsetTop - 20, behavior: 'smooth'});
}
function hideLeavePanel(){ document.getElementById('leavePanel').style.display='none'; leaveMatches=[]; leaveConfirm=''; var sb=document.getElementById('leaveSmbBtn'); if(sb) sb.style.display='none'; }
function findLeaveRows(){
var kw=document.getElementById('leaveKw').value.trim().toLowerCase();
if(!kw){ document.getElementById('leaveMsg').textContent='先输入姓名、域账号或盘名'; return; }
leaveMatches=[]; leaveConfirm='';
if(leaveMode==='drive'){
driveData.forEach(function(r, idx){
if((r['公共盘名称']||'').toLowerCase().indexOf(kw)>=0) leaveMatches.push(idx);
});
} else {
driveData.forEach(function(r, idx){
var u=(r['使用人']||'').toLowerCase(), a=(r['域账号']||'').toLowerCase();
if(u.indexOf(kw)>=0 || a.indexOf(kw)>=0) leaveMatches.push(idx);
});
}
var listEl=document.getElementById('leaveList');
var btn=document.getElementById('leaveConfirmBtn');
var smbBtn=document.getElementById('leaveSmbBtn');
if(!leaveMatches.length){
listEl.innerHTML='';
btn.style.display='none';
if(smbBtn) smbBtn.style.display='none';
document.getElementById('leaveMsg').textContent = leaveMode==='drive' ? '没找到包含“'+document.getElementById('leaveKw').value.trim()+'”的盘' : '没找到包含“'+document.getElementById('leaveKw').value.trim()+'”的人员';
return;
}
var html = leaveMode==='drive' ? '<p>「'+esc(document.getElementById('leaveKw').value.trim())+'」匹配的公共盘共 '+leaveMatches.length+' 条记录，将整盘删除：</p><ul>' : '<p>找到 '+leaveMatches.length+' 条记录，将从这些盘里移除：</p><ul>';
leaveMatches.forEach(function(idx){
var r=driveData[idx];
html+='<li><b>'+esc(r['公共盘名称'])+'</b> · '+esc(r['使用人']||'空盘记录')+'（'+esc(r['域账号']||'无账号')+'）'+(r['权限级别']?' · '+esc(r['权限级别']):'')+(r['可见范围']?' · '+esc(r['可见范围']):'')+'</li>';
});
html+='</ul>';
listEl.innerHTML=html;
btn.style.display='';
if(smbBtn) smbBtn.style.display = (leaveMode === 'person') ? '' : 'none';
document.getElementById('leaveMsg').textContent = leaveMode==='drive' ? '核对上面清单，没错再点“确认删除整盘”，还要再点一次才真删。' : '核对上面清单，可先点「带入 SMB 生成删权脚本」同步服务器，或点「确认全部移除」更新台账。';
}
function sendLeaveToSmb(){
  if(!leaveMatches.length){ showToast('请先查找需要移除权限的人员'); return; }
  if(!window.SMBBridge){ showToast('SMB 权限脚本模块未就绪'); return; }
  var rows = leaveMatches.map(function(i){ return driveData[i]; }).filter(Boolean);
  window.SMBBridge.loadOffboardRemoves(rows, document.getElementById('leaveKw').value.trim());
}
function confirmLeaveRemove(){
if(!leaveMatches.length){ document.getElementById('leaveMsg').textContent = leaveMode==='drive' ? '先查找要删除的盘' : '先查找要移除的人员'; return; }
var title = leaveMode==='drive' ? '确认删除整盘' : '确认批量移除权限';
var msg = leaveMode==='drive' ? ('确定整盘删除匹配的 '+leaveMatches.length+' 条公共盘记录吗？删除后记得保存公共盘 CSV。') : ('确定从 '+leaveMatches.length+' 个公共盘中批量移除此人的权限吗？移除后记得保存公共盘 CSV。');
showConfirmModal(title, msg, leaveMode==='drive' ? '确认删除整盘' : '确认全部移除', function(){
  pushUndo('drive', leaveMode==='drive' ? '删除整盘' : '离职批量移除');
  var drop={}; leaveMatches.forEach(function(i){ drop[i]=1; });
  var removed=leaveMatches.length;
  driveData=driveData.filter(function(r, i){ return !drop[i]; });
  leaveMatches=[];
  document.getElementById('leaveList').innerHTML='';
  document.getElementById('leaveConfirmBtn').style.display='none';
  var sb=document.getElementById('leaveSmbBtn'); if(sb) sb.style.display='none';
  fillDriveSelects(); renderDriveList();
  markDriveDirty((leaveMode==='drive' ? '已删除整盘，共 '+removed+' 条' : '已移除 '+removed+' 条')+'，请记得点「保存到公共盘数据」写回 CSV。');
  document.getElementById('leaveMsg').textContent = (leaveMode==='drive' ? '已删除整盘，共 '+removed+' 条' : '已移除 '+removed+' 条')+'，记得点「保存到公共盘数据」。';
  showToast(leaveMode==='drive' ? ('已删除整盘 '+removed+' 条') : ('已批量移除 '+removed+' 条权限'));
}, true);
}
function checkDriveAccounts(){
if(!driveData.length){ document.getElementById('driveMsg').textContent='还没有数据，请先打开公共盘数据文件'; return; }
var acctToNames={}, nameToAccts={};
driveData.forEach(function(r){
var a=(r['域账号']||'').trim(), n=(r['使用人']||'').trim();
if(!a || !n || n==='Everyone') return;
if(!acctToNames[a]) acctToNames[a]=[];
if(acctToNames[a].indexOf(n)<0) acctToNames[a].push(n);
if(!nameToAccts[n]) nameToAccts[n]=[];
if(nameToAccts[n].indexOf(a)<0) nameToAccts[n].push(a);
});
var issues=[];
Object.keys(acctToNames).forEach(function(a){
if(acctToNames[a].length>1) issues.push('账号 '+a+' 对应 '+acctToNames[a].length+' 个人：'+acctToNames[a].join('、'));
});
Object.keys(nameToAccts).forEach(function(n){
if(nameToAccts[n].length>1) issues.push('“'+n+'”用了 '+nameToAccts[n].length+' 个账号：'+nameToAccts[n].join('、'));
});
var seen={}, dups=[];
driveData.forEach(function(r){
var a=(r['域账号']||'').trim();
if(!a) return;
var k=r['公共盘名称']+'|'+a;
if(seen[k]) dups.push('「'+r['公共盘名称']+'」里 '+a+' 出现了两次');
else seen[k]=1;
});
dups.forEach(function(d){ if(issues.indexOf(d)<0) issues.push(d); });
var acctN=Object.keys(acctToNames).length, nameN=Object.keys(nameToAccts).length;
var msg='对账完成：公共盘共 '+acctN+' 个域账号、'+nameN+' 名人员。';
if(!issues.length) msg+='没有发现问题，账号和姓名一一对应。';
else msg+='发现 '+issues.length+' 处问题：<br>'+issues.map(function(x, i){ return (i+1)+'）'+esc(x); }).join('<br>');
document.getElementById('driveMsg').innerHTML=msg;
}
function exportDriveBackup(){
if(!driveData.length){ document.getElementById('driveMsg').textContent='还没有数据'; return; }
download('公共盘备份_'+stamp()+'.json', JSON.stringify(driveData, null, 2), 'application/json;charset=utf-8');
document.getElementById('driveMsg').textContent='已导出公共盘备份 JSON，共 '+driveData.length+' 条。';
}
try{ loadStoredDriveHandle(false); }catch(e){}

/* ===== 公共盘 v1.2 新增：导入追加、打印 ===== */
function importDriveCsvText(text){
var rows=parseCSV(text);
if(rows.length<2){ document.getElementById('driveMsg').textContent='CSV 里没有数据行'; return {added:0, skipped:0}; }
var header=rows[0].map(function(h){ return h.trim(); });
var added=0, skipped=0;
var keySet={};
driveData.forEach(function(x){
var a=(x['域账号']||'').trim(), u=(x['使用人']||'').trim();
keySet[x['公共盘名称']+'|'+(a || ('user:'+u))]=1;
});
rows.slice(1).forEach(function(cols){
if(!cols.join('').trim()) return;
var rec={};
header.forEach(function(h, idx){ rec[h]=(cols[idx]||'').trim(); });
if(!rec['公共盘名称']) return;
DRIVE_COLS.forEach(function(c){ if(rec[c]==null) rec[c]=''; });
var a=(rec['域账号']||'').trim(), u=(rec['使用人']||'').trim();
var k=rec['公共盘名称']+'|'+(a || ('user:'+u));
if(keySet[k]){ skipped++; return; }
keySet[k]=1;
driveData.push(rec); added++;
});
fillDriveSelects(); renderDriveList();
document.getElementById('driveMsg').textContent='CSV 已追加 '+added+' 条'+(skipped?'，跳过 '+skipped+' 条重复':'')+'，当前共 '+driveData.length+' 条，记得点“保存到公共盘数据”。';
if(added) markDriveDirty();
return {added:added, skipped:skipped};
}
function printDriveList(){
preparePrintHeader('drive');
document.body.classList.add('print-drive');
setTimeout(function(){ window.print(); }, 50);
}
window.addEventListener('afterprint', function(){ document.body.classList.remove('print-drive'); });
document.getElementById('importDriveCsv').addEventListener('change', function(e){
var file=e.target.files[0]; if(!file) return;
readCsvAutoEncoding(file).then(function(text){ importDriveCsvText(text); });
e.target.value='';
});

/* ===== 公共盘：仅按公共盘本表已有记录自动带出域账号 ===== */
function autoFillDriveAccount(){
var uEl=document.getElementById('dUser');
var aEl=document.getElementById('dAcct');
if(!uEl || !aEl) return;
var p=uEl.value.trim();
if(!p || p==='Everyone' || aEl.value.trim()) return;
var found={};
if(driveData && driveData.length){
  driveData.forEach(function(r){
    var u=(r['使用人']||'').trim(), a=(r['域账号']||'').trim();
    if(u===p && a) found[a]=1;
  });
}
var keys=Object.keys(found);
if(keys.length===1){
aEl.value=keys[0];
document.getElementById('driveFormMsg').textContent='已从本表带出域账号：'+keys[0];
} else if(keys.length>1){
document.getElementById('driveFormMsg').textContent='本表里“'+p+'”有 '+keys.length+' 个账号（'+keys.join('、')+'），请自己选一个填。';
}
}

/* ===== 终端资产：仅按资产本表已有记录自动带出域账号 ===== */
function autoFillAssetAccount(){
var uSel=document.getElementById('inUser');
var uNew=document.getElementById('newInUser');
var aEl=document.getElementById('inDomain');
if(!uSel || !aEl) return;
var p = uSel.value==='__new__' ? (uNew ? uNew.value.trim() : '') : uSel.value.trim();
if(!p || aEl.value.trim()) return;
var msgEl=document.getElementById('formMsg');
if(data && data.length){
  var found={};
  data.forEach(function(r){
    var u=(r['使用人']||'').trim(), a=(r['域账号']||'').trim();
    if(u===p && a) found[a]=1;
  });
  var keys=Object.keys(found);
  if(keys.length===1){
    aEl.value=keys[0];
    if(msgEl) msgEl.textContent='已从本表带出域账号：'+keys[0];
  } else if(keys.length>1){
    if(msgEl) msgEl.textContent='本表里“'+p+'”有 '+keys.length+' 个账号（'+keys.join('、')+'），请自己选一个填。';
  }
}
}
updateHeaderPills();

/* ===== v3.1 企业极简版：左侧手风琴导航 + 独立首页概览 + 白底工程风立面图 + 自适应无横向滚动表 + 锁定页脚版权 ===== */
var RACK_COLS = ['序号','机柜名称','起始U位','占用U数','设备类型','设备名称','品牌','型号','SN号','所属机构','状态','备注'];
var DEFAULT_RACK_CABINETS = [
  {name:'机柜一', uHeight:42, desc:'中心机房 A01 核心网络与安全机柜'},
  {name:'机柜二', uHeight:42, desc:'中心机房 A02 服务器与存储机柜'}
];
var rackCabinets = JSON.parse(JSON.stringify(DEFAULT_RACK_CABINETS));
var DEFAULT_RACK_DATA = [
  {'序号':1,'机柜名称':'机柜一','起始U位':40,'占用U数':2,'设备类型':'配线架','设备名称':'24口六类非屏蔽配线架','品牌':'康普','型号':'CPP-UDDM-SL-1U-24','SN号':'CP2401001','所属机构':'总公司','状态':'在用','备注':'机柜顶部主配线架（连接办公区信息点）'},
  {'序号':2,'机柜名称':'机柜一','起始U位':36,'占用U数':2,'设备类型':'防火墙','设备名称':'下一代出口防火墙','品牌':'深信服','型号':'AF-1000-B1300','SN号':'SF24039812','所属机构':'总公司','状态':'在用','备注':'主互联网出口防火墙，双机热备主设备'},
  {'序号':3,'机柜名称':'机柜一','起始U位':32,'占用U数':2,'设备类型':'路由器','设备名称':'核心专线路由器','品牌':'华为','型号':'NetEngine AR6280','SN号':'2102351A9X1001','所属机构':'总公司','状态':'在用','备注':'上联总部 MPLS VPN 专线（GE0/0/0）'},
  {'序号':4,'机柜名称':'机柜一','起始U位':24,'占用U数':2,'设备类型':'交换机','设备名称':'核心三层万兆交换机','品牌':'H3C','型号':'S6520X-30QC-EI','SN号':'210235A1GNH240001','所属机构':'总公司','状态':'在用','备注':'机房核心交换机，下联各接入交换机及服务器'},
  {'序号':5,'机柜名称':'机柜一','起始U位':12,'占用U数':1,'设备类型':'交换机','设备名称':'办公楼层接入交换机A','品牌':'H3C','型号':'S5130S-52S-EI','SN号':'210235A1GPC240088','所属机构':'总公司','状态':'在用','备注':'48口千兆接入（1-24口接职场东区）'},
  {'序号':6,'机柜名称':'机柜一','起始U位':6,'占用U数':1,'设备类型':'交换机','设备名称':'办公楼层接入交换机B','品牌':'H3C','型号':'S5130S-28S-EI','SN号':'210235A1GPC240106','所属机构':'总公司','状态':'在用','备注':'机柜一 6U 接入交换机（24口千兆+4口万兆SFP+，上联24U核心）'},
  {'序号':7,'机柜名称':'机柜一','起始U位':1,'占用U数':3,'设备类型':'UPS','设备名称':'机架式在线式UPS电源','品牌':'山特','型号':'C3KR','SN号':'ST23110982','所属机构':'总公司','状态':'在用','备注':'机柜底部 1U-3U，含外接电池包'},
  {'序号':8,'机柜名称':'机柜二','起始U位':38,'占用U数':1,'设备类型':'交换机','设备名称':'服务器区TOR万兆交换机','品牌':'华为','型号':'CloudEngine S5735-S24T4X','SN号':'2102353B7K240019','所属机构':'总公司','状态':'在用','备注':'机柜二顶部交换机，双上联至机柜一 24U'},
  {'序号':9,'机柜名称':'机柜二','起始U位':28,'占用U数':2,'设备类型':'服务器','设备名称':'虚拟化宿主机节点01','品牌':'Lenovo','型号':'ThinkSystem SR650 V2','SN号':'J10398XA','所属机构':'总公司','状态':'在用','备注':'承载内部业务系统与打印服务虚拟机'},
  {'序号':10,'机柜名称':'机柜二','起始U位':24,'占用U数':2,'设备类型':'服务器','设备名称':'公共盘文件存储服务器','品牌':'Dell','型号':'PowerEdge R750','SN号':'8H9K2Z3','所属机构':'总公司','状态':'在用','备注':'承载部门公共盘共享存储（RAID6）'},
  {'序号':11,'机柜名称':'机柜二','起始U位':10,'占用U数':4,'设备类型':'存储','设备名称':'备份盘阵NAS','品牌':'群晖','型号':'RS3621xs+','SN号':'2380SJR891200','所属机构':'总公司','状态':'在用','备注':'每日凌晨增量备份公共盘与核心库'}
];
var rackData = DEFAULT_RACK_DATA.map(function(x){ return Object.assign({}, x); });
var rackFiltered = [];
var rackFileHandle = null;
var rackFileName = '机房设备-数据.csv';
var rackLoadedFromFile = false;
var rackDirty = false;
var rackSortKey = '';
var rackSortDir = 1;
var rackDelConfirm = '';
var currentRackView = '机柜一';
var selectedRackNo = 6; // 默认选中 机柜一 6U 交换机
var rackViewMode = 'split'; // 'split' | 'table' | 'wall'

/* ===== 左侧可折叠导航栏与下拉菜单控制 ===== */
function toggleSidebar(){
  var sb = document.getElementById('appSidebar');
  var btn = document.getElementById('sidebarToggleBtn');
  if(!sb || !btn) return;
  sb.classList.toggle('collapsed');
  var isCol = sb.classList.contains('collapsed');
  btn.setAttribute('aria-expanded', isCol ? 'false' : 'true');
  btn.title = isCol ? '展开左侧导航栏' : '收起为迷你图标栏';
  try{ localStorage.setItem('workbench_sidebar_mini_v39', isCol ? '1' : '0'); }catch(e){}
}
function toggleNavGroup(groupId){
  var g = document.getElementById(groupId);
  if(g) g.classList.toggle('open');
}
function onNavGroupClick(groupId, defaultAction){
  var sb = document.getElementById('appSidebar');
  if(sb && sb.classList.contains('collapsed')){
    navAction(defaultAction);
    return;
  }
  toggleNavGroup(groupId);
}
function setActiveNavItem(navKey){
  document.querySelectorAll('[data-nav]').forEach(function(el){
    el.classList.toggle('active', el.getAttribute('data-nav')===navKey);
  });
  document.querySelectorAll('.nav-group').forEach(function(g){
    g.classList.toggle('has-active', !!g.querySelector('[data-nav].active'));
  });
}
function navAction(action){
  if(typeof isNavAllowed === 'function' && !isNavAllowed(action)){
    var fallback = (typeof getFirstEnabledPage === 'function') ? getFirstEnabledPage() : 'settings';
    if(fallback !== action){
      showToast('该模块已在系统设置中关闭，已自动切换');
      action = fallback;
    }
  }
  setActiveNavItem(action);
  if(action==='home'){
    showTab('tab-home');
    updateKpiDashboard();
    window.scrollTo({top:0, behavior:'smooth'});
  } else if(action==='asset-list'){
    showTab('tab-list');
  } else if(action==='asset-add'){
    goAdd();
  } else if(action==='asset-inventory'){
    showTab('tab-inventory');
  } else if(action==='rack-list'){
    showTab('tab-rack');
    hideRackForm();
    document.getElementById('cabinetManagerPanel').style.display='none';
  } else if(action==='rack-add'){
    showTab('tab-rack');
    goRackAdd();
  } else if(action==='rack-cabs'){
    showTab('tab-rack');
    var p = document.getElementById('cabinetManagerPanel');
    p.style.display = 'block';
    renderCabinetManager();
    window.scrollTo({top: p.offsetTop - 20, behavior:'smooth'});
  } else if(action==='drive-list'){
    showTab('tab-drive');
    hideAddDrivePanel();
    hideDriveForm();
    hideLeavePanel();
  } else if(action==='drive-add-disk'){
    showTab('tab-drive');
    goAddDrive();
  } else if(action==='drive-add-user'){
    showTab('tab-drive');
    goDriveAdd();
  } else if(action==='drive-audit'){
    showTab('tab-drive');
    checkDriveAccounts();
    showLeavePanel('person');
  } else if(action==='drive-smb'){
    showTab('tab-drive-smb');
    window.scrollTo({top:0, behavior:'smooth'});
  } else if(action==='lease-list'){
    showTab('tab-lease');
    if(typeof renderLeasePage==='function') renderLeasePage();
  } else if(action==='finance-list'){
    showTab('tab-finance');
    if(typeof renderFinancePage==='function') renderFinancePage();
  } else if(action==='ops-list'){
    showTab('tab-ops');
    if(typeof renderOpsList==='function') renderOpsList();
  } else if(action==='ipam-list'){
    showTab('tab-ipam');
    if(typeof renderIpamPage==='function') renderIpamPage();
  } else if(action==='manage'){
    showTab('tab-manage');
  } else if(action==='settings'){
    showTab('tab-settings');
    renderSettingsPage();
  } else if(action==='donate'){
    showTab('tab-donate');
    if(typeof initDonateQrImages === 'function') initDonateQrImages();
    window.scrollTo({top:0, behavior:'smooth'});
  }
}
function toggleDropMenu(id, ev){
  if(ev) ev.stopPropagation();
  var el = document.getElementById(id);
  if(!el) return;
  var wasOpen = el.classList.contains('open');
  document.querySelectorAll('.drop-wrap.open').forEach(function(d){ d.classList.remove('open'); });
  if(!wasOpen) el.classList.add('open');
}
document.addEventListener('click', function(){
  document.querySelectorAll('.drop-wrap.open').forEach(function(d){ d.classList.remove('open'); });
});

function toggleAssetAdvFilters(){
  var f = document.getElementById('assetAdvFilters');
  var b = document.getElementById('btnToggleAdvFilter');
  if(!f || !b) return;
  var isOpen = f.classList.toggle('open');
  b.textContent = isOpen ? '收起更多 ▴' : '更多条件 ▾';
}
function quickFilterAsset(field, val){
  navAction('asset-list');
  clearFilters();
  if(field==='cat') document.getElementById('fCat').value = val;
  if(field==='status') document.getElementById('fStatus').value = val;
  if(field==='inst') document.getElementById('fInst').value = val;
  if(field==='ownership'){
    var adv = document.getElementById('assetAdvFilters');
    var btn = document.getElementById('btnToggleAdvFilter');
    if(adv && !adv.classList.contains('open')){ adv.classList.add('open'); if(btn) btn.textContent='收起更多 ▴'; }
    var ownEl = document.getElementById('fOwnership');
    if(ownEl) ownEl.value = val;
  }
  updateModelOptions();
  renderList();
}
function jumpToRack(cabName){
  navAction('rack-list');
  currentRackView = cabName;
  document.getElementById('fRackCab').value = cabName;
  renderRackAll();
}
function quickFilterRackType(tName){
  navAction('rack-list');
  document.getElementById('fRackType').value = tName;
  renderRackAll();
}

function getAllCabinetNames(){
  var fromCfg = rackCabinets.map(function(c){ return c.name; });
  var fromData = (rackData||[]).map(function(r){ return r['机柜名称']; });
  return uniq(fromCfg.concat(fromData));
}
function getCabinetHeight(cabName){
  var found = rackCabinets.find(function(c){ return c.name===cabName; });
  return found ? (Number(found.uHeight)||42) : 42;
}

function updateKpiDashboard(){
  // 1. 终端资产 KPI
  var totalA = data ? data.length : 0;
  var inUseA = data ? data.filter(function(r){ return r['状态']==='在用'; }).length : 0;
  var idleA = data ? data.filter(function(r){ return r['状态']==='闲置'; }).length : 0;
  var hostA = data ? data.filter(function(r){ return r['类别']==='主机'; }).length : 0;
  var monA = data ? data.filter(function(r){ return r['类别']==='显示器'; }).length : 0;
  var nbA = data ? data.filter(function(r){ return r['类别']==='笔记本'; }).length : 0;
  var rateStr = totalA ? (Math.round(inUseA / totalA * 1000) / 10 + '%') : '未加载';
  var elTotalA = document.getElementById('kpiAssetTotal'); if(elTotalA) elTotalA.textContent = totalA;
  var elRateA = document.getElementById('kpiAssetRate'); if(elRateA) elRateA.textContent = totalA ? ('在用率 ' + rateStr) : '待加载 CSV';
  var sideA = document.getElementById('sideAssetCount'); if(sideA) sideA.textContent = totalA;
  var barA = document.getElementById('kpiAssetBar');
  if(barA && totalA){
    var pHost = Math.round(hostA/totalA*100), pMon = Math.round(monA/totalA*100), pNb = Math.max(0, 100 - pHost - pMon);
    barA.innerHTML = '<div class="kpi-bar-seg" style="width:'+pHost+'%;background:var(--chart-1)" title="主机 '+hostA+' 台"></div><div class="kpi-bar-seg" style="width:'+pMon+'%;background:var(--chart-2)" title="显示器 '+monA+' 台"></div><div class="kpi-bar-seg" style="width:'+pNb+'%;background:var(--chart-4)" title="笔记本 '+nbA+' 台"></div>';
  }
  var footA = document.getElementById('kpiAssetFoot');
  if(footA){
    var leasedAssetN = data ? data.filter(function(r){ return String(r['权属']||'').trim()==='租用'; }).length : 0;
    footA.innerHTML = '<span class="kpi-chip" onclick="quickFilterAsset(\'cat\',\'主机\')">主机 <b>'+hostA+'</b></span><span class="kpi-chip" onclick="quickFilterAsset(\'cat\',\'显示器\')">显示器 <b>'+monA+'</b></span><span class="kpi-chip" onclick="quickFilterAsset(\'cat\',\'笔记本\')">笔记本 <b>'+nbA+'</b></span><span class="kpi-chip" onclick="quickFilterAsset(\'status\',\'闲置\')">闲置 <b>'+idleA+'</b></span>'
      + (isFeatureEnabled('leaseBilling') && leasedAssetN ? ('<span class="kpi-chip" onclick="quickFilterAsset(\'ownership\',\'租用\')">租用 <b>'+leasedAssetN+'</b></span>') : '');
  }

  // 2. 机构与品牌 KPI（完全按实际 CSV 数据动态汇总，无硬编码机构名）
  var instCounts = {};
  var brandCounts = {};
  if(data){
    data.forEach(function(r){
      var ins = (r['机构']||'未填机构').trim();
      instCounts[ins] = (instCounts[ins]||0) + 1;
      var b = (r['品牌']||'其他').trim();
      brandCounts[b] = (brandCounts[b]||0) + 1;
    });
  }
  var instSorted = Object.keys(instCounts).sort(function(a,b){ return instCounts[b] - instCounts[a]; });
  var topBrand = '—'; var topBrandN = 0;
  Object.keys(brandCounts).forEach(function(b){ if(brandCounts[b]>topBrandN){ topBrandN=brandCounts[b]; topBrand=b; } });
  var elBrandTop = document.getElementById('kpiBrandTop');
  if(elBrandTop) elBrandTop.textContent = totalA ? (topBrand + ' 占 ' + Math.round(topBrandN/totalA*100) + '%') : '主力品牌 —';
  var elInstMain = document.getElementById('kpiInstMain');
  var elInstSub = document.getElementById('kpiInstSub');
  var barI = document.getElementById('kpiInstBar');
  var footI = document.getElementById('kpiInstFoot');
  if(!totalA || !instSorted.length){
    if(elInstMain) elInstMain.textContent = '0';
    if(elInstSub) elInstSub.textContent = '各机构在册汇总';
    if(barI) barI.innerHTML = '<div class="kpi-bar-seg" style="width:100%;background:var(--border)"></div>';
    if(footI) footI.innerHTML = '<span class="kpi-chip">加载 CSV 后自动按机构汇总</span>';
  } else {
    var inst0 = instSorted[0], c0 = instCounts[inst0];
    var inst1 = instSorted[1] || '', c1 = inst1 ? instCounts[inst1] : 0;
    if(elInstMain) elInstMain.textContent = inst1 ? (c0 + ' / ' + c1) : String(c0);
    if(elInstSub) elInstSub.textContent = inst1 ? (inst0 + ' / ' + inst1 + (instSorted.length>2 ? ' 等'+instSorted.length+'家' : '')) : (inst0 + '（全部在册）');
    if(barI){
      var p0 = Math.round(c0/totalA*100);
      var p1 = inst1 ? Math.min(100 - p0, Math.round(c1/totalA*100)) : 0;
      var pRest = Math.max(0, 100 - p0 - p1);
      barI.innerHTML = '<div class="kpi-bar-seg" style="width:'+p0+'%;background:var(--chart-1)" title="'+esc(inst0)+' '+c0+' 台"></div>'
        + (p1 ? '<div class="kpi-bar-seg" style="width:'+p1+'%;background:var(--chart-2)" title="'+esc(inst1)+' '+c1+' 台"></div>' : '')
        + (pRest ? '<div class="kpi-bar-seg" style="width:'+pRest+'%;background:var(--chart-3)" title="其他机构"></div>' : '');
    }
    if(footI){
      footI.innerHTML = instSorted.slice(0, 4).map(function(ins){
        var cnt = instCounts[ins];
        var shortName = ins.length > 8 ? ins.slice(0, 7) + '…' : ins;
        return '<span class="kpi-chip" title="'+esc(ins)+'" onclick="quickFilterAsset(\'inst\',\''+esc(ins)+'\')">'+esc(shortName)+' <b>'+cnt+'</b></span>';
      }).join('');
    }
  }

  // 3. 机房顶栏与侧边栏计数更新（首页概览不展示机房统计）
  var totalR = rackData ? rackData.length : 0;
  var rcBadge = document.getElementById('tabRackCount'); if(rcBadge) rcBadge.textContent = totalR;
  var sideR = document.getElementById('sideRackCount'); if(sideR) sideR.textContent = totalR;
  var rp = document.getElementById('rackStatusPill');
  var rt = document.getElementById('rackStatusText');
  if(rp && rt){
    if(rackLoadedFromFile){
      rp.classList.add('ok');
      rt.textContent = '机房：' + rackFileName + '（' + totalR + ' 台）';
    } else if(totalR > 0){
      rp.classList.remove('ok');
      rt.textContent = '机房：示例数据（' + totalR + ' 台）';
    } else {
      rp.classList.remove('ok');
      rt.textContent = '机房设备：空表';
    }
  }

  // 4. 公共盘权限 KPI
  var totalD = (typeof driveData !== 'undefined' && driveData) ? driveData.length : 0;
  var allDrives = uniq((driveData||[]).map(function(r){ return r['公共盘名称']; }));
  var adminD = (driveData||[]).filter(function(r){ return r['权限级别']==='管理员'; }).length;
  var normD = (driveData||[]).filter(function(r){ return r['权限级别']==='普通'; }).length;
  var drivesWithP = {};
  (driveData||[]).forEach(function(r){ if((r['使用人']||'').trim()!=='') drivesWithP[r['公共盘名称']]=1; });
  var emptyD = allDrives.filter(function(d){ return !drivesWithP[d]; }).length;
  var elDriveTotal = document.getElementById('kpiDriveTotal'); if(elDriveTotal) elDriveTotal.textContent = totalD;
  var elDriveTag = document.getElementById('kpiDriveCountTag'); if(elDriveTag) elDriveTag.textContent = allDrives.length + ' 个公共盘';
  var elDriveAdmin = document.getElementById('kpiDriveAdmin'); if(elDriveAdmin) elDriveAdmin.textContent = adminD;
  var elDriveEmpty = document.getElementById('kpiDriveEmpty'); if(elDriveEmpty) elDriveEmpty.textContent = emptyD;
  var sideD = document.getElementById('sideDriveCount'); if(sideD) sideD.textContent = totalD;
  var barD = document.getElementById('kpiDriveBar');
  if(barD && totalD){
    var pAdm = Math.round(adminD/totalD*100), pNrm = Math.round(normD/totalD*100), pPln = Math.max(0, 100 - pAdm - pNrm);
    barD.innerHTML = '<div class="kpi-bar-seg" style="width:'+pAdm+'%;background:var(--chart-1)" title="管理员 '+adminD+' 条"></div><div class="kpi-bar-seg" style="width:'+pNrm+'%;background:var(--chart-2)" title="普通 '+normD+' 条"></div><div class="kpi-bar-seg" style="width:'+pPln+'%;background:var(--chart-3)" title="未分级 '+(totalD-adminD-normD)+' 条"></div>';
  }

  // 4.5 渲染终端在用率 SVG 微型圆环
  var ringWrap = document.getElementById('kpiAssetRingWrap');
  if(ringWrap){
    var pctUse = totalA ? Math.round(inUseA / totalA * 100) : 0;
    var r = 17, circ = 2 * Math.PI * r;
    var dash = (circ * pctUse / 100).toFixed(1);
    ringWrap.innerHTML = '<div class="kpi-ring-label"><span>在用</span><b>' + inUseA + ' 台</b></div>'
      + '<svg width="42" height="42" viewBox="0 0 42 42" aria-hidden="true">'
      + '<circle cx="21" cy="21" r="'+r+'" fill="none" stroke="var(--chart-track)" stroke-width="4.5"/>'
      + '<circle cx="21" cy="21" r="'+r+'" fill="none" stroke="var(--chart-1)" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="'+dash+' '+circ.toFixed(1)+'" transform="rotate(-90 21 21)"/>'
      + '<text x="21" y="24.5" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text)" font-family="var(--font-mono)">'+pctUse+'%</text>'
      + '</svg>';
  }

  // 5. 渲染首页图表1：终端类别 SVG 环形图 + 状态构成条
  var donutBox = document.getElementById('homeCatDonutBox');
  if(donutBox){
    if(!data || !data.length){
      donutBox.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:28px 0">加载终端资产 CSV 后自动生成类别分布图</div>';
    } else {
      var catMap = {};
      data.forEach(function(r){ var c = (r['类别']||'其他').trim(); catMap[c] = (catMap[c]||0) + 1; });
      var catColors = {'主机':'var(--chart-1)','显示器':'var(--chart-2)','笔记本':'var(--chart-4)'};
      var fallbackColors = ['var(--chart-3)','#f59e0b','#0ea5e9','#8b5cf6'];
      var catKeys = Object.keys(catMap).sort(function(a,b){ return catMap[b] - catMap[a]; });
      var R = 58, C = 2 * Math.PI * R, offset = 0;
      var segsSvg = '';
      var legendHtml = '';
      catKeys.forEach(function(k, idx){
        var cnt = catMap[k];
        var pct = Math.round(cnt / totalA * 1000) / 10;
        var len = C * (cnt / totalA);
        var color = catColors[k] || fallbackColors[idx % fallbackColors.length];
        segsSvg += '<circle class="donut-seg" cx="77" cy="77" r="'+R+'" fill="none" stroke="'+color+'" stroke-width="20" stroke-dasharray="'+len.toFixed(2)+' '+(C-len).toFixed(2)+'" stroke-dashoffset="'+(-offset).toFixed(2)+'" transform="rotate(-90 77 77)" onclick="quickFilterAsset(\'cat\',\''+escJs(k)+'\')"><title>'+esc(k)+'：'+cnt+' 台 ('+pct+'%)</title></circle>';
        offset += len;
        legendHtml += '<div class="donut-legend-row" onclick="quickFilterAsset(\'cat\',\''+escJs(k)+'\')" title="点击筛选「'+esc(k)+'」">'
          + '<span class="donut-legend-left"><span class="donut-dot" style="background:'+color+'"></span><span>'+esc(k)+'</span></span>'
          + '<span class="donut-legend-val">'+cnt+' 台<span class="donut-legend-pct">'+pct+'%</span></span></div>';
      });
      var stCounts = {'在用':0,'闲置':0,'备用':0,'退域':0};
      data.forEach(function(r){ var s=(r['状态']||'').trim(); if(stCounts[s]!=null) stCounts[s]++; });
      var stStrip = Object.keys(stCounts).map(function(s){
        return '<div class="status-mini-pill" onclick="quickFilterAsset(\'status\',\''+escJs(s)+'\')" title="筛选「'+esc(s)+'」设备"><span>'+esc(s)+'</span><b>'+stCounts[s]+'</b></div>';
      }).join('');
      donutBox.innerHTML = '<div class="donut-layout">'
        + '<div class="donut-svg-wrap"><svg width="154" height="154" viewBox="0 0 154 154">'
        + '<circle cx="77" cy="77" r="'+R+'" fill="none" stroke="var(--chart-track)" stroke-width="20"/>' + segsSvg
        + '</svg><div class="donut-center"><span class="donut-center-num">'+totalA+'</span><span class="donut-center-lbl">设备总数</span></div></div>'
        + '<div class="donut-legend">' + legendHtml + '</div></div>'
        + '<div class="status-strip-box">' + stStrip + '</div>';
    }
  }

  // 6. 渲染首页图表2：出厂年份横向柱状图 + 超期提示
  var yearBarBox = document.getElementById('homeYearBarBox');
  var yearHint = document.getElementById('homeYearChartHint');
  var repLim = getReplaceYearsThreshold();
  if(yearHint) yearHint.textContent = repLim > 0 ? ('橙色标注在用满 '+repLim+' 年设备，点击年份直达筛选') : '点击年份柱条直达筛选';
  if(yearBarBox){
    if(!data || !data.length){
      yearBarBox.innerHTML = '<div style="text-align:center;color:#86909c;padding:28px 0">加载终端资产 CSV 后自动生成年份分布图</div>';
    } else {
      var byYear = {};
      var curY = new Date().getFullYear();
      var noDateCnt = 0;
      data.forEach(function(r){
        var y = String(r['出厂日期']||'').slice(0,4);
        if(!/^\d{4}$/.test(y)){ noDateCnt++; return; }
        if(!byYear[y]) byYear[y] = {total:0, inUse:0, brands:{}};
        byYear[y].total++;
        if(r['状态']==='在用') byYear[y].inUse++;
        var b = (r['品牌']||'其他').trim();
        byYear[y].brands[b] = (byYear[y].brands[b]||0)+1;
      });
      var yKeys = Object.keys(byYear).sort(function(a,b){ return b.localeCompare(a); });
      var maxYCnt = 1;
      yKeys.forEach(function(y){ if(byYear[y].total > maxYCnt) maxYCnt = byYear[y].total; });
      var barsHtml = yKeys.slice(0, 8).map(function(y){
        var item = byYear[y];
        var wPct = Math.max(4, Math.round(item.total / maxYCnt * 100));
        var isOld = (repLim > 0 && item.inUse > 0 && (curY - Number(y)) >= repLim);
        var topB = Object.keys(item.brands).sort(function(a,b){ return item.brands[b]-item.brands[a]; })[0] || '';
        return '<div class="year-bar-row" onclick="jumpToAssetYear(\''+esc(y)+'\')" title="点击筛选 '+esc(y)+' 年出厂的 '+item.total+' 台设备（在用 '+item.inUse+' 台）">'
          + '<div class="year-bar-yr">'+esc(y)+'</div>'
          + '<div class="year-bar-track"><div class="year-bar-fill'+(isOld?' is-old':'')+'" style="width:'+wPct+'%"></div></div>'
          + '<div class="year-bar-meta">'
          +   (isOld ? '<span class="year-old-tag">'+repLim+'年+</span>' : '')
          +   '<span class="year-bar-cnt">'+item.total+' 台</span>'
          +   '<span style="color:#86909c;font-size:12px">'+(topB?esc(topB):'')+'</span>'
          + '</div></div>';
      }).join('');
      var overTotal = data.filter(isOver5).length;
      var footLeft = repLim > 0 ? ('当前在用满 '+repLim+' 年设备：<b>'+overTotal+' 台</b>') : '已关闭超期年限提醒';
      var footRight = noDateCnt ? ('<span style="color:#d46b08;cursor:pointer;text-decoration:underline" onclick="exportNoDate()">另有 '+noDateCnt+' 台缺出厂日期（点此导出）</span>') : '所有设备均已登记出厂日期';
      yearBarBox.innerHTML = '<div class="year-bar-list">' + (barsHtml || '<div style="text-align:center;color:#86909c;padding:20px">暂无有效出厂年份记录</div>') + '</div>'
        + '<div class="year-bar-foot"><span>'+footLeft+'</span><span>'+footRight+'</span></div>';
    }
  }

  // 7. 渲染首页明细表1：各机构终端资产明细汇总（含微型占比条）
  var homeAssetTb = document.getElementById('homeAssetSummaryBody');
  if(homeAssetTb){
    var allInsts = uniq((OPTIONS.inst||[]).concat((data||[]).map(function(r){ return r['机构']; })));
    if(!data || !data.length){
      homeAssetTb.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#777;padding:18px">暂未打开终端资产 CSV，请点右上角「一键加载工作台文件夹」或进入资产列表加载</td></tr>';
    } else {
      homeAssetTb.innerHTML = allInsts.map(function(ins){
        var rows = data.filter(function(r){ return r['机构']===ins; });
        var h = rows.filter(function(r){ return r['类别']==='主机'; }).length;
        var m = rows.filter(function(r){ return r['类别']==='显示器'; }).length;
        var n = rows.filter(function(r){ return r['类别']==='笔记本'; }).length;
        var u = rows.filter(function(r){ return r['状态']==='在用'; }).length;
        var o = rows.length - u;
        var sharePct = Math.round(rows.length / Math.max(1, totalA) * 100);
        return '<tr style="cursor:pointer" onclick="quickFilterAsset(\'inst\',\''+esc(ins)+'\')"><td><b>'+esc(ins)+'</b></td><td class="mono-val">'+h+'</td><td class="mono-val">'+m+'</td><td class="mono-val">'+n+'</td><td class="mono-val">'+u+'</td><td class="mono-val">'+o+'</td><td><div class="inline-share-cell"><b class="mono-val">'+rows.length+'</b><div class="inline-share-track"><div class="inline-share-fill" style="width:'+sharePct+'%"></div></div><span style="font-size:11.5px;color:#86909c">'+sharePct+'%</span></div></td></tr>';
      }).join('');
    }
  }

  // 8. 渲染首页明细表2：公共盘权限分布汇总
  var homeDriveTb = document.getElementById('homeDriveSummaryBody');
  if(homeDriveTb){
    if(!driveData || !driveData.length){
      homeDriveTb.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#777;padding:18px">暂未打开公共盘 CSV，请进入「公共盘权限管理」加载或点顶部「一键加载工作台文件夹」</td></tr>';
    } else {
      homeDriveTb.innerHTML = allDrives.map(function(dName){
        var rows = driveData.filter(function(r){ return r['公共盘名称']===dName; });
        var hasEveryone = rows.some(function(r){ return (r['使用人']||'').trim()==='Everyone'; });
        var validPersons = rows.filter(function(r){ return (r['使用人']||'').trim()!==''; });
        var adm = rows.filter(function(r){ return r['权限级别']==='管理员'; }).length;
        var oth = validPersons.length - adm;
        var stHtml = !validPersons.length ? '<span class="badge-empty-drive">空盘</span>' : (hasEveryone ? '<span class="badge-everyone">全员盘</span>' : '<span class="badge-use">正常</span>');
        return '<tr><td><b>'+esc(dName)+'</b></td><td class="mono-val">'+validPersons.length+'</td><td class="mono-val">'+adm+'</td><td class="mono-val">'+oth+'</td><td>'+stHtml+'</td><td class="op"><button onclick="jumpToDrive(\''+esc(dName)+'\')">查看</button></td></tr>';
      }).join('');
    }
  }

  // 9. 渲染首页顶部「台账巡检健康栏」
  var alertBox = document.getElementById('homeAlertItems');
  var hIco = document.getElementById('homeHealthIco');
  var hTitle = document.getElementById('homeHealthTitle');
  var hSub = document.getElementById('homeHealthSub');
  if(alertBox){
    var pills = [];
    var hasErr = false, hasWarn = false;
    if(data && data.length){
      var am = getAuditMaps();
      var blankActive = data.filter(function(r){ return r['状态']!=='闲置' && r['状态']!=='退域' && !(r['使用人']||'').trim(); }).length;
      var noDateN = data.filter(function(r){ return !String(r['出厂日期']||'').trim(); }).length;
      var dupCompN = data.filter(function(r){ var c=(r['计算机名']||'').trim().toUpperCase(); return c && r['状态']!=='退域' && am.compCnt[c]>1; }).length;
      var dupSnN = data.filter(function(r){ var s=(r['SN号']||'').trim().toUpperCase(); return s && am.snCnt[s]>1; }).length;
      var multiHostN = data.filter(function(r){ var u=(r['使用人']||'').trim(); return u && r['状态']==='在用' && am.userHostCnt[u]>1; }).length;
      if(dupCompN){ hasErr = true; pills.push('<span class="alert-pill has-err" onclick="jumpToAssetAudit(\'dup_comp\')">计算机名冲突：<b>'+dupCompN+' 条</b></span>'); }
      if(dupSnN){ hasErr = true; pills.push('<span class="alert-pill has-err" onclick="jumpToAssetAudit(\'dup_sn\')">SN号冲突：<b>'+dupSnN+' 条</b></span>'); }
      if(blankActive){ hasWarn = true; pills.push('<span class="alert-pill has-warn" onclick="jumpToAssetAudit(\'blank_user\')">在用无使用人：<b>'+blankActive+' 台</b></span>'); }
      if(noDateN){ hasWarn = true; pills.push('<span class="alert-pill has-warn" onclick="exportNoDate()">缺出厂日期：<b>'+noDateN+' 台</b></span>'); }
      if(multiHostN){ pills.push('<span class="alert-pill" onclick="jumpToAssetAudit(\'multi_host\')">一人多台主机：<b>'+multiHostN+' 条</b></span>'); }
      if(isFeatureEnabled('warrantyBorrow')){
        var wLimH = getWarrantyWarnDays();
        var wExpN = data.filter(function(r){ var d = daysUntilDateStr(r['保修到期']); return d !== null && d < 0 && r['状态']!=='退域'; }).length;
        var wSoonN = (wLimH > 0) ? data.filter(function(r){ var d = daysUntilDateStr(r['保修到期']); return d !== null && d >= 0 && d <= wLimH && r['状态']!=='退域'; }).length : 0;
        var bOverN = data.filter(function(r){ var d = daysUntilDateStr(r['借用归还日']); return d !== null && d <= 7 && r['状态']!=='退域' && r['状态']!=='闲置'; }).length;
        if(bOverN){ hasErr = true; pills.push('<span class="alert-pill has-err" onclick="jumpToAssetAudit(\'borrow_overdue\')">借用逾期/临期：<b>'+bOverN+' 台</b></span>'); }
        if(wExpN){ hasWarn = true; pills.push('<span class="alert-pill has-warn" onclick="jumpToAssetAudit(\'warranty_expired\')">保修已过期：<b>'+wExpN+' 台</b></span>'); }
        if(wSoonN){ hasWarn = true; pills.push('<span class="alert-pill has-warn" onclick="jumpToAssetAudit(\'warranty_soon\')">'+wLimH+'天内过保：<b>'+wSoonN+' 台</b></span>'); }
      }
      if(isFeatureEnabled('leaseBilling') && typeof getAllLeaseEntries==='function'){
        var leaseEntries = getAllLeaseEntries();
        var lActive = leaseEntries.filter(function(x){ return !x.metrics.isReturned; });
        var lExp = lActive.filter(function(x){ return x.metrics.expireState==='expired'; }).length;
        var lSoon = lActive.filter(function(x){ return x.metrics.expireState==='soon'; }).length;
        var lWarnDaysH = (typeof getLeaseWarnDays==='function') ? getLeaseWarnDays() : 30;
        if(lExp){ hasErr = true; pills.push('<span class="alert-pill has-err" onclick="jumpToLeaseState(\'expired\')">租期已到期未退：<b>'+lExp+' 台</b></span>'); }
        if(lSoon){ hasWarn = true; pills.push('<span class="alert-pill has-warn" onclick="jumpToLeaseState(\'expiring\')">'+lWarnDaysH+'天内租期到期：<b>'+lSoon+' 台</b></span>'); }
      }
    }
    if(TEXT_CONFIG && TEXT_CONFIG.modules && TEXT_CONFIG.modules.ops && typeof opsData !== 'undefined' && Array.isArray(opsData) && opsData.length && typeof getOpsAlertInfo === 'function'){
      var opsExpCnt = 0, opsLowCnt = 0;
      opsData.forEach(function(r){
        var oi = getOpsAlertInfo(r);
        if(oi.tag && oi.tag.indexOf('低库存') >= 0) opsLowCnt++;
        else if(oi.level === 'err' || oi.level === 'warn') opsExpCnt++;
      });
      if(opsExpCnt){ hasErr = true; pills.push('<span class="alert-pill has-err" onclick="navAction(\'ops-list\')">软件/证书到期预警：<b>'+opsExpCnt+' 项</b></span>'); }
      if(opsLowCnt){ hasWarn = true; pills.push('<span class="alert-pill has-warn" onclick="navAction(\'ops-list\')">IT耗材低库存：<b>'+opsLowCnt+' 项</b></span>'); }
    }
    if(typeof updateLeaseNavBadges==='function') updateLeaseNavBadges();
    if(typeof updateHomeLeaseDashboard==='function') updateHomeLeaseDashboard();
    if(hIco && hTitle && hSub){
      var hasData = !!((data && data.length) || (typeof opsData !== 'undefined' && opsData && opsData.length && TEXT_CONFIG && TEXT_CONFIG.modules && TEXT_CONFIG.modules.ops));
      hIco.className = 'home-health-ico' + (!hasData ? ' idle' : (hasErr ? ' err' : (hasWarn ? ' warn' : '')));
      if(!hasData){
        hTitle.textContent = '等待加载台账';
        hSub.textContent = '点右上角「一键加载文件夹」即可开始体检';
      } else if(!pills.length){
        hTitle.textContent = '台账体检健康';
        hSub.textContent = '未发现冲突或关键字段缺失';
      } else {
        hTitle.textContent = '发现 ' + pills.length + ' 项待核查提醒';
        hSub.textContent = '点击右侧标签直接筛选处理';
      }
    }
    if(!pills.length){
      if(!data || !data.length){
        pills.push('<span class="alert-pill" onclick="mountWorkspaceDir()">待加载台账后自动体检</span>');
      } else {
        pills.push('<span class="alert-pill all-ok">✓ 当前已加载终端资产未发现配比或冲突异常</span>');
      }
    }
    alertBox.innerHTML = pills.join('');
  }
}
function jumpToDrive(driveName){
  navAction('drive-list');
  clearDriveFilters();
  var el = document.getElementById('fDrive');
  if(el) el.value = driveName;
  renderDriveList();
}
function jumpToAssetYear(yr){
  navAction('asset-list');
  clearFilters();
  var adv = document.getElementById('assetAdvFilters');
  var btn = document.getElementById('btnToggleAdvFilter');
  if(adv && !adv.classList.contains('open')){ adv.classList.add('open'); if(btn) btn.textContent='收起更多 ▴'; }
  var el = document.getElementById('fYear');
  if(el) el.value = yr;
  renderList();
}
function jumpToAssetAudit(mode){
  navAction('asset-list');
  clearFilters();
  var adv = document.getElementById('assetAdvFilters');
  var btn = document.getElementById('btnToggleAdvFilter');
  if(adv && !adv.classList.contains('open')){ adv.classList.add('open'); if(btn) btn.textContent='收起更多 ▴'; }
  var el = document.getElementById('fAuditMode');
  if(el) el.value = mode;
  renderList();
}

var _origUpdateHeaderPills = updateHeaderPills;
updateHeaderPills = function(){
  _origUpdateHeaderPills();
  if(typeof updateKpiDashboard === 'function') updateKpiDashboard();
};

/* ===== 机房机柜管理（支持新增机柜、修改U数、重命名机柜、删除机柜） ===== */
function saveCabinetsToStorage(){
  try{ localStorage.setItem('workbench_rack_cabinets_v3', JSON.stringify(rackCabinets)); }catch(e){}
}
function loadCabinetsFromStorage(){
  try{
    var raw = localStorage.getItem('workbench_rack_cabinets_v3');
    if(raw){
      var parsed = JSON.parse(raw);
      if(Array.isArray(parsed) && parsed.length) rackCabinets = parsed;
    }
  }catch(e){}
}
function syncCabinetsFromData(){
  var existingNames = rackCabinets.map(function(c){ return c.name; });
  (rackData||[]).forEach(function(r){
    var cn = (r['机柜名称']||'').trim();
    if(cn && existingNames.indexOf(cn)<0){
      rackCabinets.push({name:cn, uHeight:42, desc:''});
      existingNames.push(cn);
    }
  });
}
function toggleCabinetManager(){
  var p = document.getElementById('cabinetManagerPanel');
  if(!p) return;
  if(p.style.display==='none'){
    p.style.display='block';
    renderCabinetManager();
    document.getElementById('newCabNameInput').focus();
  } else {
    p.style.display='none';
  }
}
function renderCabinetManager(){
  syncCabinetsFromData();
  var box = document.getElementById('cabinetListContainer');
  if(!box) return;
  var html = '<div class="overflow"><table><thead><tr><th>机柜名称</th><th>机柜规格（总U数）</th><th>在架设备数</th><th>已用U数 / 剩余U数</th><th>位置与说明</th><th>操作</th></tr></thead><tbody>';
  rackCabinets.forEach(function(c, idx){
    var devs = (rackData||[]).filter(function(r){ return r['机柜名称']===c.name && r['状态']!=='下架'; });
    var usedU = 0; devs.forEach(function(d){ usedU += (Number(d['占用U数'])||1); });
    var h = Number(c.uHeight)||42;
    html += '<tr>'
      + '<td><b>'+esc(c.name)+'</b></td>'
      + '<td><select onchange="changeCabinetHeight('+idx+', this.value)" style="padding:4px 8px;border:1px solid #ccc;border-radius:4px">'
      + [12,18,24,36,42,48].map(function(u){ return '<option value="'+u+'"'+(u===h?' selected':'')+'>'+u+'U</option>'; }).join('')
      + '</select></td>'
      + '<td>'+devs.length+' 台</td>'
      + '<td>已用 '+usedU+'U / 空闲 '+Math.max(0, h-usedU)+'U</td>'
      + '<td><input value="'+esc(c.desc||'')+'" onchange="updateCabinetDesc('+idx+', this.value)" placeholder="点击填写机柜位置说明" style="padding:4px 8px;border:1px solid #ddd;border-radius:4px;width:100%"></td>'
      + '<td class="op"><button onclick="switchRackCabinet(\''+esc(c.name)+'\')">查看立面图</button><button onclick="promptRenameCabinet('+idx+')">改名</button><button class="op-del" onclick="deleteCabinet('+idx+')">删除</button></td>'
      + '</tr>';
  });
  html += '</tbody></table></div>';
  box.innerHTML = html;
}
function addNewCabinet(){
  var nameInp = document.getElementById('newCabNameInput');
  var hSel = document.getElementById('newCabHeightSelect');
  var descInp = document.getElementById('newCabDescInput');
  var msgEl = document.getElementById('cabMgrMsg');
  var name = nameInp.value.trim();
  var uHeight = parseInt(hSel.value, 10) || 42;
  var desc = descInp.value.trim();
  if(!name){ msgEl.textContent = '请输入新机柜名称（如：机柜三）'; nameInp.focus(); return; }
  if(rackCabinets.some(function(c){ return c.name===name; })){
    msgEl.textContent = '机柜「'+name+'」已存在，请勿重复添加'; return;
  }
  rackCabinets.push({name:name, uHeight:uHeight, desc:desc});
  saveCabinetsToStorage();
  nameInp.value = ''; descInp.value = '';
  currentRackView = name;
  renderCabinetManager();
  renderRackAll();
  msgEl.textContent = '已新增「'+name+'」（'+uHeight+'U），左侧机柜立面图已切换到该机柜，可点击空白槽位上架设备。';
}
function changeCabinetHeight(idx, newU){
  if(!rackCabinets[idx]) return;
  rackCabinets[idx].uHeight = parseInt(newU, 10) || 42;
  saveCabinetsToStorage();
  renderCabinetManager();
  renderRackAll();
}
function updateCabinetDesc(idx, newDesc){
  if(!rackCabinets[idx]) return;
  rackCabinets[idx].desc = newDesc.trim();
  saveCabinetsToStorage();
}
function promptRenameCabinet(idx){
  var c = rackCabinets[idx]; if(!c) return;
  if(typeof openCabinetRenameModal === 'function'){
    openCabinetRenameModal(idx);
    return;
  }
}
function deleteCabinet(idx){
  var c = rackCabinets[idx]; if(!c) return;
  var devs = rackData.filter(function(r){ return r['机柜名称']===c.name; });
  var msg = devs.length ? ('机柜「'+c.name+'」内当前还有 '+devs.length+' 台设备，确认连同这些设备一起删除吗？') : ('确定删除空机柜「'+c.name+'」吗？');
  showConfirmModal('确认删除机柜', msg, '确认删除机柜', function(){
    if(devs.length){
      rackData = rackData.filter(function(r){ return r['机柜名称']!==c.name; });
      renumberRack();
      markRackDirty('已删除机柜「'+c.name+'」及其内部设备。');
    }
    rackCabinets.splice(idx, 1);
    if(!rackCabinets.length) rackCabinets.push({name:'机柜一', uHeight:42, desc:''});
    currentRackView = rackCabinets[0].name;
    saveCabinetsToStorage();
    renderCabinetManager();
    renderRackAll();
    showToast('已删除机柜「'+c.name+'」');
  }, true);
}

/* ===== 机房视图模式切换（分屏 / 全宽列表 / 多柜并排图） ===== */
function setRackViewMode(mode){
  rackViewMode = mode;
  var ws = document.getElementById('rackWorkspace');
  var wall = document.getElementById('rackWallContainer');
  var bSplit = document.getElementById('btnRackModeSplit');
  var bTable = document.getElementById('btnRackModeTable');
  var bWall = document.getElementById('btnRackModeWall');
  [bSplit, bTable, bWall].forEach(function(b){
    if(b){ b.classList.remove('seg-active'); b.style.background=''; b.style.color=''; b.style.fontWeight=''; }
  });
  if(mode==='split'){
    if(ws){ ws.style.display='grid'; ws.className='rack-workspace'; }
    if(wall) wall.style.display='none';
    if(bSplit) bSplit.classList.add('seg-active');
  } else if(mode==='table'){
    if(ws){ ws.style.display='grid'; ws.className='rack-workspace mode-table-only'; }
    if(wall) wall.style.display='none';
    if(bTable) bTable.classList.add('seg-active');
  } else if(mode==='wall'){
    if(ws){ ws.style.display='grid'; ws.className='rack-workspace mode-table-only'; }
    if(wall) wall.style.display='grid';
    if(bWall) bWall.classList.add('seg-active');
  }
  renderRackAll();
}

function updateRackUnsavedBar(){ var bar=document.getElementById('rackUnsavedBar'); if(bar) bar.style.display = rackDirty ? 'block' : 'none'; }
function markRackDirty(msg, noAutoSave){ rackDirty=true; updateRackUnsavedBar(); updateHeaderPills(); if(typeof scheduleDraftSave==='function') scheduleDraftSave('rack'); if(msg) document.getElementById('rackMsg').textContent=msg; if(!noAutoSave && typeof scheduleModuleAutoSave==='function') scheduleModuleAutoSave('rack'); }
function clearRackDirty(){ rackDirty=false; updateRackUnsavedBar(); if(typeof clearSavedDraft==='function') clearSavedDraft('rack'); }
function buildRackCsv(){
  var cols = getActiveRackCols(rackData);
  var lines=[cols.join(',')];
  rackData.forEach(function(r){ lines.push(cols.map(function(c){ return csvEscape(isRackDateCol(c) ? fmtDate(r[c]) : r[c]); }).join(',')); });
  return '\ufeff'+lines.join('\r\n');
}
function renumberRack(){ rackData.forEach(function(r, i){ r['序号']=i+1; }); }
function nextRackNo(){ var m=0; rackData.forEach(function(r){ var n=Number(r['序号']); if(n>m) m=n; }); return m+1; }

function fillRackSelects(){
  syncCabinetsFromData();
  var cabs = getAllCabinetNames();
  var types = uniq(OPTIONS.rackType.concat(rackData.map(function(r){ return r['设备类型']; })));
  var brands = uniq(OPTIONS.rackBrand.concat(rackData.map(function(r){ return r['品牌']; })));
  var insts = uniq(rackData.map(function(r){ return r['所属机构']; }));

  var cabSel = document.getElementById('fRackCab');
  if(cabSel){
    var cur = cabSel.value;
    cabSel.innerHTML = '<option value="">全部机柜</option>' + cabs.map(function(c){ return '<option value="'+esc(c)+'">'+esc(c)+'</option>'; }).join('');
    if(cur && cabs.indexOf(cur)>=0) cabSel.value = cur;
  }
  var tSel = document.getElementById('fRackType');
  if(tSel){
    var curT = tSel.value;
    tSel.innerHTML = '<option value="">不限</option>' + types.map(function(t){ return '<option value="'+esc(t)+'">'+esc(t)+'</option>'; }).join('');
    if(curT && types.indexOf(curT)>=0) tSel.value = curT;
  }
  var bSel = document.getElementById('fRackBrand');
  if(bSel){
    var curB = bSel.value;
    bSel.innerHTML = '<option value="">不限</option>' + brands.map(function(b){ return '<option value="'+esc(b)+'">'+esc(b)+'</option>'; }).join('');
    if(curB && brands.indexOf(curB)>=0) bSel.value = curB;
  }
  var rCabEl = document.getElementById('rCab');
  if(rCabEl){
    var curRC = rCabEl.value;
    rCabEl.innerHTML = cabs.map(function(c){ return '<option value="'+esc(c)+'">'+esc(c)+' ('+getCabinetHeight(c)+'U)</option>'; }).join('');
    if(curRC && cabs.indexOf(curRC)>=0) rCabEl.value = curRC;
  }
  var rTypeEl = document.getElementById('rType');
  if(rTypeEl){
    var curRT = rTypeEl.value;
    rTypeEl.innerHTML = types.map(function(t){ return '<option value="'+esc(t)+'">'+esc(t)+'</option>'; }).join('') + '<option value="__new__">＋ 新增…</option>';
    if(curRT==='__new__' || (curRT && types.indexOf(curRT)>=0)) rTypeEl.value = curRT;
  }
  var rInstEl = document.getElementById('rInst');
  if(rInstEl){
    var curRI = rInstEl.value;
    rInstEl.innerHTML = '<option value=""></option>' + insts.map(function(i){ return '<option value="'+esc(i)+'">'+esc(i)+'</option>'; }).join('') + '<option value="__new__">＋ 新增…</option>';
    if(curRI==='__new__' || (curRI && insts.indexOf(curRI)>=0)) rInstEl.value = curRI;
  }
  var dlCab = document.getElementById('dlRackCab'); if(dlCab) dlCab.innerHTML = cabs.map(function(c){ return '<option value="'+esc(c)+'">'; }).join('');
  var dlBrand = document.getElementById('dlRackBrand'); if(dlBrand) dlBrand.innerHTML = brands.map(function(b){ return '<option value="'+esc(b)+'">'; }).join('');
  if(!currentRackView || cabs.indexOf(currentRackView)<0) currentRackView = cabs[0] || '机柜一';
}

function onFilterRackCabChange(){
  var v = document.getElementById('fRackCab').value;
  if(v) currentRackView = v;
  renderRackAll();
}
function switchRackCabinet(cabName){
  currentRackView = cabName;
  renderRackAll();
}

function rackTypeClass(t){
  if(t==='交换机') return 'rack-dev-switch';
  if(t==='防火墙') return 'rack-dev-firewall';
  if(t==='路由器') return 'rack-dev-router';
  if(t==='服务器') return 'rack-dev-server';
  if(t==='存储') return 'rack-dev-storage';
  if(t==='UPS') return 'rack-dev-ups';
  return 'rack-dev-patch';
}

function buildSingleCabinetHtml(cabName){
  var cabDevs = rackData.filter(function(r){ return r['机柜名称']===cabName && r['状态']!=='下架'; });
  var totalU = getCabinetHeight(cabName);
  var usedU = 0;
  var slotMap = {};
  cabDevs.forEach(function(d){
    var s = Math.max(1, Number(d['起始U位'])||1);
    var sz = Math.max(1, Number(d['占用U数'])||1);
    var topU = s + sz - 1;
    if(topU > totalU) totalU = topU;
    usedU += sz;
    for(var u=s; u<=topU; u++){
      slotMap[u] = {dev: d, isTop: (u===topU), span: sz, startU: s, endU: topU};
    }
  });
  var rowsHtml = '';
  for(var u=totalU; u>=1; u--){
    var info = slotMap[u];
    var uLabel = u + 'U';
    if(!info){
      rowsHtml += '<div class="rack-u-row"><div class="rack-u-num">'+uLabel+'</div><div class="rack-u-slot-empty" onclick="goRackAdd(\''+esc(cabName)+'\','+u+')" title="点击在 '+esc(cabName)+' 的 '+u+'U 位置上架新设备"><span>— 空闲 —</span><span>+上架</span></div></div>';
    } else if(info.isTop){
      var d = info.dev;
      var rangeLabel = info.span > 1 ? (info.startU + '-' + info.endU + 'U') : (info.startU + 'U');
      var minH = info.span * 25;
      var isSel = Number(d['序号']) === Number(selectedRackNo);
      var ledCls = d['状态']==='在用' ? '' : (d['状态']==='备用' ? 'backup' : 'idle');
      rowsHtml += '<div class="rack-u-row" style="min-height:'+minH+'px"><div class="rack-u-num occupied">'+rangeLabel+'</div>';
      rowsHtml += '<div class="rack-u-device '+rackTypeClass(d['设备类型'])+(isSel?' selected':'')+'" onclick="selectRackDevice('+d['序号']+')" title="点击查看 '+esc(d['机柜名称'])+' '+rangeLabel+' '+esc(d['品牌'])+' '+esc(d['型号'])+' 详情">';
      rowsHtml += '<div class="rack-dev-left"><span class="rack-led '+ledCls+'"></span><span class="rack-dev-type">'+esc(d['设备类型'])+'</span><span class="rack-dev-title">'+esc(formatBrandModel(d['品牌'], d['型号']))+(d['设备名称']?' · '+esc(d['设备名称']):'')+'</span></div>';
      rowsHtml += '<div class="rack-dev-right">'+esc(d['SN号']||'')+'</div>';
      rowsHtml += '</div></div>';
    }
  }
  return {rowsHtml: rowsHtml, devCount: cabDevs.length, usedU: usedU, totalU: totalU};
}

function renderRackElevation(){
  var cabs = getAllCabinetNames();
  if(cabs.indexOf(currentRackView)<0) currentRackView = cabs[0] || '机柜一';
  var tabsEl = document.getElementById('rackCabinetTabs');
  if(tabsEl){
    tabsEl.innerHTML = cabs.map(function(c){
      var cnt = rackData.filter(function(r){ return r['机柜名称']===c; }).length;
      return '<button class="'+(c===currentRackView?'active':'')+'" onclick="switchRackCabinet(\''+esc(c)+'\')">'+esc(c)+' ('+cnt+')</button>';
    }).join('') + '<button class="btn-add-cab" onclick="toggleCabinetManager()" title="新增或管理机柜">+机柜</button>';
  }
  var res = buildSingleCabinetHtml(currentRackView);
  var metaEl = document.getElementById('rackMetaStrip');
  if(metaEl){
    metaEl.innerHTML = '<span>机柜：<b>'+esc(currentRackView)+' ('+res.totalU+'U)</b></span><span>在架：<b>'+res.devCount+'台</b></span><span>已用：<b>'+res.usedU+'U</b> / 空闲 <b>'+(res.totalU-res.usedU)+'U</b></span>';
  }
  var frameEl = document.getElementById('rackElevationFrame');
  if(frameEl) frameEl.innerHTML = res.rowsHtml;

  var wallEl = document.getElementById('rackWallContainer');
  if(wallEl && rackViewMode==='wall'){
    wallEl.innerHTML = cabs.map(function(c){
      var r = buildSingleCabinetHtml(c);
      return '<div class="rack-cabinet-card">'
        + '<div class="rack-cabinet-header"><div class="rack-cabinet-title">'+esc(c)+' ('+r.totalU+'U)</div>'
        + '<button class="btn-clear-filter" style="padding:2px 8px;font-size:12px" onclick="goRackAdd(\''+esc(c)+'\')">+上架</button></div>'
        + '<div class="rack-meta-strip"><span>在架：<b>'+r.devCount+'台</b></span><span>占用：<b>'+r.usedU+'U / '+r.totalU+'U</b></span></div>'
        + '<div class="rack-frame" style="max-height:520px">'+r.rowsHtml+'</div>'
        + '</div>';
    }).join('');
  }
}

function renderRackSpotlight(){
  var box = document.getElementById('rackSelectedCard');
  if(!box) return;
  var d = rackData.find(function(x){ return Number(x['序号'])===Number(selectedRackNo); }) || rackData[0];
  if(!d){
    box.innerHTML = '<div style="color:var(--text-muted);font-size:13.5px">尚未选择机房设备，请点击左侧机柜立面图中的设备或下方表格查看。</div>';
    return;
  }
  selectedRackNo = d['序号'];
  var s = Number(d['起始U位'])||1, sz = Number(d['占用U数'])||1;
  var uText = sz > 1 ? (s + 'U ~ ' + (s+sz-1) + 'U（占 ' + sz + 'U）') : (s + 'U（1U）');
  var snHtml = d['SN号'] ? '<span class="copyable" onclick="copyText(this,\'SN号\')" data-copy="'+esc(d['SN号'])+'" title="点击复制SN号">'+esc(d['SN号'])+'</span>' : '—';
  box.innerHTML = '<div class="rack-spotlight-head">'
    + '<div class="rack-spotlight-title"><span class="rack-u-pill">'+esc(d['机柜名称'])+' · '+uText+'</span><span>['+esc(d['设备类型'])+'] '+esc(formatBrandModel(d['品牌'], d['型号']))+'</span></div>'
    + '<div class="op no-print" style="background:transparent;box-shadow:none"><button onclick="moveRackDeviceU('+d['序号']+',1)" title="向上移动 1U">↑ 上移1U</button><button onclick="moveRackDeviceU('+d['序号']+',-1)" title="向下移动 1U">↓ 下移1U</button><button onclick="editRackRow('+d['序号']+')">修改参数</button><button class="op-del" onclick="delRackRow('+d['序号']+')">下架删除</button></div>'
    + '</div>'
    + '<div class="rack-specs-grid">'
    + '<div class="rack-spec-item"><span class="rack-spec-label">设备名称 / 角色</span><span class="rack-spec-val">'+esc(d['设备名称']||'—')+'</span></div>'
    + '<div class="rack-spec-item"><span class="rack-spec-label">序列号（SN号）</span><span class="rack-spec-val">'+snHtml+'</span></div>'
    + '<div class="rack-spec-item"><span class="rack-spec-label">状态 / 所属机构</span><span class="rack-spec-val">'+esc(d['状态']||'在用')+' · '+esc(d['所属机构']||'—')+'</span></div>'
    + (d['规格配置'] ? ('<div class="rack-spec-item"><span class="rack-spec-label">硬件性能规格</span><span class="rack-spec-val">'+esc(d['规格配置'])+'</span></div>') : '')
    + (function(){
      if(!isFeatureEnabled('leaseBilling') || String(d['权属']||'').trim()!=='租用') return '';
      var li = (typeof calcLeaseMetrics==='function') ? calcLeaseMetrics(d) : { isLeased:true, unitPrice:0, cycle:'按月', totalFee:0, durationLabel:'0天' };
      return '<div class="rack-spec-item"><span class="rack-spec-label">租赁与计费</span><span class="rack-spec-val"><span class="lease-badge '+(li.isReturned?'returned':(li.expireState==='expired'?'err':(li.expireState==='soon'?'warn':'')))+'">'+(li.isReturned?'已退租':'租用')+' · ¥'+formatMoney(li.unitPrice)+'/'+esc((li.cycle||'按月').replace(/^按/,''))+'</span> '+(d['租赁商']?esc(d['租赁商'])+' · ':'')+'已租 '+esc(li.durationLabel)+'（累计 ¥'+formatMoney(li.totalFee)+'）</span></div>';
    })()
    + getCustomFields('rack').filter(function(cf){ return String(d[cf.name]||'').trim(); }).map(function(cf){
        return '<div class="rack-spec-item"><span class="rack-spec-label">'+esc(cf.name)+'</span><span class="rack-spec-val">'+esc(cf.type==='date'?fmtDate(d[cf.name]):d[cf.name])+'</span></div>';
      }).join('')
    + '<div class="rack-spec-item"><span class="rack-spec-label">端口分配与上下联拓扑备注</span><span class="rack-spec-val" style="font-weight:500">'+esc(d['备注']||'—')+'</span></div>'
    + '</div>';
}

function selectRackDevice(no){
  selectedRackNo = Number(no);
  var d = rackData.find(function(x){ return Number(x['序号'])===selectedRackNo; });
  if(d && d['机柜名称']) currentRackView = d['机柜名称'];
  renderRackAll();
}

function getRackFilters(){
  return {
    cab: document.getElementById('fRackCab').value,
    type: document.getElementById('fRackType').value,
    brand: document.getElementById('fRackBrand').value,
    status: document.getElementById('fRackStatus').value,
    kw: document.getElementById('fRackKw').value.trim().toLowerCase()
  };
}
function matchRackRow(r, f){
  if(f.cab && r['机柜名称']!==f.cab) return false;
  if(f.type && r['设备类型']!==f.type) return false;
  if(f.brand && r['品牌']!==f.brand) return false;
  if(f.status && r['状态']!==f.status) return false;
  if(f.kw){
    var uStr = (r['起始U位']||'') + 'u';
    var extraRackSearch = getCustomFields('rack').filter(function(cf){ return cf.searchable !== false; }).map(function(cf){ return r[cf.name] || ''; }).join(' ');
    var hay = ((r['机柜名称']||'')+' '+uStr+' '+(r['设备类型']||'')+' '+(r['设备名称']||'')+' '+(r['品牌']||'')+' '+(r['型号']||'')+' '+(r['SN号']||'')+' '+(r['规格配置']||'')+' '+(r['权属']||'')+' '+(r['租赁商']||'')+' '+(r['配置档位']||'')+' '+(r['备注']||'')+' '+extraRackSearch).toLowerCase();
    if(hay.indexOf(f.kw)<0) return false;
  }
  return true;
}
function rackSortBy(key){
  if(rackSortKey===key) rackSortDir=-rackSortDir;
  else { rackSortKey=key; rackSortDir=1; }
  renderRackAll();
}

function renderRackAll(){
  fillRackSelects();
  renderRackElevation();
  renderRackSpotlight();
  var f = getRackFilters();
  rackFiltered = rackData.filter(function(r){ return matchRackRow(r, f); });
  if(rackSortKey){
    rackFiltered.sort(function(a,b){
      var av=a[rackSortKey]||'', bv=b[rackSortKey]||'';
      if(rackSortKey==='序号' || rackSortKey==='起始U位' || rackSortKey==='占用U数'){
        return (Number(av)-Number(bv))*rackSortDir;
      }
      return (String(av)<String(bv)?-1:(String(av)>String(bv)?1:0))*rackSortDir;
    });
  }
  document.getElementById('rackCount').textContent = '当前显示 ' + rackFiltered.length + ' / ' + rackData.length + ' 台';
  var swN = rackFiltered.filter(function(r){ return r['设备类型']==='交换机'; }).length;
  var srvN = rackFiltered.filter(function(r){ return r['设备类型']==='服务器' || r['设备类型']==='存储'; }).length;
  var secN = rackFiltered.filter(function(r){ return r['设备类型']==='防火墙' || r['设备类型']==='路由器'; }).length;
  var rSum = document.getElementById('rackSummary');
  if(rSum){
    rSum.innerHTML = '<span>共 '+rackData.length+' 台设备</span><span>交换机 '+swN+' 台</span><span>防火墙/路由器 '+secN+' 台</span><span>服务器/存储 '+srvN+' 台</span>';
  }
  var html = '';
  rackFiltered.forEach(function(r){
    var s = Number(r['起始U位'])||1, sz = Number(r['占用U数'])||1;
    var uBadge = sz > 1 ? (s+'-'+(s+sz-1)+'U ('+sz+'U)') : (s+'U');
    var st = r['状态']||'在用';
    var badge = st==='在用' ? 'badge-use' : (st==='闲置' ? 'badge-idle' : 'badge');
    var snCopy = r['SN号'] ? '<span class="copyable" onclick="copyText(this,\'SN号\')" data-copy="'+esc(r['SN号'])+'" title="点击复制SN号">'+esc(r['SN号'])+'</span>' : '—';
    var isSel = Number(r['序号'])===Number(selectedRackNo);
    var rackLeaseTag = '';
    if(isFeatureEnabled('leaseBilling') && String(r['权属']||'').trim()==='租用'){
      var rli = (typeof calcLeaseMetrics==='function') ? calcLeaseMetrics(r) : { unitPrice:0, cycle:'按月', isReturned:false };
      rackLeaseTag = '<div style="margin-top:3px"><span class="lease-badge '+(rli.isReturned?'returned':(rli.expireState==='expired'?'err':(rli.expireState==='soon'?'warn':'')))+'">'+(rli.isReturned?'已退租':'租用')+(rli.unitPrice>0?(' ¥'+rli.unitPrice+'/'+rli.cycle.replace(/^按/,'')):'')+'</span></div>';
    }
    var rackSpecLine = r['规格配置'] ? ('<div class="rack-cell-sub" style="color:var(--text-sub);margin-top:2px">'+esc(r['规格配置'])+'</div>') : '';
    html += '<tr style="'+(isSel?'background:var(--primary-soft)':'')+'">'
      + '<td>'+esc(r['序号'])+'</td>'
      + '<td><div style="font-weight:700">'+esc(r['机柜名称'])+'</div><span class="badge-admin" style="cursor:pointer;display:inline-block;margin-top:2px" onclick="selectRackDevice('+r['序号']+')" title="点击在机柜立面图中定位">'+uBadge+'</span></td>'
      + '<td><span class="badge-normal" style="font-weight:600">'+esc(r['设备类型'])+'</span><div style="font-weight:500;margin-top:3px">'+esc(r['设备名称']||'—')+'</div>'+rackSpecLine+'</td>'
      + '<td><div style="font-weight:700">'+esc(r['品牌'])+'</div><div class="rack-cell-sub" style="color:var(--text)">'+esc(r['型号'])+'</div></td>'
      + '<td>'+snCopy+'</td>'
      + '<td><span class="'+badge+'">'+esc(st)+'</span><div class="rack-cell-sub">'+esc(r['所属机构']||'')+'</div>'+rackLeaseTag+'</td>'
      + '<td style="max-width:260px">'+esc(r['备注'])+'</td>'
      + '<td class="op no-print"><button onclick="selectRackDevice('+r['序号']+')">定位</button><button onclick="editRackRow('+r['序号']+')">修改</button><button class="op-del" onclick="delRackRow('+r['序号']+')">删除</button></td>'
      + '</tr>';
  });
  document.getElementById('rackTbody').innerHTML = html || (typeof renderEmptyStateHtml==='function'
    ? renderEmptyStateHtml(8, rackData.length ? '没有匹配的机房设备记录' : '尚未添加机房设备', rackData.length ? '请调整机柜、类型或关键字筛选条件。' : '点击「打开机房数据」载入 CSV，或点击「上架新设备」开始录入机柜。', rackData.length
        ? [{label:'清空筛选条件', cls:'primary', act:'clearRackFilters()'}]
        : [{label:'打开机房 CSV', cls:'primary', act:'openRackFile()'}, {label:'＋ 上架新设备', cls:'secondary', act:'goRackAdd()'}])
    : '<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-muted)">没有匹配的机房设备记录</td></tr>');
  updateHeaderPills();
}

function clearRackFilters(){
  ['fRackCab','fRackType','fRackBrand','fRackStatus','fRackKw'].forEach(function(id){ var el=document.getElementById(id); if(el) el.value=''; });
  renderRackAll();
}

function hideRackNewInputs(){
  ['newRType','newRInst'].forEach(function(id){ var el=document.getElementById(id); if(el){ el.style.display='none'; el.value=''; } });
}
function goRackAdd(prefillCab, prefillU){
  fillRackSelects();
  hideRackNewInputs();
  if(typeof populateLeaseTierSelects==='function') populateLeaseTierSelects();
  if(typeof renderDynamicCustomFieldsForm==='function') renderDynamicCustomFieldsForm('rack');
  document.getElementById('rackFormTitle').textContent = '上架机房新设备';
  document.getElementById('rackEditNo').value = '';
  document.getElementById('rCab').value = prefillCab || currentRackView || '机柜一';
  document.getElementById('rStartU').value = prefillU || '';
  document.getElementById('rSizeU').value = '1';
  document.getElementById('rType').value = (OPTIONS.rackType && OPTIONS.rackType[0]) || '交换机';
  document.getElementById('rName').value = '';
  document.getElementById('rBrand').value = '';
  document.getElementById('rModel').value = '';
  document.getElementById('rSn').value = '';
  var firstInst = uniq(rackData.map(function(r){ return r['所属机构']; }))[0] || '';
  document.getElementById('rInst').value = firstInst;
  document.getElementById('rStatus').value = '在用';
  if(document.getElementById('rSpec')) document.getElementById('rSpec').value = '';
  document.getElementById('rNote').value = '';
  if(document.getElementById('rOwnership')) document.getElementById('rOwnership').value = '自有';
  ['rVendor','rLeaseTier','rLeasePrice','rLeaseStart','rLeaseDue','rLeaseEnd'].forEach(function(id){ var el=document.getElementById(id); if(el) el.value=''; });
  if(document.getElementById('rLeaseCycle')) document.getElementById('rLeaseCycle').value = '按月';
  if(typeof toggleRackLeaseFields==='function') toggleRackLeaseFields();
  if(typeof resetDynamicCustomFieldsForm==='function') resetDynamicCustomFieldsForm('rack');
  document.getElementById('rackFormMsg').textContent = '';
  var p = document.getElementById('rackFormPanel');
  p.style.display = 'block';
  window.scrollTo({top: p.offsetTop - 20, behavior: 'smooth'});
}
function hideRackForm(){
  document.getElementById('rackFormPanel').style.display = 'none';
  document.getElementById('rackFormMsg').textContent = '';
  hideRackNewInputs();
}
function editRackRow(no){
  var r = rackData.find(function(x){ return Number(x['序号'])===Number(no); });
  if(!r) return;
  fillRackSelects();
  hideRackNewInputs();
  if(typeof populateLeaseTierSelects==='function') populateLeaseTierSelects();
  if(typeof renderDynamicCustomFieldsForm==='function') renderDynamicCustomFieldsForm('rack');
  document.getElementById('rackFormTitle').textContent = '修改机房设备（' + r['机柜名称'] + ' · ' + r['起始U位'] + 'U · ' + formatBrandModel(r['品牌'], r['型号']) + '）';
  document.getElementById('rackEditNo').value = r['序号'];
  document.getElementById('rCab').value = r['机柜名称']||'';
  document.getElementById('rStartU').value = r['起始U位']||1;
  document.getElementById('rSizeU').value = r['占用U数']||1;
  document.getElementById('rType').value = r['设备类型']||'交换机';
  document.getElementById('rName').value = r['设备名称']||'';
  document.getElementById('rBrand').value = r['品牌']||'';
  document.getElementById('rModel').value = r['型号']||'';
  document.getElementById('rSn').value = r['SN号']||'';
  document.getElementById('rInst').value = r['所属机构']||'';
  document.getElementById('rStatus').value = r['状态']||'在用';
  if(document.getElementById('rSpec')) document.getElementById('rSpec').value = r['规格配置']||'';
  document.getElementById('rNote').value = r['备注']||'';
  if(document.getElementById('rOwnership')) document.getElementById('rOwnership').value = (String(r['权属']||'').trim()==='租用')?'租用':'自有';
  if(document.getElementById('rVendor')) document.getElementById('rVendor').value = r['租赁商']||'';
  if(document.getElementById('rLeaseTier')){
    var rtSel = document.getElementById('rLeaseTier');
    var rtVal = r['配置档位']||'';
    if(rtVal && !Array.prototype.some.call(rtSel.options, function(o){ return o.value===rtVal; })){
      var ropt = document.createElement('option'); ropt.value = rtVal; ropt.textContent = rtVal + '（自定义/历史档位）'; rtSel.appendChild(ropt);
    }
    rtSel.value = rtVal;
  }
  if(document.getElementById('rLeaseCycle')) document.getElementById('rLeaseCycle').value = r['计费方式']||'按月';
  if(document.getElementById('rLeasePrice')) document.getElementById('rLeasePrice').value = r['租赁单价']||'';
  if(document.getElementById('rLeaseStart')) document.getElementById('rLeaseStart').value = fmtDate(r['起租日期'])||'';
  if(document.getElementById('rLeaseDue')) document.getElementById('rLeaseDue').value = fmtDate(r['租期到期日'])||'';
  if(document.getElementById('rLeaseEnd')) document.getElementById('rLeaseEnd').value = fmtDate(r['退租日期'])||'';
  if(typeof toggleRackLeaseFields==='function') toggleRackLeaseFields();
  if(typeof fillDynamicCustomFieldsForm==='function') fillDynamicCustomFieldsForm('rack', r);
  document.getElementById('rackFormMsg').textContent = '';
  var p = document.getElementById('rackFormPanel');
  p.style.display = 'block';
  window.scrollTo({top: p.offsetTop - 20, behavior: 'smooth'});
}
function saveRackForm(){
  var editNo = document.getElementById('rackEditNo').value;
  var cab = document.getElementById('rCab').value.trim();
  var startU = parseInt(document.getElementById('rStartU').value, 10);
  var sizeU = parseInt(document.getElementById('rSizeU').value, 10) || 1;
  var rTypeSel = document.getElementById('rType');
  var type = (rTypeSel.value === '__new__') ? document.getElementById('newRType').value.trim() : rTypeSel.value.trim();
  var name = document.getElementById('rName').value.trim();
  var brand = document.getElementById('rBrand').value.trim();
  var model = document.getElementById('rModel').value.trim();
  var sn = document.getElementById('rSn').value.trim();
  var rInstSel = document.getElementById('rInst');
  var inst = (rInstSel.value === '__new__') ? document.getElementById('newRInst').value.trim() : rInstSel.value.trim();
  var status = document.getElementById('rStatus').value;
  var note = document.getElementById('rNote').value.trim();
  var msgEl = document.getElementById('rackFormMsg');
  if(!cab){ msgEl.textContent='请选择所属机柜'; return; }
  if(!startU || startU<1 || startU>48){ msgEl.textContent='请填写有效的起始U位（1 ~ 48）'; return; }
  if(!type){ msgEl.textContent='请选择或填写新增的设备类型'; return; }
  if(rInstSel.value==='__new__' && !inst){ msgEl.textContent='请填写新增的机构名称'; return; }
  if(!brand){ msgEl.textContent='请填写品牌（如：H3C / 华为）'; return; }
  if(!model){ msgEl.textContent='请填写设备型号'; return; }
  if(!sn){ msgEl.textContent='请填写设备SN号'; return; }
  var endU = startU + sizeU - 1;
  if(status !== '下架'){
    var conflict = rackData.find(function(x){
      if(String(x['序号'])===String(editNo)) return false;
      if(x['机柜名称']!==cab || x['状态']==='下架') return false;
      var xs = Number(x['起始U位'])||1, xe = xs + (Number(x['占用U数'])||1) - 1;
      return !(endU < xs || startU > xe);
    });
    if(conflict){
      msgEl.textContent = 'U位冲突：「'+cab+'」的 '+startU+'U~'+endU+'U 与已上架的 ['+conflict['设备类型']+' '+conflict['品牌']+' '+conflict['型号']+'（'+conflict['起始U位']+'U）] 重叠，请调整起始U位！';
      return;
    }
  }
  var rOwn = (document.getElementById('rOwnership') && document.getElementById('rOwnership').value==='租用') ? '租用' : '自有';
  var rSpec = document.getElementById('rSpec') ? document.getElementById('rSpec').value.trim() : '';
  var rec = {'机柜名称':cab,'起始U位':startU,'占用U数':sizeU,'设备类型':type,'设备名称':name,'品牌':brand,'型号':model,'SN号':sn,'所属机构':inst,'状态':status,'备注':note,'规格配置':rSpec,'权属':rOwn==='租用'?'租用':'','租赁商':(rOwn==='租用'&&document.getElementById('rVendor'))?document.getElementById('rVendor').value.trim():'','配置档位':(rOwn==='租用'&&document.getElementById('rLeaseTier'))?document.getElementById('rLeaseTier').value.trim():'','计费方式':(rOwn==='租用'&&document.getElementById('rLeaseCycle'))?document.getElementById('rLeaseCycle').value.trim():'','租赁单价':(rOwn==='租用'&&document.getElementById('rLeasePrice'))?document.getElementById('rLeasePrice').value.trim():'','起租日期':(rOwn==='租用'&&document.getElementById('rLeaseStart'))?document.getElementById('rLeaseStart').value.trim():'','租期到期日':(rOwn==='租用'&&document.getElementById('rLeaseDue'))?document.getElementById('rLeaseDue').value.trim():'','退租日期':(rOwn==='租用'&&document.getElementById('rLeaseEnd'))?document.getElementById('rLeaseEnd').value.trim():''};
  if(typeof readDynamicCustomFieldsFromForm==='function'){
    var rCfVals = readDynamicCustomFieldsFromForm('rack');
    Object.keys(rCfVals).forEach(function(k){ rec[k] = rCfVals[k]; });
  }
  pushUndo('rack', editNo ? ('修改机房设备序号 '+editNo) : ('上架机房设备 '+cab+' '+startU+'U'));
  if(editNo){
    var old = rackData.find(function(x){ return String(x['序号'])===String(editNo); });
    if(old){ Object.keys(rec).forEach(function(k){ old[k]=rec[k]; }); }
    selectedRackNo = Number(editNo);
    markRackDirty('已更新机房设备（'+cab+' '+startU+'U '+brand+' '+model+'），请记得点「保存到机房 CSV」。');
    if(typeof recordAuditLog === 'function') recordAuditLog('机房机柜', '修改设备', cab + ' · ' + startU + 'U · ' + (rec['设备名称'] || formatBrandModel(brand, model)) + (rec['SN号'] ? (' (SN:' + rec['SN号'] + ')') : ''));
  } else {
    rec['序号'] = nextRackNo();
    rackData.push(rec);
    selectedRackNo = rec['序号'];
    markRackDirty('已上架新设备到「'+cab+' · '+startU+'U」（'+brand+' '+model+'），请记得点「保存到机房 CSV」。');
    if(typeof recordAuditLog === 'function') recordAuditLog('机房机柜', '上架设备', cab + ' · ' + startU + 'U · ' + (rec['设备名称'] || formatBrandModel(brand, model)) + (rec['SN号'] ? (' (SN:' + rec['SN号'] + ')') : ''));
  }
  currentRackView = cab;
  renderRackAll();
  hideRackForm();
}
function delRackRow(no){
  var r = rackData.find(function(x){ return Number(x['序号'])===Number(no); });
  if(!r) return;
  showConfirmModal('确认下架删除机房设备', '确定从「'+r['机柜名称']+' · '+r['起始U位']+'U」下架并删除 ['+r['设备类型']+'] '+formatBrandModel(r['品牌'], r['型号'])+'（SN: '+(r['SN号']||'无')+'）吗？', '确认下架删除', function(){
    pushUndo('rack', '下架删除机房设备序号 '+no);
    rackData = rackData.filter(function(x){ return Number(x['序号'])!==Number(no); });
    renumberRack();
    renderRackAll();
    markRackDirty('已删除机房设备，请记得点「保存到机房 CSV」。');
    if(typeof recordAuditLog === 'function') recordAuditLog('机房机柜', '下架删除', (r['机柜名称']||'') + ' · ' + (r['起始U位']||'') + 'U · ' + (r['设备名称'] || formatBrandModel(r['品牌'], r['型号'])));
    showToast('已下架删除机房设备');
  }, true);
}

function loadRackCsvText(text, name){
  var rows = parseCSV(text);
  if(rows.length<2){ document.getElementById('rackMsg').textContent='这个文件里没有数据行，请确认选的是机房设备 CSV'; return; }
  var header = rows[0].map(function(h){ return resolveImportColName('rack', h.trim()); });
  _csvHasRackPerfCols = RACK_PERF_COLS.some(function(c){ return header.indexOf(c) >= 0; });
  _csvHasRackLeaseCols = EXT_LEASE_COLS.some(function(c){ return header.indexOf(c) >= 0; });
  var _knownRackCols = getAllBuiltinRackCols().concat(getCustomFields('rack').map(function(f){ return f.name; }));
  _csvExtraRackCols = header.filter(function(h){ return h && _knownRackCols.indexOf(h) < 0; });
  var arr = [];
  rows.slice(1).forEach(function(cols){
    if(!cols.join('').trim()) return;
    var rec = {};
    header.forEach(function(h, idx){ if(h) rec[h]=(cols[idx]||'').trim(); });
    if(!rec['机柜名称'] && !rec['SN号']) return;
    getAllBuiltinRackCols().forEach(function(c){ if(rec[c]==null) rec[c]=''; });
    getCustomFields('rack').forEach(function(f){ if(rec[f.name]==null) rec[f.name]=''; });
    rec['序号'] = parseInt(rec['序号'],10) || (arr.length+1);
    rec['起始U位'] = parseInt(rec['起始U位'],10) || 1;
    rec['占用U数'] = parseInt(rec['占用U数'],10) || 1;
    arr.push(rec);
  });
  rackData = arr;
  rackLoadedFromFile = true;
  if(name) rackFileName = name;
  if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot('rack');
  clearRackDirty();
  syncCabinetsFromData();
  if(rackData.length) selectedRackNo = rackData[0]['序号'];
  renderRackAll();
  navAction('rack-list');
  document.getElementById('rackMsg').textContent = '已打开机房台账：'+rackFileName+'，共 '+rackData.length+' 台设备';
}
function saveRackHandleToDB(handle){
  if(!handle || !window.indexedDB) return;
  openHandleDB().then(function(db){
    var tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'rackCsv');
    tx.oncomplete = function(){ try{ db.close(); }catch(e){} };
  }).catch(function(){});
}
async function loadStoredRackHandle(userGesture){
  if(!window.showOpenFilePicker || !window.indexedDB) return;
  try{
    var db = await openHandleDB();
    var handle = await new Promise(function(resolve, reject){
      var tx = db.transaction('handles', 'readonly');
      var req = tx.objectStore('handles').get('rackCsv');
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error); };
    });
    try{ db.close(); }catch(e){}
    if(!handle) return;
    var permRW = 'prompt', permR = 'prompt';
    try{ permRW = await handle.queryPermission({mode:'readwrite'}); }catch(e){}
    try{ permR = await handle.queryPermission({mode:'read'}); }catch(e){}
    if(permRW==='granted' || permR==='granted'){
      rackFileHandle = handle;
      var file = await handle.getFile();
      fileLastMod.rack = file.lastModified || 0;
      var text = await readCsvAutoEncoding(file);
      loadRackCsvText(text, handle.name);
      var btn = document.getElementById('rackLoadLastBtn'); if(btn) btn.style.display='none';
    } else {
      var btn2 = document.getElementById('rackLoadLastBtn'); if(btn2) btn2.style.display='';
      if(userGesture){
        var p = await handle.requestPermission({mode:'readwrite'});
        if(p==='granted'){
          rackFileHandle = handle;
          var f2 = await handle.getFile();
          fileLastMod.rack = f2.lastModified || 0;
          var t2 = await readCsvAutoEncoding(f2);
          loadRackCsvText(t2, handle.name);
          if(btn2) btn2.style.display='none';
        }
      }
    }
  }catch(e){}
}
function openRackFile(){
  if(window.showOpenFilePicker){
    window.showOpenFilePicker({types:[{description:'CSV 数据', accept:{'text/csv':['.csv']}}], multiple:false}).then(function(handles){
      rackFileHandle = handles[0];
      return rackFileHandle.getFile();
    }).then(function(file){
      fileLastMod.rack = file.lastModified || 0;
      return readCsvAutoEncoding(file);
    }).then(function(text){
      loadRackCsvText(text, rackFileHandle.name);
      saveRackHandleToDB(rackFileHandle);
    }).catch(function(e){
      if(e && e.name==='AbortError') return;
      document.getElementById('openRackCsv').click();
    });
  } else {
    document.getElementById('openRackCsv').click();
  }
}
function saveRackToCsv(silent){
  if(!rackData.length){ if(!silent) document.getElementById('rackMsg').textContent='没有机房数据可保存'; return; }
  var csv = buildRackCsv();
  if(rackFileHandle && rackFileHandle.createWritable){
    return writeHandleWithConflictCheck(rackFileHandle, 'rack', csv, rackFileHandle.name).then(function(res){
      if(res && res.status === 'cancelled'){
        document.getElementById('rackMsg').textContent='已取消覆盖保存，建议导出备份或重新加载最新机房 CSV。';
        return;
      }
      rackLoadedFromFile = true; clearRackDirty(); updateHeaderPills();
      if(res && res.status === 'merged'){
        var rmTxt = '已智能合并同事修改（' + (res.summary || '无冲突自动合并') + '）并保存回原文件：' + rackFileHandle.name;
        document.getElementById('rackMsg').textContent = rmTxt;
        showToast('✓ ' + rmTxt);
      } else {
        document.getElementById('rackMsg').textContent = (silent ? '已自动保存回原文件：' : '已直接保存回原文件：') + rackFileHandle.name;
        if(silent) showToast('已自动保存到 ' + rackFileHandle.name);
      }
      if(typeof recordAuditLog === 'function') recordAuditLog('机房机柜', silent ? '自动保存CSV' : '保存台账CSV', rackFileHandle.name + '（共 ' + rackData.length + ' 台）');
    }).catch(function(){
      if(silent){
        document.getElementById('rackMsg').textContent = '自动写回未获权限，请点「保存 CSV」手动保存。';
        return;
      }
      download(rackFileName, csv, 'text/csv;charset=utf-8');
      clearRackDirty();
    });
  } else if(window.showSaveFilePicker){
    if(silent) return;
    window.showSaveFilePicker({suggestedName: rackFileName, types:[{description:'CSV 数据', accept:{'text/csv':['.csv']}}]}).then(function(handle){
      rackFileHandle = handle; rackFileName = handle.name;
      saveRackHandleToDB(handle);
      return handle.createWritable().then(function(w){
        return w.write(csv).then(function(){ return w.close(); });
      }).then(function(){ return handle.getFile(); });
    }).then(function(f){
      if(f && f.lastModified) fileLastMod.rack = f.lastModified;
      if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot('rack');
      rackLoadedFromFile = true; clearRackDirty(); updateHeaderPills(); document.getElementById('rackMsg').textContent='已保存到：'+rackFileName;
    }).catch(function(e){
      if(e && e.name==='AbortError') return;
      download(rackFileName, csv, 'text/csv;charset=utf-8');
    });
  } else {
    download(rackFileName, csv, 'text/csv;charset=utf-8');
  }
}
function exportRackBackup(){
  download('机房设备备份_'+stamp()+'.json', JSON.stringify(rackData, null, 2), 'application/json;charset=utf-8');
}

/* 机房台账导出 Excel：表头样式与资产导出完全一致 */
function exportRackExcel(){
  var rows = rackFiltered.length ? rackFiltered : rackData;
  if(!rows.length){ document.getElementById('rackMsg').textContent='没有数据可导出'; return; }
  var enc = new TextEncoder();
  var cols = getActiveRackCols(rows);
  var rWidthsMap = {'序号':10,'机柜名称':14,'起始U位':14,'占用U数':14,'设备类型':14,'设备名称':26,'品牌':14,'型号':24,'SN号':24,'所属机构':16,'状态':12,'备注':38,'规格配置':26,'权属':10,'租赁商':16,'配置档位':18,'计费方式':10,'租赁单价':12,'起租日期':14,'租期到期日':14,'退租日期':14};
  var widths = cols.map(function(h){ return rWidthsMap[h] || 16; });
  var sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:'+colLetter(cols.length)+(rows.length+1)+'"/><sheetViews><sheetView><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>';
  widths.forEach(function(w,i){ sheet+='<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'; });
  sheet += '</cols><sheetData><row r="1">';
  cols.forEach(function(h,i){ sheet+='<c r="'+colLetter(i+1)+'1" s="1" t="inlineStr"><is><t>'+esc(getFieldLabel('rack', h))+'</t></is></c>'; });
  sheet += '</row>';
  rows.forEach(function(r,ri){
    var rn = ri+2; sheet += '<row r="'+rn+'">';
    cols.forEach(function(h,ci){
      var v = r[h]==null?'':String(r[h]); var ref = colLetter(ci+1)+rn;
      if(h==='序号'||h==='起始U位'||h==='占用U数') sheet+='<c r="'+ref+'" s="2"><v>'+(Number(v)||0)+'</v></c>';
      else if(h==='租赁单价' && v!=='' && !isNaN(Number(v))) sheet+='<c r="'+ref+'" s="2"><v>'+Number(v)+'</v></c>';
      else if(isRackDateCol(h) && /^\d{4}-\d{2}-\d{2}$/.test(v)) sheet+='<c r="'+ref+'" s="4"><v>'+excelSerial(v)+'</v></c>';
      else sheet+='<c r="'+ref+'" s="2" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>';
    });
    sheet += '</row>';
  });
  sheet += '</sheetData><autoFilter ref="A1:'+colLetter(cols.length)+(rows.length+1)+'"/></worksheet>';
  var styles='<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF2F5597"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/><bgColor rgb="FFD9E2F3"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor rgb="FFFFF2CC"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  var contentTypes='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  var rels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  var wbRels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  var wb='<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="机房设备台账" sheetId="1" r:id="rId1"/></sheets></workbook>';
  var zip=zipStore([
    {name:'[Content_Types].xml', data:enc.encode(contentTypes)},
    {name:'_rels/.rels', data:enc.encode(rels)},
    {name:'xl/workbook.xml', data:enc.encode(wb)},
    {name:'xl/_rels/workbook.xml.rels', data:enc.encode(wbRels)},
    {name:'xl/worksheets/sheet1.xml', data:enc.encode(sheet)},
    {name:'xl/styles.xml', data:enc.encode(styles)}
  ]);
  var fname = '机房设备台账_' + stamp() + '.xlsx';
  download(fname, zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  document.getElementById('rackMsg').textContent = '已导出机房设备 Excel：' + fname;
}
function printRackList(){
  preparePrintHeader('rack');
  document.body.classList.add('print-rack');
  setTimeout(function(){ window.print(); }, 50);
}
function printRackDiagram(){
  document.body.classList.add('print-rack-diagram');
  setTimeout(function(){ window.print(); }, 50);
}
window.addEventListener('afterprint', function(){
  document.body.classList.remove('print-rack');
  document.body.classList.remove('print-rack-diagram');
  document.body.classList.remove('print-inventory-blank');
});
document.getElementById('openRackCsv').addEventListener('change', function(e){
  var file=e.target.files[0]; if(!file) return;
  readCsvAutoEncoding(file).then(function(text){ loadRackCsvText(text, file.name); });
  e.target.value='';
});
document.getElementById('importRackCsv').addEventListener('change', function(e){
  var file=e.target.files[0]; if(!file) return;
  readCsvAutoEncoding(file).then(function(text){
    var rows = parseCSV(text);
    if(rows.length<2) return;
    var header = rows[0].map(function(h){ return resolveImportColName('rack', h.trim()); });
    var added = 0;
    rows.slice(1).forEach(function(cols){
      if(!cols.join('').trim()) return;
      var rec = {}; header.forEach(function(h, idx){ rec[h]=(cols[idx]||'').trim(); });
      if(!rec['机柜名称']) return;
      RACK_COLS.forEach(function(c){ if(rec[c]==null) rec[c]=''; });
      rec['序号'] = nextRackNo();
      rec['起始U位'] = parseInt(rec['起始U位'],10)||1;
      rec['占用U数'] = parseInt(rec['占用U数'],10)||1;
      rackData.push(rec); added++;
    });
    syncCabinetsFromData();
    renderRackAll();
    if(added) markRackDirty('已追加导入 '+added+' 台机房设备，请记得点保存。');
  });
  e.target.value='';
});

/* ===== 终端资产专属人名弹窗 & 公共盘专属人名弹窗（彻底隔离、宽屏防折行、品牌型号智能去重、含流转记录） ===== */
function openAssetUserProfile(userName){
  if(!userName) return;
  window._currentProfileUser = userName;
  var myAssets = (data||[]).filter(function(r){ return (r['使用人']||'').trim()===userName; });
  var accts = [], insts = [];
  myAssets.forEach(function(r){
    var a = (r['域账号']||'').trim(); if(a && accts.indexOf(a)<0) accts.push(a);
    var ins = (r['机构']||'').trim(); if(ins && insts.indexOf(ins)<0) insts.push(ins);
  });
  var acctHtml = accts.length ? accts.map(function(a){ return '<span class="copyable" onclick="copyText(this,\'域账号\')" data-copy="'+esc(a)+'" title="点击复制域账号">'+esc(a)+'</span>'; }).join(' ') : '<span style="color:var(--text-muted)">未登记</span>';
  var driveCnt = (typeof isModuleEnabled==='function' && isModuleEnabled('drive')) ? (driveData||[]).filter(function(r){ return (r['使用人']||'').trim()===userName; }).length : 0;
  var html = '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:12px">'
    + '<div><h3 style="margin:0;font-size:18px;color:var(--text)">'+esc(userName)+' · 名下终端硬件资产明细</h3>'
    + '<div style="font-size:13.5px;color:var(--text-sub);margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span>域账号：'+acctHtml+'</span><span style="color:var(--border)">|</span><span>所属机构：<b>'+(insts.length?esc(insts.join(' / ')):'—')+'</b></span><span style="color:var(--border)">|</span><span>设备数：<b>'+myAssets.length+' 台</b></span></div></div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
    + (driveCnt ? '<button class="secondary" onclick="openDriveUserProfile(\''+escJs(userName)+'\')">公共盘权限 ('+driveCnt+')</button>' : '')
    + (myAssets.length && isFeatureEnabled('receiptPrint') ? '<button class="secondary" onclick="hideUserProfile();openReceiptModal({user:\''+escJs(userName)+'\'})">打印领用/退库单</button>' : '')
    + ((myAssets.length || driveCnt) && isFeatureEnabled('offboardWizard') ? '<button class="secondary" onclick="hideUserProfile();openOffboardModal(\''+escJs(userName)+'\')">离职交接清退</button>' : '')
    + '<button class="primary" onclick="copyAssetUserSummary(\''+escJs(userName)+'\')">资产核实回复摘要</button>'
    + (myAssets.length ? '<button class="secondary" style="color:var(--danger);border-color:var(--danger-border)" onclick="returnAssetUserAll(\''+escJs(userName)+'\')">一键退库</button>' : '')
    + '<button class="secondary" onclick="hideUserProfile()">关闭</button>'
    + '</div></div>'
    + '<div class="msg" id="userProfileMsg" style="min-height:0;margin:4px 0"></div>';

  if(!myAssets.length){
    html += '<p class="profile-empty-box">当前终端资产台账中暂无该员工名下的设备记录。</p>';
  } else {
    html += '<div class="overflow" style="max-height:420px"><table><thead><tr><th>序号</th><th>类别</th><th>品牌与型号</th><th>SN号</th><th>计算机名</th><th>状态</th><th>出厂日期</th><th>备注</th><th>流转记录</th><th>操作</th></tr></thead><tbody>';
    myAssets.forEach(function(r){
      var st = r['状态']||'';
      var badge = st==='在用'?'badge-use':(st==='闲置'?'badge-idle':'badge');
      var compVal = (r['计算机名']||'').trim();
      var compHtml = compVal ? '<span class="copyable" onclick="copyText(this,\'计算机名\')" data-copy="'+esc(compVal)+'" title="点击复制计算机名">'+esc(compVal)+'</span>' : '<span class="badge-plain">—</span>';
      var bmTxt = formatBrandModel(r['品牌'], r['型号']);
      var pCnt = getAttachCountForRow(r['类别'], r['SN号']);
      html += '<tr>'
        + '<td class="mono-val">'+esc(r['序号'])+'</td>'
        + '<td><b>'+esc(r['类别'])+'</b></td>'
        + '<td class="'+(bmTxt?'wrap-col':'wrap-col-empty')+'">'+esc(bmTxt||'—')+'</td>'
        + '<td><span class="copyable" onclick="copyText(this,\'SN号\')" data-copy="'+esc(r['SN号'])+'" title="点击复制SN号">'+esc(r['SN号'])+'</span>'+buildPhotoPillHtml(r['序号'], pCnt)+'</td>'
        + '<td>'+compHtml+'</td>'
        + '<td><span class="'+badge+'">'+esc(st)+'</span></td>'
        + '<td class="mono-val">'+esc(fmtDate(r['出厂日期'])||'—')+'</td>'
        + '<td class="'+(r['备注']?'wrap-col':'wrap-col-empty')+'">'+(r['备注']?esc(r['备注']):'<span class="badge-plain">—</span>')+'</td>'
        + '<td class="'+(r['流转记录']?'wrap-col':'wrap-col-empty')+'">'+(r['流转记录']?esc(r['流转记录']):'<span class="badge-plain">—</span>')+'</td>'
        + '<td class="op"><button onclick="hideUserProfile();editRow('+r['序号']+')">修改</button><button class="op-del" onclick="returnSingleAsset('+r['序号']+',\''+escJs(userName)+'\')">单台退库</button></td>'
        + '</tr>';
    });
    html += '</tbody></table></div>';
  }
  var box = document.getElementById('userProfileBody');
  if(box) box.innerHTML = html;
  var modal = document.getElementById('userProfileModal');
  if(modal) modal.style.display = 'flex';
  syncBodyModalLock();
}

function openDriveUserProfile(userName){
  if(!userName || userName==='Everyone') return;
  window._currentProfileUser = userName;
  var myDrives = [];
  (driveData||[]).forEach(function(r, idx){
    if((r['使用人']||'').trim()===userName) myDrives.push({r:r, idx:idx});
  });
  var accts = [];
  myDrives.forEach(function(item){
    var a = (item.r['域账号']||'').trim(); if(a && accts.indexOf(a)<0) accts.push(a);
  });
  var acctHtml = accts.length ? accts.map(function(a){ return '<span class="copyable" onclick="copyText(this,\'域账号\')" data-copy="'+esc(a)+'" title="点击复制域账号">'+esc(a)+'</span>'; }).join(' ') : '<span style="color:var(--text-muted)">未登记</span>';
  var assetCnt = (typeof isModuleEnabled==='function' && isModuleEnabled('asset')) ? (data||[]).filter(function(r){ return (r['使用人']||'').trim()===userName; }).length : 0;
  var html = '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:12px">'
    + '<div><h3 style="margin:0;font-size:18px;color:var(--text)">'+esc(userName)+' · 公共盘权限明细</h3>'
    + '<div style="font-size:13.5px;color:var(--text-sub);margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span>域账号：'+acctHtml+'</span><span style="color:var(--border)">|</span><span>授权盘数：<b>'+myDrives.length+' 个</b></span></div></div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
    + (assetCnt ? '<button class="secondary" onclick="openAssetUserProfile(\''+escJs(userName)+'\')">名下终端设备 ('+assetCnt+')</button>' : '')
    + ((myDrives.length || assetCnt) && isFeatureEnabled('offboardWizard') ? '<button class="secondary" onclick="hideUserProfile();openOffboardModal(\''+escJs(userName)+'\')">离职交接清退</button>' : '')
    + (myDrives.length ? '<button class="secondary" style="color:var(--danger);border-color:var(--danger-border)" onclick="deleteDriveUserAll(\''+escJs(userName)+'\')">删除权限</button>' : '')
    + '<button class="secondary" onclick="hideUserProfile()">关闭</button>'
    + '</div></div>'
    + '<div class="msg" id="userProfileMsg" style="min-height:0;margin:4px 0"></div>';

  if(!myDrives.length){
    html += '<p class="profile-empty-box">当前公共盘台账中已无该人员的权限记录。</p>';
  } else {
    html += '<div class="overflow" style="max-height:420px"><table><thead><tr><th>公共盘名称</th><th>域账号</th><th>权限级别</th><th>可见范围</th><th>备注</th><th>操作</th></tr></thead><tbody>';
    myDrives.forEach(function(item){
      var r = item.r;
      var lv = (r['权限级别']||'').trim();
      var lvHtml = lv==='管理员' ? '<span class="badge-admin">管理员</span>' : (lv==='普通' ? '<span class="badge-normal">普通</span>' : '<span class="badge-plain">不分</span>');
      var acctCell = r['域账号'] ? '<span class="copyable" onclick="copyText(this,\'域账号\')" data-copy="'+esc(r['域账号'])+'">'+esc(r['域账号'])+'</span>' : '<span class="badge-plain">—</span>';
      html += '<tr>'
        + '<td><b>'+esc(r['公共盘名称'])+'</b></td>'
        + '<td>'+acctCell+'</td>'
        + '<td>'+lvHtml+'</td>'
        + '<td>'+esc(r['可见范围']||'不限')+'</td>'
        + '<td class="'+(r['备注']?'wrap-col':'wrap-col-empty')+'">'+(r['备注']?esc(r['备注']):'<span class="badge-plain">—</span>')+'</td>'
        + '<td class="op"><button onclick="hideUserProfile();editDriveRow('+item.idx+')">修改</button><button class="op-del" onclick="deleteSingleDrivePermission('+item.idx+',\''+escJs(userName)+'\')">移除此盘</button></td>'
        + '</tr>';
    });
    html += '</tbody></table></div>';
  }
  var box = document.getElementById('userProfileBody');
  if(box) box.innerHTML = html;
  var modal = document.getElementById('userProfileModal');
  if(modal) modal.style.display = 'flex';
  syncBodyModalLock();
}

function hideUserProfile(){
  var modal = document.getElementById('userProfileModal');
  if(modal) modal.style.display = 'none';
  syncBodyModalLock();
}

/* ===== 系统设置（模块启停 + 自动保存 + 标题文案 + 计算机名命名规则 + 超期换机年限 + 配置导入导出，页脚版权固定锁定） ===== */
var DEFAULT_LEASE_TIERS = [
  { id: 't_pc_std', scope: 'asset', name: '办公标准主机', spec: 'Intel i5 / 16GB / 512GB NVMe / 核显', cpu: 'Intel i5', mem: '16GB', disk: '512GB NVMe', gpu: '核显', cycle: '按月', price: 150 },
  { id: 't_pc_pro', scope: 'asset', name: '研发高配主机', spec: 'Intel i7 / 32GB / 1TB NVMe / 核显', cpu: 'Intel i7', mem: '32GB', disk: '1TB NVMe', gpu: '核显', cycle: '按月', price: 280 },
  { id: 't_nb_std', scope: 'asset', name: '商务轻薄本', spec: 'Intel i5 / 16GB / 512GB SSD / 核显', cpu: 'Intel i5', mem: '16GB', disk: '512GB SSD', gpu: '核显', cycle: '按月', price: 220 },
  { id: 't_ws_gpu', scope: 'asset', name: 'GPU 图形/AI工作站', spec: 'Intel i9 / 64GB / 2TB NVMe / RTX 4090', cpu: 'Intel i9', mem: '64GB', disk: '2TB NVMe', gpu: 'RTX 4090 24GB', cycle: '按月', price: 1200 },
  { id: 't_srv_std', scope: 'rack', name: '2U 通用计算服务器', spec: '32C / 128GB / 2×1.92TB SSD', cycle: '按月', price: 2200 },
  { id: 't_srv_hi', scope: 'rack', name: '2U 高密虚拟化服务器', spec: '64C / 256GB / 4×3.84TB NVMe', cycle: '按月', price: 3800 },
  { id: 't_srv_gpu', scope: 'rack', name: 'GPU 算力服务器', spec: '64C / 512GB / 4×A100 80GB', cycle: '按月', price: 18000 }
];
var DEFAULT_TEXT_CONFIG = {
  mainTitle: '0xLedger',
  verBadge: 'v6.0.1',
  sideTitle: '0xLedger',
  subTitle: 'IT 资产台账 · Local IT Asset Ledger',
  replaceYears: 5,
  warrantyWarnDays: 60,
  receiptOrgTitle: '',
  defaultPage: 'last',
  autoSaveCsv: false,
  csvFormulaGuard: true,
  csvFormulaGuardOnSave: false,
  autoHistorySnapshot: true,
  historySnapshotLimit: 10,
  sharedAuditCsv: true,
  collab: { softLock: true, autoMerge: true, lockTtlMin: 3 },
  modules: { home: true, asset: true, inventory: true, rack: true, drive: true, ops: false, ipam: false },
  features: { receiptPrint: true, offboardWizard: true, warrantyBorrow: true, labelQr: true, savedViews: true, auditLog: true, leaseBilling: true, financeDepreciation: false },
  financeConfig: { defaultYears: 3, defaultResidualPct: 5 },
  customFields: { asset: [], rack: [] },
  fieldOverrides: { asset: {}, rack: {} },
  leaseConfig: {
    warnDays: 30,
    monthRule: 'exact30',
    hoursPerDay: 24,
    calcRates: { cpuCore: 15, memGb: 4, diskTb: 30, gpuUnit: 400 },
    tiers: JSON.parse(JSON.stringify(DEFAULT_LEASE_TIERS))
  },
  compRule: {
    hostPrefix: 'MD',
    laptopPrefix: 'ML',
    useYear: true,
    padLen: 4,
    defaultInstCode: 'HQ',
    instCodeMap: ''
  }
};
function cloneDefaultConfig(){
  return JSON.parse(JSON.stringify(DEFAULT_TEXT_CONFIG));
}
var TEXT_CONFIG = cloneDefaultConfig();

function persistAppSettings(){
  try{ localStorage.setItem('workbench_app_cfg_v40', JSON.stringify(TEXT_CONFIG)); }catch(e){}
}
function getFirstEnabledPage(){
  var mods = TEXT_CONFIG.modules || DEFAULT_TEXT_CONFIG.modules;
  if(mods.asset) return 'asset-list';
  if(mods.rack) return 'rack-list';
  if(mods.drive) return 'drive-list';
  if(mods.ops) return 'ops-list';
  if(mods.ipam) return 'ipam-list';
  if(mods.home) return 'home';
  return 'settings';
}
function isNavAllowed(action){
  var mods = Object.assign({home:true, asset:true, inventory:true, rack:true, drive:true, ops:false, ipam:false}, TEXT_CONFIG.modules || {});
  if(action==='home') return !!mods.home;
  if(action==='asset-inventory') return !!(mods.asset && mods.inventory);
  if(action==='asset-list' || action==='asset-add') return !!mods.asset;
  if(action==='rack-list' || action==='rack-add' || action==='rack-cabs') return !!mods.rack;
  if(action==='drive-list' || action==='drive-add-disk' || action==='drive-add-user' || action==='drive-audit' || action==='drive-smb') return !!mods.drive;
  if(action==='lease-list') return isFeatureEnabled('leaseBilling');
  if(action==='finance-list') return isFeatureEnabled('financeDepreciation');
  if(action==='ops-list') return !!mods.ops;
  if(action==='ipam-list') return !!mods.ipam;
  return true;
}

function syncModuleSwitchCards(){
  var mods = Object.assign({home:true, asset:true, inventory:true, rack:true, drive:true, ops:false}, TEXT_CONFIG.modules || {});
  var items = [
    {key:'asset', card:'modCardAsset', tag:'modTagAsset', chk:'cfgModAsset', val:!!mods.asset},
    {key:'rack', card:'modCardRack', tag:'modTagRack', chk:'cfgModRack', val:!!mods.rack},
    {key:'drive', card:'modCardDrive', tag:'modTagDrive', chk:'cfgModDrive', val:!!mods.drive},
    {key:'inventory', card:'modCardInv', tag:'modTagInv', chk:'cfgModInv', val:!!(mods.asset && mods.inventory)},
    {key:'home', card:'modCardHome', tag:'modTagHome', chk:'cfgModHome', val:!!mods.home},
    {key:'ops', card:'modCardOps', tag:'modTagOps', chk:'cfgModOps', val:!!mods.ops},
    {key:'ipam', card:'modCardIpam', tag:'modTagIpam', chk:'cfgModIpam', val:!!mods.ipam}
  ];
  items.forEach(function(it){
    var chk = document.getElementById(it.chk);
    if(chk){
      chk.checked = it.val;
      if(it.key === 'inventory') chk.disabled = !mods.asset;
    }
    var card = document.getElementById(it.card);
    if(card){
      card.classList.toggle('is-on', it.val);
      card.classList.toggle('is-off', !it.val);
    }
    var tag = document.getElementById(it.tag);
    if(tag) tag.textContent = it.val ? '已启用' : '已关闭';
  });
  if(typeof updateSettingsNavCount === 'function') updateSettingsNavCount();
}

function syncAutoSaveUI(){
  var on = !!TEXT_CONFIG.autoSaveCsv;
  var chkCfg = document.getElementById('cfgAutoSaveCsv');
  if(chkCfg) chkCfg.checked = on;
  var chkBar = document.getElementById('chkAutoSaveAsset');
  if(chkBar) chkBar.checked = on;
  var chip = document.getElementById('autoSaveChipAsset');
  if(chip) chip.classList.toggle('on', on);
}

function toggleAutoSaveFromBar(checked){
  TEXT_CONFIG.autoSaveCsv = !!checked;
  persistAppSettings();
  syncAutoSaveUI();
  showToast(checked ? '已开启自动保存（改动后将自动写回已授权 CSV）' : '已关闭自动保存（需手动点击保存或按 Ctrl+S）');
}

function onModuleSwitchChange(changedKey){
  var modHome = !!document.getElementById('cfgModHome').checked;
  var modAsset = !!document.getElementById('cfgModAsset').checked;
  var modInv = !!document.getElementById('cfgModInv').checked;
  var modRack = !!document.getElementById('cfgModRack').checked;
  var modDrive = !!document.getElementById('cfgModDrive').checked;
  var modOps = !!(document.getElementById('cfgModOps') && document.getElementById('cfgModOps').checked);
  var modIpam = !!(document.getElementById('cfgModIpam') && document.getElementById('cfgModIpam').checked);
  if(!modAsset && !modRack && !modDrive && !modOps && !modIpam){
    syncModuleSwitchCards();
    var msgEl = document.getElementById('settingsMsg');
    if(msgEl) msgEl.textContent = '请至少保留一个业务台账模块处于启用状态！';
    showToast('至少需要保留一个业务模块');
    return;
  }
  TEXT_CONFIG.modules = { home: modHome, asset: modAsset, inventory: modAsset ? modInv : false, rack: modRack, drive: modDrive, ops: modOps, ipam: modIpam };
  persistAppSettings();
  applyTextConfigToDOM();
  syncModuleSwitchCards();
  updateKpiDashboard();
  var labels = { asset:'终端资产管理', rack:'机房与机柜管理', drive:'公共盘权限管理', inventory:'终端资产盘点表', home:'首页（数据概览）', ops:'软件授权 / 域名证书 / IT 耗材' };
  var nowOn = !!TEXT_CONFIG.modules[changedKey];
  var txt = (nowOn ? '✓ 已启动「' : '✓ 已关闭「') + (labels[changedKey] || changedKey) + '」模块并立即生效。';
  var msg = document.getElementById('settingsMsg');
  if(msg) msg.textContent = txt;
  showToast((nowOn ? '已启动：' : '已关闭：') + (labels[changedKey] || changedKey));
}

function applyModulePreset(preset){
  if(preset === 'asset-only'){
    TEXT_CONFIG.modules = { home: true, asset: true, inventory: false, rack: false, drive: false, ops: false, ipam: false };
    showToast('已切换为「纯终端资产记录模式」（已关闭机房、公共盘、软件耗材、IPAM与盘点表）');
  } else if(preset === 'asset-rack'){
    TEXT_CONFIG.modules = { home: true, asset: true, inventory: true, rack: true, drive: false, ops: false, ipam: false };
    showToast('已启用：终端资产 + 机房机柜');
  } else if(preset === 'asset-drive'){
    TEXT_CONFIG.modules = { home: true, asset: true, inventory: true, rack: false, drive: true, ops: false, ipam: false };
    showToast('已启用：终端资产 + 公共盘');
  } else {
    TEXT_CONFIG.modules = { home: true, asset: true, inventory: true, rack: true, drive: true, ops: true, ipam: true };
    showToast('已启动全部功能模块（含软件证书耗材与 IPAM 地址池）');
  }
  persistAppSettings();
  applyTextConfigToDOM();
  syncModuleSwitchCards();
  updateKpiDashboard();
  var msg = document.getElementById('settingsMsg');
  if(msg) msg.textContent = '✓ 已应用模块预设并立即生效（随时可单独再开关任意模块）。';
}

function syncFeatureSwitchCards(){
  var feats = Object.assign(cloneDefaultConfig().features, TEXT_CONFIG.features || {});
  var items = [
    {key:'receiptPrint', card:'featCardReceipt', tag:'featTagReceipt', chk:'cfgFeatReceipt', val:!!feats.receiptPrint},
    {key:'offboardWizard', card:'featCardOffboard', tag:'featTagOffboard', chk:'cfgFeatOffboard', val:!!feats.offboardWizard},
    {key:'warrantyBorrow', card:'featCardWarranty', tag:'featTagWarranty', chk:'cfgFeatWarranty', val:!!feats.warrantyBorrow},
    {key:'labelQr', card:'featCardLabelQr', tag:'featTagLabelQr', chk:'cfgFeatLabelQr', val:!!feats.labelQr},
    {key:'savedViews', card:'featCardSavedViews', tag:'featTagSavedViews', chk:'cfgFeatSavedViews', val:!!feats.savedViews},
    {key:'auditLog', card:'featCardAuditLog', tag:'featTagAuditLog', chk:'cfgFeatAuditLog', val:!!feats.auditLog},
    {key:'leaseBilling', card:'featCardLease', tag:'featTagLease', chk:'cfgFeatLease', val:!!feats.leaseBilling},
    {key:'financeDepreciation', card:'featCardFinance', tag:'featTagFinance', chk:'cfgFeatFinance', val:!!feats.financeDepreciation}
  ];
  items.forEach(function(it){
    var chk = document.getElementById(it.chk);
    if(chk) chk.checked = it.val;
    var card = document.getElementById(it.card);
    if(card){
      card.classList.toggle('is-on', it.val);
      card.classList.toggle('is-off', !it.val);
    }
    var tag = document.getElementById(it.tag);
    if(tag) tag.textContent = it.val ? '已启用' : '已关闭';
  });
  if(typeof updateSettingsNavCount === 'function') updateSettingsNavCount();
}

function onFeatureSwitchChange(changedKey){
  var feats = {
    receiptPrint: !!(document.getElementById('cfgFeatReceipt') && document.getElementById('cfgFeatReceipt').checked),
    offboardWizard: !!(document.getElementById('cfgFeatOffboard') && document.getElementById('cfgFeatOffboard').checked),
    warrantyBorrow: !!(document.getElementById('cfgFeatWarranty') && document.getElementById('cfgFeatWarranty').checked),
    labelQr: !!(document.getElementById('cfgFeatLabelQr') && document.getElementById('cfgFeatLabelQr').checked),
    savedViews: !!(document.getElementById('cfgFeatSavedViews') && document.getElementById('cfgFeatSavedViews').checked),
    auditLog: !!(document.getElementById('cfgFeatAuditLog') && document.getElementById('cfgFeatAuditLog').checked),
    leaseBilling: !!(document.getElementById('cfgFeatLease') && document.getElementById('cfgFeatLease').checked),
    financeDepreciation: !!(document.getElementById('cfgFeatFinance') && document.getElementById('cfgFeatFinance').checked)
  };
  TEXT_CONFIG.features = feats;
  persistAppSettings();
  applyTextConfigToDOM();
  syncFeatureSwitchCards();
  if(typeof applyColVisStyle==='function' && Array.isArray(hiddenAssetCols)) applyColVisStyle();
  if(typeof renderColVisMenu==='function' && Array.isArray(ASSET_TOGGLE_COLS)) renderColVisMenu();
  if(typeof applyFieldOverridesToDOM==='function' && Array.isArray(ASSET_BUILTIN_TOGGLE_COLS)) applyFieldOverridesToDOM();
  renderList();
  renderRackAll();
  updateKpiDashboard();
  var labels = { receiptPrint:'A4 领用/退库/交接签收单', offboardWizard:'员工离职清退交接向导', warrantyBorrow:'维保到期 & 借用归还提醒', labelQr:'资产标签二维码（QR）模式', savedViews:'资产自定义快捷视图', auditLog:'全局操作审计日志', leaseBilling:'设备租赁与按配置时长计费', financeDepreciation:'自有资产轻财务与折旧统计' };
  var nowOn = !!feats[changedKey];
  var msg = document.getElementById('settingsMsg');
  if(msg) msg.textContent = (nowOn ? '✓ 已开启「' : '✓ 已关闭「') + (labels[changedKey] || changedKey) + '」并立即生效。';
  showToast((nowOn ? '已开启：' : '已关闭：') + (labels[changedKey] || changedKey));
}

function applyFeaturePreset(mode){
  var on = (mode === 'all');
  TEXT_CONFIG.features = { receiptPrint: on, offboardWizard: on, warrantyBorrow: on, labelQr: on, savedViews: on, auditLog: on, leaseBilling: on, financeDepreciation: on };
  persistAppSettings();
  applyTextConfigToDOM();
  syncFeatureSwitchCards();
  if(typeof applyColVisStyle==='function' && Array.isArray(hiddenAssetCols)) applyColVisStyle();
  if(typeof renderColVisMenu==='function' && Array.isArray(ASSET_TOGGLE_COLS)) renderColVisMenu();
  if(typeof applyFieldOverridesToDOM==='function' && Array.isArray(ASSET_BUILTIN_TOGGLE_COLS)) applyFieldOverridesToDOM();
  renderList();
  renderRackAll();
  updateKpiDashboard();
  var msg = document.getElementById('settingsMsg');
  if(msg) msg.textContent = on ? '✓ 已全部开启 8 项增强功能。' : '✓ 已全部关闭增强功能，恢复最简洁界面（随时可单独开启）。';
  showToast(on ? '已开启全部增强功能' : '已关闭全部增强功能（极简界面）');
}

function applyTextConfigToDOM(){
  var tMain = document.getElementById('pageMainTitle'); if(tMain) tMain.textContent = TEXT_CONFIG.mainTitle;
  var dTitle = document.getElementById('docTitle'); if(dTitle) dTitle.textContent = (TEXT_CONFIG.mainTitle === '0xLedger') ? '0xLedger · IT 资产台账' : TEXT_CONFIG.mainTitle;
  var tVer = document.getElementById('pageVerBadge'); if(tVer) tVer.textContent = TEXT_CONFIG.verBadge;
  var tSide = document.getElementById('sidebarBrandText'); if(tSide) tSide.textContent = TEXT_CONFIG.sideTitle;
  var tSub = document.getElementById('pageSub'); if(tSub) tSub.textContent = TEXT_CONFIG.subTitle;

  // 模块显隐全站联动（侧边栏 + 移动端Tab + 顶栏状态胶囊 + 首页 + 备份导入页 + 启动页下拉）
  var mods = Object.assign({home:true, asset:true, inventory:true, rack:true, drive:true, ops:false}, TEXT_CONFIG.modules || {});
  var showInv = !!(mods.asset && mods.inventory);

  var elHomeNav = document.getElementById('navItemHome'); if(elHomeNav) elHomeNav.style.display = mods.home ? '' : 'none';
  var elAssetNav = document.getElementById('navGroupAsset'); if(elAssetNav) elAssetNav.style.display = mods.asset ? '' : 'none';
  var elInvNav = document.getElementById('navItemAssetInv'); if(elInvNav) elInvNav.style.display = showInv ? '' : 'none';
  var elRackNav = document.getElementById('navGroupRack'); if(elRackNav) elRackNav.style.display = mods.rack ? '' : 'none';
  var elDriveNav = document.getElementById('navGroupDrive'); if(elDriveNav) elDriveNav.style.display = mods.drive ? '' : 'none';
  var elOpsNav = document.getElementById('navGroupOps'); if(elOpsNav) elOpsNav.style.display = mods.ops ? '' : 'none';
  var elIpamNav = document.getElementById('navGroupIpam'); if(elIpamNav) elIpamNav.style.display = mods.ipam ? '' : 'none';

  // 顶部兼容 Tab 按钮同步显隐
  var tabMap = { 'tab-home': mods.home, 'tab-list': mods.asset, 'tab-rack': mods.rack, 'tab-drive': mods.drive, 'tab-ops': mods.ops, 'tab-ipam': mods.ipam };
  Object.keys(tabMap).forEach(function(tid){
    var tb = document.querySelector('#tabs button[data-tab="'+tid+'"]');
    if(tb) tb.style.display = tabMap[tid] ? '' : 'none';
  });

  var elAssetPill = document.getElementById('assetStatusPill'); if(elAssetPill) elAssetPill.style.display = mods.asset ? '' : 'none';
  var elRackPill = document.getElementById('rackStatusPill'); if(elRackPill) elRackPill.style.display = mods.rack ? '' : 'none';
  var elDrivePill = document.getElementById('driveStatusPill'); if(elDrivePill) elDrivePill.style.display = mods.drive ? '' : 'none';
  var elOpsPill = document.getElementById('opsStatusPill'); if(elOpsPill) elOpsPill.style.display = mods.ops ? '' : 'none';
  var elIpamPill = document.getElementById('ipamStatusPill'); if(elIpamPill) elIpamPill.style.display = mods.ipam ? '' : 'none';

  // 首页元素联动
  var btnHomeInv = document.getElementById('btnHomeGoInv'); if(btnHomeInv) btnHomeInv.style.display = showInv ? '' : 'none';
  var elKpiDrive = document.getElementById('kpiCardDrive'); if(elKpiDrive) elKpiDrive.style.display = mods.drive ? '' : 'none';
  var elHomeDrivePanel = document.getElementById('homeDrivePanel'); if(elHomeDrivePanel) elHomeDrivePanel.style.display = mods.drive ? '' : 'none';
  var hTables = document.getElementById('homeTablesGrid'); if(hTables) hTables.style.gridTemplateColumns = mods.drive ? '' : '1fr';
  var kpiGrid = document.getElementById('kpiDashboard');
  if(kpiGrid){
    var visCards = 2 + (mods.drive ? 1 : 0) + (isFeatureEnabled('leaseBilling') ? 1 : 0);
    kpiGrid.style.gridTemplateColumns = '';
    kpiGrid.classList.toggle('kpi-cols-2', visCards === 2);
    kpiGrid.classList.toggle('kpi-cols-4', visCards >= 4);
  }

  // 数据备份与导入页卡片与模板按钮联动
  var mAssetCard = document.getElementById('manageAssetCard'); if(mAssetCard) mAssetCard.style.display = mods.asset ? '' : 'none';
  var mOtherCard = document.getElementById('manageOtherCard');
  var mRackBtns = document.getElementById('manageRackBtns'); if(mRackBtns) mRackBtns.style.display = mods.rack ? 'inline-flex' : 'none';
  var mDriveBtns = document.getElementById('manageDriveBtns'); if(mDriveBtns) mDriveBtns.style.display = mods.drive ? 'inline-flex' : 'none';
  var mOpsBtns = document.getElementById('manageOpsBtns'); if(mOpsBtns) mOpsBtns.style.display = mods.ops ? 'inline-flex' : 'none';
  var mIpamBtns = document.getElementById('manageIpamBtns'); if(mIpamBtns) mIpamBtns.style.display = mods.ipam ? 'inline-flex' : 'none';
  if(mOtherCard){
    mOtherCard.style.display = (mods.rack || mods.drive || mods.ops || mods.ipam) ? '' : 'none';
    var mOtherTitle = document.getElementById('manageOtherTitle');
    if(mOtherTitle){
      var tParts = [];
      if(mods.rack) tParts.push('机房机柜');
      if(mods.drive) tParts.push('公共盘');
      if(mods.ops) tParts.push('软件证书与耗材');
      if(mods.ipam) tParts.push('IP地址池');
      mOtherTitle.textContent = (tParts.join('、') || '扩展') + '台账';
    }
  }
  var bTplA = document.getElementById('btnTplAsset'); if(bTplA) bTplA.style.display = mods.asset ? '' : 'none';
  var bTplR = document.getElementById('btnTplRack'); if(bTplR) bTplR.style.display = mods.rack ? '' : 'none';
  var bTplD = document.getElementById('btnTplDrive'); if(bTplD) bTplD.style.display = mods.drive ? '' : 'none';
  var bTplO = document.getElementById('btnTplOps'); if(bTplO) bTplO.style.display = mods.ops ? '' : 'none';
  var bTplI = document.getElementById('btnTplIpam'); if(bTplI) bTplI.style.display = mods.ipam ? '' : 'none';

  // 默认启动页下拉选项联动
  var defSel = document.getElementById('cfgDefaultPage');
  if(defSel){
    Array.prototype.forEach.call(defSel.options, function(opt){
      if(opt.value==='home') opt.disabled = !mods.home;
      else if(opt.value==='asset-list') opt.disabled = !mods.asset;
      else if(opt.value==='rack-list') opt.disabled = !mods.rack;
      else if(opt.value==='drive-list') opt.disabled = !mods.drive;
      else if(opt.value==='lease-list') opt.disabled = !isFeatureEnabled('leaseBilling');
      else if(opt.value==='ops-list') opt.disabled = !mods.ops;
      else if(opt.value==='ipam-list') opt.disabled = !mods.ipam;
    });
  }

  syncAutoSaveUI();

  // 增强功能开关全站 DOM 联动
  var fReceipt = isFeatureEnabled('receiptPrint');
  var fWarr = isFeatureEnabled('warrantyBorrow');
  var fQr = isFeatureEnabled('labelQr');
  var fSaved = isFeatureEnabled('savedViews');
  var fAudit = isFeatureEnabled('auditLog');
  var fLease = isFeatureEnabled('leaseBilling');
  var fFinance = isFeatureEnabled('financeDepreciation');
  document.querySelectorAll('.feat-receipt-only,.feat-receipt-cfg').forEach(function(el){ el.style.display = fReceipt ? '' : 'none'; });
  document.querySelectorAll('.feat-warranty-field,.feat-warranty-cfg').forEach(function(el){ el.style.display = fWarr ? '' : 'none'; });
  document.querySelectorAll('.feat-savedviews-only').forEach(function(el){ el.style.display = fSaved ? '' : 'none'; });
  document.querySelectorAll('.feat-auditlog-only').forEach(function(el){ el.style.display = fAudit ? '' : 'none'; });
  document.querySelectorAll('.feat-lease-only').forEach(function(el){ el.style.display = fLease ? '' : 'none'; });
  document.querySelectorAll('.feat-finance-only,.feat-finance-field').forEach(function(el){ el.style.display = fFinance ? '' : 'none'; });
  document.querySelectorAll('.feat-lease-field').forEach(function(el){
    if(el.classList.contains('asset-lease-sub') || el.classList.contains('rack-lease-sub')){
      if(!fLease) el.style.display = 'none';
    } else {
      el.style.display = fLease ? '' : 'none';
    }
  });
  if(fLease){
    if(typeof toggleAssetLeaseFields==='function') toggleAssetLeaseFields();
    if(typeof toggleRackLeaseFields==='function') toggleRackLeaseFields();
  }
  document.querySelectorAll('.feat-lease-opt').forEach(function(opt){
    opt.style.display = fLease ? '' : 'none';
    opt.disabled = !fLease;
  });
  document.querySelectorAll('.feat-warranty-opt').forEach(function(opt){
    opt.style.display = fWarr ? '' : 'none';
    opt.disabled = !fWarr;
  });
  var auditSel = document.getElementById('fAuditMode');
  if(!fWarr && auditSel && (auditSel.value==='warranty_expired' || auditSel.value==='warranty_soon' || auditSel.value==='borrow_overdue')){
    auditSel.value = '';
  }
  if(!fLease && auditSel && (auditSel.value==='lease_expired' || auditSel.value==='lease_soon')){
    auditSel.value = '';
  }
  var qrWrap = document.getElementById('lblCodeModeWrap');
  var barWrap = document.getElementById('lblShowBarcodeWrap');
  if(qrWrap) qrWrap.style.display = fQr ? 'inline-flex' : 'none';
  if(barWrap) barWrap.style.display = fQr ? 'none' : 'inline-flex';
  if(typeof applyColVisStyle==='function' && Array.isArray(hiddenAssetCols)) applyColVisStyle();
  if(typeof renderColVisMenu==='function' && Array.isArray(ASSET_TOGGLE_COLS)) renderColVisMenu();
  if(typeof applyFieldOverridesToDOM==='function' && Array.isArray(ASSET_BUILTIN_TOGGLE_COLS)) applyFieldOverridesToDOM();

  // 超期换机导出菜单文案联动
  var lim = getReplaceYearsThreshold();
  var btnOver = document.getElementById('btnExportOverAge');
  if(btnOver){
    if(lim > 0){
      btnOver.style.display = '';
      btnOver.textContent = '导出满 ' + lim + ' 年换机清单';
    } else {
      btnOver.style.display = 'none';
    }
  }
}

function loadAppSettings(){
  try{
    var rawTxt = localStorage.getItem('workbench_app_cfg_v40') || localStorage.getItem('workbench_app_cfg_v38') || localStorage.getItem('workbench_text_cfg_v31');
    if(rawTxt){
      var parsed = JSON.parse(rawTxt);
      delete parsed.footerText; // 锁定页脚版权与品牌标识不可被覆盖
      delete parsed.mainTitle;
      delete parsed.verBadge;
      delete parsed.sideTitle;
      delete parsed.subTitle;
      delete parsed.strictDict;
      var def = cloneDefaultConfig();
      TEXT_CONFIG = Object.assign(def, parsed);
      TEXT_CONFIG.modules = Object.assign(cloneDefaultConfig().modules, parsed.modules || {});
      TEXT_CONFIG.features = Object.assign(cloneDefaultConfig().features, parsed.features || {});
      TEXT_CONFIG.collab = Object.assign(cloneDefaultConfig().collab, parsed.collab || {});
      TEXT_CONFIG.financeConfig = Object.assign(cloneDefaultConfig().financeConfig, parsed.financeConfig || {});
      TEXT_CONFIG.compRule = Object.assign(cloneDefaultConfig().compRule, parsed.compRule || {});
      TEXT_CONFIG.customFields = {
        asset: Array.isArray(parsed.customFields && parsed.customFields.asset) ? parsed.customFields.asset : [],
        rack: Array.isArray(parsed.customFields && parsed.customFields.rack) ? parsed.customFields.rack : []
      };
      TEXT_CONFIG.fieldOverrides = {
        asset: (parsed.fieldOverrides && parsed.fieldOverrides.asset && typeof parsed.fieldOverrides.asset==='object') ? parsed.fieldOverrides.asset : {},
        rack: (parsed.fieldOverrides && parsed.fieldOverrides.rack && typeof parsed.fieldOverrides.rack==='object') ? parsed.fieldOverrides.rack : {}
      };
      var defLease = cloneDefaultConfig().leaseConfig;
      TEXT_CONFIG.leaseConfig = Object.assign(defLease, parsed.leaseConfig || {});
      TEXT_CONFIG.leaseConfig.calcRates = Object.assign(cloneDefaultConfig().leaseConfig.calcRates, (parsed.leaseConfig && parsed.leaseConfig.calcRates) || {});
      if(!Array.isArray(TEXT_CONFIG.leaseConfig.tiers)) TEXT_CONFIG.leaseConfig.tiers = JSON.parse(JSON.stringify(DEFAULT_LEASE_TIERS));
    }
  }catch(e){}
  applyTextConfigToDOM();
}

function parseInstCodeMap(rawText){
  var pairs = [];
  String(rawText || '').split(/\r?\n/).forEach(function(line){
    var s = line.trim();
    if(!s) return;
    var sepIdx = s.indexOf('=');
    if(sepIdx < 0) sepIdx = s.indexOf('＝');
    if(sepIdx < 0) sepIdx = s.indexOf(':');
    if(sepIdx < 0) sepIdx = s.indexOf('：');
    if(sepIdx > 0){
      var k = s.slice(0, sepIdx).trim();
      var v = s.slice(sepIdx + 1).trim().toUpperCase();
      if(k && v) pairs.push({kw: k, code: v});
    }
  });
  return pairs;
}

function resolveCompPrefixFromRule(cat, inst, dateStr, ruleObj){
  var rule = ruleObj || (TEXT_CONFIG && TEXT_CONFIG.compRule) || DEFAULT_TEXT_CONFIG.compRule;
  var isLaptop = String(cat||'').indexOf('笔记本') >= 0;
  var typeCode = (isLaptop ? (rule.laptopPrefix || 'ML') : (rule.hostPrefix || 'MD')).trim().toUpperCase();
  var yy = '';
  if(rule.useYear !== false){
    yy = /^\d{4}/.test(dateStr||'') ? String(dateStr).slice(2,4) : String(new Date().getFullYear()).slice(2,4);
  }
  var instCode = (rule.defaultInstCode != null ? String(rule.defaultInstCode) : '').trim().toUpperCase();
  var pairs = parseInstCodeMap(rule.instCodeMap);
  var instStr = String(inst || '').trim();
  if(instStr && pairs.length){
    for(var i=0; i<pairs.length; i++){
      if(instStr.indexOf(pairs[i].kw) >= 0){
        instCode = pairs[i].code;
        break;
      }
    }
  }
  var padLen = Math.max(2, Math.min(6, parseInt(rule.padLen, 10) || 4));
  return { prefix: typeCode + yy + instCode, padLen: padLen };
}

function updateCompRulePreview(){
  var box = document.getElementById('compRulePreview');
  if(!box) return;
  var tempRule = {
    hostPrefix: (document.getElementById('cfgHostPrefix').value || '').trim() || 'MD',
    laptopPrefix: (document.getElementById('cfgLaptopPrefix').value || '').trim() || 'ML',
    useYear: !!document.getElementById('cfgCompUseYear').checked,
    padLen: parseInt(document.getElementById('cfgCompPadLen').value, 10) || 4,
    defaultInstCode: (document.getElementById('cfgDefaultInstCode').value || '').trim(),
    instCodeMap: document.getElementById('cfgInstCodeMap').value || ''
  };
  var pairs = parseInstCodeMap(tempRule.instCodeMap);
  var sampleInst = pairs.length ? pairs[0].kw : '';
  var hInfo = resolveCompPrefixFromRule('主机', sampleInst, '', tempRule);
  var lInfo = resolveCompPrefixFromRule('笔记本', sampleInst, '', tempRule);
  var hSample = hInfo.prefix + String(1).padStart(hInfo.padLen, '0');
  var lSample = lInfo.prefix + String(1).padStart(lInfo.padLen, '0');
  box.innerHTML = '<span>实时预览：主机 <b>'+esc(hSample)+'</b> &nbsp;｜&nbsp; 笔记本 <b>'+esc(lSample)+'</b></span>'
    + '<span style="font-family:var(--font-ui);font-size:12px;color:var(--text-sub)">'+(sampleInst ? ('已按首条映射「'+esc(sampleInst)+'」预览') : '按默认机构简码预览')+'</span>';
}

function saveTextConfig(){
  var modHome = !!document.getElementById('cfgModHome').checked;
  var modAsset = !!document.getElementById('cfgModAsset').checked;
  var modInv = !!document.getElementById('cfgModInv').checked;
  var modRack = !!document.getElementById('cfgModRack').checked;
  var modDrive = !!document.getElementById('cfgModDrive').checked;
  var modOps = !!(document.getElementById('cfgModOps') && document.getElementById('cfgModOps').checked);
  var modIpam = !!(document.getElementById('cfgModIpam') && document.getElementById('cfgModIpam').checked);
  if(!modAsset && !modRack && !modDrive && !modOps && !modIpam){
    document.getElementById('settingsMsg').textContent = '请至少保留一个业务台账模块处于启用状态！';
    return;
  }
  // 品牌标题、版本号与副标题全局锁定为官方默认值，不允许通过设置或配置篡改
  TEXT_CONFIG.mainTitle = DEFAULT_TEXT_CONFIG.mainTitle;
  TEXT_CONFIG.verBadge = DEFAULT_TEXT_CONFIG.verBadge;
  TEXT_CONFIG.sideTitle = DEFAULT_TEXT_CONFIG.sideTitle;
  TEXT_CONFIG.subTitle = DEFAULT_TEXT_CONFIG.subTitle;

  var repVal = parseInt(document.getElementById('cfgReplaceYears').value, 10);
  TEXT_CONFIG.replaceYears = (isNaN(repVal) || repVal < 0) ? 0 : Math.min(20, repVal);
  var wWarnEl = document.getElementById('cfgWarrantyWarnDays');
  if(wWarnEl){
    var wv = parseInt(wWarnEl.value, 10);
    TEXT_CONFIG.warrantyWarnDays = (isNaN(wv) || wv < 0) ? 0 : Math.min(365, wv);
  }
  var rOrgEl = document.getElementById('cfgReceiptOrgTitle');
  if(rOrgEl) TEXT_CONFIG.receiptOrgTitle = rOrgEl.value.trim();
  TEXT_CONFIG.defaultPage = document.getElementById('cfgDefaultPage').value || 'last';
  TEXT_CONFIG.autoSaveCsv = !!(document.getElementById('cfgAutoSaveCsv') && document.getElementById('cfgAutoSaveCsv').checked);
  var opInp = document.getElementById('cfgOperatorName');
  if(opInp && typeof setOperatorName === 'function') setOperatorName(opInp.value.trim(), true);
  var ttlEl = document.getElementById('cfgCollabLockTtl');
  var ttlVal = ttlEl ? parseInt(ttlEl.value, 10) : 3;
  TEXT_CONFIG.collab = {
    softLock: !!(document.getElementById('cfgCollabSoftLock') ? document.getElementById('cfgCollabSoftLock').checked : true),
    autoMerge: !!(document.getElementById('cfgCollabAutoMerge') ? document.getElementById('cfgCollabAutoMerge').checked : true),
    lockTtlMin: (isNaN(ttlVal) || ttlVal < 1) ? 3 : Math.min(30, ttlVal)
  };
  if(typeof syncCollabUI === 'function') syncCollabUI();
  TEXT_CONFIG.modules = { home: modHome, asset: modAsset, inventory: modAsset ? modInv : false, rack: modRack, drive: modDrive, ops: modOps, ipam: modIpam };
  if(document.getElementById('cfgFeatReceipt')){
    TEXT_CONFIG.features = {
      receiptPrint: !!document.getElementById('cfgFeatReceipt').checked,
      offboardWizard: !!document.getElementById('cfgFeatOffboard').checked,
      warrantyBorrow: !!document.getElementById('cfgFeatWarranty').checked,
      labelQr: !!document.getElementById('cfgFeatLabelQr').checked,
      savedViews: !!(document.getElementById('cfgFeatSavedViews') ? document.getElementById('cfgFeatSavedViews').checked : true),
      auditLog: !!(document.getElementById('cfgFeatAuditLog') ? document.getElementById('cfgFeatAuditLog').checked : true),
      leaseBilling: !!(document.getElementById('cfgFeatLease') ? document.getElementById('cfgFeatLease').checked : true),
      financeDepreciation: !!(document.getElementById('cfgFeatFinance') ? document.getElementById('cfgFeatFinance').checked : false)
    };
  }
  if(document.getElementById('cfgCsvFormulaGuard')) TEXT_CONFIG.csvFormulaGuard = !!document.getElementById('cfgCsvFormulaGuard').checked;
  if(document.getElementById('cfgAutoHistorySnapshot')) TEXT_CONFIG.autoHistorySnapshot = !!document.getElementById('cfgAutoHistorySnapshot').checked;
  if(document.getElementById('cfgHistorySnapshotLimit')){
    var limSnap = parseInt(document.getElementById('cfgHistorySnapshotLimit').value, 10);
    TEXT_CONFIG.historySnapshotLimit = (isNaN(limSnap) || limSnap < 1) ? 10 : Math.min(50, limSnap);
  }
  if(document.getElementById('cfgSharedAuditCsv')) TEXT_CONFIG.sharedAuditCsv = !!document.getElementById('cfgSharedAuditCsv').checked;
  if(!TEXT_CONFIG.financeConfig) TEXT_CONFIG.financeConfig = cloneDefaultConfig().financeConfig;
  if(document.getElementById('cfgFinanceYears')){
    var fy = parseInt(document.getElementById('cfgFinanceYears').value, 10);
    TEXT_CONFIG.financeConfig.defaultYears = (isNaN(fy) || fy < 1) ? 3 : Math.min(20, fy);
  }
  if(document.getElementById('cfgFinanceResidual')){
    var fr = Number(document.getElementById('cfgFinanceResidual').value);
    TEXT_CONFIG.financeConfig.defaultResidualPct = (isNaN(fr) || fr < 0) ? 5 : Math.min(50, fr);
  }
  if(!TEXT_CONFIG.leaseConfig) TEXT_CONFIG.leaseConfig = cloneDefaultConfig().leaseConfig;
  var lmRuleEl = document.getElementById('cfgLeaseMonthRule');
  if(lmRuleEl) TEXT_CONFIG.leaseConfig.monthRule = lmRuleEl.value || 'exact30';
  var lWarnEl = document.getElementById('cfgLeaseWarnDays');
  if(lWarnEl){
    var lwv = parseInt(lWarnEl.value, 10);
    TEXT_CONFIG.leaseConfig.warnDays = (isNaN(lwv) || lwv < 0) ? 0 : Math.min(365, lwv);
  }
  var lHrsEl = document.getElementById('cfgLeaseHoursPerDay');
  if(lHrsEl){
    var lhv = parseInt(lHrsEl.value, 10);
    TEXT_CONFIG.leaseConfig.hoursPerDay = (isNaN(lhv) || lhv < 1) ? 24 : Math.min(24, lhv);
  }
  TEXT_CONFIG.leaseConfig.calcRates = {
    cpuCore: Math.max(0, Number(document.getElementById('cfgRateCpu') ? document.getElementById('cfgRateCpu').value : 15) || 0),
    memGb: Math.max(0, Number(document.getElementById('cfgRateMem') ? document.getElementById('cfgRateMem').value : 4) || 0),
    diskTb: Math.max(0, Number(document.getElementById('cfgRateDisk') ? document.getElementById('cfgRateDisk').value : 30) || 0),
    gpuUnit: Math.max(0, Number(document.getElementById('cfgRateGpu') ? document.getElementById('cfgRateGpu').value : 400) || 0)
  };
  TEXT_CONFIG.compRule = {
    hostPrefix: document.getElementById('cfgHostPrefix').value.trim() || 'MD',
    laptopPrefix: document.getElementById('cfgLaptopPrefix').value.trim() || 'ML',
    useYear: !!document.getElementById('cfgCompUseYear').checked,
    padLen: parseInt(document.getElementById('cfgCompPadLen').value, 10) || 4,
    defaultInstCode: document.getElementById('cfgDefaultInstCode').value.trim(),
    instCodeMap: document.getElementById('cfgInstCodeMap').value || ''
  };
  persistAppSettings();
  applyTextConfigToDOM();
  syncModuleSwitchCards();
  renderList();
  renderRackAll();
  updateKpiDashboard();
  var msg = document.getElementById('settingsMsg');
  if(msg) msg.textContent = '✓ 已保存全部系统设置并立即生效。';
  showToast('已保存系统设置');
}

function renderSettingsPage(){
  var rule = TEXT_CONFIG.compRule || DEFAULT_TEXT_CONFIG.compRule;
  document.getElementById('cfgHostPrefix').value = rule.hostPrefix || 'MD';
  document.getElementById('cfgLaptopPrefix').value = rule.laptopPrefix || 'ML';
  document.getElementById('cfgCompPadLen').value = String(rule.padLen || 4);
  document.getElementById('cfgDefaultInstCode').value = rule.defaultInstCode != null ? rule.defaultInstCode : '';
  document.getElementById('cfgCompUseYear').checked = rule.useYear !== false;
  document.getElementById('cfgInstCodeMap').value = rule.instCodeMap || '';
  updateCompRulePreview();

  document.getElementById('cfgReplaceYears').value = getReplaceYearsThreshold();
  var wWarnEl2 = document.getElementById('cfgWarrantyWarnDays'); if(wWarnEl2) wWarnEl2.value = getWarrantyWarnDays();
  var rOrgEl2 = document.getElementById('cfgReceiptOrgTitle'); if(rOrgEl2) rOrgEl2.value = TEXT_CONFIG.receiptOrgTitle || '';
  document.getElementById('cfgDefaultPage').value = TEXT_CONFIG.defaultPage || 'last';
  var cCfg = (TEXT_CONFIG && TEXT_CONFIG.collab) ? TEXT_CONFIG.collab : { softLock: true, autoMerge: true, lockTtlMin: 3 };
  var opEl = document.getElementById('cfgOperatorName');
  if(opEl && typeof getOperatorName === 'function') opEl.value = getOperatorName();
  var slEl = document.getElementById('cfgCollabSoftLock');
  if(slEl) slEl.checked = cCfg.softLock !== false;
  var amEl = document.getElementById('cfgCollabAutoMerge');
  if(amEl) amEl.checked = cCfg.autoMerge !== false;
  var ttlEl2 = document.getElementById('cfgCollabLockTtl');
  if(ttlEl2) ttlEl2.value = String(cCfg.lockTtlMin || 3);
  var fgEl = document.getElementById('cfgCsvFormulaGuard'); if(fgEl) fgEl.checked = TEXT_CONFIG.csvFormulaGuard !== false;
  var hsEl = document.getElementById('cfgAutoHistorySnapshot'); if(hsEl) hsEl.checked = TEXT_CONFIG.autoHistorySnapshot !== false;
  var hlEl = document.getElementById('cfgHistorySnapshotLimit'); if(hlEl) hlEl.value = String(TEXT_CONFIG.historySnapshotLimit || 10);
  var saEl = document.getElementById('cfgSharedAuditCsv'); if(saEl) saEl.checked = TEXT_CONFIG.sharedAuditCsv !== false;
  var fCfg = TEXT_CONFIG.financeConfig || DEFAULT_TEXT_CONFIG.financeConfig;
  var fyEl = document.getElementById('cfgFinanceYears'); if(fyEl) fyEl.value = String(fCfg.defaultYears || 3);
  var frEl = document.getElementById('cfgFinanceResidual'); if(frEl) frEl.value = String(fCfg.defaultResidualPct != null ? fCfg.defaultResidualPct : 5);
  syncAutoSaveUI();
  syncModuleSwitchCards();
  syncFeatureSwitchCards();
  if(typeof renderCustomFieldsSettings === 'function') renderCustomFieldsSettings();
  if(typeof renderLeaseTierSettings === 'function') renderLeaseTierSettings();
  if(typeof syncSettingsAppearanceChoices === 'function') syncSettingsAppearanceChoices();
}

function updateSettingsNavCount(){
  var el = document.getElementById('stNavModCount');
  if(el){
    var mods = Object.assign({home:true, asset:true, inventory:true, rack:true, drive:true, ops:false}, TEXT_CONFIG.modules || {});
    var feats = Object.assign(cloneDefaultConfig().features, TEXT_CONFIG.features || {});
    var onCnt = (mods.home?1:0) + (mods.asset?1:0) + ((mods.asset && mods.inventory)?1:0) + (mods.rack?1:0) + (mods.drive?1:0) + (mods.ops?1:0) + (mods.ipam?1:0)
      + (feats.receiptPrint?1:0) + (feats.offboardWizard?1:0) + (feats.warrantyBorrow?1:0) + (feats.labelQr?1:0) + (feats.savedViews?1:0) + (feats.auditLog?1:0) + (feats.leaseBilling?1:0) + (feats.financeDepreciation?1:0);
    el.textContent = onCnt + '/15';
  }
  var cfEl = document.getElementById('stNavCfCount');
  if(cfEl){
    var cfTotal = getCustomFields('asset').length + getCustomFields('rack').length;
    cfEl.textContent = String(cfTotal);
  }
}

function switchSettingsTab(tabKey){
  var key = tabKey || 'modules';
  document.querySelectorAll('.settings-nav-btn').forEach(function(btn){
    btn.classList.toggle('active', btn.getAttribute('data-st-tab') === key);
  });
  document.querySelectorAll('.settings-pane').forEach(function(pane){
    pane.classList.toggle('active', pane.id === ('stPane-' + key));
  });
  if(key === 'fields' && typeof renderCustomFieldsSettings === 'function') renderCustomFieldsSettings();
  if(key === 'lease' && typeof renderLeaseTierSettings === 'function') renderLeaseTierSettings();
  if(key === 'naming' && typeof updateCompRulePreview === 'function') updateCompRulePreview();
  if(key === 'appearance' && typeof syncSettingsAppearanceChoices === 'function') syncSettingsAppearanceChoices();
}

function syncSettingsAppearanceChoices(){
  var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  var isCompact = document.documentElement.getAttribute('data-density') === 'compact';
  var tl = document.getElementById('stThemeLight'), td = document.getElementById('stThemeDark');
  if(tl) tl.classList.toggle('active', !isDark);
  if(td) td.classList.toggle('active', isDark);
  var dn = document.getElementById('stDensityNormal'), dc = document.getElementById('stDensityCompact');
  if(dn) dn.classList.toggle('active', !isCompact);
  if(dc) dc.classList.toggle('active', isCompact);
  updateSettingsNavCount();
}

function setThemeExplicit(mode){
  var next = (mode === 'dark') ? 'dark' : 'light';
  if(typeof applyTheme === 'function') applyTheme(next);
  try{ localStorage.setItem('workbench_theme_v42', next); }catch(e){}
  syncSettingsAppearanceChoices();
  showToast(next === 'dark' ? '已切换为暗黑主题' : '已切换为浅色主题');
}

function setDensityExplicit(mode){
  var next = (mode === 'compact') ? 'compact' : 'normal';
  if(typeof applyTableDensity === 'function') applyTableDensity(next);
  try{ localStorage.setItem('workbench_density_v51', next); }catch(e){}
  syncSettingsAppearanceChoices();
  showToast(next === 'compact' ? '已切换为紧凑表格视图' : '已切换为标准舒适视图');
}

function buildAppConfigPayload(){
  var smbCfg = null;
  if(window.SMBBridge && typeof window.SMBBridge.getSettings==='function'){
    smbCfg = window.SMBBridge.getSettings();
  } else {
    try{ smbCfg = JSON.parse(localStorage.getItem('smb-permissions-settings-v52') || 'null'); }catch(e){}
  }
  return {
    version: 'v6.0.1',
    exportedAt: new Date().toISOString(),
    settings: TEXT_CONFIG,
    rackCabinets: rackCabinets,
    hiddenAssetCols: (typeof hiddenAssetCols!=='undefined' ? hiddenAssetCols : []),
    savedViews: (typeof loadCustomSavedViews==='function' ? loadCustomSavedViews() : []),
    smbSettings: smbCfg
  };
}
function exportAppConfig(){
  var payload = buildAppConfigPayload();
  var fname = '工作台配置_' + stamp() + '.json';
  download(fname, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  document.getElementById('settingsMsg').textContent = '已导出系统配置文件：' + fname + '（含标题、命名规则、模块开关、快捷视图与机柜结构）。';
  if(typeof recordAuditLog==='function') recordAuditLog('系统备份', '导出配置JSON', fname);
  showToast('已导出系统配置 JSON');
}

function clearLocalHandlesAndMemory(){
  showConfirmModal('确认清空本地文件与菜单记忆', '将清除浏览器记住的上次 CSV 文件授权、工作台目录句柄与上次停留页面记录（不会删除磁盘上的任何 CSV 文件或照片）。确定清空吗？', '确认清空记忆', function(){
    try{ localStorage.removeItem('workbench_last_nav_v35'); }catch(e){}
    if(window.indexedDB){
      openHandleDB().then(function(db){
        var tx = db.transaction('handles', 'readwrite');
        tx.objectStore('handles').clear();
        tx.oncomplete = function(){ try{ db.close(); }catch(e){} };
      }).catch(function(){});
    }
    var rBtn = document.getElementById('restoreWorkspaceBtn'); if(rBtn) rBtn.style.display='none';
    var lBtn = document.getElementById('loadLastBtn'); if(lBtn) lBtn.style.display='none';
    var dBtn = document.getElementById('driveLoadLastBtn'); if(dBtn) dBtn.style.display='none';
    var rkBtn = document.getElementById('rackLoadLastBtn'); if(rkBtn) rkBtn.style.display='none';
    document.getElementById('settingsMsg').textContent = '已清空本地文件句柄与菜单记忆，下次打开页面将从全新状态开始。';
    showToast('已清空本地文件与菜单记忆');
  }, true);
}

function resetAllSettings(){
  showConfirmModal('确认恢复默认设置', '确定要恢复默认的页面标题、计算机名生成规则、换机年限和模块显示设置吗？', '确认恢复默认', function(){
    TEXT_CONFIG = cloneDefaultConfig();
    try{
      localStorage.removeItem('workbench_app_cfg_v40');
      localStorage.removeItem('workbench_app_cfg_v38');
      localStorage.removeItem('workbench_text_cfg_v31');
      localStorage.removeItem('workbench_dict_opt_v3');
    }catch(e){}
    applyTextConfigToDOM();
    renderSettingsPage();
    renderList();
    renderRackAll();
    updateKpiDashboard();
    document.getElementById('settingsMsg').textContent = '已恢复全部默认系统设置。';
    showToast('已恢复默认设置');
  }, true);
}

document.getElementById('importConfigJson').addEventListener('change', function(e){
  var file = e.target.files[0]; if(!file) return;
  var rd = new FileReader();
  rd.onload = function(){
    try{
      var obj = JSON.parse(rd.result);
      if(!obj || typeof obj !== 'object' || (!obj.settings && !obj.rackCabinets)) throw new Error('invalid');
      showConfirmModal('确认导入系统配置', '检测到有效的工作台配置文件，确认覆盖当前的系统设置与机柜结构吗？', '确认导入配置', function(){
        if(obj.settings){
          delete obj.settings.footerText;
          delete obj.settings.mainTitle;
          delete obj.settings.verBadge;
          delete obj.settings.sideTitle;
          delete obj.settings.subTitle;
          var def = cloneDefaultConfig();
          TEXT_CONFIG = Object.assign(def, obj.settings);
          TEXT_CONFIG.modules = Object.assign(cloneDefaultConfig().modules, obj.settings.modules || {});
          TEXT_CONFIG.features = Object.assign(cloneDefaultConfig().features, obj.settings.features || {});
          TEXT_CONFIG.collab = Object.assign(cloneDefaultConfig().collab, obj.settings.collab || {});
          TEXT_CONFIG.compRule = Object.assign(cloneDefaultConfig().compRule, obj.settings.compRule || {});
          TEXT_CONFIG.customFields = {
            asset: Array.isArray(obj.settings.customFields && obj.settings.customFields.asset) ? obj.settings.customFields.asset : [],
            rack: Array.isArray(obj.settings.customFields && obj.settings.customFields.rack) ? obj.settings.customFields.rack : []
          };
          TEXT_CONFIG.fieldOverrides = {
            asset: (obj.settings.fieldOverrides && obj.settings.fieldOverrides.asset && typeof obj.settings.fieldOverrides.asset==='object') ? obj.settings.fieldOverrides.asset : {},
            rack: (obj.settings.fieldOverrides && obj.settings.fieldOverrides.rack && typeof obj.settings.fieldOverrides.rack==='object') ? obj.settings.fieldOverrides.rack : {}
          };
          var defLeaseImp = cloneDefaultConfig().leaseConfig;
          TEXT_CONFIG.leaseConfig = Object.assign(defLeaseImp, obj.settings.leaseConfig || {});
          TEXT_CONFIG.leaseConfig.calcRates = Object.assign(cloneDefaultConfig().leaseConfig.calcRates, (obj.settings.leaseConfig && obj.settings.leaseConfig.calcRates) || {});
          if(!Array.isArray(TEXT_CONFIG.leaseConfig.tiers)) TEXT_CONFIG.leaseConfig.tiers = JSON.parse(JSON.stringify(DEFAULT_LEASE_TIERS));
          try{ localStorage.setItem('workbench_app_cfg_v40', JSON.stringify(TEXT_CONFIG)); }catch(err){}
        }
        if(Array.isArray(obj.rackCabinets) && obj.rackCabinets.length){
          rackCabinets = obj.rackCabinets;
          saveCabinetsToStorage();
        }
        if(Array.isArray(obj.hiddenAssetCols) && typeof setHiddenAssetCols==='function'){
          setHiddenAssetCols(obj.hiddenAssetCols);
        }
        if(Array.isArray(obj.savedViews) && typeof saveCustomSavedViews==='function'){
          saveCustomSavedViews(obj.savedViews);
        }
        if(obj.smbSettings && typeof obj.smbSettings==='object' && window.SMBBridge && typeof window.SMBBridge.applySettings==='function'){
          window.SMBBridge.applySettings(obj.smbSettings);
        }
        applyTextConfigToDOM();
        renderSettingsPage();
        renderList();
        renderRackAll();
        updateKpiDashboard();
        document.getElementById('settingsMsg').textContent = '✓ 已成功导入系统配置与机柜结构并生效。';
        showToast('已导入系统配置');
      }, false);
    }catch(err){
      document.getElementById('settingsMsg').textContent = '配置文件格式不正确，请选择本工作台导出的「工作台配置_xxx.json」。';
    }
  };
  rd.readAsText(file, 'utf-8');
  e.target.value = '';
});

loadCabinetsFromStorage();
loadAppSettings();
fillSelects();
renderList();
renderRackAll();
try{ loadStoredRackHandle(false); }catch(e){}
updateKpiDashboard();

function loadDemoRackData(){
  function doLoad(){
    rackData = DEFAULT_RACK_DATA.map(function(x){ return Object.assign({}, x); });
    rackCabinets = JSON.parse(JSON.stringify(DEFAULT_RACK_CABINETS));
    rackLoadedFromFile = false;
    selectedRackNo = 6;
    currentRackView = '机柜一';
    renderRackAll();
    showToast('已载入 11 台示例机房设备');
  }
  if(!rackData.length){ doLoad(); return; }
  showConfirmModal('确认载入示例机柜数据', '确定载入 11 台示例机柜设备（含机柜一 6U 交换机）吗？当前未保存的机房表数据将被替换。', '确认载入示例', doLoad, true);
}
function clearAllRackData(){
  if(!rackData.length) return;
  showConfirmModal('确认清空机房设备表', '确定清空当前机房表中的全部 '+rackData.length+' 台设备，从零开始录入或打开正式 CSV 吗？', '确认清空', function(){
    pushUndo('rack', '清空机房表数据');
    rackData = [];
    rackLoadedFromFile = false;
    selectedRackNo = 0;
    renderRackAll();
    markRackDirty('已清空机房表数据，您现在可以上架真实机房设备或点「打开机房 CSV」。');
    showToast('已清空机房表数据');
  }, true);
}
window.addEventListener('keydown', function(e){
  if((e.ctrlKey || e.metaKey) && (e.key==='s' || e.key==='S')){
    e.preventDefault();
    var tList = document.getElementById('tab-list');
    var tAdd = document.getElementById('tab-add');
    var tRack = document.getElementById('tab-rack');
    var tDrive = document.getElementById('tab-drive');
    var tOps = document.getElementById('tab-ops');
    var tSet = document.getElementById('tab-settings');
    if((tList && tList.style.display!=='none') || (tAdd && tAdd.style.display!=='none')){
      saveToCsvFile();
    } else if(tRack && tRack.style.display!=='none'){
      saveRackToCsv();
    } else if(tDrive && tDrive.style.display!=='none'){
      saveDriveToCsv();
    } else if(tOps && tOps.style.display!=='none'){
      if(typeof saveOpsToCsv==='function') saveOpsToCsv();
    } else if(tSet && tSet.style.display!=='none'){
      saveTextConfig();
      showToast('已保存系统设置');
    }
  }
});

/* ===== v3.5 最终定稿版：一键挂载工作台文件夹 + 资产/公共盘严格解耦操作 + 计算机名自动编号 + / 键扫码快搜 ===== */

// 1. 一键挂载工作台文件夹（同时自动识别并加载资产CSV、机房CSV、公共盘CSV及附件目录）
async function saveWorkspaceDirToDB(handle){
  if(!handle || !window.indexedDB) return;
  try{
    var db = await openHandleDB();
    var tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'workspaceDir');
    tx.oncomplete = function(){ try{ db.close(); }catch(e){} };
  }catch(e){}
}
function pickBestCsvCandidate(entries){
  if(!entries || !entries.length) return null;
  var clean = entries.filter(function(e){
    return !/(模板|备份|backup|bak|盘点结果|导出)/i.test(e.name);
  });
  var pool = clean.length ? clean : entries;
  pool.sort(function(a, b){
    var aDemo = /演示|demo|示例/i.test(a.name) ? 1 : 0;
    var bDemo = /演示|demo|示例/i.test(b.name) ? 1 : 0;
    if(aDemo !== bDemo) return aDemo - bDemo;
    return a.name.length - b.name.length;
  });
  return pool[0];
}
async function scanAndLoadWorkspaceHandle(wsHandle){
  if(!wsHandle) return;
  dirHandle = wsHandle;
  saveDirHandleToDB(wsHandle);
  saveWorkspaceDirToDB(wsHandle);
  var mods = Object.assign({home:true, asset:true, inventory:true, rack:true, drive:true, ops:false, ipam:false}, (TEXT_CONFIG && TEXT_CONFIG.modules) || {});
  var assetCands = [], driveCands = [], rackCands = [], opsCands = [], ipamCands = [];
  var loadedParts = [];
  try{
    var iter = wsHandle.values();
    while(true){
      var res = await iter.next();
      if(res.done) break;
      var entry = res.value;
      if(!entry || entry.kind!=='file' || !/\.csv$/i.test(entry.name)) continue;
      var n = entry.name;
      if(n.indexOf('资产')>=0) assetCands.push(entry);
      else if(n.indexOf('公共盘')>=0) driveCands.push(entry);
      else if(n.indexOf('机房')>=0 || n.indexOf('机柜')>=0) rackCands.push(entry);
      else if(n.indexOf('软件')>=0 || n.indexOf('证书')>=0 || n.indexOf('耗材')>=0) opsCands.push(entry);
      else if(/ipam|网段|ip地址/i.test(n)) ipamCands.push(entry);
    }
    var bestAsset = mods.asset ? pickBestCsvCandidate(assetCands) : null;
    var bestDrive = mods.drive ? pickBestCsvCandidate(driveCands) : null;
    var bestRack  = mods.rack  ? pickBestCsvCandidate(rackCands)  : null;
    var bestOps   = mods.ops   ? pickBestCsvCandidate(opsCands)   : null;
    var bestIpam  = mods.ipam  ? pickBestCsvCandidate(ipamCands)  : null;
    if(bestAsset){
      fileHandle = bestAsset;
      saveHandleToDB(bestAsset);
      var f1 = await bestAsset.getFile();
      fileLastMod.asset = f1.lastModified || 0;
      var t1 = await readCsvAutoEncoding(f1);
      loadCsvText(t1, bestAsset.name);
      loadedParts.push('资产:' + bestAsset.name + '('+data.length+'条)');
    }
    if(bestDrive){
      driveFileHandle = bestDrive;
      saveDriveHandleToDB(bestDrive);
      var f2 = await bestDrive.getFile();
      fileLastMod.drive = f2.lastModified || 0;
      var t2 = await readCsvAutoEncoding(f2);
      loadDriveCsvText(t2, bestDrive.name);
      loadedParts.push('公共盘:' + bestDrive.name + '('+driveData.length+'条)');
    }
    if(bestRack){
      rackFileHandle = bestRack;
      saveRackHandleToDB(bestRack);
      var f3 = await bestRack.getFile();
      fileLastMod.rack = f3.lastModified || 0;
      var t3 = await readCsvAutoEncoding(f3);
      loadRackCsvText(t3, bestRack.name);
      loadedParts.push('机房:' + bestRack.name + '('+rackData.length+'台)');
    }
    if(bestOps && typeof loadOpsCsvText==='function'){
      opsFileHandle = bestOps;
      var f4 = await bestOps.getFile();
      fileLastMod.ops = f4.lastModified || 0;
      var t4 = await readCsvAutoEncoding(f4);
      loadOpsCsvText(t4, bestOps.name);
      loadedParts.push('软件耗材:' + bestOps.name + '('+opsData.length+'条)');
    }
    if(bestIpam && typeof loadIpamCsvText==='function'){
      ipamFileHandle = bestIpam;
      var f5 = await bestIpam.getFile();
      fileLastMod.ipam = f5.lastModified || 0;
      var t5 = await readCsvAutoEncoding(f5);
      loadIpamCsvText(t5, bestIpam.name);
      loadedParts.push('IP地址池:' + bestIpam.name + '('+ipamData.length+'条)');
    }
  }catch(e){}
  try{ if(mods.asset) await scanAttachCounts(); }catch(e){}
  try{ if(typeof refreshCollabLockState === 'function') await refreshCollabLockState(true); }catch(e){}
  try{ if(typeof startCollabPolling === 'function') startCollabPolling(); }catch(e){}
  var rBtn = document.getElementById('restoreWorkspaceBtn');
  if(rBtn) rBtn.style.display = 'none';
  navAction(resolveStartupNav());
  var summaryMsg = loadedParts.length ? ('已挂载文件夹「'+wsHandle.name+'」：'+loadedParts.join('、')) : ('已授权文件夹「'+wsHandle.name+'」（未找到已启用模块对应的 CSV 文件）');
  showToast(summaryMsg);
}
async function mountWorkspaceDir(){
  if(!window.showDirectoryPicker){
    showToast('当前浏览器不支持文件夹直接挂载，请用 Chrome 或 Edge 打开');
    return;
  }
  try{
    var picked = await window.showDirectoryPicker({mode:'readwrite'});
    await scanAndLoadWorkspaceHandle(picked);
  }catch(e){
    if(e && e.name==='AbortError') return;
    showToast('挂载文件夹失败：' + (e && e.message ? e.message : '请不要直接选择系统受保护根目录，建议将工作台放在普通子文件夹中'));
  }
}
async function restoreWorkspaceDir(userGesture){
  if(!window.showDirectoryPicker || !window.indexedDB) return;
  try{
    var db = await openHandleDB();
    var wsHandle = await new Promise(function(resolve, reject){
      var tx = db.transaction('handles', 'readonly');
      var req = tx.objectStore('handles').get('workspaceDir');
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error); };
    });
    try{ db.close(); }catch(e){}
    if(!wsHandle) return;
    var perm = 'prompt';
    try{ perm = await wsHandle.queryPermission({mode:'readwrite'}); }catch(e){}
    if(perm==='granted'){
      await scanAndLoadWorkspaceHandle(wsHandle);
    } else {
      var rBtn = document.getElementById('restoreWorkspaceBtn');
      if(rBtn) rBtn.style.display = '';
      if(userGesture){
        var p2 = await wsHandle.requestPermission({mode:'readwrite'});
        if(p2==='granted'){
          await scanAndLoadWorkspaceHandle(wsHandle);
        }
      }
    }
  }catch(e){}
}

// 2. 计算机名按「系统设置」中的自定义规则自动编号
function autoGenCompName(){
  var cat = resolveSel('inCat','newInCat','类别') || document.getElementById('inCat').value || '主机';
  if(cat==='显示器'){
    document.getElementById('formMsg').textContent = '显示器无需配置计算机名';
    return;
  }
  var inst = resolveSel('inInst','newInInst','机构') || document.getElementById('inInst').value || '';
  var dateStr = document.getElementById('inDate').value.trim();
  var info = resolveCompPrefixFromRule(cat, inst, dateStr);
  var prefix = info.prefix;
  var padLen = info.padLen;
  var maxNum = 0;
  (data||[]).forEach(function(r){
    var c = String(r['计算机名']||'').trim().toUpperCase();
    if(c.indexOf(prefix)===0){
      var tail = c.slice(prefix.length);
      if(/^\d+$/.test(tail)){
        var n = parseInt(tail, 10);
        if(n > maxNum){ maxNum = n; padLen = Math.max(padLen, tail.length); }
      }
    }
  });
  var nextNum = maxNum + 1;
  var nextCode = prefix + String(nextNum).padStart(padLen, '0');
  document.getElementById('inComp').value = nextCode;
  document.getElementById('formMsg').textContent = '已按系统设置规则生成计算机名：' + nextCode;
  showToast('已生成计算机名：' + nextCode);
}

// 3. 快速切换人机配比与冲突核查
function quickToggleAuditFilter(){
  var adv = document.getElementById('assetAdvFilters');
  var btn = document.getElementById('btnToggleAdvFilter');
  if(adv && !adv.classList.contains('open')){
    adv.classList.add('open');
    if(btn) btn.textContent = '收起更多 ▴';
  }
  var sel = document.getElementById('fAuditMode');
  if(!sel) return;
  var modes = ['', 'host_no_mon', 'mon_no_host', 'multi_host', 'blank_user', 'dup_comp'];
  var idx = modes.indexOf(sel.value);
  sel.value = modes[(idx + 1) % modes.length];
  renderList();
  var labelText = sel.options[sel.selectedIndex].text;
  document.getElementById('listMsg').textContent = '当前核查模式：' + labelText + '（共筛出 ' + filtered.length + ' 条）';
  showToast(labelText + '：' + filtered.length + ' 条');
}

// 4. 终端资产专属：资产核实回复摘要（仅包含终端资产信息，绝不带入公共盘信息）
function buildAssetUserSummaryText(userName){
  var myAssets = (data||[]).filter(function(r){ return (r['使用人']||'').trim()===userName && r['状态']!=='退域'; });
  var accts = [], insts = [];
  myAssets.forEach(function(r){
    var a = (r['域账号']||'').trim(); if(a && accts.indexOf(a)<0) accts.push(a);
    var ins = (r['机构']||'').trim(); if(ins && insts.indexOf(ins)<0) insts.push(ins);
  });
  var lines = [];
  lines.push('【使用人】' + userName + (accts.length ? ' ('+accts.join('/')+')' : '') + (insts.length ? ' · '+insts.join('/') : ''));
  if(myAssets.length){
    var devParts = myAssets.map(function(r){
      return r['类别'] + '：' + formatBrandModel(r['品牌'], r['型号']) + ' (SN: ' + r['SN号'] + (r['计算机名'] ? ' / 计算机名: '+r['计算机名'] : '') + ')';
    });
    lines.push('【名下资产】' + devParts.join('；'));
  } else {
    lines.push('【名下资产】暂无在册终端设备');
  }
  return lines.join('\r\n');
}
function copyAssetUserSummary(userName){
  var txt = buildAssetUserSummaryText(userName);
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ showToast('已复制「'+userName+'」资产核实回复摘要'); }, function(){ fallbackCopy(txt); showToast('已复制「'+userName+'」资产核实回复摘要'); });
  } else {
    fallbackCopy(txt);
    showToast('已复制「'+userName+'」资产核实回复摘要');
  }
}
function copyRowSummary(no){
  var r = (data||[]).find(function(x){ return Number(x['序号'])===Number(no); });
  if(!r) return;
  var u = (r['使用人']||'').trim();
  if(u){
    copyAssetUserSummary(u);
    return;
  }
  var txt = '【设备信息】' + (r['类别']||'') + ' · ' + (r['品牌']||'') + ' ' + (r['型号']||'')
    + ' | SN: ' + (r['SN号']||'无')
    + (r['计算机名'] ? ' | 计算机名: ' + r['计算机名'] : '')
    + ' | 状态: ' + (r['状态']||'—')
    + ' | 机构: ' + (r['机构']||'—');
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ showToast('已复制设备摘要：'+r['SN号']); }, function(){ fallbackCopy(txt); showToast('已复制设备摘要：'+r['SN号']); });
  } else {
    fallbackCopy(txt);
    showToast('已复制设备摘要：'+r['SN号']);
  }
}

// 5. 终端资产专属：一键退库 & 单台退库（统一弹窗二次确认 + 流水写入「流转记录」，保留手动备注）
function returnAssetUserAll(userName){
  if(!userName) return;
  var myAssets = (data||[]).filter(function(r){ return (r['使用人']||'').trim()===userName; });
  if(!myAssets.length){
    showToast('该人员名下已无关联终端设备');
    return;
  }
  showConfirmModal('确认一键退库', '确定将「'+userName+'」名下全部 '+myAssets.length+' 台终端设备清空使用人并改为「闲置」吗？退库流水将自动记录在「流转记录」列，不会覆盖您的手动备注。', '确认全部退库', function(){
    var now = new Date();
    var todayStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
    pushUndo('asset', '一键退库「'+userName+'」');
    var assetChanged = 0;
    (data||[]).forEach(function(r){
      if((r['使用人']||'').trim()===userName){
        appendHistoryLog(r, todayStr + ' ' + userName + '退库');
        r['使用人'] = '';
        r['状态'] = '闲置';
        assetChanged++;
      }
    });
    if(assetChanged > 0){
      fillSelects();
      renderList();
      markDirty('已办理「'+userName+'」名下 '+assetChanged+' 台设备退库改闲置（已记入流转记录），请记得点「保存到 Excel 数据」（或按 Ctrl+S）写回 CSV。');
      afterAssetMutated('', true);
    }
    openAssetUserProfile(userName);
    var msgEl2 = document.getElementById('userProfileMsg');
    if(msgEl2){
      msgEl2.style.color = '#389e0d';
      msgEl2.textContent = '✓ 已完成「'+userName+'」名下 '+assetChanged+' 台设备一键退库（已写入流转记录），请记得保存资产 CSV。';
    }
    showToast('已完成「'+userName+'」名下 '+assetChanged+' 台设备退库');
  }, true);
}

function returnSingleAsset(no, userName){
  var r = (data||[]).find(function(x){ return Number(x['序号'])===Number(no); });
  if(!r) return;
  var label = formatBrandModel(r['品牌'], r['型号']) + '（SN: ' + (r['SN号']||'无') + '）';
  showConfirmModal('确认单台退库', '确定将「'+(userName||r['使用人']||'')+'」名下的序号 '+no+' 设备 '+label+' 退库并改为「闲置」吗？退库流水将写入「流转记录」，手动备注保持不变。', '确认单台退库', function(){
    var now = new Date();
    var todayStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
    pushUndo('asset', '单台退库序号 '+no);
    var oldU = (r['使用人']||'').trim() || userName || '';
    if(oldU){
      appendHistoryLog(r, todayStr + ' ' + oldU + '退库');
    }
    r['使用人'] = '';
    r['状态'] = '闲置';
    fillSelects();
    renderList();
    markDirty('已将序号 '+no+'（'+r['SN号']+'）退库改闲置（已记入流转记录），请记得保存资产 CSV。');
    afterAssetMutated('', true);
    if(userName) openAssetUserProfile(userName);
    showToast('已退库：'+r['SN号']);
  }, true);
}

// 6. 公共盘权限专属：删除权限 & 单盘移除（统一弹窗二次确认，仅操作公共盘表 driveData）
function deleteDriveUserAll(userName){
  if(!userName) return;
  var myDrives = (driveData||[]).filter(function(r){ return (r['使用人']||'').trim()===userName; });
  if(!myDrives.length){
    showToast('该人员已无公共盘授权记录');
    return;
  }
  showConfirmModal('确认删除全部公共盘权限', '确定移除「'+userName+'」在全部 '+myDrives.length+' 个公共盘中的授权记录吗？（仅操作公共盘表，不会影响终端资产）', '确认全部删除', function(){
    pushUndo('drive', '删除「'+userName+'」全部公共盘权限');
    var beforeLen = (driveData||[]).length;
    driveData = (driveData||[]).filter(function(r){ return (r['使用人']||'').trim()!==userName; });
    var removed = beforeLen - driveData.length;
    if(removed > 0){
      fillDriveSelects();
      renderDriveList();
      markDriveDirty('已删除「'+userName+'」的全部 '+removed+' 条公共盘权限，请记得点「保存到公共盘数据」（或按 Ctrl+S）写回 CSV。');
    }
    openDriveUserProfile(userName);
    var msgEl2 = document.getElementById('userProfileMsg');
    if(msgEl2){
      msgEl2.style.color = '#389e0d';
      msgEl2.textContent = '✓ 已删除「'+userName+'」的全部 '+removed+' 条公共盘权限！请记得保存公共盘 CSV。';
    }
    showToast('已删除「'+userName+'」的 '+removed+' 条公共盘权限');
  }, true);
}

function deleteSingleDrivePermission(idx, userName){
  if(!driveData || idx<0 || idx>=driveData.length) return;
  var dName = driveData[idx]['公共盘名称']||'';
  showConfirmModal('确认移除此盘权限', '确定移除「'+userName+'」在公共盘「'+dName+'」中的访问权限吗？', '确认移除', function(){
    if(!driveData || idx<0 || idx>=driveData.length) return;
    pushUndo('drive', '移除「'+userName+'」在「'+dName+'」的权限');
    driveData.splice(idx, 1);
    fillDriveSelects();
    renderDriveList();
    markDriveDirty('已移除「'+userName+'」在「'+dName+'」的权限，请记得保存公共盘 CSV。');
    if(userName) openDriveUserProfile(userName);
    showToast('已移除「'+dName+'」权限');
  }, true);
}

// 8. 记住上次停留的菜单 & 键盘 / 键快速聚焦搜索框 & Esc 关闭弹窗
var _origNavAction = navAction;
navAction = function(action){
  var tAdd = document.getElementById('tab-add');
  if(_assetFormDirty && tAdd && tAdd.style.display !== 'none' && action !== 'asset-add'){
    showConfirmModal('表单有尚未保存的内容', '「新增/修改」页面中存在未保存的填写内容，确定离开并丢弃当前表单内容吗？', '放弃并离开', function(){
      _assetFormDirty = false;
      _origNavAction(action);
      if(['home','asset-list','asset-inventory','rack-list','drive-list','drive-smb','lease-list','ops-list','manage','settings'].indexOf(action)>=0){
        try{ localStorage.setItem('workbench_last_nav_v35', action); }catch(e){}
      }
    }, true);
    return;
  }
  _origNavAction(action);
  if(['home','asset-list','asset-inventory','rack-list','drive-list','drive-smb','lease-list','ops-list','manage','settings'].indexOf(action)>=0){
    try{ localStorage.setItem('workbench_last_nav_v35', action); }catch(e){}
  }
};

window.addEventListener('keydown', function(e){
  var tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
  var inInput = (tag==='INPUT' || tag==='TEXTAREA' || tag==='SELECT' || (e.target && e.target.isContentEditable));
  if((e.ctrlKey || e.metaKey) && (e.key==='k' || e.key==='K')){
    e.preventDefault();
    if(typeof toggleCommandPalette === 'function') toggleCommandPalette();
    return;
  }
  if(!inInput && e.key==='/'){
    var tList = document.getElementById('tab-list');
    var tRack = document.getElementById('tab-rack');
    var tDrive = document.getElementById('tab-drive');
    var targetInp = null;
    if(tList && tList.style.display!=='none') targetInp = document.getElementById('fQuickKw');
    else if(tRack && tRack.style.display!=='none') targetInp = document.getElementById('fRackKw');
    else if(tDrive && tDrive.style.display!=='none') targetInp = document.getElementById('fDriveKw');
    else if(document.getElementById('tab-ops') && document.getElementById('tab-ops').style.display!=='none') targetInp = document.getElementById('fOpsKw');
    else if(document.getElementById('tab-inventory') && document.getElementById('tab-inventory').style.display!=='none') targetInp = document.getElementById('invQuickVerify');
    if(targetInp){
      e.preventDefault();
      targetInp.focus();
      targetInp.select();
      showToast('已聚焦当前页搜索框（按 Ctrl+K 可打开全局速查）');
    } else if(typeof openCommandPalette === 'function'){
      e.preventDefault();
      openCommandPalette();
    }
  }
  if(!inInput && (e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key==='z' || e.key==='Z')){
    var tListZ = document.getElementById('tab-list');
    var tRackZ = document.getElementById('tab-rack');
    var tDriveZ = document.getElementById('tab-drive');
    if(tListZ && tListZ.style.display!=='none'){ e.preventDefault(); performUndo('asset'); }
    else if(tRackZ && tRackZ.style.display!=='none'){ e.preventDefault(); performUndo('rack'); }
    else if(tDriveZ && tDriveZ.style.display!=='none'){ e.preventDefault(); performUndo('drive'); }
    else if(document.getElementById('tab-ops') && document.getElementById('tab-ops').style.display!=='none' && typeof performOpsUndo==='function'){ e.preventDefault(); performOpsUndo(); }
  }
  if(e.key==='Escape'){
    var lbOpen = document.getElementById('photoLightboxOverlay');
    if(lbOpen && lbOpen.classList.contains('open')){
      closePhotoLightbox();
      return;
    }
    hideConfirmModal();
    hideUserProfile();
    hideSaveModal();
    if(typeof closeCommandPalette === 'function') closeCommandPalette();
    if(typeof closeLabelPrintModal === 'function') closeLabelPrintModal();
    if(typeof closeReceiptModal === 'function') closeReceiptModal();
    if(typeof closeOffboardModal === 'function') closeOffboardModal();
    if(typeof closeCsvImportPreview === 'function') closeCsvImportPreview();
    if(typeof closeUsageNoticeModal === 'function') closeUsageNoticeModal();
    if(typeof closeAboutModal === 'function') closeAboutModal();
    if(typeof closeQuickEditDrawer === 'function') closeQuickEditDrawer();
    if(typeof closeCabinetRenameModal === 'function') closeCabinetRenameModal();
    if(typeof closeReturnLeaseModal === 'function') closeReturnLeaseModal();
    if(typeof closeExcelPasteImportModal === 'function') closeExcelPasteImportModal();
    if(typeof closeBatchSnModal === 'function') closeBatchSnModal();
    if(typeof closeOpsEditModal === 'function') closeOpsEditModal();
    if(typeof closeAuditLogModal === 'function') closeAuditLogModal();
    if(typeof closeCollabCenterModal === 'function') closeCollabCenterModal();
    if(typeof closeOperatorPromptModal === 'function') closeOperatorPromptModal(true);
    if(typeof cancelMergeConflictModal === 'function') cancelMergeConflictModal();
    if(typeof closeOnboardModal === 'function') closeOnboardModal();
    if(typeof closeSwapTransferModal === 'function') closeSwapTransferModal();
    if(typeof closeDonateQrZoom === 'function') closeDonateQrZoom();
  }
  var lbEl = document.getElementById('photoLightboxOverlay');
  if(lbEl && lbEl.classList.contains('open') && !inInput){
    if(e.key === 'ArrowLeft'){ e.preventDefault(); stepPhotoLightbox(-1); }
    else if(e.key === 'ArrowRight'){ e.preventDefault(); stepPhotoLightbox(1); }
    else if(e.key === 'r' || e.key === 'R'){ e.preventDefault(); rotatePhotoLightbox(90); }
  }
});

function resolveStartupNav(){
  var pref = (TEXT_CONFIG && TEXT_CONFIG.defaultPage) ? TEXT_CONFIG.defaultPage : 'last';
  var target = pref;
  if(pref === 'last'){
    try{ target = localStorage.getItem('workbench_last_nav_v35') || 'asset-list'; }catch(e){ target = 'asset-list'; }
  }
  if(!isNavAllowed(target)) target = getFirstEnabledPage();
  return target;
}
try{ restoreWorkspaceDir(false); }catch(e){}
try{ navAction(resolveStartupNav()); }catch(e){}


