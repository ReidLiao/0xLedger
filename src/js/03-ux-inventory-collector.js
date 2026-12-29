/* =====================================================================
   v3.9 精品增强模块：
   1. 10 步轻量撤销栈（Ctrl+Z） + 未保存草稿防丢失
   2. 筛选条件标签条（Filter Chips） + 高级条件计数徽章
   3. 表格列显隐自定义（适配 13~14 寸小屏）
   4. 连扫批量入库回车监听
   5. 机柜设备快速上移/下移 1U + 机柜立面图高清 PNG 导出
   6. 一键打印 A4「资产领用 / 退库确认单」 + 正式打印表头
   ===================================================================== */

// --- 1. 10 步撤销栈（Ctrl + Z） ---
var UNDO_MAX = 10;
var _undoStack = { asset: [], rack: [], drive: [] };

function pushUndo(mod, label){
  try{
    var src = mod==='asset' ? data : (mod==='rack' ? rackData : driveData);
    var snap = JSON.parse(JSON.stringify(src || []));
    _undoStack[mod].push({ label: label || '上一步修改', rows: snap });
    if(_undoStack[mod].length > UNDO_MAX) _undoStack[mod].shift();
    updateUndoButtons();
  }catch(e){}
}

function updateUndoButtons(){
  var map = [
    {mod:'asset', id:'btnUndoAsset'},
    {mod:'rack',  id:'btnUndoRack'},
    {mod:'drive', id:'btnUndoDrive'}
  ];
  map.forEach(function(item){
    var btn = document.getElementById(item.id);
    if(!btn) return;
    var stack = _undoStack[item.mod] || [];
    btn.disabled = stack.length === 0;
    if(stack.length){
      var top = stack[stack.length - 1];
      btn.textContent = '撤销 (' + stack.length + ')';
      btn.title = '撤销「' + top.label + '」（快捷键 Ctrl+Z）';
    } else {
      btn.textContent = '撤销';
      btn.title = '暂无可撤销的修改（快捷键 Ctrl+Z）';
    }
  });
}

function performUndo(mod){
  var stack = _undoStack[mod];
  if(!stack || !stack.length){
    showToast('当前没有可撤销的操作');
    return;
  }
  var snap = stack.pop();
  if(mod === 'asset'){
    data = snap.rows;
    fillSelects();
    renderList();
    markDirty('已撤销「' + snap.label + '」，请记得保存 CSV。');
  } else if(mod === 'rack'){
    rackData = snap.rows;
    renderRackAll();
    markRackDirty('已撤销「' + snap.label + '」，请记得保存机房 CSV。');
  } else if(mod === 'drive'){
    driveData = snap.rows;
    fillDriveSelects();
    renderDriveList();
    markDriveDirty('已撤销「' + snap.label + '」，请记得保存公共盘 CSV。');
  }
  updateUndoButtons();
  showToast('已撤销：' + snap.label);
}

// --- 2. 未保存草稿防丢失（自动缓存 + 重开恢复提醒） ---
var _draftTimers = {};
function draftStorageKey(mod){ return 'workbench_draft_v39_' + mod; }

function scheduleDraftSave(mod){
  if(_draftTimers[mod]) clearTimeout(_draftTimers[mod]);
  _draftTimers[mod] = setTimeout(function(){
    try{
      var rows = mod==='asset' ? data : (mod==='rack' ? rackData : (mod==='drive' ? driveData : (typeof opsData!=='undefined' ? opsData : [])));
      var fname = mod==='asset' ? fileName : (mod==='rack' ? rackFileName : (mod==='drive' ? driveFileName : (typeof opsFileName!=='undefined' ? opsFileName : '软件证书与耗材.csv')));
      var now = new Date();
      var hhmm = String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
      var payload = { ts: Date.now(), timeStr: hhmm, fileName: fname, rows: rows || [] };
      localStorage.setItem(draftStorageKey(mod), JSON.stringify(payload));
    }catch(e){}
  }, 300);
}

function clearSavedDraft(mod){
  if(_draftTimers[mod]){ clearTimeout(_draftTimers[mod]); delete _draftTimers[mod]; }
  try{ localStorage.removeItem(draftStorageKey(mod)); }catch(e){}
  checkSavedDraftsBanner();
}

function checkSavedDraftsBanner(){
  var bar = document.getElementById('draftRecoveryBar');
  var txt = document.getElementById('draftRecoveryText');
  if(!bar || !txt) return;
  var found = [];
  [['asset','终端资产'],['rack','机房设备'],['drive','公共盘'],['ops','软件证书与耗材']].forEach(function(pair){
    try{
      var raw = localStorage.getItem(draftStorageKey(pair[0]));
      if(!raw) return;
      var obj = JSON.parse(raw);
      if(obj && Array.isArray(obj.rows) && obj.rows.length){
        found.push(pair[1] + ' ' + obj.rows.length + ' 条（' + (obj.timeStr || '') + '）');
      }
    }catch(e){}
  });
  if(found.length){
    txt.innerHTML = '<b>检测到上次未保存的本地草稿：</b>' + esc(found.join('、')) + '。如上次浏览器意外关闭，可一键恢复。';
    bar.style.display = 'flex';
  } else {
    bar.style.display = 'none';
  }
}

function restoreSavedDrafts(){
  var restored = [];
  try{
    var aRaw = localStorage.getItem(draftStorageKey('asset'));
    if(aRaw){
      var aObj = JSON.parse(aRaw);
      if(aObj && Array.isArray(aObj.rows) && aObj.rows.length){
        data = aObj.rows;
        if(aObj.fileName) fileName = aObj.fileName;
        fillSelects(); renderList(); markDirty();
        restored.push('终端资产(' + data.length + '条)');
      }
    }
    var rRaw = localStorage.getItem(draftStorageKey('rack'));
    if(rRaw){
      var rObj = JSON.parse(rRaw);
      if(rObj && Array.isArray(rObj.rows) && rObj.rows.length){
        rackData = rObj.rows;
        if(rObj.fileName) rackFileName = rObj.fileName;
        renderRackAll(); markRackDirty('', true);
        restored.push('机房(' + rackData.length + '台)');
      }
    }
    var dRaw = localStorage.getItem(draftStorageKey('drive'));
    if(dRaw){
      var dObj = JSON.parse(dRaw);
      if(dObj && Array.isArray(dObj.rows) && dObj.rows.length){
        driveData = dObj.rows;
        if(dObj.fileName) driveFileName = dObj.fileName;
        fillDriveSelects(); renderDriveList(); markDriveDirty('', true);
        restored.push('公共盘(' + driveData.length + '条)');
      }
    }
    var oRaw = localStorage.getItem(draftStorageKey('ops'));
    if(oRaw && typeof renderOpsList === 'function'){
      var oObj = JSON.parse(oRaw);
      if(oObj && Array.isArray(oObj.rows) && oObj.rows.length){
        opsData = oObj.rows;
        if(oObj.fileName) opsFileName = oObj.fileName;
        renderOpsList(); markOpsDirty('', true);
        restored.push('软件耗材(' + opsData.length + '条)');
      }
    }
  }catch(e){}
  var bar = document.getElementById('draftRecoveryBar');
  if(bar) bar.style.display = 'none';
  updateHeaderPills();
  if(restored.length){
    showToast('已恢复草稿：' + restored.join('、') + '，核对无误请按 Ctrl+S 保存');
  }
}

function discardSavedDrafts(){
  ['asset','rack','drive','ops'].forEach(function(m){
    try{ localStorage.removeItem(draftStorageKey(m)); }catch(e){}
  });
  var bar = document.getElementById('draftRecoveryBar');
  if(bar) bar.style.display = 'none';
  showToast('已清除未保存的本地草稿');
}

// --- 3. 筛选条件标签条（Filter Chips） ---
var AUDIT_LABELS = {
  host_no_mon: '有主机无显示器',
  mon_no_host: '仅有显示器无主机',
  multi_host:  '一人多台在用主机',
  blank_user:  '非闲置但使用人为空',
  dup_comp:    '计算机名重复冲突',
  dup_sn:      'SN号重复冲突',
  warranty_expired: '保修已过期',
  warranty_soon: '保修即将到期',
  borrow_overdue: '借用逾期/临期',
  lease_expired: '租期已到期（未退租）',
  lease_soon: '租期即将到期'
};

function clearSingleAssetFilter(elId){
  var el = document.getElementById(elId);
  if(el) el.value = '';
  if(elId === 'fCat') updateModelOptions();
  renderList();
}

function renderAssetFilterChips(){
  var box = document.getElementById('assetFilterChips');
  if(!box) return;
  var defs = [
    {id:'fQuickKw',   label:'检索', adv:false},
    {id:'fCat',       label:getFieldLabel('asset','类别'), adv:false},
    {id:'fInst',      label:getFieldLabel('asset','机构'), adv:false},
    {id:'fStatus',    label:getFieldLabel('asset','状态'), adv:false},
    {id:'fUser',      label:getFieldLabel('asset','使用人'), adv:false},
    {id:'fBrand',     label:getFieldLabel('asset','品牌'), adv:true},
    {id:'fModel',     label:getFieldLabel('asset','型号'), adv:true},
    {id:'fSys',       label:getFieldLabel('asset','系统'), adv:true},
    {id:'fVer',       label:getFieldLabel('asset','版本'), adv:true},
    {id:'fYear',      label:getFieldLabel('asset','出厂日期')+'年份', adv:true},
    {id:'fSn',        label:getFieldLabel('asset','SN号'), adv:true},
    {id:'fComp',      label:getFieldLabel('asset','计算机名'), adv:true},
    {id:'fNote',      label:getFieldLabel('asset','备注'), adv:true},
    {id:'fOwnership', label:'权属', adv:true},
    {id:'fAuditMode', label:'异常核查', adv:true, warn:true}
  ];
  var chips = [];
  var advCount = 0;
  defs.forEach(function(d){
    var el = document.getElementById(d.id);
    if(!el) return;
    var val = (el.value || '').trim();
    if(!val) return;
    if(d.adv) advCount++;
    var disp = (d.id === 'fAuditMode' && AUDIT_LABELS[val]) ? AUDIT_LABELS[val] : val;
    chips.push('<span class="filter-chip' + (d.warn ? ' chip-warn' : '') + '">'
      + '<span>' + esc(d.label) + '：' + esc(disp) + '</span>'
      + '<span class="filter-chip-x" role="button" tabindex="0" title="移除此筛选条件" onclick="clearSingleAssetFilter(\'' + d.id + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();clearSingleAssetFilter(\'' + d.id + '\')}">×</span>'
      + '</span>');
  });
  var advPanel = document.getElementById('assetAdvFilters');
  var advBtn = document.getElementById('btnToggleAdvFilter');
  if(advBtn && advPanel){
    var isOpen = advPanel.classList.contains('open');
    if(isOpen){
      advBtn.textContent = advCount ? ('收起更多 (' + advCount + ') ▴') : '收起更多 ▴';
    } else {
      advBtn.textContent = advCount ? ('更多条件 (' + advCount + ') ▾') : '更多条件 ▾';
    }
  }
  if(!chips.length){
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  box.style.display = 'flex';
  box.innerHTML = '<span class="filter-chips-label">当前生效条件：</span>'
    + chips.join('')
    + '<button type="button" class="filter-chip-clear" onclick="clearFilters()">全部清空</button>';
}

// --- 4. 表格列显隐自定义（支持内置列 + 性能配置/租赁列 + 自定义字段动态扩展） ---
var ASSET_BUILTIN_TOGGLE_COLS = [
  {idx:3,  key:'序号',       name:'序号',       sortKey:'序号'},
  {idx:4,  key:'类别',       name:'类别',       sortKey:'类别'},
  {idx:5,  key:'机构',       name:'机构',       sortKey:'机构'},
  {idx:6,  key:'品牌',       name:'品牌',       sortKey:'品牌'},
  {idx:7,  key:'型号',       name:'型号',       sortKey:'型号'},
  {idx:8,  key:'SN号',       name:'SN号',       sortKey:'SN号'},
  {idx:9,  key:'使用人',     name:'使用人',     sortKey:'使用人'},
  {idx:10, key:'域账号',     name:'域账号',     sortKey:'域账号'},
  {idx:11, key:'计算机名',   name:'计算机名',   sortKey:'计算机名'},
  {idx:12, key:'状态',       name:'状态',       sortKey:'状态'},
  {idx:13, key:'出厂日期',   name:'出厂日期',   sortKey:'出厂日期'},
  {idx:14, key:'备注',       name:'备注',       sortKey:'备注'},
  {idx:15, key:'位置',       name:'位置',       sortKey:'位置'},
  {idx:16, key:'MAC地址',    name:'MAC地址',    sortKey:'MAC地址'},
  {idx:17, key:'保修到期',   name:'保修到期',   sortKey:'保修到期',   feat:'warrantyBorrow'},
  {idx:18, key:'借用归还日', name:'借用归还日', sortKey:'借用归还日', feat:'warrantyBorrow'},
  {idx:19, key:'性能配置',   name:'性能配置',   sortKey:'CPU'},
  {idx:20, key:'租赁信息',   name:'租赁与费用', sortKey:'权属',       feat:'leaseBilling'}
];
var ASSET_TOGGLE_COLS = ASSET_BUILTIN_TOGGLE_COLS.slice();
var DEFAULT_HIDDEN_ASSET_COLS = [15, 16, 17, 18, 19];
var hiddenAssetCols = DEFAULT_HIDDEN_ASSET_COLS.slice();
var hiddenCustomAssetCols = [];

function getDynamicAssetToggleCols(){
  if(!Array.isArray(ASSET_BUILTIN_TOGGLE_COLS)) return [];
  var list = ASSET_BUILTIN_TOGGLE_COLS.slice();
  var cfs = (typeof getCustomFields==='function') ? getCustomFields('asset') : [];
  cfs.forEach(function(cf, i){
    list.push({
      idx: 21 + i,
      key: 'cf:' + cf.name,
      name: cf.name,
      sortKey: cf.name,
      isCustom: true,
      defaultShow: cf.showInTable !== false
    });
  });
  ASSET_TOGGLE_COLS = list;
  return list;
}

function renderAssetTableHead(){
  var thead = document.getElementById('assetThead');
  if(!thead || !Array.isArray(ASSET_BUILTIN_TOGGLE_COLS)) return;
  var cols = getDynamicAssetToggleCols();
  if(!cols.length) return;
  var html = '<tr><th class="no-print"><input type="checkbox" id="selectAll" onclick="toggleSelectAll(this.checked)"></th><th></th>';
  cols.forEach(function(c){
    var dispName = c.isCustom ? c.name : getFieldLabel('asset', c.key);
    html += '<th data-sort="'+esc(c.sortKey)+'" data-label="'+esc(dispName)+'" onclick="sortBy(\''+escJs(c.sortKey)+'\')" title="点一下排序">'+esc(dispName)+'</th>';
  });
  html += '<th class="no-print">操作</th></tr>';
  thead.innerHTML = html;
  applyColVisStyle();
  renderColVisMenu();
}

function loadHiddenAssetCols(){
  try{
    var raw = localStorage.getItem('workbench_col_vis_v53') || localStorage.getItem('workbench_col_vis_v51') || localStorage.getItem('workbench_col_vis_v41') || localStorage.getItem('workbench_col_vis_v39');
    if(raw){
      var arr = JSON.parse(raw);
      if(Array.isArray(arr)){
        hiddenAssetCols = arr.map(Number).filter(function(n){ return n>=3 && n<=20; });
        if(!localStorage.getItem('workbench_col_vis_v53')){
          if(hiddenAssetCols.indexOf(19)<0) hiddenAssetCols.push(19);
        }
        if(!localStorage.getItem('workbench_col_vis_v51') && !localStorage.getItem('workbench_col_vis_v53')){
          [17, 18].forEach(function(c){ if(hiddenAssetCols.indexOf(c)<0) hiddenAssetCols.push(c); });
        }
        if(!localStorage.getItem('workbench_col_vis_v41') && !localStorage.getItem('workbench_col_vis_v51') && !localStorage.getItem('workbench_col_vis_v53')){
          DEFAULT_HIDDEN_ASSET_COLS.forEach(function(c){ if(hiddenAssetCols.indexOf(c)<0) hiddenAssetCols.push(c); });
        }
      }
    }
    var rawCf = localStorage.getItem('workbench_cf_col_vis_v53');
    if(rawCf){
      var cfArr = JSON.parse(rawCf);
      if(Array.isArray(cfArr)) hiddenCustomAssetCols = cfArr.map(String);
    }
  }catch(e){}
  renderAssetTableHead();
}

function setHiddenAssetCols(arr){
  hiddenAssetCols = (arr || []).map(Number).filter(function(n){ return n>=3 && n<=20; });
  hiddenCustomAssetCols = [];
  try{
    localStorage.setItem('workbench_col_vis_v53', JSON.stringify(hiddenAssetCols));
    localStorage.setItem('workbench_cf_col_vis_v53', JSON.stringify(hiddenCustomAssetCols));
  }catch(e){}
  applyColVisStyle();
  renderColVisMenu();
}

function toggleAssetColVis(colIdx, visible, customName){
  var allCols = getDynamicAssetToggleCols();
  if(customName){
    var cPos = hiddenCustomAssetCols.indexOf(customName);
    if(visible && cPos >= 0) hiddenCustomAssetCols.splice(cPos, 1);
    else if(!visible && cPos < 0) hiddenCustomAssetCols.push(customName);
    try{ localStorage.setItem('workbench_cf_col_vis_v53', JSON.stringify(hiddenCustomAssetCols)); }catch(e){}
    applyColVisStyle();
    return;
  }
  var pos = hiddenAssetCols.indexOf(colIdx);
  if(visible && pos >= 0) hiddenAssetCols.splice(pos, 1);
  else if(!visible && pos < 0){
    if(hiddenAssetCols.length >= ASSET_BUILTIN_TOGGLE_COLS.length - 2){
      showToast('至少保留 2 列资产信息以便查看');
      renderColVisMenu();
      return;
    }
    hiddenAssetCols.push(colIdx);
  }
  try{ localStorage.setItem('workbench_col_vis_v53', JSON.stringify(hiddenAssetCols)); }catch(e){}
  applyColVisStyle();
}

function applyColVisStyle(){
  var styleEl = document.getElementById('colVisStyle');
  if(!styleEl || !Array.isArray(hiddenAssetCols)) return;
  var allCols = getDynamicAssetToggleCols();
  var effectiveHidden = hiddenAssetCols.slice();
  if(!isFeatureEnabled('warrantyBorrow')){
    [17, 18].forEach(function(n){ if(effectiveHidden.indexOf(n)<0) effectiveHidden.push(n); });
  }
  if(!isFeatureEnabled('leaseBilling')){
    if(effectiveHidden.indexOf(20)<0) effectiveHidden.push(20);
  }
  allCols.forEach(function(c){
    if(!c.isCustom && isFieldDisabled('asset', c.key)){
      if(effectiveHidden.indexOf(c.idx) < 0) effectiveHidden.push(c.idx);
    }
    if(c.isCustom){
      var explicitHide = hiddenCustomAssetCols.indexOf(c.name) >= 0;
      if(explicitHide || (!c.defaultShow && hiddenCustomAssetCols.indexOf('!'+c.name) < 0)){
        // If defaultShow is false and not explicitly shown, hide it
        if(!c.defaultShow && hiddenCustomAssetCols.indexOf('show:'+c.name) < 0){
          if(effectiveHidden.indexOf(c.idx) < 0) effectiveHidden.push(c.idx);
        } else if(explicitHide){
          if(effectiveHidden.indexOf(c.idx) < 0) effectiveHidden.push(c.idx);
        }
      }
    }
  });
  var rules = effectiveHidden.map(function(n){
    return '#tab-list thead th:nth-child('+n+'),#tab-list #tbody tr:not(.detail-row) td:nth-child('+n+'){display:none!important}';
  });
  var maxCol = 2 + allCols.length;
  var firstVis = 0;
  for(var col = 3; col <= maxCol; col++){
    if(effectiveHidden.indexOf(col) < 0){ firstVis = col; break; }
  }
  if(firstVis){
    rules.push('#tab-list thead th:nth-child('+firstVis+'),#tab-list #tbody tr:not(.detail-row) td:nth-child('+firstVis+'){position:sticky;left:68px;z-index:3;background:var(--card);box-shadow:inset -1px 0 0 var(--border)}');
    rules.push('#tab-list thead th:nth-child('+firstVis+'){z-index:6;background:var(--subtle-bg)}');
    rules.push('#tab-list #tbody tr:not(.detail-row):hover td:nth-child('+firstVis+'){background:var(--hover-bg)}');
  }
  styleEl.textContent = rules.join('\n');
}

function renderColVisMenu(){
  var menu = document.getElementById('colVisMenu');
  if(!menu || !Array.isArray(hiddenAssetCols)) return;
  var allCols = getDynamicAssetToggleCols();
  var visibleDefs = allCols.filter(function(c){
    if(c.feat && !isFeatureEnabled(c.feat)) return false;
    if(!c.isCustom && isFieldDisabled('asset', c.key)) return false;
    return true;
  });
  var html = visibleDefs.map(function(c){
    var checked;
    if(c.isCustom){
      checked = c.defaultShow ? (hiddenCustomAssetCols.indexOf(c.name) < 0) : (hiddenCustomAssetCols.indexOf('show:'+c.name) >= 0);
      return '<label class="col-vis-item"><input type="checkbox"'+(checked?' checked':'')+' onchange="toggleCustomAssetColVis(\''+escJs(c.name)+'\', this.checked, '+(c.defaultShow?'true':'false')+')"><span>'+esc(c.name)+' <small style="color:var(--text-muted)">自定义</small></span></label>';
    }
    checked = hiddenAssetCols.indexOf(c.idx) < 0;
    return '<label class="col-vis-item"><input type="checkbox"'+(checked?' checked':'')+' onchange="toggleAssetColVis('+c.idx+', this.checked)"><span>'+esc(getFieldLabel('asset', c.key))+'</span></label>';
  }).join('');
  html += '<div class="col-vis-foot"><button type="button" onclick="setHiddenAssetCols([])">恢复全部列显示</button></div>';
  menu.innerHTML = html;
}
function toggleCustomAssetColVis(cfName, visible, defaultShow){
  var hIdx = hiddenCustomAssetCols.indexOf(cfName);
  var sIdx = hiddenCustomAssetCols.indexOf('show:'+cfName);
  if(hIdx >= 0) hiddenCustomAssetCols.splice(hIdx, 1);
  if(sIdx >= 0) hiddenCustomAssetCols.splice(sIdx, 1);
  if(defaultShow && !visible) hiddenCustomAssetCols.push(cfName);
  else if(!defaultShow && visible) hiddenCustomAssetCols.push('show:'+cfName);
  try{ localStorage.setItem('workbench_cf_col_vis_v53', JSON.stringify(hiddenCustomAssetCols)); }catch(e){}
  applyColVisStyle();
}

// --- 6. 机房设备快速上移 / 下移 1U ---
function moveRackDeviceU(no, delta){
  var d = rackData.find(function(x){ return Number(x['序号'])===Number(no); });
  if(!d) return;
  if(d['状态'] === '下架'){
    showToast('已下架设备无法在机柜内调整 U 位');
    return;
  }
  var cab = d['机柜名称'];
  var totalU = getCabinetHeight(cab);
  var curStart = Number(d['起始U位']) || 1;
  var sz = Number(d['占用U数']) || 1;
  var newStart = curStart + delta;
  var newEnd = newStart + sz - 1;
  if(newStart < 1){
    showToast('已经到达机柜底部 1U，无法继续下移');
    return;
  }
  if(newEnd > totalU){
    showToast('已经到达机柜顶部 ' + totalU + 'U，无法继续上移');
    return;
  }
  var conflict = rackData.find(function(x){
    if(Number(x['序号']) === Number(no)) return false;
    if(x['机柜名称'] !== cab || x['状态'] === '下架') return false;
    var xs = Number(x['起始U位']) || 1, xe = xs + (Number(x['占用U数']) || 1) - 1;
    return !(newEnd < xs || newStart > xe);
  });
  if(conflict){
    showToast('目标 U 位被 [' + conflict['设备类型'] + ' ' + formatBrandModel(conflict['品牌'], conflict['型号']) + '] 占用，无法移动');
    return;
  }
  pushUndo('rack', (delta > 0 ? '上移' : '下移') + ' ' + cab + ' ' + curStart + 'U→' + newStart + 'U');
  d['起始U位'] = newStart;
  selectedRackNo = Number(no);
  renderRackAll();
  markRackDirty('已将「' + formatBrandModel(d['品牌'], d['型号']) + '」移动至 ' + cab + ' · ' + (sz > 1 ? (newStart + '-' + newEnd + 'U') : (newStart + 'U')) + '，请记得保存机房 CSV。');
  showToast('已移动至 ' + (sz > 1 ? (newStart + '-' + newEnd + 'U') : (newStart + 'U')));
}

// --- 7. 机柜立面图导出高清 PNG 图片（纯前端 2x HiDPI Canvas） ---
function rackCanvasPalette(type){
  if(type==='交换机') return {bg:'#ffffff', border:'#e4e4e7', accent:'#0284c7'};
  if(type==='防火墙') return {bg:'#ffffff', border:'#e4e4e7', accent:'#dc2626'};
  if(type==='路由器') return {bg:'#ffffff', border:'#e4e4e7', accent:'#7c3aed'};
  if(type==='服务器') return {bg:'#ffffff', border:'#e4e4e7', accent:'#059669'};
  if(type==='存储')   return {bg:'#ffffff', border:'#e4e4e7', accent:'#0d9488'};
  if(type==='UPS')    return {bg:'#ffffff', border:'#e4e4e7', accent:'#d97706'};
  return {bg:'#fafafa', border:'#e4e4e7', accent:'#71717a'};
}

function exportRackPng(cabName){
  var cab = cabName || currentRackView || getAllCabinetNames()[0] || '机柜一';
  var cabDevs = (rackData || []).filter(function(r){ return r['机柜名称']===cab && r['状态']!=='下架'; });
  var totalU = getCabinetHeight(cab);
  var usedU = 0;
  var slotMap = {};
  cabDevs.forEach(function(d){
    var s = Math.max(1, Number(d['起始U位'])||1);
    var sz = Math.max(1, Number(d['占用U数'])||1);
    var topU = s + sz - 1;
    if(topU > totalU) totalU = topU;
    usedU += sz;
    for(var u=s; u<=topU; u++){
      slotMap[u] = {dev:d, isTop:(u===topU), span:sz, startU:s, endU:topU};
    }
  });

  var scale = 2;
  var W = 680;
  var padX = 28, topHdr = 78, rowH = 26, footH = 42;
  var frameW = W - padX * 2;
  var railW = 58;
  var H = topHdr + totalU * rowH + footH;

  var cvs = document.createElement('canvas');
  cvs.width = W * scale;
  cvs.height = H * scale;
  var ctx = cvs.getContext('2d');
  ctx.scale(scale, scale);

  // 背景
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // 顶部标题栏
  ctx.fillStyle = '#141414';
  ctx.font = 'bold 20px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText(cab + ' · 机柜立面图 (' + totalU + 'U)', padX, 34);

  var now = new Date();
  var dateStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
  ctx.fillStyle = '#59636e';
  ctx.font = '12.5px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
  var pct = Math.round(usedU / Math.max(1, totalU) * 100);
  ctx.fillText('在架设备：' + cabDevs.length + ' 台   |   空间占用：' + usedU + 'U / ' + totalU + 'U (' + pct + '%)   |   空闲：' + Math.max(0, totalU - usedU) + 'U', padX, 58);
  ctx.textAlign = 'right';
  ctx.fillText('导出日期：' + dateStr, W - padX, 34);
  ctx.textAlign = 'left';

  // 外框
  var fy = topHdr;
  var fh = totalU * rowH;
  ctx.strokeStyle = '#4e5969';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, fy, frameW, fh);

  // 逐 U 绘制
  for(var u = totalU; u >= 1; u--){
    var idxFromTop = totalU - u;
    var y = fy + idxFromTop * rowH;
    var info = slotMap[u];

    if(!info){
      // 空白槽位
      ctx.fillStyle = '#f2f3f5';
      ctx.fillRect(padX + 1, y, railW - 1, rowH);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(padX + railW, y, frameW - railW - 1, rowH);

      ctx.strokeStyle = '#e5e6eb';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, y + rowH);
      ctx.lineTo(padX + frameW, y + rowH);
      ctx.stroke();

      ctx.fillStyle = '#4e5969';
      ctx.font = 'bold 11.5px Consolas,Monaco,monospace';
      ctx.textAlign = 'center';
      ctx.fillText(u + 'U', padX + railW / 2, y + 17);

      ctx.fillStyle = '#b8bec6';
      ctx.font = '11.5px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('— 空闲 —', padX + railW + 12, y + 17);
    } else if(info.isTop){
      var d = info.dev;
      var bh = info.span * rowH;
      var pal = rackCanvasPalette(d['设备类型']);
      var rangeLabel = info.span > 1 ? (info.startU + '-' + info.endU + 'U') : (info.startU + 'U');

      // 左侧 U 位标尺
      ctx.fillStyle = '#eef3fb';
      ctx.fillRect(padX + 1, y, railW - 1, bh);
      ctx.fillStyle = '#2F5597';
      ctx.font = 'bold 11.5px Consolas,Monaco,monospace';
      ctx.textAlign = 'center';
      ctx.fillText(rangeLabel, padX + railW / 2, y + bh / 2 + 4);

      // 设备块背景与色带
      var dx = padX + railW + 3;
      var dy = y + 2;
      var dw = frameW - railW - 6;
      var dh = bh - 4;
      ctx.fillStyle = pal.bg;
      ctx.fillRect(dx, dy, dw, dh);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(dx, dy, dw, dh);
      ctx.fillStyle = pal.accent;
      ctx.fillRect(dx, dy, 4, dh);

      // 状态指示灯
      var midY = dy + dh / 2;
      ctx.beginPath();
      ctx.arc(dx + 14, midY, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = d['状态']==='在用' ? '#10b981' : (d['状态']==='备用' ? '#f59e0b' : '#a1a1aa');
      ctx.fill();

      // 设备类型胶囊
      var typeStr = String(d['设备类型'] || '设备');
      ctx.font = 'bold 11.5px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
      var tw = Math.ceil(ctx.measureText(typeStr).width) + 12;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(dx + 24, midY - 9, tw, 18);
      ctx.strokeStyle = 'rgba(0,0,0,0.1)';
      ctx.strokeRect(dx + 24, midY - 9, tw, 18);
      ctx.fillStyle = '#1d2129';
      ctx.textAlign = 'left';
      ctx.fillText(typeStr, dx + 30, midY + 4);

      // 右侧 SN 号
      var snText = String(d['SN号'] || '');
      ctx.font = '600 11.5px Consolas,Monaco,monospace';
      var snW = snText ? (ctx.measureText(snText).width + 14) : 8;
      if(snText){
        ctx.fillStyle = '#3b424b';
        ctx.textAlign = 'right';
        ctx.fillText(snText, dx + dw - 10, midY + 4);
      }

      // 中间品牌型号与设备名（自动截断防重叠）
      var titleX = dx + 24 + tw + 8;
      var maxTitleW = dw - (titleX - dx) - snW - 8;
      var titleText = formatBrandModel(d['品牌'], d['型号']) + (d['设备名称'] ? (' · ' + d['设备名称']) : '');
      ctx.font = '600 12.5px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillStyle = '#141414';
      ctx.textAlign = 'left';
      while(titleText.length > 4 && ctx.measureText(titleText).width > maxTitleW){
        titleText = titleText.slice(0, -2) + '…';
      }
      ctx.fillText(titleText, titleX, midY + 4);

      // 底部细分割线
      ctx.strokeStyle = '#d9d9d9';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, y + bh);
      ctx.lineTo(padX + frameW, y + bh);
      ctx.stroke();
    }
  }

  // 左侧导轨竖线
  ctx.strokeStyle = '#bfbfbf';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX + railW, fy);
  ctx.lineTo(padX + railW, fy + fh);
  ctx.stroke();

  // 页脚说明
  ctx.fillStyle = '#86909c';
  ctx.font = '11.5px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText((TEXT_CONFIG.mainTitle || '工作台') + ' · 机房机柜立面图', padX, H - 15);
  ctx.textAlign = 'right';
  ctx.fillText('● 绿灯:在用  ● 黄灯:备用  ● 灰灯:闲置', W - padX, H - 15);

  cvs.toBlob(function(blob){
    if(!blob) return;
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '机柜立面图_' + sanitizeFolderName(cab) + '_' + stamp() + '.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1500);
    showToast('已导出高清机柜立面图 PNG：' + cab);
  }, 'image/png');
}

// --- 9. 正式打印表头填充 ---
function preparePrintHeader(mod){
  var now = new Date();
  var ts = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0')
    + ' ' + String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
  var prefix = (TEXT_CONFIG && TEXT_CONFIG.mainTitle) ? (TEXT_CONFIG.mainTitle + ' · ') : '';
  if(mod === 'asset'){
    var t = document.getElementById('assetPrintTitle');
    var m = document.getElementById('assetPrintMeta');
    if(t) t.textContent = prefix + '终端资产台账清单';
    if(m){
      var sf = filterSuffix().replace(/^_/, '').replace(/_/g, ' / ');
      m.innerHTML = '打印时间：' + ts + '<br>记录数：' + filtered.length + ' / ' + data.length + ' 条' + (sf ? (' ｜ 筛选：' + esc(sf)) : '');
    }
  } else if(mod === 'rack'){
    var rt = document.getElementById('rackPrintTitle');
    var rm = document.getElementById('rackPrintMeta');
    if(rt) rt.textContent = prefix + '机房设备台账清单';
    if(rm) rm.innerHTML = '打印时间：' + ts + '<br>记录数：' + rackFiltered.length + ' / ' + rackData.length + ' 台';
  } else if(mod === 'drive'){
    var dt = document.getElementById('drivePrintTitle');
    var dm = document.getElementById('drivePrintMeta');
    if(dt) dt.textContent = prefix + '公共盘权限台账清单';
    if(dm) dm.innerHTML = '打印时间：' + ts + '<br>记录数：' + driveFiltered.length + ' / ' + driveData.length + ' 条';
  }
}

function printAssetList(){
  preparePrintHeader('asset');
  setTimeout(function(){ window.print(); }, 50);
}

// --- 10. 启动初始化（列显隐、迷你侧边栏状态、撤销按钮、未保存草稿体检） ---
try{
  loadHiddenAssetCols();
  updateUndoButtons();
  renderAssetFilterChips();
  if(localStorage.getItem('workbench_sidebar_mini_v39') === '1'){
    var sbInit = document.getElementById('appSidebar');
    var sbBtn = document.getElementById('sidebarToggleBtn');
    if(sbInit && window.innerWidth > 900){
      sbInit.classList.add('collapsed');
      if(sbBtn){ sbBtn.setAttribute('aria-expanded', 'false'); sbBtn.title = '展开左侧导航栏'; }
    }
  }
  checkSavedDraftsBanner();
}catch(e){}



/* =====================================================================
   v4.0 最终发布版增强模块：
   1. 终端资产盘点表（机构→使用人归组、快捷打钩、差异说明、漏录补录、空白纸质打印、Excel 导出）
   2. 公共盘权限清单导出 Excel (.xlsx)
   3. 三套空白标准 CSV 模板一键下载
   ===================================================================== */

// --- 1. 三套空白标准 CSV 模板下载 ---
function downloadCsvTemplate(kind){
  var fname = '', header = [];
  if(kind === 'asset'){
    fname = '资产-空白模板.csv';
    header = BASE_COLS.slice();
    if(isFeatureEnabled('warrantyBorrow')) header = header.concat(EXT_WARRANTY_COLS);
    header = header.concat(EXT_PERF_COLS);
    if(isFeatureEnabled('leaseBilling')) header = header.concat(EXT_LEASE_COLS);
    getCustomFields('asset').forEach(function(f){ if(header.indexOf(f.name)<0) header.push(f.name); });
  } else if(kind === 'rack'){
    fname = '机房设备-空白模板.csv';
    header = RACK_COLS.slice().concat(RACK_PERF_COLS);
    if(isFeatureEnabled('leaseBilling')) header = header.concat(EXT_LEASE_COLS);
    getCustomFields('rack').forEach(function(f){ if(header.indexOf(f.name)<0) header.push(f.name); });
  } else if(kind === 'drive'){
    fname = '公共盘-空白模板.csv';
    header = DRIVE_COLS;
  } else if(kind === 'ops'){
    fname = '软件证书与耗材-空白模板.csv';
    header = OPS_COLS;
  } else if(kind === 'ipam'){
    fname = 'IP地址池-空白模板.csv';
    header = (typeof IPAM_COLS !== 'undefined' && Array.isArray(IPAM_COLS)) ? IPAM_COLS : ['序号','网段','IP地址','VLAN','状态','设备名称','设备类型','MAC地址','关联SN','所属机构','负责人','备注'];
  } else {
    return;
  }
  var content = '\ufeff' + header.join(',') + '\r\n';
  download(fname, content, 'text/csv;charset=utf-8');
  var m = document.getElementById('manageMsg');
  if(m) m.textContent = '已下载空白标准模板：' + fname + '（共 ' + header.length + ' 列，UTF-8 编码，Excel 可直接打开编辑）。';
  showToast('已下载模板：' + fname);
}

// --- 2. 公共盘权限清单导出 Excel (.xlsx) ---
function exportDriveExcel(){
  if(!driveData || !driveData.length){
    document.getElementById('driveMsg').textContent = '还没有公共盘数据可导出';
    return;
  }
  var rows = driveFiltered.length ? driveFiltered.map(function(i){ return driveData[i]; }) : driveData;
  if(!rows.length){
    document.getElementById('driveMsg').textContent = '当前筛选结果为空，没有数据可导出';
    return;
  }
  var enc = new TextEncoder();
  var cols = DRIVE_COLS;
  var widths = [24, 14, 22, 12, 16, 36];
  var sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:'+colLetter(cols.length)+(rows.length+1)+'"/><sheetViews><sheetView><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>';
  widths.forEach(function(w,i){ sheet+='<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'; });
  sheet += '</cols><sheetData><row r="1">';
  cols.forEach(function(h,i){ sheet+='<c r="'+colLetter(i+1)+'1" s="1" t="inlineStr"><is><t>'+esc(getFieldLabel('rack', h))+'</t></is></c>'; });
  sheet += '</row>';
  rows.forEach(function(r,ri){
    var rn = ri+2; sheet += '<row r="'+rn+'">';
    cols.forEach(function(h,ci){
      var v = r[h]==null ? '' : String(r[h]);
      var ref = colLetter(ci+1)+rn;
      sheet += '<c r="'+ref+'" s="2" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>';
    });
    sheet += '</row>';
  });
  sheet += '</sheetData><autoFilter ref="A1:'+colLetter(cols.length)+(rows.length+1)+'"/></worksheet>';
  var styles = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF2F5597"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/><bgColor rgb="FFD9E2F3"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  var contentTypes = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  var rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  var wbRels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  var wb = '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="公共盘权限清单" sheetId="1" r:id="rId1"/></sheets></workbook>';
  var zip = zipStore([
    {name:'[Content_Types].xml', data:enc.encode(contentTypes)},
    {name:'_rels/.rels', data:enc.encode(rels)},
    {name:'xl/workbook.xml', data:enc.encode(wb)},
    {name:'xl/_rels/workbook.xml.rels', data:enc.encode(wbRels)},
    {name:'xl/worksheets/sheet1.xml', data:enc.encode(sheet)},
    {name:'xl/styles.xml', data:enc.encode(styles)}
  ]);
  var fname = '公共盘权限清单_' + stamp() + '.xlsx';
  download(fname, zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  document.getElementById('driveMsg').textContent = '已导出公共盘权限 Excel：' + fname + '，共 ' + rows.length + ' 条记录。';
  showToast('已导出公共盘 Excel（' + rows.length + ' 条）');
}

// --- 3. 终端资产实物盘点表（纯台数与实物一致性核对，不涉及任何财务金额） ---
var INV_STORAGE_KEY = 'workbench_inventory_v40';
var invState = { records: {}, extras: [] }; // records[key] = {state:'ok'|'diff'|'miss', note:'', time:''}
var _invFilteredRows = [];

function loadInventoryState(){
  try{
    var raw = localStorage.getItem(INV_STORAGE_KEY);
    if(raw){
      var obj = JSON.parse(raw);
      if(obj && typeof obj === 'object'){
        invState.records = obj.records || {};
        invState.extras = Array.isArray(obj.extras) ? obj.extras : [];
      }
    }
  }catch(e){}
}
function saveInventoryState(){
  try{ localStorage.setItem(INV_STORAGE_KEY, JSON.stringify(invState)); }catch(e){}
}
function getInvRowKey(r){
  var sn = String(r['SN号'] || '').trim().toUpperCase();
  return sn ? ('SN:' + sn) : ('NO:' + String(r['序号'] || ''));
}
function nowDateTimeShort(){
  var d = new Date();
  function p(n){ return String(n).padStart(2,'0'); }
  return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function fillInvSelects(){
  var insts = uniq((data || []).map(function(r){ return r['机构']; }));
  var cats = uniq((OPTIONS.cat || []).concat((data || []).map(function(r){ return r['类别']; })));
  var stats = uniq((OPTIONS.status || []).concat((data || []).map(function(r){ return r['状态']; })));
  function fill(id, arr, emptyLabel){
    var el = document.getElementById(id); if(!el) return;
    var cur = el.value;
    el.innerHTML = '<option value="">' + emptyLabel + '</option>' + arr.map(function(x){ return '<option>'+esc(x)+'</option>'; }).join('');
    if(cur && arr.indexOf(cur)>=0) el.value = cur;
  }
  fill('invFInst', insts, '全部机构');
  fill('invFCat', cats, '全部类别');
  fill('invFStatus', stats, '全部状态');
}
function getInvScopeRows(){
  var inst = (document.getElementById('invFInst') && document.getElementById('invFInst').value) || '';
  var cat = (document.getElementById('invFCat') && document.getElementById('invFCat').value) || '';
  var st = (document.getElementById('invFStatus') && document.getElementById('invFStatus').value) || '';
  return (data || []).filter(function(r){
    if(inst && r['机构'] !== inst) return false;
    if(cat && r['类别'] !== cat) return false;
    if(st && r['状态'] !== st) return false;
    return true;
  });
}
function sortInvRowsByGroup(rows){
  return rows.slice().sort(function(a, b){
    var ia = (a['机构'] || '未填机构'), ib = (b['机构'] || '未填机构');
    if(ia !== ib) return ia.localeCompare(ib, 'zh-CN');
    var ua = (a['使用人'] || '').trim() || '（闲置/未分配）';
    var ub = (b['使用人'] || '').trim() || '（闲置/未分配）';
    if(ua !== ub){
      if(ua === '（闲置/未分配）') return 1;
      if(ub === '（闲置/未分配）') return -1;
      return ua.localeCompare(ub, 'zh-CN');
    }
    var ca = a['类别'] || '', cb = b['类别'] || '';
    if(ca !== cb) return ca.localeCompare(cb, 'zh-CN');
    return Number(a['序号'] || 0) - Number(b['序号'] || 0);
  });
}
function setInvFilterState(stateVal){
  var el = document.getElementById('invFState');
  if(el){ el.value = stateVal; renderInventory(); }
}
function clearInvFilters(){
  ['invFInst','invFCat','invFStatus','invFState','invFKw'].forEach(function(id){
    var el = document.getElementById(id); if(el) el.value = '';
  });
  renderInventory();
}
function updateSideInvBadge(){
  var badge = document.getElementById('sideInvBadge');
  if(!badge) return;
  if(!data || !data.length){ badge.style.display = 'none'; return; }
  var done = 0;
  data.forEach(function(r){
    var rec = invState.records[getInvRowKey(r)];
    if(rec && rec.state) done++;
  });
  if(done > 0){
    badge.style.display = '';
    badge.textContent = Math.round(done / data.length * 100) + '%';
  } else {
    badge.style.display = 'none';
  }
}

function renderInventory(flashKey){
  fillInvSelects();
  var scopeRows = getInvScopeRows();
  var totalN = scopeRows.length;
  var okN = 0, diffN = 0, missN = 0, pendN = 0;
  scopeRows.forEach(function(r){
    var rec = invState.records[getInvRowKey(r)];
    var s = rec ? rec.state : '';
    if(s === 'ok') okN++;
    else if(s === 'diff') diffN++;
    else if(s === 'miss') missN++;
    else pendN++;
  });
  var doneN = okN + diffN + missN;
  var pct = totalN ? Math.round(doneN / totalN * 100) : 0;

  var pctEl = document.getElementById('invProgPct');
  if(pctEl) pctEl.textContent = pct + '%（已盘 ' + doneN + ' / 应盘 ' + totalN + ' 台）';
  var trackEl = document.getElementById('invProgTrack');
  if(trackEl){
    var pOk = totalN ? (okN / totalN * 100) : 0;
    var pDiff = totalN ? (diffN / totalN * 100) : 0;
    var pMiss = totalN ? (missN / totalN * 100) : 0;
    trackEl.innerHTML = '<div class="inv-prog-seg" style="width:'+pOk.toFixed(1)+'%;background:#10b981" title="相符 '+okN+' 台"></div>'
      + '<div class="inv-prog-seg" style="width:'+pDiff.toFixed(1)+'%;background:#f59e0b" title="信息有差异 '+diffN+' 台"></div>'
      + '<div class="inv-prog-seg" style="width:'+pMiss.toFixed(1)+'%;background:#ef4444" title="未找到 '+missN+' 台"></div>';
  }
  var curFState = (document.getElementById('invFState') && document.getElementById('invFState').value) || '';
  var pillsEl = document.getElementById('invStatPills');
  if(pillsEl){
    pillsEl.innerHTML = ''
      + '<span class="inv-stat-pill'+(curFState===''?' active':'')+'" onclick="setInvFilterState(\'\')">应盘总数 <b>'+totalN+'</b></span>'
      + '<span class="inv-stat-pill'+(curFState==='pending'?' active':'')+'" onclick="setInvFilterState(\'pending\')">待盘点 <b>'+pendN+'</b></span>'
      + '<span class="inv-stat-pill'+(curFState==='ok'?' active':'')+'" onclick="setInvFilterState(\'ok\')" style="color:var(--ok-text)">✓ 相符 <b>'+okN+'</b></span>'
      + '<span class="inv-stat-pill'+(curFState==='diff'?' active':'')+'" onclick="setInvFilterState(\'diff\')" style="color:var(--warn-text)">! 信息有差异 <b>'+diffN+'</b></span>'
      + '<span class="inv-stat-pill'+(curFState==='miss'?' active':'')+'" onclick="setInvFilterState(\'miss\')" style="color:var(--danger)">✕ 未找到 <b>'+missN+'</b></span>'
      + '<span class="inv-stat-pill" onclick="focusInvExtraAdd()" style="margin-left:auto">现场漏录 <b>'+invState.extras.length+'</b> 台</span>';
  }

  var kw = ((document.getElementById('invFKw') && document.getElementById('invFKw').value) || '').trim().toLowerCase();
  var list = scopeRows.filter(function(r){
    var key = getInvRowKey(r);
    var rec = invState.records[key] || {state:'', note:''};
    var st = rec.state || 'pending';
    if(curFState && st !== curFState) return false;
    if(kw){
      var hay = ((r['使用人']||'')+' '+(r['SN号']||'')+' '+(r['品牌']||'')+' '+(r['型号']||'')+' '+(r['计算机名']||'')+' '+(r['机构']||'')+' '+(r['备注']||'')+' '+(rec.note||'')).toLowerCase();
      if(hay.indexOf(kw) < 0) return false;
    }
    return true;
  });
  list = sortInvRowsByGroup(list);
  _invFilteredRows = list;

  var tbody = document.getElementById('invTbody');
  if(tbody){
    if(!data || !data.length){
      tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;padding:28px;color:#86909c">尚未加载终端资产 CSV，请先点右上角「一键加载工作台文件夹」或进入「资产列表与查询」打开数据文件。</td></tr>';
    } else if(!list.length){
      tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;padding:24px;color:#86909c">当前筛选条件下没有需要显示的盘点设备</td></tr>';
    } else {
      // 按「机构 → 使用人」归组渲染
      var groups = [];
      var gMap = {};
      list.forEach(function(r){
        var inst = (r['机构'] || '未填机构').trim();
        var user = (r['使用人'] || '').trim() || '（闲置/未分配）';
        var gKey = inst + '||' + user;
        if(!gMap[gKey]){
          gMap[gKey] = {inst: inst, user: user, rows: []};
          groups.push(gMap[gKey]);
        }
        gMap[gKey].rows.push(r);
      });
      var html = '';
      groups.forEach(function(g){
        var gDone = g.rows.filter(function(r){ var rc = invState.records[getInvRowKey(r)]; return rc && rc.state === 'ok'; }).length;
        var gKeysEnc = encodeURIComponent(g.rows.map(getInvRowKey).join('|'));
        html += '<tr class="inv-group-row"><td colspan="12"><div class="inv-group-head">'
          + '<span>' + esc(g.inst) + ' &nbsp;·&nbsp; ' + esc(g.user) + ' <span style="font-weight:400;color:#59636e;font-size:12.5px">（共 ' + g.rows.length + ' 台，已相符 ' + gDone + ' 台）</span></span>'
          + '<button type="button" class="inv-group-btn no-print" onclick="markInvGroupOk(\'' + gKeysEnc + '\')">本组全部标为相符</button>'
          + '</div></td></tr>';
        g.rows.forEach(function(r){
          var key = getInvRowKey(r);
          var keyEsc = esc(key);
          var keyJs = escJs(key);
          var rec = invState.records[key] || {state:'', note:'', time:''};
          var st = r['状态'] || '';
          var badge = st==='在用' ? 'badge-use' : (st==='闲置' ? 'badge-idle' : 'badge');
          var isFlash = (flashKey && flashKey === key);
          html += '<tr data-inv-key="'+keyEsc+'" class="'+(isFlash?'inv-row-flash':'')+'">'
            + '<td class="mono-val">'+esc(r['序号'])+'</td>'
            + '<td class="inv-print-only">'+esc(r['机构']||'')+'</td>'
            + '<td class="inv-print-only">'+esc(r['使用人']||'闲置')+'</td>'
            + '<td><b>'+esc(r['类别'])+'</b></td>'
            + '<td>'+esc(formatBrandModel(r['品牌'], r['型号']))+'</td>'
            + '<td><span class="copyable" onclick="copyText(this,\'SN号\')" data-copy="'+esc(r['SN号'])+'">'+esc(r['SN号']||'—')+'</span></td>'
            + '<td class="mono-val">'+esc(r['计算机名']||'—')+'</td>'
            + '<td><span class="'+badge+'">'+esc(st)+'</span></td>'
            + '<td class="inv-screen-only"><div class="inv-btn-group">'
            +   '<button type="button" class="inv-btn'+(rec.state==='ok'?' is-ok':'')+'" onclick="setInvStatus(\''+keyJs+'\',\'ok\')">✓ 相符</button>'
            +   '<button type="button" class="inv-btn'+(rec.state==='diff'?' is-diff':'')+'" onclick="setInvStatus(\''+keyJs+'\',\'diff\')">! 有差异</button>'
            +   '<button type="button" class="inv-btn'+(rec.state==='miss'?' is-miss':'')+'" onclick="setInvStatus(\''+keyJs+'\',\'miss\')">✕ 未找到</button>'
            +   (rec.state ? '<button type="button" class="inv-btn" title="重置为待盘点" onclick="setInvStatus(\''+keyJs+'\',\'\')">重置</button>' : '')
            + '</div></td>'
            + '<td class="inv-screen-only"><input class="inv-note-input" value="'+esc(rec.note||'')+'" placeholder="如有使用人变更或状态不符可填写…" onchange="setInvNote(\''+keyJs+'\', this.value)"></td>'
            + '<td class="op inv-screen-only no-print"><button onclick="editAssetFromInv('+r['序号']+')" title="直接修改该设备在正式台账中的信息">修正原记录</button></td>'
            + '<td class="inv-print-only" style="white-space:nowrap">□相符 &nbsp; □差异 &nbsp; □未找到</td>'
            + '<td class="inv-print-only"></td>'
            + '</tr>';
        });
      });
      tbody.innerHTML = html;
    }
  }
  renderInvExtras();
  updateSideInvBadge();
}

function setInvStatus(key, stateVal){
  if(!stateVal){
    delete invState.records[key];
  } else {
    var old = invState.records[key] || {note:''};
    invState.records[key] = { state: stateVal, note: old.note || '', time: nowDateTimeShort() };
  }
  saveInventoryState();
  renderInventory();
  if(stateVal === 'diff'){
    setTimeout(function(){
      var tr = document.querySelector('#invTbody tr[data-inv-key="' + CSS.escape(key) + '"]');
      if(tr){ var inp = tr.querySelector('.inv-note-input'); if(inp) inp.focus(); }
    }, 30);
  }
}

function setInvNote(key, noteVal){
  var trimmed = (noteVal || '').trim();
  if(!invState.records[key]){
    if(!trimmed) return;
    invState.records[key] = { state: 'diff', note: trimmed, time: nowDateTimeShort() };
    saveInventoryState();
    renderInventory();
    return;
  }
  invState.records[key].note = trimmed;
  invState.records[key].time = nowDateTimeShort();
  saveInventoryState();
}

function markInvGroupOk(encodedKeys){
  var keys = decodeURIComponent(encodedKeys).split('|').filter(Boolean);
  if(!keys.length) return;
  var nowStr = nowDateTimeShort();
  keys.forEach(function(k){
    var old = invState.records[k] || {note:''};
    invState.records[k] = { state: 'ok', note: old.note || '', time: nowStr };
  });
  saveInventoryState();
  renderInventory();
  showToast('已将该组 ' + keys.length + ' 台设备全部标为相符');
}

function batchMarkInventoryOk(){
  if(!_invFilteredRows.length){
    showToast('当前列表没有可标记的设备');
    return;
  }
  showConfirmModal('确认批量标为相符', '确定将当前盘点列表显示的全部 ' + _invFilteredRows.length + ' 台设备统一标记为「✓ 相符」吗？', '确认全部标为相符', function(){
    var nowStr = nowDateTimeShort();
    _invFilteredRows.forEach(function(r){
      var k = getInvRowKey(r);
      var old = invState.records[k] || {note:''};
      invState.records[k] = { state: 'ok', note: old.note || '', time: nowStr };
    });
    saveInventoryState();
    renderInventory();
    showToast('已批量标记 ' + _invFilteredRows.length + ' 台为相符');
  }, false);
}

function onInvQuickKeydown(ev){
  if(ev.key === 'Enter'){
    ev.preventDefault();
    runInvQuickVerify();
  }
}

function runInvQuickVerify(){
  var inp = document.getElementById('invQuickVerify');
  var msgEl = document.getElementById('invMsg');
  if(!inp) return;
  var raw = inp.value.trim();
  if(!raw){
    if(msgEl) msgEl.textContent = '请先输入或扫描 SN 号、计算机名或使用人姓名';
    inp.focus();
    return;
  }
  var q = raw.toLowerCase();
  // 1. 优先精确匹配 SN 号或计算机名
  var exact = (data || []).filter(function(r){
    return String(r['SN号']||'').trim().toLowerCase() === q || String(r['计算机名']||'').trim().toLowerCase() === q;
  });
  var matches = exact.length ? exact : (data || []).filter(function(r){
    var hay = ((r['SN号']||'')+' '+(r['计算机名']||'')+' '+(r['使用人']||'')).toLowerCase();
    return hay.indexOf(q) >= 0;
  });

  if(matches.length === 1){
    var target = matches[0];
    var key = getInvRowKey(target);
    var old = invState.records[key] || {note:''};
    invState.records[key] = { state: 'ok', note: old.note || '', time: nowDateTimeShort() };
    saveInventoryState();
    // 清空筛选确保目标可见
    document.getElementById('invFState').value = '';
    document.getElementById('invFKw').value = '';
    renderInventory(key);
    var desc = (target['使用人'] || '闲置') + ' · ' + target['类别'] + ' ' + formatBrandModel(target['品牌'], target['型号']) + ' (' + target['SN号'] + ')';
    if(msgEl) msgEl.textContent = '✓ 已盘点相符：' + desc;
    showToast('已标为相符：' + target['SN号']);
    inp.value = '';
    inp.focus();
    setTimeout(function(){
      var tr = document.querySelector('#invTbody tr[data-inv-key="' + CSS.escape(key) + '"]');
      if(tr) tr.scrollIntoView({behavior:'smooth', block:'center'});
    }, 60);
  } else if(matches.length > 1){
    document.getElementById('invFState').value = '';
    document.getElementById('invFKw').value = raw;
    renderInventory();
    if(msgEl) msgEl.textContent = '匹配到「' + raw + '」共 ' + matches.length + ' 台设备，已在下方筛选展示，可点击「本组全部标为相符」或逐台打钩。';
    showToast('已定位到 ' + matches.length + ' 台相关设备');
  } else {
    if(msgEl){
      msgEl.innerHTML = '台账中未找到「<b>' + esc(raw) + '</b>」对应的设备。<button type="button" class="btn-inline-auth" onclick="prefillInvExtra(\'' + escJs(raw) + '\')">记入下方「现场漏录设备」</button>';
    }
    showToast('台账中未找到：' + raw);
  }
}

function editAssetFromInv(no){
  _returnToInvAfterForm = true;
  editRow(no);
}

function focusInvExtraAdd(){
  var p = document.getElementById('invExtraPanel');
  var inp = document.getElementById('invExSn');
  if(p) p.scrollIntoView({behavior:'smooth', block:'center'});
  if(inp) setTimeout(function(){ inp.focus(); }, 250);
}

function prefillInvExtra(snText){
  var inp = document.getElementById('invExSn');
  if(inp) inp.value = snText || '';
  focusInvExtraAdd();
}

function renderInvExtras(){
  var tb = document.getElementById('invExtraTbody');
  var badge = document.getElementById('invExtraCountBadge');
  if(badge) badge.textContent = invState.extras.length + ' 台';
  if(!tb) return;
  if(!invState.extras.length){
    tb.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#86909c;padding:16px">暂未记录现场漏录设备</td></tr>';
    return;
  }
  tb.innerHTML = invState.extras.map(function(ex, idx){
    return '<tr>'
      + '<td class="mono-val">'+(idx+1)+'</td>'
      + '<td><span class="copyable" onclick="copyText(this,\'SN号\')" data-copy="'+esc(ex.sn)+'">'+esc(ex.sn)+'</span></td>'
      + '<td>'+esc(ex.cat)+'</td>'
      + '<td>'+esc(ex.model||'—')+'</td>'
      + '<td>'+esc(ex.user||'—')+'</td>'
      + '<td>'+esc(ex.note||'—')+'</td>'
      + '<td class="mono-val">'+esc(ex.time||'—')+'</td>'
      + '<td class="op"><button onclick="promoteInvExtraToAsset('+idx+')">补录进资产表</button><button class="op-del" onclick="delInvExtra('+idx+')">删除</button></td>'
      + '</tr>';
  }).join('');
}

function addInvExtra(){
  var sn = document.getElementById('invExSn').value.trim();
  var cat = document.getElementById('invExCat').value;
  var model = document.getElementById('invExModel').value.trim();
  var user = document.getElementById('invExUser').value.trim();
  var note = document.getElementById('invExNote').value.trim();
  if(!sn){
    document.getElementById('invMsg').textContent = '请先填写现场漏录设备的 SN 号';
    document.getElementById('invExSn').focus();
    return;
  }
  invState.extras.push({sn: sn, cat: cat, model: model, user: user, note: note, time: nowDateTimeShort()});
  saveInventoryState();
  ['invExSn','invExModel','invExUser','invExNote'].forEach(function(id){ document.getElementById(id).value = ''; });
  renderInventory();
  showToast('已记入现场漏录设备：' + sn);
}

function delInvExtra(idx){
  var ex = invState.extras[idx]; if(!ex) return;
  showConfirmModal('确认删除漏录记录', '确定从现场漏录清单中移除 SN「' + ex.sn + '」吗？', '确认删除', function(){
    invState.extras.splice(idx, 1);
    saveInventoryState();
    renderInventory();
    showToast('已移除漏录记录');
  }, true);
}

function promoteInvExtraToAsset(idx){
  var ex = invState.extras[idx]; if(!ex) return;
  goAdd();
  _returnToInvAfterForm = true;
  document.getElementById('inSn').value = ex.sn || '';
  var catSel = document.getElementById('inCat');
  if(catSel && Array.prototype.some.call(catSel.options, function(o){ return o.value === ex.cat; })){
    catSel.value = ex.cat;
  }
  if(ex.model){
    var parts = ex.model.split(/\s+/);
    var brandSel = document.getElementById('inBrand');
    if(parts.length > 1 && brandSel && Array.prototype.some.call(brandSel.options, function(o){ return o.value.toLowerCase() === parts[0].toLowerCase(); })){
      Array.prototype.forEach.call(brandSel.options, function(o){ if(o.value.toLowerCase() === parts[0].toLowerCase()) brandSel.value = o.value; });
      document.getElementById('inModel').value = parts.slice(1).join(' ');
    } else {
      document.getElementById('inModel').value = ex.model;
    }
  }
  if(ex.user){
    var uSel = document.getElementById('inUser');
    if(uSel && Array.prototype.some.call(uSel.options, function(o){ return o.value === ex.user; })){
      uSel.value = ex.user;
    } else if(uSel){
      uSel.value = '__new__';
      toggleNewInput('inUser', 'newInUser');
      document.getElementById('newInUser').value = ex.user;
    }
    autoFillAssetAccount();
  }
  document.getElementById('inNote').value = ex.note ? ('盘点补录：' + ex.note) : '盘点现场补录';
  toggleCategoryFields();
  document.getElementById('formMsg').textContent = '已从盘点漏录清单带入设备信息，请核对所属机构后点保存。';
}

function resetInventoryAll(){
  showConfirmModal('确认清空盘点记录', '确定清空当前全部盘点打钩状态及现场漏录记录，重新开始新一轮盘点吗？（不会修改正式资产 CSV 数据）', '确认清空重盘', function(){
    invState = { records: {}, extras: [] };
    saveInventoryState();
    renderInventory();
    showToast('已清空盘点记录，可开始新一轮盘点');
  }, true);
}

function printInventoryBlank(){
  if(!_invFilteredRows.length){
    showToast('当前没有可打印的盘点设备');
    return;
  }
  var now = new Date();
  var ts = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
  var prefix = (TEXT_CONFIG && TEXT_CONFIG.mainTitle) ? (TEXT_CONFIG.mainTitle + ' · ') : '';
  var t = document.getElementById('invPrintTitle');
  var m = document.getElementById('invPrintMeta');
  if(t) t.textContent = prefix + '终端资产实物盘点表（纸质核对单）';
  var instScope = (document.getElementById('invFInst') && document.getElementById('invFInst').value) || '全部机构';
  if(m) m.innerHTML = '盘点范围：' + esc(instScope) + ' ｜ 应盘台数：' + _invFilteredRows.length + ' 台<br>打印日期：' + ts + ' ｜ 盘点人签字：____________';
  document.body.classList.add('print-inventory-blank');
  setTimeout(function(){ window.print(); }, 50);
}

function exportInventoryExcel(){
  var scopeRows = sortInvRowsByGroup(getInvScopeRows());
  if(!scopeRows.length && !invState.extras.length){
    document.getElementById('invMsg').textContent = '没有盘点数据可导出';
    return;
  }
  var stateTextMap = { ok: '相符', diff: '信息有差异', miss: '未找到', '': '待盘点' };
  var cols = ['序号','所属机构','使用人','类别','品牌','型号','SN号','计算机名','台账状态','盘点结果','盘点时间','盘点差异说明'];
  var widths = [8,16,12,10,12,22,22,16,10,12,18,32];
  var exportList = [];
  scopeRows.forEach(function(r){
    var rec = invState.records[getInvRowKey(r)] || {state:'', note:'', time:''};
    exportList.push([
      r['序号'], r['机构'], r['使用人'] || '闲置', r['类别'], r['品牌'], r['型号'], r['SN号'], r['计算机名'], r['状态'],
      stateTextMap[rec.state || ''] || '待盘点', rec.time || '', rec.note || ''
    ]);
  });
  invState.extras.forEach(function(ex, idx){
    exportList.push([
      '漏录-' + (idx + 1), '', ex.user || '', ex.cat || '', '', ex.model || '', ex.sn || '', '', '未入账',
      '现场漏录', ex.time || '', ex.note || ''
    ]);
  });
  var enc = new TextEncoder();
  var sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:'+colLetter(cols.length)+(exportList.length+1)+'"/><sheetViews><sheetView><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>';
  widths.forEach(function(w,i){ sheet+='<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'; });
  sheet += '</cols><sheetData><row r="1">';
  cols.forEach(function(h,i){ sheet+='<c r="'+colLetter(i+1)+'1" s="1" t="inlineStr"><is><t>'+esc(getFieldLabel('rack', h))+'</t></is></c>'; });
  sheet += '</row>';
  exportList.forEach(function(rowArr, ri){
    var rn = ri + 2;
    var resTxt = rowArr[9];
    var rowStyle = (resTxt === '信息有差异' || resTxt === '未找到' || resTxt === '现场漏录') ? '3' : '2';
    sheet += '<row r="'+rn+'">';
    rowArr.forEach(function(v, ci){
      var ref = colLetter(ci+1) + rn;
      sheet += '<c r="'+ref+'" s="'+(ci===9?rowStyle:'2')+'" t="inlineStr"><is><t>'+esc(v==null?'':String(v))+'</t></is></c>';
    });
    sheet += '</row>';
  });
  sheet += '</sheetData><autoFilter ref="A1:'+colLetter(cols.length)+(exportList.length+1)+'"/></worksheet>';
  var styles = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF2F5597"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/><bgColor rgb="FFD9E2F3"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor rgb="FFFFF2CC"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  var contentTypes = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  var rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  var wbRels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  var wb = '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="资产盘点结果" sheetId="1" r:id="rId1"/></sheets></workbook>';
  var zip = zipStore([
    {name:'[Content_Types].xml', data:enc.encode(contentTypes)},
    {name:'_rels/.rels', data:enc.encode(rels)},
    {name:'xl/workbook.xml', data:enc.encode(wb)},
    {name:'xl/_rels/workbook.xml.rels', data:enc.encode(wbRels)},
    {name:'xl/worksheets/sheet1.xml', data:enc.encode(sheet)},
    {name:'xl/styles.xml', data:enc.encode(styles)}
  ]);
  var fname = '资产盘点结果_' + stamp() + '.xlsx';
  download(fname, zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  document.getElementById('invMsg').textContent = '已导出盘点结果 Excel：' + fname + '（应盘 ' + scopeRows.length + ' 台 + 现场漏录 ' + invState.extras.length + ' 台）。';
  showToast('已导出盘点结果 Excel');
}

try{
  loadInventoryState();
  updateSideInvBadge();
}catch(e){}

/* =====================================================================
   v4.1 IT 工程师录入提效模块：
   Windows 本机信息一键 PowerShell 采集 + 智能解析填入表单
   ===================================================================== */
var PS_COLLECT_CMD = '$cs=Get-CimInstance Win32_ComputerSystem;$b=Get-CimInstance Win32_BIOS;$os=Get-CimInstance Win32_OperatingSystem;$enc=Get-CimInstance Win32_SystemEnclosure;$cpu=(Get-CimInstance Win32_Processor|Select -First 1).Name;$disk=(([math]::Round(((Get-CimInstance Win32_DiskDrive|Measure-Object Size -Sum).Sum)/1GB)).ToString()+"GB");$gpu=((Get-CimInstance Win32_VideoController|Select -Expand Name) -join " / ");$mac=(Get-NetAdapter -Physical -EA 0|?{$_.Status -eq "Up"}|Select -First 1).MacAddress;$dv=(Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" -EA 0).DisplayVersion;$cat=if($enc.ChassisTypes -match "8|9|10|11|14|30|31|32"){"笔记本"}else{"主机"};"CAT=$cat`nBRAND=$($cs.Manufacturer)`nMODEL=$($cs.Model)`nSN=$($b.SerialNumber)`nCOMP=$($env:COMPUTERNAME)`nDOMAIN=$($env:USERNAME)`nOS=$($os.Caption)`nVER=$dv`nMEM=$([math]::Round($cs.TotalPhysicalMemory/1GB))GB`nCPU=$cpu`nDISK=$disk`nGPU=$gpu`nMAC=$mac"|Set-Clipboard;Write-Host "已复制到剪贴板，请切回工作台点一键填入！" -ForegroundColor Green';

function initPsCollectUI(){
  var el = document.getElementById('psCmdPreview');
  if(el) el.textContent = PS_COLLECT_CMD;
}
function togglePsCollectBox(){
  var body = document.getElementById('psCollectBody');
  var btn = document.getElementById('btnTogglePsBox');
  if(!body) return;
  var open = body.style.display === 'none';
  body.style.display = open ? 'block' : 'none';
  if(btn) btn.textContent = open ? '收起粘贴框 ▴' : '展开手动粘贴 ▾';
  if(open){
    var ta = document.getElementById('psPasteInput');
    if(ta) ta.focus();
  }
}
function copyPsCollectCmd(){
  function done(){
    showToast('已复制 PowerShell 采集命令，去目标电脑运行即可');
    var m = document.getElementById('formMsg');
    if(m) m.textContent = '✓ 已复制 PowerShell 命令：在目标 Windows 电脑运行后，回来点「从剪贴板一键填入」。';
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(PS_COLLECT_CMD).then(done, function(){ fallbackCopy(PS_COLLECT_CMD); done(); });
  } else {
    fallbackCopy(PS_COLLECT_CMD); done();
  }
}
function setSelectOrNew(selId, newId, rawVal){
  var val = String(rawVal || '').trim();
  if(!val) return false;
  var sel = document.getElementById(selId);
  var inp = document.getElementById(newId);
  if(!sel) return false;
  var matched = '';
  for(var i=0; i<sel.options.length; i++){
    var ov = sel.options[i].value;
    if(ov && ov !== '__new__' && ov.toLowerCase() === val.toLowerCase()){
      matched = ov; break;
    }
  }
  if(matched){
    sel.value = matched;
    if(inp){ inp.style.display = 'none'; inp.value = ''; }
    return true;
  }
  sel.value = '__new__';
  if(inp){ inp.style.display = ''; inp.value = val; }
  return true;
}
function normalizeBrandName(raw){
  var s = String(raw || '').trim();
  if(!s) return '';
  if(/lenovo/i.test(s)) return 'Lenovo';
  if(/dell/i.test(s)) return 'Dell';
  if(/hewlett|hp\b/i.test(s)) return 'HP';
  if(/huawei/i.test(s)) return '华为';
  if(/asus/i.test(s)) return 'ASUS';
  if(/apple/i.test(s)) return 'Apple';
  if(/acer/i.test(s)) return 'Acer';
  if(/microsoft/i.test(s)) return 'Microsoft';
  return s;
}
function normalizeOsName(raw){
  var s = String(raw || '').trim();
  if(!s) return '';
  if(/windows\s*11/i.test(s)) return 'Windows 11';
  if(/windows\s*10/i.test(s)) return 'Windows 10';
  if(/windows\s*7/i.test(s)) return 'Windows 7';
  if(/macos|mac\s*os/i.test(s)) return 'macOS';
  if(/ubuntu/i.test(s)) return 'Ubuntu';
  if(/uos|统信/i.test(s)) return '统信UOS';
  if(/kylin|麒麟/i.test(s)) return '银河麒麟';
  return s;
}
function parsePsPasteText(raw){
  var out = {};
  String(raw || '').split(/\r?\n/).forEach(function(line){
    var s = line.trim();
    if(!s) return;
    var m = s.match(/^([A-Za-z\u4e00-\u9fa5_\s]+?)\s*[:：=]\s*(.+)$/);
    if(!m) return;
    var k = m[1].trim().toUpperCase();
    var v = m[2].trim();
    if(!v) return;
    if(k==='CAT' || k==='类别' || k==='类型') out.cat = v;
    else if(k==='BRAND' || k==='品牌' || k==='制造商' || k==='MANUFACTURER') out.brand = normalizeBrandName(v);
    else if(k==='MODEL' || k==='型号') out.model = v;
    else if(k==='SN' || k==='SERIAL' || k==='SERIALNUMBER' || k==='SN号' || k==='序列号') out.sn = v;
    else if(k==='COMP' || k==='COMPUTERNAME' || k==='HOSTNAME' || k==='计算机名' || k==='主机名') out.comp = v;
    else if(k==='DOMAIN' || k==='USERNAME' || k==='域账号' || k==='账号') out.domain = v;
    else if(k==='USER' || k==='使用人' || k==='姓名') out.user = v;
    else if(k==='OS' || k==='系统' || k==='操作系统') out.sys = normalizeOsName(v);
    else if(k==='VER' || k==='VERSION' || k==='DISPLAYVERSION' || k==='版本') out.ver = v;
    else if(k==='MEM' || k==='MEMORY' || k==='RAM' || k==='内存') out.mem = /^\d+$/.test(v) ? (v + 'GB') : v.toUpperCase();
    else if(k==='CPU' || k==='PROCESSOR' || k==='处理器') out.cpu = v.replace(/\s+/g,' ');
    else if(k==='DISK' || k==='SSD' || k==='HDD' || k==='STORAGE' || k==='硬盘') out.disk = v;
    else if(k==='GPU' || k==='VGA' || k==='GRAPHICS' || k==='显卡') out.gpu = v;
    else if(k==='MAC' || k==='MACADDRESS' || k==='MAC地址') out.mac = v.toUpperCase();
    else if(k==='LOC' || k==='LOCATION' || k==='位置' || k==='工位') out.loc = v;
  });
  return out;
}
function fillFormFromParsedInfo(info){
  var filled = [];
  if(info.cat && setSelectOrNew('inCat','newInCat', info.cat)) filled.push('类别');
  if(info.brand && setSelectOrNew('inBrand','newInBrand', info.brand)) filled.push('品牌');
  if(info.model){ document.getElementById('inModel').value = info.model; filled.push('型号'); }
  if(info.sn){ document.getElementById('inSn').value = info.sn; filled.push('SN号'); }
  if(info.comp){ document.getElementById('inComp').value = info.comp; filled.push('计算机名'); }
  if(info.domain){ document.getElementById('inDomain').value = info.domain; filled.push('域账号'); }
  if(info.user && setSelectOrNew('inUser','newInUser', info.user)) filled.push('使用人');
  if(info.sys && setSelectOrNew('inSys','newInSys', info.sys)) filled.push('系统');
  if(info.ver && setSelectOrNew('inVer','newInVer', info.ver)) filled.push('版本');
  if(info.mem && setSelectOrNew('inMem','newInMem', info.mem)) filled.push('内存');
  if(info.cpu && document.getElementById('inCpu')){ document.getElementById('inCpu').value = info.cpu; filled.push('CPU'); }
  if(info.disk && document.getElementById('inDisk')){ document.getElementById('inDisk').value = info.disk; filled.push('硬盘'); }
  if(info.gpu && document.getElementById('inGpu')){ document.getElementById('inGpu').value = info.gpu; filled.push('显卡'); }
  if(info.mac){ document.getElementById('inMac').value = info.mac; filled.push('MAC'); }
  if(info.loc){ document.getElementById('inLoc').value = info.loc; filled.push('位置'); }
  toggleCategoryFields();
  return filled;
}
function applyPsPaste(){
  var ta = document.getElementById('psPasteInput');
  var raw = ta ? ta.value.trim() : '';
  if(!raw){
    document.getElementById('formMsg').textContent = '请先粘贴采集结果文本再点击解析。';
    return;
  }
  var info = parsePsPasteText(raw);
  var filled = fillFormFromParsedInfo(info);
  if(!filled.length){
    document.getElementById('formMsg').textContent = '未能识别有效字段，请确认文本包含类似 SN=xxx、MODEL=xxx 的键值行。';
    return;
  }
  var tip = '✓ 已自动填入 ' + filled.length + ' 项：' + filled.join('、') + '（请补充「机构」和「使用人」后保存）。';
  document.getElementById('formMsg').textContent = tip;
  showToast('已自动填入 ' + filled.length + ' 项本机信息');
}
async function pastePsFromClipboard(){
  if(!navigator.clipboard || !navigator.clipboard.readText){
    var body = document.getElementById('psCollectBody');
    if(body && body.style.display === 'none') togglePsCollectBox();
    showToast('浏览器未开放自动读剪贴板，请在展开的框中按 Ctrl+V 粘贴');
    return;
  }
  try{
    var txt = await navigator.clipboard.readText();
    if(!txt || !txt.trim()){
      showToast('剪贴板为空，请先在目标电脑运行采集命令');
      return;
    }
    var ta = document.getElementById('psPasteInput');
    if(ta) ta.value = txt;
    var info = parsePsPasteText(txt);
    var filled = fillFormFromParsedInfo(info);
    if(!filled.length){
      var body2 = document.getElementById('psCollectBody');
      if(body2 && body2.style.display === 'none') togglePsCollectBox();
      document.getElementById('formMsg').textContent = '剪贴板内容未识别到采集字段，已放入上方粘贴框供核对。';
      return;
    }
    var tip = '✓ 已从剪贴板自动填入 ' + filled.length + ' 项：' + filled.join('、') + '（请核对机构与使用人后保存）。';
    document.getElementById('formMsg').textContent = tip;
    showToast('已一键填入 ' + filled.length + ' 项本机信息');
  }catch(e){
    var body3 = document.getElementById('psCollectBody');
    if(body3 && body3.style.display === 'none') togglePsCollectBox();
    showToast('请允许读取剪贴板，或在粘贴框按 Ctrl+V 后点击解析');
  }
}

try{
  initPsCollectUI();
  syncAutoSaveUI();
}catch(e){}

/* =====================================================================
   v4.2 shadcn/ui 交互模块：
   1. 浅色 / 暗黑双主题切换（自动持久化）
   2. 顶栏快捷搜索聚焦（⌘K / /）
   3. 资产表行内操作浮层菜单（修改 + ··· 更多）
   ===================================================================== */
function applyTheme(theme){
  var t = (theme === 'dark') ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  var sun = document.getElementById('themeIconSun');
  var moon = document.getElementById('themeIconMoon');
  var btn = document.getElementById('themeToggleBtn');
  if(sun) sun.style.display = (t === 'dark') ? 'block' : 'none';
  if(moon) moon.style.display = (t === 'dark') ? 'none' : 'block';
  if(btn) btn.title = (t === 'dark') ? '切换为浅色主题' : '切换为暗黑主题';
  if(typeof syncSettingsAppearanceChoices === 'function') syncSettingsAppearanceChoices();
}
function toggleTheme(){
  var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  var next = (cur === 'dark') ? 'light' : 'dark';
  applyTheme(next);
  try{ localStorage.setItem('workbench_theme_v42', next); }catch(e){}
  showToast(next === 'dark' ? '已切换为暗黑主题' : '已切换为浅色主题');
}
function initTheme(){
  var saved = '';
  try{ saved = localStorage.getItem('workbench_theme_v42') || ''; }catch(e){}
  if(saved === 'dark' || saved === 'light'){
    applyTheme(saved);
  } else {
    applyTheme('light');
  }
}

function focusGlobalSearch(){
  var tList = document.getElementById('tab-list');
  var tRack = document.getElementById('tab-rack');
  var tDrive = document.getElementById('tab-drive');
  var tInv = document.getElementById('tab-inventory');
  var targetInp = null;
  if(tList && tList.style.display!=='none') targetInp = document.getElementById('fQuickKw');
  else if(tRack && tRack.style.display!=='none') targetInp = document.getElementById('fRackKw');
  else if(tDrive && tDrive.style.display!=='none') targetInp = document.getElementById('fDriveKw');
  else if(tInv && tInv.style.display!=='none') targetInp = document.getElementById('invQuickVerify');
  if(!targetInp){
    if(isNavAllowed('asset-list')){
      navAction('asset-list');
      targetInp = document.getElementById('fQuickKw');
    } else if(isNavAllowed('rack-list')){
      navAction('rack-list');
      targetInp = document.getElementById('fRackKw');
    } else if(isNavAllowed('drive-list')){
      navAction('drive-list');
      targetInp = document.getElementById('fDriveKw');
    }
  }
  if(targetInp){
    setTimeout(function(){ targetInp.focus(); targetInp.select(); }, 30);
  }
}

var _rowPopoverNo = null;
function closeRowActionMenu(){
  var pop = document.getElementById('rowActionPopover');
  if(pop){ pop.classList.remove('open'); pop.innerHTML = ''; }
  _rowPopoverNo = null;
}
function openRowActionMenu(no, btnEl, ev){
  if(ev) ev.stopPropagation();
  var pop = document.getElementById('rowActionPopover');
  if(!pop || !btnEl) return;
  if(pop.classList.contains('open') && String(_rowPopoverNo) === String(no)){
    closeRowActionMenu();
    return;
  }
  _rowPopoverNo = no;
  var _popRow = (data||[]).find(function(x){ return Number(x['序号'])===Number(no); });
  var _popPhotoN = _popRow ? getAttachCountForRow(_popRow['类别'], _popRow['SN号']) : 0;
  var _popActiveLease = _popRow && isFeatureEnabled('leaseBilling') && String(_popRow['权属']||'').trim()==='租用' && !String(_popRow['退租日期']||'').trim();
  pop.innerHTML = ''
    + '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();editRow('+no+')"><span>完整表单编辑（含采集/传照）</span></button>'
    + '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();openSwapTransferModal('+no+')"><span>一键换机 / 资产调拨</span></button>'
    + (_popActiveLease ? '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();openReturnLeaseModal(\'asset\','+no+')"><span>办理设备退租 / 归还单</span></button>' : '')
    + '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();openPhotoLightbox('+no+',0)"><span>' + (_popPhotoN ? ('查看附件照片 ('+_popPhotoN+' 张)') : '查看 / 管理照片') + '</span></button>'
    + '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();uploadPhoto('+no+')"><span>上传设备照片</span></button>'
    + '<div class="row-popover-sep"></div>'
    + '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();cloneRow('+no+')"><span>复制同款新增</span></button>'
    + '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();copyRowSummary('+no+')"><span>复制核实摘要</span></button>'
    + '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();openLabelPrintModal('+no+')"><span>打印资产标签</span></button>'
    + (isFeatureEnabled('receiptPrint') ? '<button type="button" class="row-popover-item" onclick="closeRowActionMenu();openReceiptModal('+no+')"><span>打印领用/退库单</span></button>' : '')
    + '<div class="row-popover-sep"></div>'
    + '<button type="button" class="row-popover-item danger" onclick="closeRowActionMenu();delRow('+no+')"><span>删除该条记录</span></button>';
  pop.classList.add('open');
  var rect = btnEl.getBoundingClientRect();
  var popW = pop.offsetWidth || 156;
  var popH = pop.offsetHeight || 152;
  var left = Math.min(window.innerWidth - popW - 12, Math.max(12, rect.right - popW));
  var top = (rect.bottom + 6 + popH > window.innerHeight) ? Math.max(12, rect.top - popH - 6) : (rect.bottom + 6);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}

document.addEventListener('click', function(e){
  var pop = document.getElementById('rowActionPopover');
  if(pop && pop.classList.contains('open') && !pop.contains(e.target)){
    closeRowActionMenu();
  }
});
window.addEventListener('scroll', closeRowActionMenu, true);
window.addEventListener('resize', closeRowActionMenu);
window.addEventListener('keydown', function(e){ if(e.key === 'Escape') closeRowActionMenu(); });

try{ initTheme(); }catch(e){}

