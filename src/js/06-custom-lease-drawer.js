/* =====================================================================
   v5.3 自定义字段管理 + 电脑/服务器性能配置租赁时长计费与月度对账引擎
   ===================================================================== */
var _curCfScope = 'asset';
var _curLeaseDim = 'inst';

function getLeaseConfig(){
  var def = cloneDefaultConfig().leaseConfig;
  if(!TEXT_CONFIG.leaseConfig || typeof TEXT_CONFIG.leaseConfig !== 'object'){
    TEXT_CONFIG.leaseConfig = def;
  }
  var lc = TEXT_CONFIG.leaseConfig;
  if(!Array.isArray(lc.tiers)) lc.tiers = JSON.parse(JSON.stringify(DEFAULT_LEASE_TIERS));
  if(!lc.calcRates || typeof lc.calcRates !== 'object') lc.calcRates = Object.assign({}, def.calcRates);
  return lc;
}
function getLeaseWarnDays(){
  var lc = getLeaseConfig();
  var d = (lc.warnDays != null) ? Number(lc.warnDays) : 30;
  return isNaN(d) ? 30 : Math.max(0, Math.min(365, d));
}
function getLeaseRuleLabel(rule){
  if(rule==='calendar') return '按自然月天数折算';
  if(rule==='halfMonth') return '半月阶梯';
  if(rule==='ceilMonth') return '整月阶梯';
  return '月租÷30×天';
}
/* formatMoney 已统一定义于 01-core-assets.js，避免全局重复声明 */
function parseYmdLocal(dateStr){
  var s = fmtDate(dateStr);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  var p = s.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}
function todayYmdLocal(){
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function daysBetweenInclusive(startStr, endStr){
  var d1 = parseYmdLocal(startStr);
  var d2 = parseYmdLocal(endStr);
  if(!d1 || !d2 || d2 < d1) return 0;
  return Math.round((d2 - d1) / 86400000) + 1;
}
function formatLeaseDuration(days, cycle, hoursPerDay){
  var d = Math.max(0, Math.round(Number(days) || 0));
  if(!d) return '0 天';
  if(cycle === '按小时'){
    var hrs = d * (Number(hoursPerDay) || 24);
    return hrs + ' 小时（' + d + '天）';
  }
  if(d < 30) return d + ' 天';
  var mo = Math.floor(d / 30);
  var rem = d % 30;
  return rem ? (mo + '个月' + rem + '天（' + d + '天）') : (mo + '个月（' + d + '天）');
}
function calcFeeForDateRange(startStr, endStr, cycle, unitPrice, monthRule, hoursPerDay){
  var price = Number(unitPrice);
  if(!price || price <= 0 || isNaN(price)) return { days: daysBetweenInclusive(startStr, endStr), fee: 0 };
  var d1 = parseYmdLocal(startStr);
  var d2 = parseYmdLocal(endStr);
  if(!d1 || !d2 || d2 < d1) return { days: 0, fee: 0 };
  var days = Math.round((d2 - d1) / 86400000) + 1;
  var cyc = cycle || '按月';
  if(cyc === '按天'){
    return { days: days, fee: Math.round(price * days * 100) / 100 };
  }
  if(cyc === '按小时'){
    var hpd = Math.max(1, Math.min(24, Number(hoursPerDay) || 24));
    return { days: days, fee: Math.round(price * days * hpd * 100) / 100 };
  }
  // 按月计费：支持 4 种折算口径
  var rule = monthRule || 'exact30';
  var fee = 0;
  if(rule === 'exact30'){
    fee = price * (days / 30);
  } else if(rule === 'calendar'){
    // 按经过的每个自然月实际天数精确拆分
    var cur = new Date(d1.getFullYear(), d1.getMonth(), d1.getDate());
    while(cur <= d2){
      var y = cur.getFullYear(), m = cur.getMonth();
      var daysInMo = new Date(y, m + 1, 0).getDate();
      var moEnd = new Date(y, m, daysInMo);
      var segEnd = d2 < moEnd ? d2 : moEnd;
      var segDays = Math.round((segEnd - cur) / 86400000) + 1;
      fee += price * (segDays / daysInMo);
      cur = new Date(y, m + 1, 1);
    }
  } else if(rule === 'halfMonth'){
    var fullM = Math.floor(days / 30);
    var remD = days % 30;
    var extra = remD === 0 ? 0 : (remD < 15 ? 0.5 : 1);
    fee = price * (fullM + extra);
  } else if(rule === 'ceilMonth'){
    fee = price * Math.ceil(days / 30);
  } else {
    fee = price * (days / 30);
  }
  return { days: days, fee: Math.round(fee * 100) / 100 };
}
function calcLeaseMetrics(rec, asOfDateStr){
  var lc = getLeaseConfig();
  var isLeased = String(rec && rec['权属'] || '').trim() === '租用';
  var startDate = fmtDate(rec && rec['起租日期']);
  var dueDate = fmtDate(rec && rec['租期到期日']);
  var returnDate = fmtDate(rec && rec['退租日期']);
  var isReturned = !!(returnDate && /^\d{4}-\d{2}-\d{2}$/.test(returnDate));
  var cycle = String(rec && rec['计费方式'] || '').trim() || '按月';
  var unitPrice = Number(rec && rec['租赁单价']) || 0;
  var asOf = fmtDate(asOfDateStr) || todayYmdLocal();
  var effectiveEnd = isReturned ? returnDate : asOf;
  var span = (isLeased && startDate) ? calcFeeForDateRange(startDate, effectiveEnd, cycle, unitPrice, lc.monthRule, lc.hoursPerDay) : { days: 0, fee: 0 };
  var daysToExpire = (!isReturned && dueDate) ? daysUntilDateStr(dueDate) : null;
  var warnDays = getLeaseWarnDays();
  var expireState = 'normal';
  if(!isReturned && daysToExpire !== null){
    if(daysToExpire < 0) expireState = 'expired';
    else if(warnDays > 0 && daysToExpire <= warnDays) expireState = 'soon';
  }
  return {
    isLeased: isLeased,
    isReturned: isReturned,
    startDate: startDate,
    dueDate: dueDate,
    endDate: effectiveEnd,
    returnDate: returnDate,
    cycle: cycle,
    unitPrice: unitPrice,
    days: span.days,
    durationLabel: formatLeaseDuration(span.days, cycle, lc.hoursPerDay),
    totalFee: span.fee,
    daysToExpire: daysToExpire,
    expireState: expireState
  };
}
function calcLeasePeriodFee(rec, periodStartStr, periodEndStr){
  var lc = getLeaseConfig();
  var m = calcLeaseMetrics(rec);
  if(!m.isLeased || !m.startDate) return { days: 0, fee: 0 };
  var pStart = parseYmdLocal(periodStartStr);
  var pEnd = parseYmdLocal(periodEndStr);
  var lStart = parseYmdLocal(m.startDate);
  var lEnd = m.isReturned ? parseYmdLocal(m.returnDate) : pEnd;
  if(!pStart || !pEnd || !lStart || !lEnd) return { days: 0, fee: 0 };
  var ovStart = lStart > pStart ? lStart : pStart;
  var ovEnd = lEnd < pEnd ? lEnd : pEnd;
  if(ovEnd < ovStart) return { days: 0, fee: 0 };
  function toStr(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  return calcFeeForDateRange(toStr(ovStart), toStr(ovEnd), m.cycle, m.unitPrice, lc.monthRule, lc.hoursPerDay);
}
function getMonthBounds(ymStr){
  var s = String(ymStr || '').trim();
  var y, m;
  if(/^\d{4}-\d{2}$/.test(s)){
    var p = s.split('-'); y = Number(p[0]); m = Number(p[1]);
  } else {
    var now = new Date(); y = now.getFullYear(); m = now.getMonth() + 1;
  }
  var lastDay = new Date(y, m, 0).getDate();
  var ym = y + '-' + String(m).padStart(2, '0');
  return { ym: ym, start: ym + '-01', end: ym + '-' + String(lastDay).padStart(2, '0'), daysInMonth: lastDay };
}
function getAllLeaseEntries(settleYm){
  var bounds = getMonthBounds(settleYm);
  var out = [];
  (data || []).forEach(function(r){
    if(String(r['权属']||'').trim() !== '租用') return;
    var metrics = calcLeaseMetrics(r);
    var period = calcLeasePeriodFee(r, bounds.start, bounds.end);
    var spec = [r['CPU'], r['内存'], r['硬盘'], r['显卡']].filter(Boolean).join(' / ');
    out.push({
      src: 'asset',
      srcLabel: '终端资产',
      no: r['序号'],
      name: (r['类别']||'设备') + ' · ' + formatBrandModel(r['品牌'], r['型号']),
      spec: spec,
      sn: r['SN号'] || '',
      inst: r['机构'] || '未填机构',
      ownerUser: r['使用人'] || '—',
      vendor: r['租赁商'] || '未填租赁商',
      tier: r['配置档位'] || '未选档位',
      status: r['状态'] || '',
      metrics: metrics,
      period: period,
      raw: r
    });
  });
  (typeof rackData !== 'undefined' && Array.isArray(rackData) ? rackData : []).forEach(function(r){
    if(String(r['权属']||'').trim() !== '租用') return;
    var metrics = calcLeaseMetrics(r);
    var period = calcLeasePeriodFee(r, bounds.start, bounds.end);
    out.push({
      src: 'rack',
      srcLabel: '机房服务器',
      no: r['序号'],
      name: (r['设备类型']||'设备') + ' · ' + (r['设备名称'] || formatBrandModel(r['品牌'], r['型号'])),
      spec: r['规格配置'] || formatBrandModel(r['品牌'], r['型号']),
      sn: r['SN号'] || '',
      inst: r['所属机构'] || '未填机构',
      ownerUser: (r['机柜名称']||'') + (r['起始U位'] ? (' ' + r['起始U位'] + 'U') : ''),
      vendor: r['租赁商'] || '未填租赁商',
      tier: r['配置档位'] || '未选档位',
      status: r['状态'] || '',
      metrics: metrics,
      period: period,
      raw: r
    });
  });
  return out;
}
function updateLeaseNavBadges(){
  var entries = getAllLeaseEntries();
  var activeCnt = entries.filter(function(x){ return !x.metrics.isReturned; }).length;
  var side = document.getElementById('sideLeaseCount');
  if(side) side.textContent = String(activeCnt);
  var tab = document.getElementById('tabLeaseCount');
  if(tab) tab.textContent = String(activeCnt);
}
function jumpToLeaseSrc(src){
  navAction('lease-list');
  clearLeaseFilters();
  var el = document.getElementById('fLeaseSrc');
  if(el) el.value = src || '';
  renderLeasePage();
}
function updateHomeLeaseDashboard(){
  var fLeaseOn = isFeatureEnabled('leaseBilling');
  var card = document.getElementById('kpiCardLease');
  var panel = document.getElementById('homeLeasePanel');
  if(!fLeaseOn){
    if(card) card.style.display = 'none';
    if(panel) panel.style.display = 'none';
    return;
  }
  if(card) card.style.display = '';
  var now = new Date();
  var curYm = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0');
  var entries = getAllLeaseEntries(curYm);
  var active = entries.filter(function(x){ return !x.metrics.isReturned; });
  var activeA = active.filter(function(x){ return x.src==='asset'; });
  var activeR = active.filter(function(x){ return x.src==='rack'; });
  var expCnt = active.filter(function(x){ return x.metrics.expireState==='expired'; }).length;
  var soonCnt = active.filter(function(x){ return x.metrics.expireState==='soon'; }).length;
  var feeA = 0, feeR = 0, totalMonth = 0, totalAll = 0;
  entries.forEach(function(x){
    if(x.src==='asset') feeA += x.period.fee; else feeR += x.period.fee;
    totalMonth += x.period.fee;
    totalAll += x.metrics.totalFee;
  });

  var tagEl = document.getElementById('kpiLeaseActiveTag');
  if(tagEl) tagEl.textContent = active.length ? ('在租 ' + active.length + ' 台') : '暂无租用设备';
  var feeEl = document.getElementById('kpiLeaseMonthFee');
  if(feeEl) feeEl.textContent = '¥' + (totalMonth >= 1000 ? formatMoney(totalMonth).replace(/\.00$/,'') : formatMoney(totalMonth));
  var subEl = document.getElementById('kpiLeaseMonthSub');
  if(subEl) subEl.textContent = curYm + ' 应付租金';
  var barEl = document.getElementById('kpiLeaseBar');
  if(barEl){
    if(totalMonth > 0){
      var pA = Math.round(feeA / totalMonth * 100);
      var pR = Math.max(0, 100 - pA);
      barEl.innerHTML = '<div class="kpi-bar-seg" style="width:'+pA+'%;background:var(--chart-1)" title="终端电脑本月 ¥'+formatMoney(feeA)+'"></div>'
        + '<div class="kpi-bar-seg" style="width:'+pR+'%;background:var(--chart-2)" title="机房服务器本月 ¥'+formatMoney(feeR)+'"></div>';
    } else {
      barEl.innerHTML = '<div class="kpi-bar-seg" style="width:100%;background:var(--border)"></div>';
    }
  }
  var footEl = document.getElementById('kpiLeaseFoot');
  if(footEl){
    var warnTotal = expCnt + soonCnt;
    footEl.innerHTML = '<span class="kpi-chip" onclick="jumpToLeaseSrc(\'asset\')">租用终端 <b>'+activeA.length+'</b></span>'
      + '<span class="kpi-chip" onclick="jumpToLeaseSrc(\'rack\')">租用服务器 <b>'+activeR.length+'</b></span>'
      + (warnTotal
        ? ('<span class="kpi-chip" style="color:var(--danger);border-color:var(--danger-border)" onclick="jumpToLeaseState(\''+(expCnt?'expired':'expiring')+'\')">到期预警 <b>'+warnTotal+'</b></span>')
        : '<span class="kpi-chip" onclick="navAction(\'lease-list\')">月度对账</span>');
  }

  // 首页底部按需租赁分布表：仅在存在租用设备时显示
  if(panel){
    if(!entries.length){
      panel.style.display = 'none';
    } else {
      panel.style.display = '';
      var mh = document.getElementById('homeLeaseMonthHead');
      if(mh) mh.textContent = curYm + ' 应付（元）';
      var byInst = {};
      entries.forEach(function(it){
        var k = it.inst || '未填机构';
        if(!byInst[k]) byInst[k] = { inst: k, aCnt: 0, rCnt: 0, warn: 0, monthFee: 0, totalFee: 0 };
        if(!it.metrics.isReturned){
          if(it.src==='asset') byInst[k].aCnt++; else byInst[k].rCnt++;
          if(it.metrics.expireState==='expired' || it.metrics.expireState==='soon') byInst[k].warn++;
        }
        byInst[k].monthFee += it.period.fee;
        byInst[k].totalFee += it.metrics.totalFee;
      });
      var rows = Object.keys(byInst).map(function(k){ return byInst[k]; }).sort(function(a,b){ return b.monthFee - a.monthFee || b.totalFee - a.totalFee; });
      var tb = document.getElementById('homeLeaseSummaryBody');
      if(tb){
        var h = rows.map(function(g){
          var pct = totalMonth > 0 ? Math.round(g.monthFee / totalMonth * 1000) / 10 : (totalAll > 0 ? Math.round(g.totalFee / totalAll * 1000) / 10 : 0);
          return '<tr style="cursor:pointer" onclick="navAction(\'lease-list\')">'
            + '<td><b>'+esc(g.inst)+'</b></td>'
            + '<td class="mono-val">'+g.aCnt+'</td>'
            + '<td class="mono-val">'+g.rCnt+'</td>'
            + '<td class="mono-val">'+(g.warn ? ('<span class="mini-tag warn">'+g.warn+' 台</span>') : '<span style="color:var(--text-muted)">0</span>')+'</td>'
            + '<td class="money-val">¥'+formatMoney(g.monthFee)+'</td>'
            + '<td class="money-val">¥'+formatMoney(g.totalFee)+'</td>'
            + '<td><div class="inline-share-cell"><div class="inline-share-track"><div class="inline-share-fill" style="width:'+Math.min(100, pct)+'%"></div></div><span class="mono-val" style="font-size:11.5px">'+pct+'%</span></div></td>'
            + '</tr>';
        }).join('');
        h += '<tr style="background:var(--subtle-bg);font-weight:700"><td>合计</td><td class="mono-val">'+activeA.length+'</td><td class="mono-val">'+activeR.length+'</td><td class="mono-val">'+(expCnt+soonCnt)+'</td><td class="money-val">¥'+formatMoney(totalMonth)+'</td><td class="money-val">¥'+formatMoney(totalAll)+'</td><td class="mono-val">100%</td></tr>';
        tb.innerHTML = h;
      }
    }
  }
}

/* ----- 1. 内置字段别名/启停 + 自定义字段管理 UI 与动态表单联动 ----- */
var ASSET_BUILTIN_FIELD_META = [
  { key:'序号',       desc:'台账唯一流水号（核心必留）',             locked:true },
  { key:'类别',       desc:'主机 / 显示器 / 笔记本等分类（核心必留）', locked:true, formId:'inCat', filterId:'fCat' },
  { key:'机构',       desc:'公司/分公司/部门归属',                    formId:'inInst', filterId:'fInst' },
  { key:'品牌',       desc:'设备厂商（Lenovo / Dell / HP 等）',       formId:'inBrand', filterId:'fBrand' },
  { key:'型号',       desc:'具体机型',                                formId:'inModel', filterId:'fModel' },
  { key:'SN号',       desc:'设备序列号，绑定条码/照片目录（核心必留）', locked:true, formId:'inSn', filterId:'fSn' },
  { key:'使用人',     desc:'领用员工姓名',                            formId:'inUser', filterId:'fUser' },
  { key:'域账号',     desc:'AD 域账号 / 登录账号',                    formId:'inDomain' },
  { key:'计算机名',   desc:'主机名 / 资产计算机编号',                 formId:'inComp', filterId:'fComp' },
  { key:'位置',       desc:'工位号 / 存放库房位置',                   formId:'inLoc' },
  { key:'出厂日期',   desc:'出厂或采购日期（用于换机年限核算）',      formId:'inDate', filterId:'fYear' },
  { key:'状态',       desc:'在用 / 闲置 / 备用 / 退域（核心必留）',    locked:true, formId:'inStatus', filterId:'fStatus' },
  { key:'系统',       desc:'操作系统（Windows 11 / macOS 等）',       formId:'inSys', filterId:'fSys' },
  { key:'版本',       desc:'系统版本号（如 24H2）',                   formId:'inVer', filterId:'fVer' },
  { key:'内存',       desc:'内存容量（如 16GB / 32GB）',              formId:'inMem' },
  { key:'CPU',        desc:'处理器型号',                              formId:'inCpu' },
  { key:'硬盘',       desc:'硬盘容量与规格',                          formId:'inDisk' },
  { key:'显卡',       desc:'显卡型号',                                formId:'inGpu' },
  { key:'MAC地址',    desc:'网卡物理地址（排障用）',                  formId:'inMac' },
  { key:'保修到期',   desc:'维保截止日期（维保提醒用）',              formId:'inWarranty' },
  { key:'借用归还日', desc:'临时借出约定归还日',                      formId:'inBorrowDue' },
  { key:'备注',       desc:'手工补充说明',                            formId:'inNote', filterId:'fNote' }
];
var RACK_BUILTIN_FIELD_META = [
  { key:'序号',     desc:'机房台账流水号（核心必留）',     locked:true },
  { key:'机柜名称', desc:'所属机柜（核心必留）',           locked:true, formId:'rCab', filterId:'fRackCab' },
  { key:'起始U位',  desc:'安装起始 U 位（核心必留）',      locked:true, formId:'rStartU' },
  { key:'占用U数',  desc:'设备高度 U 数（核心必留）',      locked:true, formId:'rSizeU' },
  { key:'设备类型', desc:'服务器 / 交换机 / 防火墙等（必留）', locked:true, formId:'rType', filterId:'fRackType' },
  { key:'设备名称', desc:'设备角色或业务用途名称',         formId:'rName' },
  { key:'品牌',     desc:'厂商名称（核心必留）',           locked:true, formId:'rBrand', filterId:'fRackBrand' },
  { key:'型号',     desc:'设备型号（核心必留）',           locked:true, formId:'rModel' },
  { key:'SN号',     desc:'序列号（核心必留）',             locked:true, formId:'rSn' },
  { key:'所属机构', desc:'归属公司或部门',                 formId:'rInst' },
  { key:'状态',     desc:'在用 / 备用 / 闲置 / 下架',      formId:'rStatus', filterId:'fRackStatus' },
  { key:'规格配置', desc:'服务器 CPU/内存/磁盘/GPU 规格',  formId:'rSpec' },
  { key:'备注',     desc:'端口分配与上下联拓扑备注',       formId:'rNote' }
];

function renderBuiltinFieldSettings(){
  var tbody = document.getElementById('builtinFieldSettingsTbody');
  if(!tbody) return;
  var meta = (_curCfScope === 'rack') ? RACK_BUILTIN_FIELD_META : ASSET_BUILTIN_FIELD_META;
  tbody.innerHTML = meta.map(function(m){
    var ov = getFieldOverride(_curCfScope, m.key);
    var alias = (ov && ov.label) ? ov.label : '';
    var disabled = isFieldDisabled(_curCfScope, m.key);
    var toggleHtml = m.locked
      ? '<span class="cf-pill">核心必留</span>'
      : '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;margin:0"><input type="checkbox"'+(!disabled?' checked':'')+' onchange="onBuiltinFieldToggle(\''+_curCfScope+'\',\''+escJs(m.key)+'\',this.checked)"><span>'+(!disabled?'启用':'已隐藏')+'</span></label>';
    var inputHtml = (m.key === '序号')
      ? '<span style="color:var(--text-muted);font-size:12px">固定为「序号」</span>'
      : '<input value="'+esc(alias)+'" placeholder="'+esc(m.key)+'（默认）" style="height:30px;font-size:12.5px" onchange="onBuiltinFieldAliasChange(\''+_curCfScope+'\',\''+escJs(m.key)+'\',this.value)">';
    return '<tr>'
      + '<td><b>'+esc(m.key)+'</b></td>'
      + '<td>'+inputHtml+'</td>'
      + '<td style="color:var(--text-sub)">'+esc(m.desc)+'</td>'
      + '<td>'+toggleHtml+'</td>'
      + '</tr>';
  }).join('');
}
function onBuiltinFieldAliasChange(scope, rawKey, rawVal){
  var val = String(rawVal || '').trim().replace(/[,\r\n"]/g, '');
  if(!TEXT_CONFIG.fieldOverrides) TEXT_CONFIG.fieldOverrides = { asset: {}, rack: {} };
  if(!TEXT_CONFIG.fieldOverrides[scope]) TEXT_CONFIG.fieldOverrides[scope] = {};
  var cur = TEXT_CONFIG.fieldOverrides[scope][rawKey] || {};
  if(val && val !== rawKey) cur.label = val;
  else delete cur.label;
  if(!cur.label && !cur.disabled) delete TEXT_CONFIG.fieldOverrides[scope][rawKey];
  else TEXT_CONFIG.fieldOverrides[scope][rawKey] = cur;
  persistAppSettings();
  applyFieldOverridesToDOM();
  renderList();
  renderRackAll();
  showToast(val && val !== rawKey ? ('✓ 已将「'+rawKey+'」显示名称改为「'+val+'」') : ('已恢复「'+rawKey+'」默认名称'));
}
function onBuiltinFieldToggle(scope, rawKey, enabled){
  if(!TEXT_CONFIG.fieldOverrides) TEXT_CONFIG.fieldOverrides = { asset: {}, rack: {} };
  if(!TEXT_CONFIG.fieldOverrides[scope]) TEXT_CONFIG.fieldOverrides[scope] = {};
  var cur = TEXT_CONFIG.fieldOverrides[scope][rawKey] || {};
  if(!enabled) cur.disabled = true;
  else delete cur.disabled;
  if(!cur.label && !cur.disabled) delete TEXT_CONFIG.fieldOverrides[scope][rawKey];
  else TEXT_CONFIG.fieldOverrides[scope][rawKey] = cur;
  persistAppSettings();
  renderBuiltinFieldSettings();
  applyFieldOverridesToDOM();
  renderList();
  renderRackAll();
  showToast(enabled ? ('✓ 已启用字段：'+getFieldLabel(scope, rawKey)) : ('已隐藏字段：'+getFieldLabel(scope, rawKey)+'（表单与列表同步隐藏）'));
}
function resetBuiltinFieldOverrides(){
  showConfirmModal('恢复内置字段默认名称与显示', '确定将当前「'+(_curCfScope==='rack'?'机房设备表':'终端资产表')+'」的所有内置字段名称和启停状态恢复为系统默认吗？（不影响已添加的自定义扩展字段）', '恢复默认', function(){
    if(!TEXT_CONFIG.fieldOverrides) TEXT_CONFIG.fieldOverrides = { asset: {}, rack: {} };
    TEXT_CONFIG.fieldOverrides[_curCfScope] = {};
    persistAppSettings();
    renderBuiltinFieldSettings();
    applyFieldOverridesToDOM();
    renderList();
    renderRackAll();
    showToast('✓ 已恢复默认字段名称与显示状态');
  }, false);
}
function updateLabelTextKeepChildren(labelEl, newText){
  if(!labelEl) return;
  // 若 label 内含子 span（如 <span>计算机名</span><span>[自动生成编号]</span> 或 <span>类别（精确）</span>）
  var firstSpan = labelEl.querySelector(':scope > span');
  if(firstSpan && labelEl.childNodes.length >= 1){
    firstSpan.textContent = newText;
    return;
  }
  // 否则仅替换首个文本节点，保留末尾 <b>*</b> 等必填星号
  var star = labelEl.querySelector('b');
  if(star){
    labelEl.innerHTML = esc(newText) + ' <b>*</b>';
  } else {
    labelEl.textContent = newText;
  }
}
function applyFieldOverridesToDOM(){
  // 1. 终端资产表：表单 + 筛选区 + 表头
  ASSET_BUILTIN_FIELD_META.forEach(function(m){
    var disp = getFieldLabel('asset', m.key);
    var dis = isFieldDisabled('asset', m.key);
    if(m.formId){
      var inp = document.getElementById(m.formId);
      if(inp && inp.parentNode){
        var lbl = inp.parentNode.querySelector('label');
        if(lbl) updateLabelTextKeepChildren(lbl, disp);
        // 不覆盖维保总开关隐藏逻辑
        if(m.key==='保修到期' || m.key==='借用归还日'){
          inp.parentNode.style.display = (isFeatureEnabled('warrantyBorrow') && !dis) ? '' : 'none';
        } else {
          inp.parentNode.style.display = dis ? 'none' : '';
        }
      }
    }
    if(m.filterId){
      var fel = document.getElementById(m.filterId);
      if(fel && fel.parentNode){
        var flbl = fel.parentNode.querySelector('label');
        if(flbl){
          var suffix = (m.filterId==='fYear') ? '年份' : '';
          updateLabelTextKeepChildren(flbl, disp + suffix);
        }
        fel.parentNode.style.display = dis ? 'none' : '';
      }
    }
  });
  if(typeof toggleCategoryFields==='function') toggleCategoryFields();
  renderAssetTableHead();

  // 2. 机房设备表：表单 + 筛选区
  RACK_BUILTIN_FIELD_META.forEach(function(m){
    var disp = getFieldLabel('rack', m.key);
    var dis = isFieldDisabled('rack', m.key);
    if(m.formId){
      var inp = document.getElementById(m.formId);
      if(inp && inp.parentNode){
        var lbl = inp.parentNode.querySelector('label');
        if(lbl) updateLabelTextKeepChildren(lbl, disp);
        inp.parentNode.style.display = dis ? 'none' : '';
      }
    }
    if(m.filterId){
      var fel = document.getElementById(m.filterId);
      if(fel && fel.parentNode){
        var flbl = fel.parentNode.querySelector('label');
        if(flbl) updateLabelTextKeepChildren(flbl, disp);
        fel.parentNode.style.display = dis ? 'none' : '';
      }
    }
  });
}

function switchCustomFieldScope(scope){
  _curCfScope = (scope === 'rack') ? 'rack' : 'asset';
  cancelEditCustomField();
  document.querySelectorAll('#cfScopeTabs button').forEach(function(btn){
    btn.classList.toggle('active', btn.getAttribute('data-scope') === _curCfScope);
  });
  renderCustomFieldsSettings();
}
function onCfNewTypeChange(){
  var t = document.getElementById('cfNewType') ? document.getElementById('cfNewType').value : 'text';
  var lbl = document.getElementById('cfNewOptLabel');
  var inp = document.getElementById('cfNewOptions');
  if(!lbl || !inp) return;
  if(t === 'select'){
    lbl.textContent = '下拉选项列表（逗号分隔）';
    inp.placeholder = '如：研发部,财务部,行政部';
  } else if(t === 'date'){
    lbl.textContent = '字段说明（选填）';
    inp.placeholder = '如：财务入账日期';
  } else if(t === 'number'){
    lbl.textContent = '单位 / 输入提示（选填）';
    inp.placeholder = '如：元 / W（瓦）';
  } else {
    lbl.textContent = '输入提示（选填）';
    inp.placeholder = '如：FA-2026-001';
  }
}
function renderCustomFieldsSettings(){
  renderBuiltinFieldSettings();
  var tbody = document.getElementById('cfSettingsTbody');
  if(!tbody) return;
  var list = getCustomFields(_curCfScope);
  var typeMap = { text:'单行文本', select:'下拉选项', date:'日期', number:'数字' };
  if(!list.length){
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:18px">当前「'+(_curCfScope==='rack'?'机房设备表':'终端资产表')+'」还没有自定义字段，可在上方自由添加（例如：固定资产编号、采购合同号、成本中心、功耗等）。</td></tr>';
  } else {
    tbody.innerHTML = list.map(function(cf, idx){
      var optTxt = cf.type === 'select' ? (cf.options || '未填选项') : (cf.placeholder || '—');
      return '<tr>'
        + '<td><b>'+esc(cf.name)+'</b></td>'
        + '<td><span class="cf-pill">'+esc(typeMap[cf.type] || '单行文本')+'</span></td>'
        + '<td style="max-width:220px;color:var(--text-sub)">'+esc(optTxt)+'</td>'
        + '<td><input type="checkbox"'+(cf.showInTable!==false?' checked':'')+' onchange="toggleCustomFieldProp(\''+_curCfScope+'\','+idx+',\'showInTable\',this.checked)"></td>'
        + '<td><input type="checkbox"'+(cf.searchable!==false?' checked':'')+' onchange="toggleCustomFieldProp(\''+_curCfScope+'\','+idx+',\'searchable\',this.checked)"></td>'
        + '<td class="op"><button type="button" onclick="editCustomField(\''+_curCfScope+'\','+idx+')">编辑</button><button type="button" onclick="moveCustomField(\''+_curCfScope+'\','+idx+',-1)"'+(idx===0?' disabled':'')+'>↑</button><button type="button" onclick="moveCustomField(\''+_curCfScope+'\','+idx+',1)"'+(idx===list.length-1?' disabled':'')+'>↓</button><button type="button" class="op-del" onclick="deleteCustomField(\''+_curCfScope+'\','+idx+')">删除</button></td>'
        + '</tr>';
    }).join('');
  }
  // 展示 CSV 中检测到但尚未注册的外部未知列（支持一键转正）
  var extraBox = document.getElementById('cfDetectedExtraBox');
  if(extraBox){
    var extras = (_curCfScope === 'rack' ? _csvExtraRackCols : _csvExtraAssetCols) || [];
    var curNames = list.map(function(f){ return f.name; });
    var pending = extras.filter(function(c){ return curNames.indexOf(c) < 0; });
    if(pending.length){
      extraBox.style.display = 'block';
      extraBox.innerHTML = '<div style="font-weight:600;margin-bottom:6px">检测到当前 CSV 中包含 '+pending.length+' 个外部扩展列（保存时会自动透传保留，也可一键转为正式自定义字段以便在表单编辑）：</div>'
        + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
        + pending.map(function(c){ return '<button type="button" class="secondary" style="padding:3px 10px;font-size:12px" onclick="adoptExtraCsvCol(\''+_curCfScope+'\',\''+escJs(c)+'\')">＋ 转正列：'+esc(c)+'</button>'; }).join('')
        + '</div>';
    } else {
      extraBox.style.display = 'none';
      extraBox.innerHTML = '';
    }
  }
  updateSettingsNavCount();
}
function editCustomField(scope, idx){
  var arr = TEXT_CONFIG.customFields && TEXT_CONFIG.customFields[scope];
  if(!Array.isArray(arr) || !arr[idx]) return;
  var cf = arr[idx];
  var editIdxEl = document.getElementById('cfEditIdx');
  if(editIdxEl) editIdxEl.value = String(idx);
  if(document.getElementById('cfNewName')) document.getElementById('cfNewName').value = cf.name || '';
  if(document.getElementById('cfNewType')) document.getElementById('cfNewType').value = cf.type || 'text';
  onCfNewTypeChange();
  if(document.getElementById('cfNewOptions')) document.getElementById('cfNewOptions').value = (cf.type==='select' ? (cf.options||'') : (cf.placeholder||''));
  if(document.getElementById('cfNewShowInTable')) document.getElementById('cfNewShowInTable').checked = cf.showInTable !== false;
  if(document.getElementById('cfNewSearchable')) document.getElementById('cfNewSearchable').checked = cf.searchable !== false;
  if(document.getElementById('cfFormNameLabel')) document.getElementById('cfFormNameLabel').innerHTML = '修改字段名称（改名将自动迁移已有数据） <b>*</b>';
  if(document.getElementById('cfSubmitBtn')) document.getElementById('cfSubmitBtn').textContent = '保存修改';
  if(document.getElementById('cfCancelEditBtn')) document.getElementById('cfCancelEditBtn').style.display = '';
  if(document.getElementById('cfNewName')) document.getElementById('cfNewName').focus();
}
function cancelEditCustomField(){
  var editIdxEl = document.getElementById('cfEditIdx');
  if(editIdxEl) editIdxEl.value = '-1';
  if(document.getElementById('cfNewName')) document.getElementById('cfNewName').value = '';
  if(document.getElementById('cfNewType')) document.getElementById('cfNewType').value = 'text';
  onCfNewTypeChange();
  if(document.getElementById('cfNewOptions')) document.getElementById('cfNewOptions').value = '';
  if(document.getElementById('cfNewShowInTable')) document.getElementById('cfNewShowInTable').checked = true;
  if(document.getElementById('cfNewSearchable')) document.getElementById('cfNewSearchable').checked = true;
  if(document.getElementById('cfFormNameLabel')) document.getElementById('cfFormNameLabel').innerHTML = '新增字段名称 <b>*</b>';
  if(document.getElementById('cfSubmitBtn')) document.getElementById('cfSubmitBtn').textContent = '＋ 添加字段';
  if(document.getElementById('cfCancelEditBtn')) document.getElementById('cfCancelEditBtn').style.display = 'none';
}
function addCustomFieldFromSettings(){
  var editIdx = parseInt(document.getElementById('cfEditIdx') ? document.getElementById('cfEditIdx').value : '-1', 10);
  var isEditing = !isNaN(editIdx) && editIdx >= 0;
  var nameEl = document.getElementById('cfNewName');
  var typeEl = document.getElementById('cfNewType');
  var optEl = document.getElementById('cfNewOptions');
  var showEl = document.getElementById('cfNewShowInTable');
  var searchEl = document.getElementById('cfNewSearchable');
  var name = nameEl ? nameEl.value.trim().replace(/[,\r\n"]/g, '') : '';
  if(!name){
    showToast('请填写自定义字段名称');
    if(nameEl) nameEl.focus();
    return;
  }
  var builtin = (_curCfScope === 'rack') ? getAllBuiltinRackCols() : getAllBuiltinAssetCols();
  if(builtin.indexOf(name) >= 0){
    showToast('「'+name+'」是系统内置字段，不能重复添加');
    return;
  }
  if(!TEXT_CONFIG.customFields) TEXT_CONFIG.customFields = { asset: [], rack: [] };
  if(!Array.isArray(TEXT_CONFIG.customFields[_curCfScope])) TEXT_CONFIG.customFields[_curCfScope] = [];
  var arr = TEXT_CONFIG.customFields[_curCfScope];
  if(arr.some(function(f, i){ return f.name === name && (!isEditing || i !== editIdx); })){
    showToast('字段「'+name+'」已存在');
    return;
  }
  var type = typeEl ? typeEl.value : 'text';
  var rawOpt = optEl ? optEl.value.trim() : '';
  var nextObj = {
    name: name,
    type: type,
    options: type === 'select' ? rawOpt : '',
    placeholder: type !== 'select' ? rawOpt : '',
    showInTable: !!(showEl ? showEl.checked : true),
    searchable: !!(searchEl ? searchEl.checked : true)
  };
  if(isEditing && arr[editIdx]){
    var oldName = arr[editIdx].name;
    arr[editIdx] = nextObj;
    // 若重命名了字段，自动把内存中已有台账数据迁移到新字段名下
    if(oldName && oldName !== name){
      var rows = (_curCfScope === 'rack') ? (typeof rackData!=='undefined' ? rackData : []) : (data || []);
      var movedCnt = 0;
      rows.forEach(function(r){
        if(r && Object.prototype.hasOwnProperty.call(r, oldName)){
          r[name] = r[oldName];
          delete r[oldName];
          movedCnt++;
        }
      });
      if(movedCnt){
        if(_curCfScope === 'rack') markRackDirty('自定义字段「'+oldName+'」已重命名为「'+name+'」并迁移 '+movedCnt+' 条记录，请保存机房 CSV。');
        else markDirty('自定义字段「'+oldName+'」已重命名为「'+name+'」并迁移 '+movedCnt+' 条记录，请保存资产 CSV。');
      }
    }
    cancelEditCustomField();
    persistAppSettings();
    syncCustomFieldsEverywhere();
    showToast('✓ 已更新自定义字段：' + name);
    return;
  }
  arr.push(nextObj);
  cancelEditCustomField();
  persistAppSettings();
  syncCustomFieldsEverywhere();
  showToast('✓ 已添加自定义字段：' + name);
}
function adoptExtraCsvCol(scope, colName){
  if(!TEXT_CONFIG.customFields) TEXT_CONFIG.customFields = { asset: [], rack: [] };
  if(!Array.isArray(TEXT_CONFIG.customFields[scope])) TEXT_CONFIG.customFields[scope] = [];
  if(TEXT_CONFIG.customFields[scope].some(function(f){ return f.name === colName; })) return;
  TEXT_CONFIG.customFields[scope].push({ name: colName, type: 'text', options: '', placeholder: '', showInTable: true, searchable: true });
  persistAppSettings();
  syncCustomFieldsEverywhere();
  showToast('✓ 已将 CSV 扩展列「' + colName + '」转为正式自定义字段');
}
function moveCustomField(scope, idx, delta){
  var arr = TEXT_CONFIG.customFields && TEXT_CONFIG.customFields[scope];
  if(!Array.isArray(arr)) return;
  var target = idx + delta;
  if(target < 0 || target >= arr.length) return;
  var tmp = arr[idx]; arr[idx] = arr[target]; arr[target] = tmp;
  persistAppSettings();
  syncCustomFieldsEverywhere();
}
function toggleCustomFieldProp(scope, idx, prop, val){
  var arr = TEXT_CONFIG.customFields && TEXT_CONFIG.customFields[scope];
  if(!Array.isArray(arr) || !arr[idx]) return;
  arr[idx][prop] = !!val;
  persistAppSettings();
  syncCustomFieldsEverywhere();
}
function deleteCustomField(scope, idx){
  var arr = TEXT_CONFIG.customFields && TEXT_CONFIG.customFields[scope];
  if(!Array.isArray(arr) || !arr[idx]) return;
  var cfName = arr[idx].name;
  showConfirmModal('确认删除自定义字段', '确定从配置中移除自定义字段「'+cfName+'」吗？（已写入本地 CSV 中的历史列数据不会被自动破坏，随时可再同名恢复。）', '确认删除', function(){
    arr.splice(idx, 1);
    persistAppSettings();
    syncCustomFieldsEverywhere();
    showToast('已删除自定义字段：' + cfName);
  }, true);
}
function syncCustomFieldsEverywhere(){
  renderCustomFieldsSettings();
  renderDynamicCustomFieldsForm('asset');
  renderDynamicCustomFieldsForm('rack');
  renderAssetTableHead();
  renderList();
  renderRackAll();
  updateSettingsNavCount();
}
function renderDynamicCustomFieldsForm(scope){
  var isRack = scope === 'rack';
  var wrap = document.getElementById(isRack ? 'rackCustomFieldsWrap' : 'assetCustomFieldsWrap');
  var titleEl = document.getElementById(isRack ? 'rackCustomFieldsTitle' : 'assetCustomFieldsTitle');
  if(!wrap) return;
  var fields = getCustomFields(scope);
  if(titleEl) titleEl.style.display = fields.length ? '' : 'none';
  if(!fields.length){ wrap.innerHTML = ''; return; }
  var prefix = isRack ? 'cf_rack_' : 'cf_asset_';
  wrap.innerHTML = fields.map(function(cf, i){
    var id = prefix + i;
    var inputHtml = '';
    if(cf.type === 'select'){
      var opts = String(cf.options || '').split(/[,，;\n]+/).map(function(x){ return x.trim(); }).filter(Boolean);
      inputHtml = '<select id="'+id+'" data-cf-name="'+esc(cf.name)+'"><option value=""></option>'
        + opts.map(function(o){ return '<option value="'+esc(o)+'">'+esc(o)+'</option>'; }).join('')
        + '</select>';
    } else if(cf.type === 'date'){
      inputHtml = '<input id="'+id+'" data-cf-name="'+esc(cf.name)+'" type="date">';
    } else if(cf.type === 'number'){
      inputHtml = '<input id="'+id+'" data-cf-name="'+esc(cf.name)+'" type="number" step="any" placeholder="'+esc(cf.placeholder||'输入数字')+'">';
    } else {
      inputHtml = '<input id="'+id+'" data-cf-name="'+esc(cf.name)+'" placeholder="'+esc(cf.placeholder||('填写'+cf.name))+'">';
    }
    return '<div><label>'+esc(cf.name)+'</label>'+inputHtml+'</div>';
  }).join('');
}
function readDynamicCustomFieldsFromForm(scope){
  var wrap = document.getElementById(scope === 'rack' ? 'rackCustomFieldsWrap' : 'assetCustomFieldsWrap');
  var res = {};
  if(!wrap) return res;
  wrap.querySelectorAll('[data-cf-name]').forEach(function(el){
    var k = el.getAttribute('data-cf-name');
    if(k) res[k] = (el.value || '').trim();
  });
  return res;
}
function fillDynamicCustomFieldsForm(scope, rec){
  var wrap = document.getElementById(scope === 'rack' ? 'rackCustomFieldsWrap' : 'assetCustomFieldsWrap');
  if(!wrap || !rec) return;
  var fields = getCustomFields(scope);
  wrap.querySelectorAll('[data-cf-name]').forEach(function(el){
    var k = el.getAttribute('data-cf-name');
    var cf = fields.find(function(f){ return f.name === k; });
    var v = (cf && cf.type === 'date') ? fmtDate(rec[k]) : String(rec[k] || '');
    if(el.tagName === 'SELECT' && v && !Array.prototype.some.call(el.options, function(o){ return o.value === v; })){
      var opt = document.createElement('option'); opt.value = v; opt.textContent = v; el.appendChild(opt);
    }
    el.value = v;
  });
}
function resetDynamicCustomFieldsForm(scope){
  var wrap = document.getElementById(scope === 'rack' ? 'rackCustomFieldsWrap' : 'assetCustomFieldsWrap');
  if(!wrap) return;
  wrap.querySelectorAll('[data-cf-name]').forEach(function(el){ el.value = ''; });
}

/* ----- 2. 性能配置档位、表单租赁联动与硬件估算器 ----- */
function populateLeaseTierSelects(){
  var lc = getLeaseConfig();
  function fillOne(selId, scope){
    var sel = document.getElementById(selId);
    if(!sel) return;
    var cur = sel.value;
    var tiers = lc.tiers.filter(function(t){ return t.scope === scope; });
    var html = '<option value="">（手动填写单价，不套用档位）</option>';
    tiers.forEach(function(t){
      html += '<option value="'+esc(t.name)+'">'+esc(t.name)+' — ¥'+esc(t.price)+'/'+esc((t.cycle||'按月').replace(/^按/,''))+(t.spec?('（'+esc(t.spec)+'）'):'')+'</option>';
    });
    sel.innerHTML = html;
    if(cur && Array.prototype.some.call(sel.options, function(o){ return o.value === cur; })) sel.value = cur;
  }
  fillOne('inLeaseTier', 'asset');
  fillOne('rLeaseTier', 'rack');
}
function toggleAssetLeaseFields(){
  var fOn = isFeatureEnabled('leaseBilling');
  var ownEl = document.getElementById('inOwnership');
  var show = fOn && ownEl && ownEl.value === '租用';
  document.querySelectorAll('.asset-lease-sub').forEach(function(el){ el.style.display = show ? '' : 'none'; });
  if(!show){
    var est = document.getElementById('assetHwEstBox'); if(est) est.style.display = 'none';
  }
  updateAssetLeasePreview();
}
function toggleRackLeaseFields(){
  var fOn = isFeatureEnabled('leaseBilling');
  var ownEl = document.getElementById('rOwnership');
  var show = fOn && ownEl && ownEl.value === '租用';
  document.querySelectorAll('.rack-lease-sub').forEach(function(el){ el.style.display = show ? '' : 'none'; });
  if(!show){
    var est = document.getElementById('rackHwEstBox'); if(est) est.style.display = 'none';
  }
  updateRackLeasePreview();
}
function findLeaseTierByName(scope, name){
  var lc = getLeaseConfig();
  return lc.tiers.find(function(t){ return t.scope === scope && t.name === name; }) || null;
}
function onAssetLeaseTierChange(){
  var name = document.getElementById('inLeaseTier') ? document.getElementById('inLeaseTier').value : '';
  var t = findLeaseTierByName('asset', name);
  if(t){
    if(document.getElementById('inLeaseCycle')) document.getElementById('inLeaseCycle').value = t.cycle || '按月';
    if(document.getElementById('inLeasePrice')) document.getElementById('inLeasePrice').value = t.price != null ? t.price : '';
    // 如果硬件配置栏位为空，顺带自动补全参考配置
    if(t.cpu && document.getElementById('inCpu') && !document.getElementById('inCpu').value.trim()) document.getElementById('inCpu').value = t.cpu;
    if(t.disk && document.getElementById('inDisk') && !document.getElementById('inDisk').value.trim()) document.getElementById('inDisk').value = t.disk;
    if(t.gpu && document.getElementById('inGpu') && !document.getElementById('inGpu').value.trim()) document.getElementById('inGpu').value = t.gpu;
    if(t.mem && document.getElementById('inMem') && !document.getElementById('inMem').value.trim()) setSelectOrNew('inMem','newInMem', t.mem);
  }
  updateAssetLeasePreview();
}
function applyAssetTierSpecs(){
  var name = document.getElementById('inLeaseTier') ? document.getElementById('inLeaseTier').value : '';
  var t = findLeaseTierByName('asset', name);
  if(!t){ showToast('请先选择一个性能配置档位'); return; }
  if(t.cpu && document.getElementById('inCpu')) document.getElementById('inCpu').value = t.cpu;
  if(t.mem) setSelectOrNew('inMem','newInMem', t.mem);
  if(t.disk && document.getElementById('inDisk')) document.getElementById('inDisk').value = t.disk;
  if(t.gpu && document.getElementById('inGpu')) document.getElementById('inGpu').value = t.gpu;
  showToast('已同步档位「'+t.name+'」参考配置');
}
function onRackLeaseTierChange(){
  var name = document.getElementById('rLeaseTier') ? document.getElementById('rLeaseTier').value : '';
  var t = findLeaseTierByName('rack', name);
  if(t){
    if(document.getElementById('rLeaseCycle')) document.getElementById('rLeaseCycle').value = t.cycle || '按月';
    if(document.getElementById('rLeasePrice')) document.getElementById('rLeasePrice').value = t.price != null ? t.price : '';
    if(t.spec && document.getElementById('rSpec') && !document.getElementById('rSpec').value.trim()) document.getElementById('rSpec').value = t.spec;
  }
  updateRackLeasePreview();
}
function applyRackTierSpecs(){
  var name = document.getElementById('rLeaseTier') ? document.getElementById('rLeaseTier').value : '';
  var t = findLeaseTierByName('rack', name);
  if(!t){ showToast('请先选择一个服务器配置档位'); return; }
  if(t.spec && document.getElementById('rSpec')) document.getElementById('rSpec').value = t.spec;
  showToast('已同步档位「'+t.name+'」规格配置');
}
function toggleHwEstimator(scope, forceOpen){
  var box = document.getElementById(scope === 'rack' ? 'rackHwEstBox' : 'assetHwEstBox');
  if(!box) return;
  var open = (forceOpen != null) ? !!forceOpen : (box.style.display === 'none');
  box.style.display = open ? 'block' : 'none';
  if(open){
    // 尝试从已有表单字段智能解析初始参考值
    if(scope === 'asset'){
      var memStr = (document.getElementById('inMem') ? document.getElementById('inMem').value : '') || '';
      var mMatch = memStr.match(/(\d+)/);
      if(mMatch && !document.getElementById('estAssetMem').value) document.getElementById('estAssetMem').value = mMatch[1];
    } else {
      var sp = (document.getElementById('rSpec') ? document.getElementById('rSpec').value : '') || '';
      var cM = sp.match(/(\d+)\s*C/i);
      var mM = sp.match(/(\d+)\s*G/i);
      if(cM && !document.getElementById('estRackCpu').value) document.getElementById('estRackCpu').value = cM[1];
      if(mM && !document.getElementById('estRackMem').value) document.getElementById('estRackMem').value = mM[1];
    }
  }
}
function applyHwEstimate(scope){
  var lc = getLeaseConfig();
  var rates = lc.calcRates || { cpuCore:15, memGb:4, diskTb:30, gpuUnit:400 };
  var p = scope === 'rack' ? 'Rack' : 'Asset';
  var cores = Number(document.getElementById('est'+p+'Cpu').value) || 0;
  var memGb = Number(document.getElementById('est'+p+'Mem').value) || 0;
  var diskTb = Number(document.getElementById('est'+p+'Disk').value) || 0;
  var gpus = Number(document.getElementById('est'+p+'Gpu').value) || 0;
  var monthly = Math.round((cores * (rates.cpuCore||0) + memGb * (rates.memGb||0) + diskTb * (rates.diskTb||0) + gpus * (rates.gpuUnit||0)) * 100) / 100;
  var resEl = document.getElementById('est'+p+'Result');
  if(resEl){
    resEl.innerHTML = '估算建议月租：<b class="money-val">¥'+formatMoney(monthly)+' / 月</b>（'+cores+'核×'+rates.cpuCore+' + '+memGb+'G×'+rates.memGb+' + '+diskTb+'T×'+rates.diskTb+' + '+gpus+'卡×'+rates.gpuUnit+'）';
  }
  var cycEl = document.getElementById(scope === 'rack' ? 'rLeaseCycle' : 'inLeaseCycle');
  var priceEl = document.getElementById(scope === 'rack' ? 'rLeasePrice' : 'inLeasePrice');
  if(cycEl) cycEl.value = '按月';
  if(priceEl) priceEl.value = monthly;
  if(scope === 'rack') updateRackLeasePreview(); else updateAssetLeasePreview();
  showToast('已按硬件系数填入建议月租：¥' + formatMoney(monthly));
}
function renderLeasePreviewBar(elId, recLike){
  var box = document.getElementById(elId);
  if(!box) return;
  if(String(recLike['权属']||'') !== '租用'){ box.style.display = 'none'; return; }
  var m = calcLeaseMetrics(recLike);
  var lc = getLeaseConfig();
  box.style.display = 'flex';
  var statusHtml = m.isReturned
    ? '<span class="lease-badge returned">已退租（截止 '+esc(m.returnDate)+'）</span>'
    : (m.expireState==='expired' ? '<span class="lease-badge err">租期已逾期 '+Math.abs(m.daysToExpire)+' 天</span>'
      : (m.expireState==='soon' ? '<span class="lease-badge warn">距到期剩 '+m.daysToExpire+' 天</span>' : '<span class="lease-badge">在租中</span>'));
  box.innerHTML = '<div>'+statusHtml+' &nbsp;计费口径：'+esc(getLeaseRuleLabel(lc.monthRule))+' &nbsp;|&nbsp; 已租时长：<b>'+esc(m.durationLabel)+'</b></div>'
    + '<div>估算累计费用：<b>¥'+formatMoney(m.totalFee)+'</b></div>';
}
function updateAssetLeasePreview(){
  renderLeasePreviewBar('assetLeasePreview', {
    '权属': document.getElementById('inOwnership') ? document.getElementById('inOwnership').value : '自有',
    '计费方式': document.getElementById('inLeaseCycle') ? document.getElementById('inLeaseCycle').value : '按月',
    '租赁单价': document.getElementById('inLeasePrice') ? document.getElementById('inLeasePrice').value : '',
    '起租日期': document.getElementById('inLeaseStart') ? document.getElementById('inLeaseStart').value : '',
    '租期到期日': document.getElementById('inLeaseDue') ? document.getElementById('inLeaseDue').value : '',
    '退租日期': document.getElementById('inLeaseEnd') ? document.getElementById('inLeaseEnd').value : ''
  });
}
function updateRackLeasePreview(){
  renderLeasePreviewBar('rackLeasePreview', {
    '权属': document.getElementById('rOwnership') ? document.getElementById('rOwnership').value : '自有',
    '计费方式': document.getElementById('rLeaseCycle') ? document.getElementById('rLeaseCycle').value : '按月',
    '租赁单价': document.getElementById('rLeasePrice') ? document.getElementById('rLeasePrice').value : '',
    '起租日期': document.getElementById('rLeaseStart') ? document.getElementById('rLeaseStart').value : '',
    '租期到期日': document.getElementById('rLeaseDue') ? document.getElementById('rLeaseDue').value : '',
    '退租日期': document.getElementById('rLeaseEnd') ? document.getElementById('rLeaseEnd').value : ''
  });
}

/* ----- 3. 系统设置：租赁资费档位管理 ----- */
function renderLeaseTierSettings(){
  var lc = getLeaseConfig();
  if(document.getElementById('cfgLeaseMonthRule')) document.getElementById('cfgLeaseMonthRule').value = lc.monthRule || 'exact30';
  if(document.getElementById('cfgLeaseWarnDays')) document.getElementById('cfgLeaseWarnDays').value = lc.warnDays != null ? lc.warnDays : 30;
  if(document.getElementById('cfgLeaseHoursPerDay')) document.getElementById('cfgLeaseHoursPerDay').value = lc.hoursPerDay || 24;
  var r = lc.calcRates || { cpuCore:15, memGb:4, diskTb:30, gpuUnit:400 };
  if(document.getElementById('cfgRateCpu')) document.getElementById('cfgRateCpu').value = r.cpuCore != null ? r.cpuCore : 15;
  if(document.getElementById('cfgRateMem')) document.getElementById('cfgRateMem').value = r.memGb != null ? r.memGb : 4;
  if(document.getElementById('cfgRateDisk')) document.getElementById('cfgRateDisk').value = r.diskTb != null ? r.diskTb : 30;
  if(document.getElementById('cfgRateGpu')) document.getElementById('cfgRateGpu').value = r.gpuUnit != null ? r.gpuUnit : 400;

  var tbody = document.getElementById('leaseTierSettingsTbody');
  if(!tbody) return;
  if(!lc.tiers.length){
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:16px">暂无配置档位，可在上方添加或点右上角「恢复推荐示例档位」。</td></tr>';
    return;
  }
  tbody.innerHTML = lc.tiers.map(function(t){
    return '<tr>'
      + '<td><span class="lease-src-tag '+(t.scope==='rack'?'is-rack':'')+'">'+(t.scope==='rack'?'机房服务器':'终端电脑')+'</span></td>'
      + '<td><b>'+esc(t.name)+'</b></td>'
      + '<td style="color:var(--text-sub)">'+esc(t.spec||'—')+'</td>'
      + '<td>'+esc(t.cycle||'按月')+'</td>'
      + '<td class="money-val">¥'+formatMoney(t.price)+'</td>'
      + '<td class="op"><button type="button" class="op-del" onclick="deleteLeaseTier(\''+escJs(t.id)+'\')">删除</button></td>'
      + '</tr>';
  }).join('');
}
function addLeaseTierFromSettings(){
  var scope = document.getElementById('ltNewScope') ? document.getElementById('ltNewScope').value : 'asset';
  var name = document.getElementById('ltNewName') ? document.getElementById('ltNewName').value.trim() : '';
  var spec = document.getElementById('ltNewSpec') ? document.getElementById('ltNewSpec').value.trim() : '';
  var cycle = document.getElementById('ltNewCycle') ? document.getElementById('ltNewCycle').value : '按月';
  var price = Number(document.getElementById('ltNewPrice') ? document.getElementById('ltNewPrice').value : '');
  if(!name){ showToast('请填写配置档位名称'); return; }
  if(isNaN(price) || price < 0 || document.getElementById('ltNewPrice').value.trim()===''){ showToast('请填写有效的标准单价'); return; }
  var lc = getLeaseConfig();
  lc.tiers.push({
    id: 't_' + Date.now() + '_' + Math.floor(Math.random()*1000),
    scope: scope === 'rack' ? 'rack' : 'asset',
    name: name,
    spec: spec,
    cycle: cycle,
    price: price
  });
  if(document.getElementById('ltNewName')) document.getElementById('ltNewName').value = '';
  if(document.getElementById('ltNewSpec')) document.getElementById('ltNewSpec').value = '';
  if(document.getElementById('ltNewPrice')) document.getElementById('ltNewPrice').value = '';
  persistAppSettings();
  renderLeaseTierSettings();
  populateLeaseTierSelects();
  showToast('✓ 已添加性能配置档位：' + name);
}
function deleteLeaseTier(id){
  var lc = getLeaseConfig();
  lc.tiers = lc.tiers.filter(function(t){ return t.id !== id; });
  persistAppSettings();
  renderLeaseTierSettings();
  populateLeaseTierSelects();
  showToast('已删除该配置档位');
}
function resetDefaultLeaseTiers(){
  showConfirmModal('恢复推荐配置档位', '确定将性能配置档位表恢复为系统推荐的 7 组电脑与服务器示例档位吗？（不会修改已有设备的单价记录）', '恢复推荐档位', function(){
    var lc = getLeaseConfig();
    lc.tiers = JSON.parse(JSON.stringify(DEFAULT_LEASE_TIERS));
    persistAppSettings();
    renderLeaseTierSettings();
    populateLeaseTierSelects();
    showToast('✓ 已恢复推荐配置档位');
  }, false);
}

/* ----- 4. 租赁与费用对账页面（tab-lease） ----- */
function setLeaseMonthCurrent(){
  var el = document.getElementById('leaseSettleMonth');
  if(el){
    var now = new Date();
    el.value = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0');
  }
  renderLeasePage();
}
function switchLeaseSummaryDim(dim){
  _curLeaseDim = dim || 'inst';
  document.querySelectorAll('#leaseDimTabs button').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-dim') === _curLeaseDim);
  });
  renderLeasePage();
}
function clearLeaseFilters(){
  ['fLeaseSrc','fLeaseInst','fLeaseVendor','fLeaseState','fLeaseKw'].forEach(function(id){
    var el = document.getElementById(id); if(el) el.value = '';
  });
  renderLeasePage();
}
function jumpToLeaseState(stateVal){
  navAction('lease-list');
  clearLeaseFilters();
  var el = document.getElementById('fLeaseState');
  if(el) el.value = stateVal || '';
  renderLeasePage();
}
function editLeaseItem(src, no){
  if(src === 'rack'){
    navAction('rack-list');
    editRackRow(no);
  } else {
    editRow(no);
  }
}
function injectDemoLeasedSample(){
  var changedA = 0, changedR = 0;
  var today = new Date();
  function offsetDate(deltaDays){
    var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + deltaDays);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }
  if(data && data.length){
    var targets = data.filter(function(r){ return isComputerCategory(r['类别']) && String(r['权属']||'').trim() !== '租用'; }).slice(0, 2);
    targets.forEach(function(r, idx){
      r['CPU'] = r['CPU'] || (idx===0 ? 'Intel i7-13700' : 'Intel i5-1340P');
      r['硬盘'] = r['硬盘'] || (idx===0 ? '1TB NVMe' : '512GB NVMe');
      r['显卡'] = r['显卡'] || (idx===0 ? 'RTX 4060 8GB' : '核显');
      r['权属'] = '租用';
      r['租赁商'] = idx===0 ? '易点云租赁' : '戴尔商务租赁';
      r['配置档位'] = idx===0 ? '研发高配主机' : '商务轻薄本';
      r['计费方式'] = '按月';
      r['租赁单价'] = idx===0 ? '280' : '220';
      r['起租日期'] = offsetDate(idx===0 ? -120 : -350);
      r['租期到期日'] = offsetDate(idx===0 ? 245 : 15);
      r['退租日期'] = '';
      changedA++;
    });
    if(changedA) markDirty('已为 '+changedA+' 台终端设备标注示例租赁配置（测试体验用，记得按需保存或重新打开原 CSV）。');
  }
  if(typeof rackData !== 'undefined' && rackData.length){
    var srv = rackData.find(function(r){ return r['设备类型']==='服务器' && String(r['权属']||'').trim() !== '租用'; }) || rackData[0];
    if(srv && String(srv['权属']||'').trim() !== '租用'){
      srv['规格配置'] = srv['规格配置'] || '64C / 256GB / 4×3.84TB NVMe';
      srv['权属'] = '租用';
      srv['租赁商'] = 'IDC 算力租用商';
      srv['配置档位'] = '2U 高密虚拟化服务器';
      srv['计费方式'] = '按月';
      srv['租赁单价'] = '3800';
      srv['起租日期'] = offsetDate(-95);
      srv['租期到期日'] = offsetDate(-5);
      srv['退租日期'] = '';
      changedR++;
      markRackDirty('已为 1 台机房服务器标注示例租赁配置。');
    }
  }
  if(!changedA && !changedR){
    showToast('当前台账已有租用设备示例或尚未加载台账数据');
    return;
  }
  fillSelects();
  renderList();
  renderRackAll();
  updateKpiDashboard();
  renderLeasePage();
  showToast('✓ 已标注 '+(changedA + changedR)+' 台示例租用设备（含 1 台临期与 1 台逾期预警）');
}
function renderLeasePage(){
  var mInput = document.getElementById('leaseSettleMonth');
  if(mInput && !mInput.value){
    var now = new Date();
    mInput.value = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0');
  }
  var bounds = getMonthBounds(mInput ? mInput.value : '');
  var allEntries = getAllLeaseEntries(bounds.ym);
  updateLeaseNavBadges();

  // 更新筛选下拉选项
  function fillLeaseSel(id, arr, defLabel){
    var el = document.getElementById(id); if(!el) return;
    var cur = el.value;
    el.innerHTML = '<option value="">'+defLabel+'</option>' + uniq(arr).sort(function(a,b){ return a.localeCompare(b,'zh-CN'); }).map(function(v){ return '<option value="'+esc(v)+'">'+esc(v)+'</option>'; }).join('');
    if(cur && arr.indexOf(cur) >= 0) el.value = cur;
  }
  fillLeaseSel('fLeaseInst', allEntries.map(function(x){ return x.inst; }), '全部机构');
  fillLeaseSel('fLeaseVendor', allEntries.map(function(x){ return x.vendor; }), '全部租赁商');

  var fSrc = document.getElementById('fLeaseSrc') ? document.getElementById('fLeaseSrc').value : '';
  var fInst = document.getElementById('fLeaseInst') ? document.getElementById('fLeaseInst').value : '';
  var fVen = document.getElementById('fLeaseVendor') ? document.getElementById('fLeaseVendor').value : '';
  var fSt = document.getElementById('fLeaseState') ? document.getElementById('fLeaseState').value : '';
  var fKw = document.getElementById('fLeaseKw') ? document.getElementById('fLeaseKw').value.trim().toLowerCase() : '';

  var list = allEntries.filter(function(it){
    if(fSrc && it.src !== fSrc) return false;
    if(fInst && it.inst !== fInst) return false;
    if(fVen && it.vendor !== fVen) return false;
    if(fSt === 'active' && it.metrics.isReturned) return false;
    if(fSt === 'returned' && !it.metrics.isReturned) return false;
    if(fSt === 'expiring' && (it.metrics.isReturned || it.metrics.expireState !== 'soon')) return false;
    if(fSt === 'expired' && (it.metrics.isReturned || it.metrics.expireState !== 'expired')) return false;
    if(fKw){
      var hay = (it.name+' '+it.spec+' '+it.sn+' '+it.inst+' '+it.ownerUser+' '+it.vendor+' '+it.tier).toLowerCase();
      if(hay.indexOf(fKw) < 0) return false;
    }
    return true;
  });

  // KPI 汇总（基于筛选后结果）
  var activeList = list.filter(function(x){ return !x.metrics.isReturned; });
  var activeA = activeList.filter(function(x){ return x.src==='asset'; }).length;
  var activeR = activeList.filter(function(x){ return x.src==='rack'; }).length;
  var expCnt = activeList.filter(function(x){ return x.metrics.expireState==='expired'; }).length;
  var soonCnt = activeList.filter(function(x){ return x.metrics.expireState==='soon'; }).length;
  var sumMonthFee = 0, sumTotalFee = 0;
  list.forEach(function(x){ sumMonthFee += x.period.fee; sumTotalFee += x.metrics.totalFee; });

  var lc = getLeaseConfig();
  if(document.getElementById('leaseKpiRuleTag')) document.getElementById('leaseKpiRuleTag').textContent = getLeaseRuleLabel(lc.monthRule);
  if(document.getElementById('leaseKpiActive')) document.getElementById('leaseKpiActive').textContent = activeList.length + ' 台';
  if(document.getElementById('leaseKpiActiveSub')) document.getElementById('leaseKpiActiveSub').textContent = '终端 ' + activeA + ' 台 · 机房服务器 ' + activeR + ' 台（已退租 '+(list.length - activeList.length)+' 台）';
  if(document.getElementById('leaseKpiMonthLabel')) document.getElementById('leaseKpiMonthLabel').textContent = bounds.ym + ' 应付租金';
  if(document.getElementById('leaseKpiMonthFee')) document.getElementById('leaseKpiMonthFee').textContent = '¥' + formatMoney(sumMonthFee);
  if(document.getElementById('leaseKpiWarn')) document.getElementById('leaseKpiWarn').textContent = (expCnt + soonCnt) + ' 台';
  if(document.getElementById('leaseKpiWarnSub')) document.getElementById('leaseKpiWarnSub').textContent = '逾期未退 ' + expCnt + ' 台 · ' + getLeaseWarnDays() + '天内到期 ' + soonCnt + ' 台';
  if(document.getElementById('leaseKpiTotalFee')) document.getElementById('leaseKpiTotalFee').textContent = '¥' + formatMoney(sumTotalFee);

  // 多维度汇总表
  var dimLabels = { inst:'所属机构', vendor:'租赁商 / 来源', tier:'性能配置档位', src:'设备来源' };
  if(document.getElementById('leaseDimColHead')) document.getElementById('leaseDimColHead').textContent = dimLabels[_curLeaseDim] || '分组';
  if(document.getElementById('leaseDimMonthHead')) document.getElementById('leaseDimMonthHead').textContent = bounds.ym + ' 应付（元）';
  var groups = {};
  list.forEach(function(it){
    var k = _curLeaseDim === 'vendor' ? it.vendor : (_curLeaseDim === 'tier' ? it.tier : (_curLeaseDim === 'src' ? it.srcLabel : it.inst));
    if(!groups[k]) groups[k] = { key: k, active: 0, returned: 0, monthFee: 0, totalFee: 0 };
    if(it.metrics.isReturned) groups[k].returned++; else groups[k].active++;
    groups[k].monthFee += it.period.fee;
    groups[k].totalFee += it.metrics.totalFee;
  });
  var gArr = Object.keys(groups).map(function(k){ return groups[k]; }).sort(function(a,b){ return b.monthFee - a.monthFee || b.totalFee - a.totalFee; });
  var sumTb = document.getElementById('leaseSummaryTbody');
  if(sumTb){
    if(!gArr.length){
      sumTb.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:18px">当前暂无租用设备记录（可在终端资产或机房设备编辑页将「权属」设为「租用」，或点上方「载入租赁演示示例」体验）。</td></tr>';
    } else {
      var sHtml = gArr.map(function(g){
        var pct = sumMonthFee > 0 ? Math.round(g.monthFee / sumMonthFee * 1000) / 10 : (sumTotalFee > 0 ? Math.round(g.totalFee / sumTotalFee * 1000) / 10 : 0);
        return '<tr>'
          + '<td><b>'+esc(g.key)+'</b></td>'
          + '<td class="mono-val">'+g.active+'</td>'
          + '<td class="mono-val">'+g.returned+'</td>'
          + '<td class="money-val">¥'+formatMoney(g.monthFee)+'</td>'
          + '<td class="money-val">¥'+formatMoney(g.totalFee)+'</td>'
          + '<td><div class="inline-share-cell"><div class="inline-share-track"><div class="inline-share-fill" style="width:'+Math.min(100, pct)+'%"></div></div><span class="mono-val" style="font-size:12px">'+pct+'%</span></div></td>'
          + '</tr>';
      }).join('');
      sHtml += '<tr style="background:var(--subtle-bg);font-weight:700"><td>合计</td><td class="mono-val">'+activeList.length+'</td><td class="mono-val">'+(list.length - activeList.length)+'</td><td class="money-val">¥'+formatMoney(sumMonthFee)+'</td><td class="money-val">¥'+formatMoney(sumTotalFee)+'</td><td class="mono-val">100%</td></tr>';
      sumTb.innerHTML = sHtml;
    }
  }

  // 明细表
  var metaEl = document.getElementById('leaseDetailMeta');
  if(metaEl) metaEl.textContent = '共 '+list.length+' 台租用设备 · 结算月 '+bounds.start+' 至 '+bounds.end+'（'+bounds.daysInMonth+'天）';
  var detTb = document.getElementById('leaseDetailTbody');
  if(detTb){
    if(!list.length){
      detTb.innerHTML = (typeof renderEmptyStateHtml === 'function')
        ? renderEmptyStateHtml(10, allEntries.length ? '没有符合筛选条件的租用设备' : '还没有标注为「租用」的电脑或服务器', allEntries.length ? '请调整筛选条件或清空筛选。' : '在「终端资产」或「机房机柜」中将租用设备的权属设为「租用」并填写单价与起租日，此处将自动汇总计费与到期预警。', allEntries.length
            ? [{label:'清空筛选', cls:'primary', act:'clearLeaseFilters()'}]
            : [{label:'载入租赁演示示例', cls:'primary', act:'injectDemoLeasedSample()'}, {label:'配置性能档位与单价', cls:'secondary', act:'navAction(\'settings\');switchSettingsTab(\'lease\')'}])
        : '<tr><td colspan="10" style="text-align:center;color:var(--text-muted);padding:20px">暂无租用设备记录</td></tr>';
    } else {
      detTb.innerHTML = list.map(function(it){
        var m = it.metrics;
        var stCls = m.isReturned ? 'returned' : (m.expireState==='expired' ? 'err' : (m.expireState==='soon' ? 'warn' : ''));
        var stTxt = m.isReturned ? ('已退租 ' + m.returnDate) : (m.expireState==='expired' ? ('逾期 ' + Math.abs(m.daysToExpire) + ' 天') : (m.expireState==='soon' ? ('剩 ' + m.daysToExpire + ' 天到期') : '在租中'));
        return '<tr>'
          + '<td><span class="lease-src-tag '+(it.src==='rack'?'is-rack':'')+'">'+esc(it.srcLabel)+'</span></td>'
          + '<td><div style="font-weight:600">'+esc(it.name)+'</div>'+(it.spec?('<div style="font-size:12px;color:var(--text-sub);margin-top:2px">'+esc(it.spec)+'</div>'):'')+'</td>'
          + '<td><span class="copyable" data-copy="'+esc(it.sn)+'" onclick="copyText(this,\'SN号\')">'+esc(it.sn||'—')+'</span></td>'
          + '<td><div>'+esc(it.inst)+'</div><div style="font-size:12px;color:var(--text-sub)">'+esc(it.ownerUser)+'</div></td>'
          + '<td><div>'+esc(it.vendor)+'</div><div style="font-size:12px;color:var(--text-sub)">'+esc(it.tier)+'</div></td>'
          + '<td class="money-val">¥'+formatMoney(m.unitPrice)+'<div style="font-size:11.5px;color:var(--text-muted);font-weight:400">'+esc(m.cycle)+'</div></td>'
          + '<td class="mono-val" style="white-space:nowrap"><div>起：'+esc(m.startDate||'未填')+'</div>'+(m.dueDate?('<div style="font-size:11.5px;color:var(--text-sub)">止：'+esc(m.dueDate)+'</div>'):'')+'<div style="margin-top:3px"><span class="lease-badge '+stCls+'">'+esc(stTxt)+'</span></div></td>'
          + '<td style="white-space:nowrap"><div class="money-val">¥'+formatMoney(it.period.fee)+'</div><div style="font-size:11.5px;color:var(--text-muted)">当月有效 '+it.period.days+' 天</div></td>'
          + '<td style="white-space:nowrap"><div class="money-val">¥'+formatMoney(m.totalFee)+'</div><div style="font-size:11.5px;color:var(--text-muted)">'+esc(m.durationLabel)+'</div></td>'
          + '<td class="op no-print"><button type="button" onclick="editLeaseItem(\''+it.src+'\','+it.no+')">编辑</button>'+(m.isReturned ? '' : '<button type="button" onclick="openReturnLeaseModal(\''+it.src+'\','+it.no+')">退租</button>')+'</td>'
          + '</tr>';
      }).join('');
    }
  }
}
function exportLeaseExcel(){
  var mInput = document.getElementById('leaseSettleMonth');
  var bounds = getMonthBounds(mInput ? mInput.value : '');
  var entries = getAllLeaseEntries(bounds.ym);
  if(!entries.length){
    var lm = document.getElementById('leaseMsg');
    if(lm) lm.textContent = '当前没有可导出的租用设备记录。';
    showToast('当前没有租用设备可导出');
    return;
  }
  var enc = new TextEncoder();
  var cols = ['来源','设备名称与型号','性能配置','SN号','所属机构','使用人/机柜U位','租赁商','配置档位','计费方式','单价(元)','起租日期','租期到期日','退租日期','在租状态', bounds.ym+'有效天数', bounds.ym+'应付租金(元)', '累计在租天数', '累计估算租金(元)'];
  var widths = [12,26,26,22,16,16,18,18,10,12,13,13,13,14,14,16,14,16];
  var sumMonth = 0, sumTotal = 0;
  var sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:'+colLetter(cols.length)+(entries.length+2)+'"/><sheetViews><sheetView><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>';
  widths.forEach(function(w,i){ sheet+='<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'; });
  sheet += '</cols><sheetData><row r="1">';
  cols.forEach(function(h,i){ sheet+='<c r="'+colLetter(i+1)+'1" s="1" t="inlineStr"><is><t>'+esc(getFieldLabel('rack', h))+'</t></is></c>'; });
  sheet += '</row>';
  entries.forEach(function(it, idx){
    var rn = idx + 2;
    var m = it.metrics;
    sumMonth += it.period.fee;
    sumTotal += m.totalFee;
    var stText = m.isReturned ? '已退租' : (m.expireState==='expired' ? '已逾期未退' : (m.expireState==='soon' ? '即将到期' : '在租中'));
    var vals = [it.srcLabel, it.name, it.spec, it.sn, it.inst, it.ownerUser, it.vendor, it.tier, m.cycle, m.unitPrice, m.startDate, m.dueDate, m.returnDate, stText, it.period.days, it.period.fee, m.days, m.totalFee];
    sheet += '<row r="'+rn+'">';
    vals.forEach(function(v, ci){
      var ref = colLetter(ci+1) + rn;
      if(ci===9 || ci===14 || ci===15 || ci===16 || ci===17){
        sheet += '<c r="'+ref+'" s="2"><v>'+(Number(v)||0)+'</v></c>';
      } else if((ci===10 || ci===11 || ci===12) && /^\d{4}-\d{2}-\d{2}$/.test(String(v||''))){
        sheet += '<c r="'+ref+'" s="4"><v>'+excelSerial(String(v))+'</v></c>';
      } else {
        sheet += '<c r="'+ref+'" s="2" t="inlineStr"><is><t>'+esc(v==null?'':String(v))+'</t></is></c>';
      }
    });
    sheet += '</row>';
  });
  var sumRow = entries.length + 2;
  sheet += '<row r="'+sumRow+'">';
  cols.forEach(function(h, ci){
    var ref = colLetter(ci+1) + sumRow;
    if(ci===0) sheet += '<c r="'+ref+'" s="1" t="inlineStr"><is><t>合计（'+entries.length+'台）</t></is></c>';
    else if(ci===15) sheet += '<c r="'+ref+'" s="1"><v>'+(Math.round(sumMonth*100)/100)+'</v></c>';
    else if(ci===17) sheet += '<c r="'+ref+'" s="1"><v>'+(Math.round(sumTotal*100)/100)+'</v></c>';
    else sheet += '<c r="'+ref+'" s="2" t="inlineStr"><is><t></t></is></c>';
  });
  sheet += '</row></sheetData><autoFilter ref="A1:'+colLetter(cols.length)+(entries.length+1)+'"/></worksheet>';

  var styles='<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF2F5597"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/><bgColor rgb="FFD9E2F3"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor rgb="FFFFF2CC"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="1" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  var contentTypes='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  var rels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  var wbRels='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  var wb='<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="租赁对账明细" sheetId="1" r:id="rId1"/></sheets></workbook>';
  var zip = zipStore([
    {name:'[Content_Types].xml', data:enc.encode(contentTypes)},
    {name:'_rels/.rels', data:enc.encode(rels)},
    {name:'xl/workbook.xml', data:enc.encode(wb)},
    {name:'xl/_rels/workbook.xml.rels', data:enc.encode(wbRels)},
    {name:'xl/worksheets/sheet1.xml', data:enc.encode(sheet)},
    {name:'xl/styles.xml', data:enc.encode(styles)}
  ]);
  var fname = '设备租赁月度对账单_' + bounds.ym + '_' + stamp() + '.xlsx';
  download(fname, zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  var lm2 = document.getElementById('leaseMsg');
  if(lm2) lm2.textContent = '✓ 已导出 ' + bounds.ym + ' 月度对账单：' + fname + '（共 ' + entries.length + ' 台，当月应付 ¥' + formatMoney(sumMonth) + '）。';
  if(typeof recordAuditLog==='function') recordAuditLog('租赁对账', '导出月度对账单Excel', fname);
  showToast('已导出月度租赁对账单 Excel');
}

/* =====================================================================
   v5.3.2 极速交互增强套件：
   1. 右侧滑出快速编辑抽屉 + 维修记录快录
   2. 机柜重命名弹窗（替换原生 prompt/alert）
   3. 一键全功能演示沙箱（纯内存不改本地文件）
   4. 租用设备一键办理退租 + A4 归还确认单
   5. Excel 复制粘贴导入 + 自由列映射向导
   ===================================================================== */

// --- 1. 快速追加维修记录（表单与抽屉通用） ---
function appendQuickRepair(target){
  var isDrawer = target === 'drawer';
  var dEl = document.getElementById(isDrawer ? 'qdRepairDate' : 'inRepairDate');
  var descEl = document.getElementById(isDrawer ? 'qdRepairDesc' : 'inRepairDesc');
  var costEl = document.getElementById(isDrawer ? 'qdRepairCost' : 'inRepairCost');
  var logEl = document.getElementById(isDrawer ? 'qdRepairLog' : 'inRepairLog');
  if(!logEl || !descEl) return;
  var desc = descEl.value.trim();
  if(!desc){ showToast('请先填写故障描述或处理说明'); descEl.focus(); return; }
  var dt = (dEl && dEl.value.trim()) ? dEl.value.trim() : todayYmdLocal();
  var cost = costEl ? costEl.value.trim() : '';
  var entry = dt + ' ' + desc + (cost !== '' && !isNaN(Number(cost)) ? ('（¥' + Number(cost) + '）') : '');
  var cur = logEl.value.trim();
  logEl.value = cur ? (cur + '；' + entry) : entry;
  descEl.value = '';
  if(costEl) costEl.value = '';
  showToast('✓ 已追加维修记录');
}

// --- 2. 右侧滑出快速编辑抽屉（不丢表格滚动位置） ---
function openQuickEditDrawer(no){
  var r = (data || []).find(function(x){ return Number(x['序号']) === Number(no); });
  if(!r) return;
  var ov = document.getElementById('assetQuickDrawer');
  if(!ov) { editRow(no); return; }
  document.getElementById('qdEditNo').value = String(no);
  document.getElementById('qdTitle').textContent = (r['类别'] || '资产') + ' · ' + formatBrandModel(r['品牌'], r['型号']);
  document.getElementById('qdNoBadge').textContent = '#' + no;
  document.getElementById('qdSub').textContent = 'SN: ' + (r['SN号'] || '—') + (r['计算机名'] ? (' · ' + r['计算机名']) : '');
  document.getElementById('qdMsg').textContent = '';

  // 填充状态下拉与使用人联想
  var stSel = document.getElementById('qdStatus');
  if(stSel){
    var stats = mergeDict(OPTIONS.status, '状态');
    stSel.innerHTML = stats.map(function(s){ return '<option value="'+esc(s)+'">'+esc(s)+'</option>'; }).join('');
    if(r['状态'] && stats.indexOf(r['状态']) < 0) stSel.innerHTML += '<option value="'+esc(r['状态'])+'">'+esc(r['状态'])+'</option>';
    stSel.value = r['状态'] || '在用';
  }
  var uDl = document.getElementById('dlQdUser');
  if(uDl){
    var users = uniq((data||[]).map(function(x){ return x['使用人']; }).filter(Boolean));
    uDl.innerHTML = users.map(function(u){ return '<option value="'+esc(u)+'">'; }).join('');
  }

  document.getElementById('qdInst').value = r['机构'] || '';
  document.getElementById('qdUser').value = r['使用人'] || '';
  document.getElementById('qdDomain').value = r['域账号'] || '';
  document.getElementById('qdComp').value = r['计算机名'] || '';
  document.getElementById('qdLoc').value = r['位置'] || '';
  document.getElementById('qdModel').value = r['型号'] || '';
  document.getElementById('qdSn').value = r['SN号'] || '';
  document.getElementById('qdMem').value = r['内存'] || '';
  document.getElementById('qdCpu').value = r['CPU'] || '';
  document.getElementById('qdDisk').value = r['硬盘'] || '';
  document.getElementById('qdGpu').value = r['显卡'] || '';
  document.getElementById('qdWarranty').value = fmtDate(r['保修到期']) || '';
  document.getElementById('qdBorrowDue').value = fmtDate(r['借用归还日']) || '';
  document.getElementById('qdNote').value = r['备注'] || '';
  document.getElementById('qdRepairLog').value = r['维修记录'] || '';
  document.getElementById('qdRepairDate').value = todayYmdLocal();
  document.getElementById('qdRepairDesc').value = '';
  document.getElementById('qdRepairCost').value = '';

  // 租赁字段
  var isLeased = String(r['权属']||'').trim() === '租用';
  document.getElementById('qdOwnership').value = isLeased ? '租用' : '自有';
  document.getElementById('qdVendor').value = r['租赁商'] || '';
  document.getElementById('qdLeaseCycle').value = r['计费方式'] || '按月';
  document.getElementById('qdLeasePrice').value = r['租赁单价'] || '';
  document.getElementById('qdLeaseStart').value = fmtDate(r['起租日期']) || '';
  document.getElementById('qdLeaseDue').value = fmtDate(r['租期到期日']) || '';
  document.getElementById('qdLeaseEnd').value = fmtDate(r['退租日期']) || '';
  toggleQdLeaseSub();

  // 轻财务字段（启用时可直接在抽屉快改）
  if(document.getElementById('qdFinAssetNo')) document.getElementById('qdFinAssetNo').value = r['财务资产编号'] || '';
  if(document.getElementById('qdFinCost')) document.getElementById('qdFinCost').value = r['采购原值'] || '';
  if(document.getElementById('qdFinDate')) document.getElementById('qdFinDate').value = fmtDate(r['采购日期']) || '';
  if(document.getElementById('qdFinSupplier')) document.getElementById('qdFinSupplier').value = r['采购供应商'] || '';

  // 自定义字段动态渲染
  var cfList = getCustomFields('asset');
  var cfSec = document.getElementById('qdCustomSec');
  var cfGrid = document.getElementById('qdCustomGrid');
  if(cfSec && cfGrid){
    if(!cfList.length){
      cfSec.style.display = 'none';
      cfGrid.innerHTML = '';
    } else {
      cfSec.style.display = '';
      cfGrid.innerHTML = cfList.map(function(cf, i){
        var v = cf.type === 'date' ? fmtDate(r[cf.name]) : String(r[cf.name] || '');
        if(cf.type === 'select'){
          var opts = String(cf.options || '').split(/[,，;\n]+/).map(function(x){ return x.trim(); }).filter(Boolean);
          if(v && opts.indexOf(v) < 0) opts.push(v);
          return '<div><label>'+esc(cf.name)+'</label><select data-qd-cf="'+esc(cf.name)+'"><option value=""></option>'
            + opts.map(function(o){ return '<option value="'+esc(o)+'"'+(o===v?' selected':'')+'>'+esc(o)+'</option>'; }).join('')
            + '</select></div>';
        }
        var tp = cf.type === 'date' ? 'date' : (cf.type === 'number' ? 'number' : 'text');
        return '<div><label>'+esc(cf.name)+'</label><input type="'+tp+'" data-qd-cf="'+esc(cf.name)+'" value="'+esc(v)+'" placeholder="'+esc(cf.placeholder||'')+'"></div>';
      }).join('');
    }
  }

  ov.classList.add('open');
  syncBodyModalLock();
}
function closeQuickEditDrawer(){
  var ov = document.getElementById('assetQuickDrawer');
  if(ov) ov.classList.remove('open');
  syncBodyModalLock();
}
function switchDrawerToFullForm(){
  var no = document.getElementById('qdEditNo') ? document.getElementById('qdEditNo').value : '';
  closeQuickEditDrawer();
  if(no) editRow(Number(no));
}
function toggleQdLeaseSub(){
  var own = document.getElementById('qdOwnership') ? document.getElementById('qdOwnership').value : '自有';
  var show = own === '租用';
  document.querySelectorAll('.qd-lease-sub').forEach(function(el){ el.style.display = show ? '' : 'none'; });
  var retBtn = document.getElementById('qdBtnReturnLease');
  var endVal = document.getElementById('qdLeaseEnd') ? document.getElementById('qdLeaseEnd').value.trim() : '';
  if(retBtn) retBtn.style.display = (show && !endVal) ? '' : 'none';
}
function openReturnLeaseFromDrawer(){
  var no = document.getElementById('qdEditNo') ? document.getElementById('qdEditNo').value : '';
  closeQuickEditDrawer();
  if(no) openReturnLeaseModal('asset', Number(no));
}
function autoFillQdAccount(){
  var u = document.getElementById('qdUser') ? document.getElementById('qdUser').value.trim() : '';
  var domEl = document.getElementById('qdDomain');
  if(!u || !domEl || domEl.value.trim()) return;
  var hit = (data || []).find(function(x){ return (x['使用人']||'').trim() === u && (x['域账号']||'').trim(); });
  if(hit) domEl.value = hit['域账号'].trim();
}
function saveQuickEditDrawer(){
  var no = document.getElementById('qdEditNo') ? document.getElementById('qdEditNo').value : '';
  var old = (data || []).find(function(x){ return String(x['序号']) === String(no); });
  if(!old) return;
  var newSn = document.getElementById('qdSn').value.trim();
  if(!newSn){ document.getElementById('qdMsg').textContent = 'SN号不能为空'; return; }
  pushUndo('asset', '快速编辑序号 ' + no);
  var oldU = (old['使用人'] || '').trim();
  var newU = document.getElementById('qdUser').value.trim();
  var newSt = document.getElementById('qdStatus').value || '在用';
  if(oldU !== newU){
    var ts = todayYmdLocal();
    var entry = (!newU && (newSt === '闲置' || newSt === '退域')) ? (ts + ' ' + oldU + '退库') : (ts + ' ' + (oldU || '空') + '→' + (newU || '空'));
    appendHistoryLog(old, entry);
  }
  old['状态'] = newSt;
  old['机构'] = document.getElementById('qdInst').value.trim();
  old['使用人'] = newU;
  old['域账号'] = document.getElementById('qdDomain').value.trim();
  old['计算机名'] = document.getElementById('qdComp').value.trim();
  old['位置'] = document.getElementById('qdLoc').value.trim();
  old['型号'] = document.getElementById('qdModel').value.trim();
  old['SN号'] = newSn;
  old['内存'] = document.getElementById('qdMem').value.trim();
  old['CPU'] = document.getElementById('qdCpu').value.trim();
  old['硬盘'] = document.getElementById('qdDisk').value.trim();
  old['显卡'] = document.getElementById('qdGpu').value.trim();
  old['保修到期'] = document.getElementById('qdWarranty').value.trim();
  old['借用归还日'] = document.getElementById('qdBorrowDue').value.trim();
  old['备注'] = document.getElementById('qdNote').value.trim();
  old['维修记录'] = document.getElementById('qdRepairLog').value.trim();

  var isL = document.getElementById('qdOwnership').value === '租用';
  old['权属'] = isL ? '租用' : '';
  old['租赁商'] = isL ? document.getElementById('qdVendor').value.trim() : '';
  old['计费方式'] = isL ? document.getElementById('qdLeaseCycle').value : '';
  old['租赁单价'] = isL ? document.getElementById('qdLeasePrice').value.trim() : '';
  old['起租日期'] = isL ? document.getElementById('qdLeaseStart').value.trim() : '';
  old['租期到期日'] = isL ? document.getElementById('qdLeaseDue').value.trim() : '';
  old['退租日期'] = isL ? document.getElementById('qdLeaseEnd').value.trim() : '';

  if(document.getElementById('qdFinAssetNo')) old['财务资产编号'] = document.getElementById('qdFinAssetNo').value.trim();
  if(document.getElementById('qdFinCost')) old['采购原值'] = document.getElementById('qdFinCost').value.trim();
  if(document.getElementById('qdFinDate')) old['采购日期'] = document.getElementById('qdFinDate').value.trim();
  if(document.getElementById('qdFinSupplier')) old['采购供应商'] = document.getElementById('qdFinSupplier').value.trim();

  var cfGrid = document.getElementById('qdCustomGrid');
  if(cfGrid){
    cfGrid.querySelectorAll('[data-qd-cf]').forEach(function(el){
      var k = el.getAttribute('data-qd-cf');
      if(k) old[k] = (el.value || '').trim();
    });
  }

  closeQuickEditDrawer();
  fillSelects();
  renderList();
  updateKpiDashboard();
  markDirty('已更新序号 ' + no + '（' + newSn + '），点「保存 CSV」写回文件。');
  afterAssetMutated('', true);
  showToast('✓ 已保存序号 ' + no + ' 的修改');
}

// --- 3. 机柜重命名弹窗（彻底取代浏览器原生 prompt / alert） ---
function openCabinetRenameModal(idx){
  var c = rackCabinets[idx];
  if(!c) return;
  document.getElementById('cabRenameIdx').value = String(idx);
  document.getElementById('cabRenameDesc').textContent = '正在重命名「' + c.name + '」，该机柜下的所有设备会自动同步归属到新机柜名。';
  var inp = document.getElementById('cabRenameInput');
  inp.value = c.name;
  document.getElementById('cabRenameMsg').textContent = '';
  document.getElementById('cabinetRenameModal').style.display = 'flex';
  syncBodyModalLock();
  setTimeout(function(){ inp.focus(); inp.select(); }, 40);
}
function closeCabinetRenameModal(){
  var ov = document.getElementById('cabinetRenameModal');
  if(ov) ov.style.display = 'none';
  syncBodyModalLock();
}
function confirmCabinetRename(){
  var idx = parseInt(document.getElementById('cabRenameIdx').value, 10);
  var c = rackCabinets[idx];
  if(!c){ closeCabinetRenameModal(); return; }
  var newName = document.getElementById('cabRenameInput').value.trim();
  var msgEl = document.getElementById('cabRenameMsg');
  if(!newName){ msgEl.textContent = '请输入新机柜名称'; return; }
  if(newName === c.name){ closeCabinetRenameModal(); return; }
  if(rackCabinets.some(function(x, i){ return i !== idx && x.name === newName; })){
    msgEl.textContent = '机柜名称「' + newName + '」已存在，请换一个名称。';
    return;
  }
  var oldName = c.name;
  c.name = newName;
  var updated = 0;
  rackData.forEach(function(r){ if(r['机柜名称'] === oldName){ r['机柜名称'] = newName; updated++; } });
  if(currentRackView === oldName) currentRackView = newName;
  saveCabinetsToStorage();
  renderCabinetManager();
  renderRackAll();
  closeCabinetRenameModal();
  if(updated) markRackDirty('已将机柜「' + oldName + '」改名为「' + newName + '」，并同步更新了 ' + updated + ' 台设备，请记得保存机房 CSV。');
  showToast('✓ 已重命名机柜为「' + newName + '」');
}

// --- 4. 一键全功能体验演示沙箱（纯内存，不触碰本地文件句柄） ---
var _inDemoSandbox = false;
function isOnlineDemoLaunch(){
  try{
    var sp = new URLSearchParams(window.location.search || '');
    var d = sp.get('demo');
    if(d === '0' || d === 'false') return false;
    if(d === '1' || d === 'true') return true;
    if(window.location && window.location.protocol === 'https:') return true;
  }catch(e){}
  return false;
}
function syncDemoSandboxBanner(isOnline){
  var txt = document.getElementById('demoSandboxText');
  var dl = document.getElementById('sandboxDownloadLink');
  var pro = document.getElementById('sandboxProLink');
  var isHttps = false;
  try{ isHttps = !!(window.location && window.location.protocol === 'https:'); }catch(e){}
  if(pro) pro.href = isHttps ? './pro.html' : 'https://reidliao.github.io/0xLedger/pro.html';
  if(dl) dl.style.display = (isOnline || isHttps) ? 'inline-flex' : 'none';
  if(txt){
    txt.innerHTML = (isOnline || isHttps)
      ? '<b>ONLINE SANDBOX</b> · 纯浏览器内存演示模式，<b>零后端不落盘</b>（已载入终端 / 机房 / 租赁 / 折旧 / IPAM 完整样例）'
      : '<b>SANDBOX</b> · 当前处于<b>纯内存体验演示模式</b>（已加载终端电脑、租用设备、机房机柜、财务折旧与 IPAM 演示数据，绝不改动你本地任何文件）';
  }
}
function loadFullDemoSandbox(silentAuto){
  function runDemo(){
    fileHandle = null;
    rackFileHandle = null;
    if(typeof driveFileHandle !== 'undefined') driveFileHandle = null;
    fileLastMod = { asset: 0, rack: 0, drive: 0, ops: 0 };
    _inDemoSandbox = true;
    if(silentAuto && typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG){
      // 在线沙箱自动演示时仅在内存中展开扩展模块入口，不写入 localStorage
      if(TEXT_CONFIG.modules){
        TEXT_CONFIG.modules.ops = true;
        TEXT_CONFIG.modules.ipam = true;
      }
      if(TEXT_CONFIG.features){
        TEXT_CONFIG.features.leaseBilling = true;
        TEXT_CONFIG.features.financeDepreciation = true;
      }
      if(typeof applyTextConfigToDOM === 'function') applyTextConfigToDOM();
    }
    var today = new Date();
    function off(d){
      var dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d);
      return dt.getFullYear() + '-' + String(dt.getMonth()+1).padStart(2,'0') + '-' + String(dt.getDate()).padStart(2,'0');
    }
    data = [
      {'序号':1,'类别':'主机','机构':'研发中心','品牌':'Lenovo','型号':'启天 M450','SN号':'DEMO-PC-24001','使用人':'张明','域账号':'zhangming','计算机名':'MD24RD0001','出厂日期':'2024-06-15','状态':'在用','系统':'Windows 11','版本':'24H2','内存':'32GB','CPU':'Intel i7-13700','硬盘':'1TB NVMe','显卡':'RTX 4060 8GB','位置':'3F-A12','MAC地址':'3C-7C-3F-10-24-01','保修到期':off(420),'借用归还日':'','权属':'租用','租赁商':'易点云租赁','配置档位':'研发高配主机','计费方式':'按月','租赁单价':'280','起租日期':off(-140),'租期到期日':off(225),'退租日期':'','备注':'核心开发工作站','流转记录':'','维修记录':'2026-08-10 更换散热硅脂（保内免费）'},
      {'序号':2,'类别':'显示器','机构':'研发中心','品牌':'Dell','型号':'U2723QE 4K','SN号':'DEMO-MN-24001','使用人':'张明','域账号':'','计算机名':'','出厂日期':'2024-06-15','状态':'在用','系统':'','版本':'','内存':'','CPU':'','硬盘':'','显卡':'','位置':'3F-A12','MAC地址':'','保修到期':off(420),'借用归还日':'','权属':'','租赁商':'','配置档位':'','计费方式':'','租赁单价':'','起租日期':'','租期到期日':'','退租日期':'','财务资产编号':'FA-2024-0102','采购原值':'4299','采购日期':'2024-06-20','采购供应商':'戴尔企业直供','折旧年限':'3','残值率':'5','备注':'4K 主屏','流转记录':'','维修记录':''},
      {'序号':3,'类别':'笔记本','机构':'产品运营部','品牌':'HP','型号':'EliteBook 640 G10','SN号':'DEMO-NB-24002','使用人':'李华','域账号':'lihua','计算机名':'ML24OP0002','出厂日期':'2024-09-12','状态':'在用','系统':'Windows 11','版本':'24H2','内存':'16GB','CPU':'Intel i5-1340P','硬盘':'512GB NVMe','显卡':'核显','位置':'2F-B05','MAC地址':'84-A9-38-45-24-02','保修到期':off(35),'借用归还日':'','权属':'租用','租赁商':'戴尔商务租赁','配置档位':'商务轻薄本','计费方式':'按月','租赁单价':'220','起租日期':off(-350),'租期到期日':off(15),'退租日期':'','备注':'差旅演示主力本（临期续租演示）','流转记录':'2025-11-10 陈强→李华','维修记录':''},
      {'序号':4,'类别':'主机','机构':'财务部','品牌':'Dell','型号':'OptiPlex 7010','SN号':'DEMO-PC-23003','使用人':'王芳','域账号':'wangfang','计算机名':'MD23FN0003','出厂日期':'2023-05-18','状态':'在用','系统':'Windows 11','版本':'23H2','内存':'16GB','CPU':'Intel i5-13500','硬盘':'512GB NVMe','显卡':'核显','位置':'4F-C02','MAC地址':'D4-BE-D9-31-23-03','保修到期':off(180),'借用归还日':'','权属':'','租赁商':'','配置档位':'','计费方式':'','租赁单价':'','起租日期':'','租期到期日':'','退租日期':'','财务资产编号':'FA-2023-0041','采购原值':'5800','采购日期':'2023-05-25','采购供应商':'京东企业购','折旧年限':'3','残值率':'5','备注':'金蝶财务专机','流转记录':'','维修记录':''},
      {'序号':5,'类别':'显示器','机构':'财务部','品牌':'Dell','型号':'P2422H','SN号':'DEMO-MN-23003','使用人':'王芳','域账号':'','计算机名':'','出厂日期':'2023-05-18','状态':'在用','系统':'','版本':'','内存':'','CPU':'','硬盘':'','显卡':'','位置':'4F-C02','MAC地址':'','保修到期':'','借用归还日':'','权属':'','租赁商':'','配置档位':'','计费方式':'','租赁单价':'','起租日期':'','租期到期日':'','退租日期':'','财务资产编号':'FA-2023-0042','采购原值':'1399','采购日期':'2023-05-25','采购供应商':'京东企业购','折旧年限':'3','残值率':'5','备注':'','流转记录':'','维修记录':''},
      {'序号':6,'类别':'主机','机构':'AI 实验室','品牌':'Lenovo','型号':'ThinkStation P5','SN号':'DEMO-WS-25001','使用人':'林涛','域账号':'lintao','计算机名':'MD25AI0001','出厂日期':'2025-03-08','状态':'在用','系统':'Ubuntu','版本':'24.04','内存':'64GB','CPU':'Intel Xeon W5-2455X','硬盘':'2TB NVMe','显卡':'RTX 4090 24GB','位置':'3F-LAB01','MAC地址':'50-9A-4C-88-25-01','保修到期':off(720),'借用归还日':'','权属':'租用','租赁商':'极算租赁','配置档位':'GPU 图形/AI工作站','计费方式':'按月','租赁单价':'1200','起租日期':off(-85),'租期到期日':off(280),'退租日期':'','备注':'本地模型推理测试机','流转记录':'','维修记录':''},
      {'序号':7,'类别':'主机','机构':'行政部','品牌':'Lenovo','型号':'启天 M435','SN号':'DEMO-PC-20001','使用人':'赵敏','域账号':'zhaomin','计算机名':'MD20AD0018','出厂日期':'2020-04-10','状态':'维修中','系统':'Windows 10','版本':'22H2','内存':'8GB','CPU':'Intel i5-10400','硬盘':'256GB SSD','显卡':'核显','位置':'IT维修台','MAC地址':'00-23-24-20-00-18','保修到期':off(-120),'借用归还日':'','权属':'','租赁商':'','配置档位':'','计费方式':'','租赁单价':'','起租日期':'','租期到期日':'','退租日期':'','财务资产编号':'FA-2020-0018','采购原值':'4500','采购日期':'2020-04-15','采购供应商':'联想直供','折旧年限':'3','残值率':'5','备注':'满5年换机/报废候选，电源故障检修中','流转记录':'','维修记录':'2025-09-02 更换CMOS电池（¥30）；' + off(-2) + ' 电源无法通电送修检测（¥180）'},
      {'序号':8,'类别':'笔记本','机构':'研发中心','品牌':'Dell','型号':'Latitude 5440','SN号':'DEMO-NB-24009','使用人':'','域账号':'','计算机名':'ML24RD0009','出厂日期':'2024-05-22','状态':'闲置','系统':'Windows 11','版本':'24H2','内存':'16GB','CPU':'Intel i5-1335U','硬盘':'512GB NVMe','显卡':'核显','位置':'IT库房2层','MAC地址':'','保修到期':off(300),'借用归还日':'','权属':'','租赁商':'','配置档位':'','计费方式':'','租赁单价':'','起租日期':'','租期到期日':'','退租日期':'','财务资产编号':'FA-2024-0088','采购原值':'6999','采购日期':'2024-05-28','采购供应商':'戴尔企业直供','折旧年限':'3','残值率':'5','备注':'库房待领用，已重装标准镜像','流转记录':off(-18) + ' 周明退库','维修记录':''}
    ];
    fileName = '演示沙箱-资产.csv';
    loadedFromFile = false;

    // 同步注入机房示例 + 1 台租用高密服务器
    rackData = DEFAULT_RACK_DATA.map(function(x){ return Object.assign({}, x); });
    rackCabinets = JSON.parse(JSON.stringify(DEFAULT_RACK_CABINETS));
    if(rackData.length >= 9){
      rackData[8]['规格配置'] = '64C / 256GB / 4×3.84TB NVMe';
      rackData[8]['权属'] = '租用';
      rackData[8]['租赁商'] = 'IDC 算力租用商';
      rackData[8]['配置档位'] = '2U 高密虚拟化服务器';
      rackData[8]['计费方式'] = '按月';
      rackData[8]['租赁单价'] = '3800';
      rackData[8]['起租日期'] = off(-95);
      rackData[8]['租期到期日'] = off(-5);
      rackData[8]['退租日期'] = '';
    }
    rackLoadedFromFile = false;

    // 同步注入轻量公共盘示例
    if(typeof driveData !== 'undefined'){
      driveData = [
        {'公共盘名称':'研发文档库','使用人':'张明','域账号':'zhangming','权限级别':'管理员','可见范围':'研发中心','备注':'架构与技术文档'},
        {'公共盘名称':'研发文档库','使用人':'林涛','域账号':'lintao','权限级别':'普通','可见范围':'研发中心','备注':'只读/提交'},
        {'公共盘名称':'财务归档盘','使用人':'王芳','域账号':'wangfang','权限级别':'管理员','可见范围':'财务部','备注':'年度报表加密目录'},
        {'公共盘名称':'全员公共资料','使用人':'Everyone','域账号':'','权限级别':'普通','可见范围':'全员','备注':'制度与模板下载'}
      ];
      if(typeof driveFileName !== 'undefined') driveFileName = '演示沙箱-公共盘.csv';
    }

    clearDirty();
    clearRackDirty();
    if(typeof clearDriveDirty === 'function') clearDriveDirty();
    var fs = document.getElementById('fileStatus'); if(fs) fs.style.display = 'none';
    var sb = document.getElementById('demoSandboxBar'); if(sb) sb.style.display = 'flex';
    syncDemoSandboxBanner(!!silentAuto);
    fillSelects();
    renderList();
    renderRackAll();
    if(typeof renderDriveList === 'function') renderDriveList();
    if(typeof loadIpamDemoData === 'function') loadIpamDemoData(true);
    updateHeaderPills();
    updateKpiDashboard();
    if(typeof renderLeasePage === 'function') renderLeasePage();
    if(typeof renderFinancePage === 'function') renderFinancePage();
    if(typeof renderIpamPage === 'function') renderIpamPage();
    navAction('home');
    if(!silentAuto) showToast('✓ 已进入全功能演示沙箱（含财务折旧与 IPAM 样例，纯内存运行）');
  }
  if(!silentAuto && ((data && data.length && loadedFromFile) || dirty)){
    showConfirmModal('进入体验演示沙箱', '当前已打开本地台账或存在未保存改动，进入演示沙箱会替换页面内存数据（不会删除磁盘 CSV）。确定继续吗？', '进入演示沙箱', runDemo, false);
  } else {
    runDemo();
  }
}
function exitDemoSandbox(){
  _inDemoSandbox = false;
  data = [];
  if(typeof driveData !== 'undefined') driveData = [];
  if(typeof ipamData !== 'undefined') ipamData = [];
  rackData = DEFAULT_RACK_DATA.map(function(x){ return Object.assign({}, x); });
  clearDirty();
  clearRackDirty();
  if(typeof clearDriveDirty === 'function') clearDriveDirty();
  var sb = document.getElementById('demoSandboxBar'); if(sb) sb.style.display = 'none';
  _fileStatusDismissed = false;
  setStatus('', { mode: 'empty', force: true });
  fillSelects();
  renderList();
  renderRackAll();
  if(typeof renderDriveList === 'function') renderDriveList();
  updateHeaderPills();
  updateKpiDashboard();
  showToast('已清空并退出演示沙箱');
}

// --- 5. 租用设备一键办理退租 + A4 归还确认单 ---
function openReturnLeaseModal(src, no){
  var isRack = src === 'rack';
  var r = isRack
    ? (rackData || []).find(function(x){ return Number(x['序号']) === Number(no); })
    : (data || []).find(function(x){ return Number(x['序号']) === Number(no); });
  if(!r) return;
  document.getElementById('rlSrc').value = isRack ? 'rack' : 'asset';
  document.getElementById('rlNo').value = String(no);
  var title = isRack
    ? ('[机房] ' + (r['机柜名称']||'') + ' ' + (r['起始U位']||'') + 'U · ' + (r['设备名称'] || formatBrandModel(r['品牌'], r['型号'])))
    : ('[终端] ' + (r['类别']||'设备') + ' · ' + formatBrandModel(r['品牌'], r['型号']));
  document.getElementById('rlDeviceInfo').textContent = title + ' ｜ SN: ' + (r['SN号']||'无') + ' ｜ 租赁商: ' + (r['租赁商']||'未填') + ' ｜ 起租: ' + (fmtDate(r['起租日期'])||'未填');
  document.getElementById('rlReturnDate').value = fmtDate(r['退租日期']) || todayYmdLocal();
  document.getElementById('rlNextStatus').value = isRack ? '下架' : '退域';
  document.getElementById('rlNote').value = '';
  document.getElementById('rlMsg').textContent = '';
  updateReturnLeasePreview();
  document.getElementById('returnLeaseModal').style.display = 'flex';
  syncBodyModalLock();
}
function closeReturnLeaseModal(){
  var ov = document.getElementById('returnLeaseModal');
  if(ov) ov.style.display = 'none';
  syncBodyModalLock();
}
function updateReturnLeasePreview(){
  var isRack = document.getElementById('rlSrc').value === 'rack';
  var no = document.getElementById('rlNo').value;
  var r = isRack
    ? (rackData || []).find(function(x){ return String(x['序号']) === String(no); })
    : (data || []).find(function(x){ return String(x['序号']) === String(no); });
  var box = document.getElementById('rlFeePreview');
  if(!r || !box) return;
  var retDate = document.getElementById('rlReturnDate').value.trim();
  var sim = Object.assign({}, r, { '权属': '租用', '退租日期': retDate });
  var m = calcLeaseMetrics(sim);
  box.style.display = 'flex';
  box.innerHTML = '<div>退租锁定租期：<b>' + esc(m.startDate || '未填') + ' → ' + esc(retDate || '—') + '</b>（共 <b>' + esc(m.durationLabel) + '</b>）</div>'
    + '<div>最终结算总额：<b>¥' + formatMoney(m.totalFee) + '</b></div>';
}
function confirmReturnLease(andPrint){
  var isRack = document.getElementById('rlSrc').value === 'rack';
  var no = document.getElementById('rlNo').value;
  var retDate = document.getElementById('rlReturnDate').value.trim();
  var nextSt = document.getElementById('rlNextStatus').value || (isRack ? '下架' : '退域');
  var note = document.getElementById('rlNote').value.trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(retDate)){
    document.getElementById('rlMsg').textContent = '请选择有效的退租日期（YYYY-MM-DD）';
    return;
  }
  var r = isRack
    ? (rackData || []).find(function(x){ return String(x['序号']) === String(no); })
    : (data || []).find(function(x){ return String(x['序号']) === String(no); });
  if(!r){ closeReturnLeaseModal(); return; }
  pushUndo(isRack ? 'rack' : 'asset', '办理设备退租 序号 ' + no);
  r['退租日期'] = retDate;
  r['状态'] = nextSt;
  var finalM = calcLeaseMetrics(r);
  var logLine = retDate + ' 办理退租归还' + (r['租赁商'] ? ('（' + r['租赁商'] + '）') : '') + '，最终费用 ¥' + formatMoney(finalM.totalFee) + (note ? ('：' + note) : '');
  if(isRack){
    r['备注'] = r['备注'] ? (r['备注'] + '；' + logLine) : logLine;
    markRackDirty('已办理机房设备退租（序号 ' + no + '），最终费用锁定为 ¥' + formatMoney(finalM.totalFee) + '。');
    renderRackAll();
  } else {
    if(nextSt === '退域' || nextSt === '闲置'){ r['使用人'] = ''; }
    appendHistoryLog(r, logLine);
    markDirty('已办理终端设备退租（序号 ' + no + '），最终费用锁定为 ¥' + formatMoney(finalM.totalFee) + '。');
    afterAssetMutated('', true);
    fillSelects();
    renderList();
  }
  updateKpiDashboard();
  if(typeof renderLeasePage === 'function') renderLeasePage();
  if(typeof recordAuditLog === 'function') recordAuditLog('租赁退租', (isRack ? '机房' : '终端') + '退租 #' + no, (r['SN号']||'') + ' 锁定 ¥' + formatMoney(finalM.totalFee));
  closeReturnLeaseModal();
  showToast('✓ 已办理退租并锁定最终费用 ¥' + formatMoney(finalM.totalFee));
  if(andPrint) printLeaseReturnReceipt(r, isRack, finalM, note);
}
function printLeaseReturnReceipt(r, isRack, m, extraNote){
  var org = (TEXT_CONFIG && TEXT_CONFIG.receiptOrgTitle) ? TEXT_CONFIG.receiptOrgTitle : ((TEXT_CONFIG && TEXT_CONFIG.mainTitle) || '0xLedger');
  var win = window.open('', '_blank');
  if(!win){ showToast('浏览器拦截了打印窗口，请允许弹窗后重试'); return; }
  var spec = isRack ? (r['规格配置'] || '') : [r['CPU'], r['内存'], r['硬盘'], r['显卡']].filter(Boolean).join(' / ');
  var docHtml = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>租用设备退租归还确认单 - ' + esc(r['SN号']||'') + '</title>'
    + '<style>body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#111;margin:0;padding:28px 34px;font-size:13px;line-height:1.65}'
    + 'h1{text-align:center;font-size:20px;margin:0 0 4px} .sub{text-align:center;color:#555;font-size:12.5px;margin-bottom:20px}'
    + 'table{width:100%;border-collapse:collapse;margin:14px 0} th,td{border:1px solid #333;padding:8px 10px;text-align:left;vertical-align:top} th{background:#f4f4f5;width:120px;font-weight:600}'
    + '.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace} .signs{display:grid;grid-template-columns:1fr 1fr;gap:36px;margin-top:40px} .sign-line{border-bottom:1px solid #333;height:36px;margin-bottom:6px}'
    + '@media print{.no-print{display:none!important}}</style></head><body>'
    + '<div class="no-print" style="text-align:right;margin-bottom:12px"><button onclick="window.print()" style="padding:6px 14px;cursor:pointer">立即打印 / 另存 PDF</button></div>'
    + '<h1>' + esc(org) + ' · 租用设备退租归还确认单</h1>'
    + '<div class="sub">单据生成日期：' + esc(todayYmdLocal()) + ' &nbsp;｜&nbsp; 类别：' + (isRack ? '机房服务器 / 设备' : '终端电脑资产') + '</div>'
    + '<table>'
    + '<tr><th>设备名称/型号</th><td>' + esc((isRack ? (r['设备名称']||r['设备类型']) : r['类别']) + ' · ' + formatBrandModel(r['品牌'], r['型号'])) + '</td><th>序列号（SN）</th><td class="mono">' + esc(r['SN号']||'—') + '</td></tr>'
    + '<tr><th>硬件性能配置</th><td colspan="3">' + esc(spec || '—') + '</td></tr>'
    + '<tr><th>租赁商 / 来源</th><td>' + esc(r['租赁商']||'—') + '</td><th>配置档位</th><td>' + esc(r['配置档位']||'—') + '</td></tr>'
    + '<tr><th>所属机构</th><td>' + esc((isRack ? r['所属机构'] : r['机构']) || '—') + '</td><th>计费单价</th><td class="mono">¥' + formatMoney(m.unitPrice) + ' / ' + esc(m.cycle) + '</td></tr>'
    + '<tr><th>起租日期</th><td class="mono">' + esc(m.startDate || '—') + '</td><th>退租归还日期</th><td class="mono"><b>' + esc(m.returnDate || todayYmdLocal()) + '</b></td></tr>'
    + '<tr><th>实际租用时长</th><td class="mono">' + esc(m.durationLabel) + '</td><th>锁定结算总额</th><td class="mono"><b>¥' + formatMoney(m.totalFee) + '</b></td></tr>'
    + '<tr><th>交接验收备注</th><td colspan="3">' + esc(extraNote || '设备外观与核心硬件核对无误，已办理退租归还手续。') + '</td></tr>'
    + '</table>'
    + '<div class="signs">'
    + '<div><div class="sign-line"></div><div>归还经办人（IT）签字 / 日期：</div></div>'
    + '<div><div class="sign-line"></div><div>租赁商验收人签字（盖章）/ 日期：</div></div>'
    + '</div></body></html>';
  win.document.open();
  win.document.write(docHtml);
  win.document.close();
}

// --- 6. Excel 直接粘贴导入 + 自由列映射向导（支持终端资产 / 机房机柜 / 公共盘） ---
var _pasteScope = 'asset';
var _pasteParsed = { headers: [], rows: [], map: [] };
function openExcelPasteImportModal(scope){
  _pasteScope = (scope === 'rack' || scope === 'drive') ? scope : 'asset';
  var ov = document.getElementById('excelPasteImportModal');
  if(!ov) return;
  document.getElementById('excelPasteRaw').value = '';
  document.getElementById('excelPasteStep2').style.display = 'none';
  document.getElementById('excelPasteMsg').textContent = '';
  document.getElementById('btnConfirmExcelPaste').disabled = true;
  _pasteParsed = { headers: [], rows: [], map: [] };

  var titleEl = document.getElementById('excelPasteTitle');
  var subEl = document.getElementById('excelPasteSub');
  var dupLbl = document.getElementById('excelPasteDupLabel');
  var defWrap = document.getElementById('excelPasteDefCatWrap');
  var defLbl = document.getElementById('excelPasteDefCatLabel');
  var defInp = document.getElementById('excelPasteDefCat');
  var btnEl = document.getElementById('btnConfirmExcelPaste');

  if(_pasteScope === 'rack'){
    if(titleEl) titleEl.textContent = '从 Excel 粘贴导入 — 机房与机柜设备';
    if(subEl) subEl.textContent = '在 Excel / WPS 复制带表头的机房设备表粘贴到下方，自动映射机柜/U位/型号/SN 等列，支持新建机房自定义字段。';
    if(dupLbl) dupLbl.textContent = '重复 SN 处理：';
    if(defWrap) defWrap.style.display = 'inline-flex';
    if(defLbl) defLbl.textContent = '默认机柜：';
    if(defInp) defInp.value = (typeof currentRackView !== 'undefined' && currentRackView) ? currentRackView : ((rackCabinets && rackCabinets[0] && rackCabinets[0].name) || '机柜一');
    if(btnEl) btnEl.textContent = '确认导入机房台账';
  } else if(_pasteScope === 'drive'){
    if(titleEl) titleEl.textContent = '从 Excel 粘贴导入 — 公共盘权限清单';
    if(subEl) subEl.textContent = '在 Excel / WPS 复制带表头的共享盘权限表粘贴到下方，自动映射公共盘名称、使用人、域账号、权限级别等列。';
    if(dupLbl) dupLbl.textContent = '重复权限处理：';
    if(defWrap) defWrap.style.display = 'none';
    if(btnEl) btnEl.textContent = '确认导入公共盘台账';
  } else {
    if(titleEl) titleEl.textContent = '从 Excel 粘贴导入 — 终端资产（自由列映射向导）';
    if(subEl) subEl.textContent = '直接在 Excel / WPS 中复制带表头的多行数据粘贴到下方，系统自动识别列名并支持自由映射或一键新建自定义字段。';
    if(dupLbl) dupLbl.textContent = '重复 SN 处理：';
    if(defWrap) defWrap.style.display = 'inline-flex';
    if(defLbl) defLbl.textContent = '默认类别：';
    if(defInp) defInp.value = '主机';
    if(btnEl) btnEl.textContent = '确认导入资产台账';
  }

  ov.style.display = 'flex';
  syncBodyModalLock();
  setTimeout(function(){ var ta = document.getElementById('excelPasteRaw'); if(ta) ta.focus(); }, 40);
}
function closeExcelPasteImportModal(){
  var ov = document.getElementById('excelPasteImportModal');
  if(ov) ov.style.display = 'none';
  syncBodyModalLock();
}
function parseDelimitedPaste(rawText, delim){
  var rows = [], row = [], cur = '', inQ = false;
  var s = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for(var i = 0; i < s.length; i++){
    var ch = s[i];
    if(inQ){
      if(ch === '"'){
        if(s[i+1] === '"'){ cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else {
      if(ch === '"') inQ = true;
      else if(ch === delim){ row.push(cur.trim()); cur = ''; }
      else if(ch === '\n'){ row.push(cur.trim()); if(row.some(Boolean)) rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
  }
  if(cur || row.length){ row.push(cur.trim()); if(row.some(Boolean)) rows.push(row); }
  return rows;
}
function autoGuessPasteTargetCol(scope, headerText){
  var h = String(headerText || '').trim();
  if(!h) return '';
  var low = h.toLowerCase();
  if(scope === 'rack'){
    var directR = resolveImportColName('rack', h);
    var allRack = getAllBuiltinRackCols().concat(getCustomFields('rack').map(function(f){ return f.name; }));
    if(allRack.indexOf(directR) >= 0) return directR;
    var rRules = [
      ['机柜名称', /^(机柜|机柜名称|机柜号|cabinet|rack)$/i],
      ['起始U位', /^(起始u位|u位|起始u|位置u|startu|u)$/i],
      ['占用U数', /^(占用u数|u数|高度|u高|height|units)$/i],
      ['设备类型', /^(设备类型|类型|类别|type|category)$/i],
      ['设备名称', /^(设备名称|名称|主机名|name|hostname)$/i],
      ['品牌', /^(品牌|厂商|brand|vendor)$/i],
      ['型号', /^(型号|机型|model)$/i],
      ['SN号', /^(sn|sn号|序列号|serial)$/i],
      ['所属机构', /^(所属机构|机构|部门|机房|org|dept)$/i],
      ['状态', /^(状态|status|state)$/i],
      ['规格配置', /^(规格|配置|规格配置|硬件配置|spec)$/i],
      ['权属', /^(权属|自有\/租用|ownership)$/i],
      ['租赁商', /^(租赁商|供应商|出租方)$/i],
      ['租赁单价', /^(租赁单价|月租|租金|单价)$/i],
      ['起租日期', /^(起租日期|起租日)$/i],
      ['租期到期日', /^(租期到期|租期到期日|到期日)$/i],
      ['备注', /^(备注|说明|ip|管理ip|note|remark)$/i]
    ];
    for(var ri = 0; ri < rRules.length; ri++){ if(rRules[ri][1].test(low) || rRules[ri][1].test(h)) return rRules[ri][0]; }
    return '';
  }
  if(scope === 'drive'){
    if(DRIVE_COLS.indexOf(h) >= 0) return h;
    var dRules = [
      ['公共盘名称', /^(公共盘|公共盘名称|共享盘|共享目录|共享名|目录|盘名|share|drive|folder)$/i],
      ['使用人', /^(使用人|姓名|员工|人员|用户|user|name)$/i],
      ['域账号', /^(域账号|账号|登录名|工号|account|ad|username)$/i],
      ['权限级别', /^(权限|权限级别|读写权限|级别|permission|level|access)$/i],
      ['可见范围', /^(可见范围|范围|部门|子目录|scope|dept)$/i],
      ['备注', /^(备注|说明|描述|note|remark)$/i]
    ];
    for(var di = 0; di < dRules.length; di++){ if(dRules[di][1].test(low) || dRules[di][1].test(h)) return dRules[di][0]; }
    return '';
  }
  var direct = resolveImportColName('asset', h);
  var allKnown = getAllBuiltinAssetCols().concat(getCustomFields('asset').map(function(f){ return f.name; }));
  if(allKnown.indexOf(direct) >= 0) return direct;
  var rules = [
    ['类别', /^(类别|类型|设备类型|分类|category|type)$/i],
    ['机构', /^(机构|部门|子公司|所属机构|所属部门|公司|dept|department|org)$/i],
    ['品牌', /^(品牌|厂商|制造商|brand|manufacturer)$/i],
    ['型号', /^(型号|机型|设备型号|model)$/i],
    ['SN号', /^(sn|sn号|序列号|设备序列号|资产序列号|serial|serialnumber)$/i],
    ['使用人', /^(使用人|领用人|责任人|保管人|员工|姓名|user|owner)$/i],
    ['域账号', /^(域账号|账号|登录名|工号|account|username|ad)$/i],
    ['计算机名', /^(计算机名|主机名|电脑名|设备名|hostname|computername)$/i],
    ['出厂日期', /^(出厂日期|采购日期|购置日期|购买日期|启用日期|date)$/i],
    ['状态', /^(状态|使用状态|设备状态|status|state)$/i],
    ['系统', /^(系统|操作系统|os)$/i],
    ['版本', /^(版本|系统版本|version)$/i],
    ['内存', /^(内存|ram|memory)$/i],
    ['CPU', /^(cpu|处理器|processor)$/i],
    ['硬盘', /^(硬盘|存储|磁盘|disk|ssd|storage)$/i],
    ['显卡', /^(显卡|gpu|graphics)$/i],
    ['位置', /^(位置|工位|存放位置|楼层|location)$/i],
    ['MAC地址', /^(mac|mac地址|网卡地址)$/i],
    ['保修到期', /^(保修|保修到期|过保日期|维保到期|warranty)$/i],
    ['权属', /^(权属|来源|资产属性|自有\/租用|ownership)$/i],
    ['租赁商', /^(租赁商|供应商|出租方|vendor)$/i],
    ['租赁单价', /^(租赁单价|月租|租金|单价|price|rent)$/i],
    ['起租日期', /^(起租日期|起租日|租用开始|leasestart)$/i],
    ['租期到期日', /^(租期到期|租期到期日|到期日|leasedue)$/i],
    ['备注', /^(备注|说明|描述|note|remark)$/i]
  ];
  for(var i = 0; i < rules.length; i++){
    if(rules[i][1].test(low) || rules[i][1].test(h)) return rules[i][0];
  }
  return '';
}
function autoGuessAssetTargetCol(headerText){ return autoGuessPasteTargetCol('asset', headerText); }
function getPasteTargetColsForScope(scope){
  if(scope === 'rack') return getAllBuiltinRackCols().filter(function(c){ return c !== '序号'; }).concat(getCustomFields('rack').map(function(f){ return f.name; }));
  if(scope === 'drive') return DRIVE_COLS.slice();
  return getAllBuiltinAssetCols().filter(function(c){ return c !== '序号'; }).concat(getCustomFields('asset').map(function(f){ return f.name; }));
}
function parseExcelPasteTable(){
  var raw = document.getElementById('excelPasteRaw') ? document.getElementById('excelPasteRaw').value.trim() : '';
  var step2 = document.getElementById('excelPasteStep2');
  var btn = document.getElementById('btnConfirmExcelPaste');
  var msg = document.getElementById('excelPasteMsg');
  if(!raw){
    step2.style.display = 'none';
    btn.disabled = true;
    msg.textContent = '';
    return;
  }
  var firstLine = raw.split(/\r?\n/)[0] || '';
  var delim = firstLine.indexOf('\t') >= 0 ? '\t' : ',';
  var matrix = parseDelimitedPaste(raw, delim);
  if(matrix.length < 2){
    step2.style.display = 'none';
    btn.disabled = true;
    msg.textContent = '至少需要粘贴 2 行（第 1 行为表头，第 2 行起为数据行）。';
    return;
  }
  var headers = matrix[0];
  var rows = matrix.slice(1);
  var map = headers.map(function(h){ return autoGuessPasteTargetCol(_pasteScope, h); });
  _pasteParsed = { headers: headers, rows: rows, map: map };

  document.getElementById('excelPasteSummary').textContent = '已识别 ' + headers.length + ' 列 · ' + rows.length + ' 行数据（分隔符：' + (delim === '\t' ? 'Excel Tab 制表符' : '逗号 CSV') + '）';
  var targetCols = getPasteTargetColsForScope(_pasteScope);
  var allowNewCf = (_pasteScope === 'asset' || _pasteScope === 'rack');
  var grid = document.getElementById('excelPasteMapGrid');
  grid.innerHTML = headers.map(function(h, idx){
    var sample = rows[0] && rows[0][idx] ? rows[0][idx] : '（首行为空）';
    var selVal = map[idx] || '';
    var opts = '<option value="">— 忽略此列 —</option>'
      + (allowNewCf ? ('<option value="__new_cf__"'+(selVal==='__new_cf__'?' selected':'')+'>＋ 新建为自定义字段「'+esc(h)+'」</option>') : '')
      + targetCols.map(function(tc){
          var disp = (_pasteScope === 'drive') ? tc : getFieldLabel(_pasteScope, tc);
          return '<option value="'+esc(tc)+'"'+(selVal===tc?' selected':'')+'>'+esc(disp)+(disp!==tc?(' ('+esc(tc)+')'):'')+'</option>';
        }).join('');
    return '<div class="paste-map-item">'
      + '<div class="paste-map-item-head"><span>'+esc(h || ('列 '+(idx+1)))+'</span><span style="font-size:11px;color:'+(selVal?'var(--ok-text)':'var(--text-muted)')+'">'+(selVal?'已匹配':'未映射')+'</span></div>'
      + '<div class="paste-map-item-sample" title="'+esc(sample)+'">示例：'+esc(sample)+'</div>'
      + '<select onchange="onExcelPasteMapChange('+idx+', this.value)">'+opts+'</select>'
      + '</div>';
  }).join('');

  step2.style.display = 'block';
  msg.textContent = '';
  renderExcelPastePreview();
}
function onExcelPasteMapChange(colIdx, val){
  _pasteParsed.map[colIdx] = val;
  renderExcelPastePreview();
}
function renderExcelPastePreview(){
  var activeCols = [];
  _pasteParsed.map.forEach(function(t, idx){
    if(!t) return;
    var label = (t === '__new_cf__') ? (_pasteParsed.headers[idx] + '（新字段）') : ((_pasteScope === 'drive') ? t : getFieldLabel(_pasteScope, t));
    activeCols.push({ idx: idx, target: t, label: label });
  });
  var btn = document.getElementById('btnConfirmExcelPaste');
  if(btn) btn.disabled = activeCols.length === 0 || _pasteParsed.rows.length === 0;
  var head = document.getElementById('excelPastePrevHead');
  var body = document.getElementById('excelPastePrevBody');
  if(!head || !body) return;
  if(!activeCols.length){
    head.innerHTML = '<tr><th>请至少映射 1 列</th></tr>';
    body.innerHTML = '';
    return;
  }
  head.innerHTML = '<tr>' + activeCols.map(function(c){ return '<th>' + esc(c.label) + '</th>'; }).join('') + '</tr>';
  body.innerHTML = _pasteParsed.rows.slice(0, 5).map(function(r){
    return '<tr>' + activeCols.map(function(c){ return '<td>' + esc(r[c.idx] || '') + '</td>'; }).join('') + '</tr>';
  }).join('');
}
function confirmExcelPasteImport(){
  if(!_pasteParsed.rows.length) return;
  var dupMode = document.getElementById('excelPasteDupMode') ? document.getElementById('excelPasteDupMode').value : 'skip';
  var defVal = document.getElementById('excelPasteDefCat') ? document.getElementById('excelPasteDefCat').value.trim() : '';

  if(_pasteScope === 'rack'){
    var newRackCf = [];
    if(!TEXT_CONFIG.customFields) TEXT_CONFIG.customFields = { asset: [], rack: [] };
    if(!Array.isArray(TEXT_CONFIG.customFields.rack)) TEXT_CONFIG.customFields.rack = [];
    var rMap = _pasteParsed.map.map(function(t, idx){
      if(t !== '__new_cf__') return t;
      var cfName = String(_pasteParsed.headers[idx] || ('扩展列' + (idx+1))).trim().replace(/[,\r\n"]/g, '');
      if(!TEXT_CONFIG.customFields.rack.some(function(f){ return f.name === cfName; }) && getAllBuiltinRackCols().indexOf(cfName) < 0){
        TEXT_CONFIG.customFields.rack.push({ name: cfName, type: 'text', options: '', placeholder: '', showInTable: true, searchable: true });
        newRackCf.push(cfName);
      }
      return cfName;
    });
    if(newRackCf.length){ persistAppSettings(); syncCustomFieldsEverywhere(); }
    pushUndo('rack', '机房 Excel 粘贴导入 (' + _pasteParsed.rows.length + '行)');
    var rBySn = {};
    (rackData || []).forEach(function(r){ var s = String(r['SN号']||'').trim().toUpperCase(); if(s) rBySn[s] = r; });
    var rAdd = 0, rUpd = 0, rSkip = 0;
    var fallbackCab = defVal || ((rackCabinets && rackCabinets[0] && rackCabinets[0].name) || '机柜一');
    _pasteParsed.rows.forEach(function(rowVals){
      var rec = {};
      getAllBuiltinRackCols().forEach(function(c){ rec[c] = ''; });
      getCustomFields('rack').forEach(function(f){ rec[f.name] = ''; });
      var hasAny = false;
      rMap.forEach(function(tk, idx){
        if(!tk) return;
        var v = (rowVals[idx] || '').trim();
        if(v) hasAny = true;
        rec[tk] = isRackDateCol(tk) ? fmtDate(v) : v;
      });
      if(!hasAny) return;
      if(!rec['机柜名称']) rec['机柜名称'] = fallbackCab;
      if(!rec['设备类型']) rec['设备类型'] = '服务器';
      if(!rec['状态']) rec['状态'] = '在用';
      rec['起始U位'] = parseInt(rec['起始U位'], 10) || 1;
      rec['占用U数'] = parseInt(rec['占用U数'], 10) || 1;
      var snK = String(rec['SN号']||'').trim().toUpperCase();
      if(snK && rBySn[snK] && dupMode !== 'append'){
        if(dupMode === 'update'){
          Object.keys(rec).forEach(function(k){ if(k !== '序号' && rec[k] !== '') rBySn[snK][k] = rec[k]; });
          rUpd++;
        } else rSkip++;
        return;
      }
      rec['序号'] = nextRackNo();
      rackData.push(rec);
      if(snK) rBySn[snK] = rec;
      rAdd++;
    });
    closeExcelPasteImportModal();
    syncCabinetsFromData();
    renderRackAll();
    updateHeaderPills();
    updateKpiDashboard();
    var rTxt = '机房 Excel 粘贴导入完成：新增 ' + rAdd + ' 台' + (rUpd ? ('，更新 ' + rUpd + ' 台') : '') + (rSkip ? ('，跳过重复 SN ' + rSkip + ' 台') : '') + (newRackCf.length ? ('，新建字段：' + newRackCf.join('、')) : '') + '。';
    markRackDirty(rTxt);
    if(typeof recordAuditLog === 'function') recordAuditLog('机房机柜', 'Excel粘贴导入', rTxt);
    showToast('✓ ' + rTxt);
    return;
  }

  if(_pasteScope === 'drive'){
    pushUndo('drive', '公共盘 Excel 粘贴导入 (' + _pasteParsed.rows.length + '行)');
    var dKeyMap = {};
    (driveData || []).forEach(function(r){
      var dk = (String(r['公共盘名称']||'') + '|' + String(r['域账号']||r['使用人']||'') + '|' + String(r['可见范围']||'')).toLowerCase();
      dKeyMap[dk] = r;
    });
    var dAdd = 0, dUpd = 0, dSkip = 0;
    _pasteParsed.rows.forEach(function(rowVals){
      var rec = {};
      DRIVE_COLS.forEach(function(c){ rec[c] = ''; });
      var hasAny = false;
      _pasteParsed.map.forEach(function(tk, idx){
        if(!tk || tk === '__new_cf__') return;
        var v = (rowVals[idx] || '').trim();
        if(v) hasAny = true;
        rec[tk] = v;
      });
      if(!hasAny || !rec['公共盘名称']) return;
      if(!rec['权限级别']) rec['权限级别'] = '只读';
      var dk = (String(rec['公共盘名称']||'') + '|' + String(rec['域账号']||rec['使用人']||'') + '|' + String(rec['可见范围']||'')).toLowerCase();
      if(dKeyMap[dk] && dupMode !== 'append'){
        if(dupMode === 'update'){
          DRIVE_COLS.forEach(function(k){ if(rec[k] !== '') dKeyMap[dk][k] = rec[k]; });
          dUpd++;
        } else dSkip++;
        return;
      }
      driveData.push(rec);
      dKeyMap[dk] = rec;
      dAdd++;
    });
    closeExcelPasteImportModal();
    fillDriveSelects();
    renderDriveList();
    updateHeaderPills();
    updateKpiDashboard();
    var dTxt = '公共盘 Excel 粘贴导入完成：新增 ' + dAdd + ' 条' + (dUpd ? ('，更新 ' + dUpd + ' 条') : '') + (dSkip ? ('，跳过重复 ' + dSkip + ' 条') : '') + '。';
    markDriveDirty(dTxt);
    if(typeof recordAuditLog === 'function') recordAuditLog('公共盘', 'Excel粘贴导入', dTxt);
    showToast('✓ ' + dTxt);
    return;
  }

  var defCat = defVal || '主机';
  var newCfCreated = [];
  if(!TEXT_CONFIG.customFields) TEXT_CONFIG.customFields = { asset: [], rack: [] };
  if(!Array.isArray(TEXT_CONFIG.customFields.asset)) TEXT_CONFIG.customFields.asset = [];
  var resolvedMap = _pasteParsed.map.map(function(t, idx){
    if(t !== '__new_cf__') return t;
    var cfName = String(_pasteParsed.headers[idx] || ('扩展列' + (idx+1))).trim().replace(/[,\r\n"]/g, '');
    if(!TEXT_CONFIG.customFields.asset.some(function(f){ return f.name === cfName; }) && getAllBuiltinAssetCols().indexOf(cfName) < 0){
      TEXT_CONFIG.customFields.asset.push({ name: cfName, type: 'text', options: '', placeholder: '', showInTable: true, searchable: true });
      newCfCreated.push(cfName);
    }
    return cfName;
  });
  if(newCfCreated.length){
    persistAppSettings();
    syncCustomFieldsEverywhere();
  }

  pushUndo('asset', 'Excel 粘贴导入 (' + _pasteParsed.rows.length + '行)');
  var existingBySn = {};
  (data || []).forEach(function(r){
    var sn = String(r['SN号'] || '').trim().toUpperCase();
    if(sn) existingBySn[sn] = r;
  });

  var added = 0, updated = 0, skipped = 0;
  _pasteParsed.rows.forEach(function(rowVals){
    var rec = {};
    getAllBuiltinAssetCols().forEach(function(c){ rec[c] = ''; });
    getCustomFields('asset').forEach(function(f){ rec[f.name] = ''; });
    var hasAny = false;
    resolvedMap.forEach(function(targetKey, idx){
      if(!targetKey) return;
      var v = (rowVals[idx] || '').trim();
      if(v) hasAny = true;
      rec[targetKey] = isAssetDateCol(targetKey) ? fmtDate(v) : v;
    });
    if(!hasAny) return;
    if(!rec['类别']) rec['类别'] = defCat;
    if(!rec['状态']) rec['状态'] = '在用';
    var snKey = String(rec['SN号'] || '').trim().toUpperCase();
    if(snKey && existingBySn[snKey] && dupMode !== 'append'){
      if(dupMode === 'update'){
        var targetRow = existingBySn[snKey];
        Object.keys(rec).forEach(function(k){ if(k !== '序号' && rec[k] !== '') targetRow[k] = rec[k]; });
        updated++;
      } else {
        skipped++;
      }
      return;
    }
    rec['序号'] = nextNo();
    data.push(rec);
    if(snKey) existingBySn[snKey] = rec;
    added++;
  });

  closeExcelPasteImportModal();
  fillSelects();
  renderList();
  updateHeaderPills();
  updateKpiDashboard();
  var summaryTxt = 'Excel 粘贴导入完成：新增 ' + added + ' 条' + (updated ? ('，更新 ' + updated + ' 条') : '') + (skipped ? ('，跳过重复 SN ' + skipped + ' 条') : '') + (newCfCreated.length ? ('，自动新建自定义字段：' + newCfCreated.join('、')) : '') + '。';
  markDirty(summaryTxt + ' 请记得点「保存 CSV」。');
  if(typeof recordAuditLog === 'function') recordAuditLog('资产导入', 'Excel粘贴映射导入', summaryTxt);
  showToast('✓ ' + summaryTxt);
}

