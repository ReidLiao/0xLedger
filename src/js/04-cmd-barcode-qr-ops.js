/* =====================================================================
   v5.0 增强模块：
   1. shadcn CommandDialog（Ctrl+K / ⌘K 全局跨表速查与命令面板）
   2. 纯前端 ISO Code-128B 一维条码 SVG 生成器（零外部依赖，扫码枪直接可读）
   3. 批量/单台设备资产标签 A4 贴纸打印预览与输出
   ===================================================================== */
var _cmdItems = [];
var _cmdActiveIdx = 0;

function openCommandPalette(){
  var ov = document.getElementById('cmdPaletteOverlay');
  var inp = document.getElementById('cmdPaletteInput');
  if(!ov || !inp) return;
  closeRowActionMenu();
  ov.classList.add('open');
  syncBodyModalLock();
  inp.value = '';
  _cmdActiveIdx = 0;
  renderCommandPalette('');
  setTimeout(function(){ inp.focus(); }, 20);
}
function closeCommandPalette(){
  var ov = document.getElementById('cmdPaletteOverlay');
  if(ov) ov.classList.remove('open');
  syncBodyModalLock();
}
function toggleCommandPalette(){
  var ov = document.getElementById('cmdPaletteOverlay');
  if(ov && ov.classList.contains('open')) closeCommandPalette();
  else openCommandPalette();
}

function buildCommandPaletteGroups(rawQuery){
  var q = String(rawQuery || '').trim().toLowerCase();
  var groups = [];
  var canAsset = (typeof isModuleEnabled === 'function') ? isModuleEnabled('asset') : true;
  var canInv = (typeof isModuleEnabled === 'function') ? isModuleEnabled('inventory') : true;
  var canRack = (typeof isModuleEnabled === 'function') ? isModuleEnabled('rack') : true;
  var canDrive = (typeof isModuleEnabled === 'function') ? isModuleEnabled('drive') : true;
  var canHome = (typeof isModuleEnabled === 'function') ? isModuleEnabled('home') : true;

  if(q){
    // 1. 人员跨表聚合（同时汇总终端资产 + 公共盘权限）
    var peopleMap = {};
    if(canAsset && Array.isArray(data)){
      data.forEach(function(r){
        var u = (r['使用人'] || '').trim();
        if(!u) return;
        if(!peopleMap[u]) peopleMap[u] = { name: u, accts: [], insts: [], assets: 0, drives: 0 };
        peopleMap[u].assets++;
        var a = (r['域账号'] || '').trim(); if(a && peopleMap[u].accts.indexOf(a)<0) peopleMap[u].accts.push(a);
        var ins = (r['机构'] || '').trim(); if(ins && peopleMap[u].insts.indexOf(ins)<0) peopleMap[u].insts.push(ins);
      });
    }
    if(canDrive && Array.isArray(driveData)){
      driveData.forEach(function(r){
        var u = (r['使用人'] || '').trim();
        if(!u || u === 'Everyone') return;
        if(!peopleMap[u]) peopleMap[u] = { name: u, accts: [], insts: [], assets: 0, drives: 0 };
        peopleMap[u].drives++;
        var a = (r['域账号'] || '').trim(); if(a && peopleMap[u].accts.indexOf(a)<0) peopleMap[u].accts.push(a);
      });
    }
    var matchedPeople = Object.keys(peopleMap).map(function(k){ return peopleMap[k]; }).filter(function(p){
      return p.name.toLowerCase().indexOf(q) >= 0 || p.accts.join(' ').toLowerCase().indexOf(q) >= 0;
    }).sort(function(a,b){ return (b.assets + b.drives) - (a.assets + a.drives); }).slice(0, 6);

    if(matchedPeople.length){
      groups.push({
        title: '人员跨表速查（终端设备 + 公共盘权限）',
        items: matchedPeople.map(function(p){
          var badgeParts = [];
          if(p.assets) badgeParts.push(p.assets + ' 台设备');
          if(p.drives) badgeParts.push(p.drives + ' 个公共盘');
          var subParts = [];
          if(p.accts.length) subParts.push('域账号 ' + p.accts.join(', '));
          if(p.insts.length) subParts.push(p.insts.join(' / '));
          return {
            icon: '人',
            title: p.name,
            sub: subParts.join(' · ') || '点击查看名下明细',
            meta: badgeParts.join(' · '),
            run: function(){
              if(p.assets > 0 && canAsset) openAssetUserProfile(p.name);
              else if(p.drives > 0 && canDrive) openDriveUserProfile(p.name);
            }
          };
        })
      });
    }

    // 2. 终端资产直达
    if(canAsset && Array.isArray(data)){
      var matchedAssets = data.filter(function(r){
        var hay = ((r['SN号']||'')+' '+(r['计算机名']||'')+' '+(r['使用人']||'')+' '+(r['域账号']||'')+' '+(r['品牌']||'')+' '+(r['型号']||'')+' '+(r['机构']||'')+' '+(r['位置']||'')+' '+(r['MAC地址']||'')+' '+(r['备注']||'')).toLowerCase();
        return hay.indexOf(q) >= 0;
      }).slice(0, 6);
      if(matchedAssets.length){
        groups.push({
          title: '终端资产设备（回车直达编辑）',
          items: matchedAssets.map(function(r){
            var title = (r['计算机名'] || formatBrandModel(r['品牌'], r['型号']) || r['类别'] || '未命名设备');
            var sub = [r['类别'], r['SN号'] ? ('SN: ' + r['SN号']) : '', r['使用人'] ? ('使用人: ' + r['使用人']) : '未分配', r['机构']].filter(Boolean).join(' · ');
            return {
              icon: 'PC',
              title: title,
              sub: sub,
              meta: r['状态'] || '资产',
              run: function(){ editRow(r['序号']); }
            };
          })
        });
      }
    }

    // 3. 机房与机柜设备直达
    if(canRack && Array.isArray(rackData)){
      var matchedRack = rackData.filter(function(r){
        var hay = ((r['设备名称']||'')+' '+(r['机柜名称']||'')+' '+(r['起始U位']||'')+'u '+(r['设备类型']||'')+' '+(r['品牌']||'')+' '+(r['型号']||'')+' '+(r['SN号']||'')+' '+(r['备注']||'')).toLowerCase();
        return hay.indexOf(q) >= 0;
      }).slice(0, 5);
      if(matchedRack.length){
        groups.push({
          title: '机房与机柜设备（回车定位到机柜图）',
          items: matchedRack.map(function(r){
            return {
              icon: 'U',
              title: r['设备名称'] || formatBrandModel(r['品牌'], r['型号']) || '机房设备',
              sub: [r['机柜名称'], (r['起始U位'] ? (r['起始U位'] + 'U') : ''), r['设备类型'], r['SN号'] ? ('SN: ' + r['SN号']) : ''].filter(Boolean).join(' · '),
              meta: r['状态'] || '在用',
              run: function(){
                navAction('rack-list');
                selectRackDevice(r['序号']);
              }
            };
          })
        });
      }
    }

    // 4. 公共盘直达
    if(canDrive && Array.isArray(driveData)){
      var seenDrive = {};
      var matchedDrives = [];
      driveData.forEach(function(r){
        var dn = (r['公共盘名称'] || '').trim();
        var hay = (dn + ' ' + (r['使用人']||'') + ' ' + (r['域账号']||'') + ' ' + (r['可见范围']||'') + ' ' + (r['备注']||'')).toLowerCase();
        if(dn && !seenDrive[dn] && hay.indexOf(q) >= 0){
          seenDrive[dn] = true;
          var cnt = driveData.filter(function(x){ return (x['公共盘名称']||'').trim() === dn; }).length;
          matchedDrives.push({ name: dn, scope: r['可见范围'] || '不限', cnt: cnt });
        }
      });
      if(matchedDrives.length){
        groups.push({
          title: '公共盘权限目录（回车筛选该公共盘）',
          items: matchedDrives.slice(0, 5).map(function(d){
            return {
              icon: '盘',
              title: d.name,
              sub: '可见范围：' + d.scope,
              meta: d.cnt + ' 条授权',
              run: function(){
                navAction('drive-list');
                var sel = document.getElementById('fDrive');
                if(sel){ sel.value = d.name; renderDriveList(); }
              }
            };
          })
        });
      }
    }
  }

  // 5. 快捷命令与模块跳转
  var navCmds = [];
  if(canHome) navCmds.push({ icon: '首', title: '首页（数据概览）', sub: '查看资产状态构成、服役年限与巡检健康栏', meta: '导航', kw: 'home 首页 概览 统计 看板', run: function(){ navAction('home'); } });
  if(canAsset) navCmds.push({ icon: '资', title: '终端资产列表与查询', sub: '筛选、批量编辑与导出终端资产台账', meta: '导航', kw: 'asset 资产 列表 电脑 主机 显示器', run: function(){ navAction('asset-list'); } });
  if(canAsset) navCmds.push({ icon: '＋', title: '新增终端资产录入', sub: '含 PowerShell 本机一键采集与连续批量录入', meta: '操作', kw: 'add 新增 录入 采集 powershell', run: function(){ navAction('asset-add'); } });
  if(canAsset) navCmds.push({ icon: '批', title: '批量粘贴 SN 一键入库', sub: '新购同款设备一次粘贴多行 SN 批量建档', meta: '操作', kw: 'batch sn 批量 入库 粘贴 新购', run: function(){ openBatchSnModal(); } });
  if(canAsset) navCmds.push({ icon: '标', title: '批量打印设备资产标签（A4 贴纸 + 条码/二维码）', sub: '按勾选行或当前筛选结果生成带 Code-128 / QR 码的贴纸', meta: '打印', kw: 'print label 标签 贴纸 条码 二维码 qr 打印', run: function(){ openLabelPrintModal('auto'); } });
  if(canAsset && isFeatureEnabled('receiptPrint')) navCmds.push({ icon: '单', title: '打印 A4 资产领用 / 退库 / 交接签收单', sub: '生成带公司抬头、设备明细表与签字栏的正式 A4 签收单', meta: '打印', kw: 'receipt 领用单 退库单 交接单 签收单 打印 a4', run: function(){ openReceiptModal('auto'); } });
  if(canAsset) navCmds.push({ icon: '入', title: '新员工入职一键配发向导', sub: '从闲置库存勾选电脑/显示器、开通公共盘权限并生成 A4 领用签收单', meta: '向导', kw: 'onboard 入职 配发 领用 新员工 分配 设备', run: function(){ openOnboardModal(); } });
  if((canAsset || canDrive) && isFeatureEnabled('offboardWizard')) navCmds.push({ icon: '离', title: '员工离职清退交接向导', sub: '一屏汇总离职员工名下硬件设备与公共盘权限，支持退库或移交接任人', meta: '向导', kw: 'offboard 离职 清退 交接 退库 移交', run: function(){ openOffboardModal(''); } });
  navCmds.push({ icon: '密', title: '切换表格行高密度（标准 / 紧凑）', sub: '紧凑模式可在同屏浏览更多资产行，适合盘点与对账', meta: '视图', kw: 'density 紧凑 舒适 密度 行高 视图', run: function(){ toggleTableDensity(); } });
  if(canInv) navCmds.push({ icon: '盘', title: '终端资产盘点表', sub: '按工位归组打钩、扫码枪快速核对与空白表打印', meta: '导航', kw: 'inventory 盘点 扫码 核对', run: function(){ navAction('asset-inventory'); } });
  if(canRack) navCmds.push({ icon: '柜', title: '机房与机柜立面图', sub: '查看 42U/48U 机柜拓扑、调 U 位与导出高清 PNG', meta: '导航', kw: 'rack 机房 机柜 u位 交换机 服务器', run: function(){ navAction('rack-list'); } });
  if(canDrive) navCmds.push({ icon: '权', title: '公共盘权限列表与离职对账', sub: '查看公共盘目录权限、账号对账与一键移除', meta: '导航', kw: 'drive 公共盘 共享 权限 离职', run: function(){ navAction('drive-list'); } });
  if(canDrive) navCmds.push({ icon: '脚', title: 'SMB 权限脚本生成（新建共享 / 修改权限）', sub: '本地生成 Windows Server SMB 共享与 NTFS 权限 PowerShell / .bat 脚本', meta: '工具', kw: 'smb ntfs powershell ps1 bat 公共盘 共享 脚本 权限 模板', run: function(){ navAction('drive-smb'); } });
  navCmds.push({ icon: '沙', title: '一键体验演示沙箱（纯内存不改本地文件）', sub: '立即载入全套终端、租用电脑/服务器、机房与公共盘演示数据', meta: '体验', kw: 'demo sandbox 演示 沙箱 体验 示例 数据', run: function(){ loadFullDemoSandbox(); } });
  if(canAsset) navCmds.push({ icon: '贴', title: '从 Excel 粘贴导入（终端资产 / 自由列映射）', sub: '直接复制 Excel 表格粘贴，自由映射列并预览导入终端资产台账', meta: '导入', kw: 'excel paste import 粘贴 导入 映射 表格 迁移', run: function(){ openExcelPasteImportModal('asset'); } });
  if(canRack) navCmds.push({ icon: '贴', title: '从 Excel 粘贴导入（机房与机柜设备）', sub: '直接复制机房表格粘贴，自由映射列批量导入机房台账', meta: '导入', kw: 'rack excel paste import 机房 机柜 粘贴 导入', run: function(){ openExcelPasteImportModal('rack'); } });
  if(canDrive) navCmds.push({ icon: '贴', title: '从 Excel 粘贴导入（公共盘权限清单）', sub: '直接复制共享盘权限表粘贴，一键映射并导入公共盘台账', meta: '导入', kw: 'drive excel paste import 公共盘 共享 权限 粘贴 导入', run: function(){ openExcelPasteImportModal('drive'); } });
  navCmds.push({ icon: '报', title: '一键导出月度综合汇总 Excel（多 Sheet 汇报包）', sub: '一次导出含综合概览、终端、异常、机房、公共盘与租赁的多 Sheet .xlsx', meta: '报表', kw: 'monthly report excel 月报 汇总 综合 报表 导出 多sheet', run: function(){ exportMonthlySummaryExcel(); } });
  navCmds.push({ icon: '协', title: '多人协作与本机署名 / 编辑软锁中心', sub: '无需密码设置操作人署名，管理公共盘目录软锁与三方行级合并', meta: '协作', kw: 'collab lock 协作 署名 锁 编辑锁 多人 共享盘 合并', run: function(){ openCollabCenterModal(); } });
  if(isFeatureEnabled('leaseBilling')) navCmds.push({ icon: '租', title: '设备租赁与费用对账', sub: '汇总租用电脑与机房服务器月度应付、到期预警与 Excel 对账单', meta: '计费', kw: 'lease rent 租赁 租用 租金 费用 计费 对账 到期 月租', run: function(){ navAction('lease-list'); } });
  navCmds.push({ icon: '列', title: '自定义资产表 / 机房表字段', sub: '自由添加、排序或管理终端资产表与机房表的扩展自定义字段', meta: '设置', kw: 'custom field 自定义 字段 扩展 列 新增列 表头', run: function(){ navAction('settings'); switchSettingsTab('fields'); } });
  if(isFeatureEnabled('leaseBilling')) navCmds.push({ icon: '价', title: '配置性能档位与租赁单价表', sub: '维护电脑与服务器性能配置档位、计费口径与硬件估算系数', meta: '设置', kw: 'tier price 档位 资费 单价 性能 配置 计费 规则', run: function(){ navAction('settings'); switchSettingsTab('lease'); } });
  if(TEXT_CONFIG && TEXT_CONFIG.modules && TEXT_CONFIG.modules.ops) navCmds.push({ icon: '证', title: '软件授权 / 域名证书 / IT 耗材', sub: '查看软件 License、SSL 证书到期与耗材低库存预警', meta: '导航', kw: 'ops software license cert ssl 耗材 证书 授权 软件 硒鼓', run: function(){ navAction('ops-list'); } });
  navCmds.push({ icon: '包', title: '一键打包整套工作台备份（ZIP）', sub: '纯本地打包全部 CSV、配置 JSON、审计日志与附件照片', meta: '备份', kw: 'zip backup 打包 整套 备份 归档', run: function(){ exportFullWorkspaceZip(); } });
  if(isFeatureEnabled('auditLog')) navCmds.push({ icon: '志', title: '查看全局操作审计日志', sub: '检索最近 500 条台账关键操作流水并导出 CSV', meta: '审计', kw: 'audit log 审计 日志 操作 记录 流水', run: function(){ openAuditLogModal(); } });
  navCmds.push({ icon: '夹', title: '一键加载工作台文件夹', sub: '同时挂载本地 CSV 台账与附件照片目录', meta: '文件', kw: 'mount 加载 文件夹 csv 打开', run: function(){ mountWorkspaceDir(); } });
  navCmds.push({ icon: '色', title: '切换浅色 / 暗黑主题', sub: '在 shadcn Zinc 浅色与暗黑模式之间即时切换', meta: '主题', kw: 'theme dark light 暗黑 浅色 主题 夜间', run: function(){ toggleTheme(); } });
  navCmds.push({ icon: '备', title: '数据备份与导入 / 下载空白模板', sub: '单独导入 CSV 或下载标准 UTF-8 空白模板', meta: '导航', kw: 'backup 备份 导入 模板 csv', run: function(){ navAction('manage'); } });
  navCmds.push({ icon: '设', title: '系统设置与模块启停开关', sub: '开关业务模块、配置命名规则、超期年限与自动保存', meta: '导航', kw: 'settings 设置 模块 开关 命名', run: function(){ navAction('settings'); } });
  navCmds.push({ icon: '须', title: '使用须知与协作防冲突提醒', sub: '查看多人协作防冲突、Excel 编码注意、备份三件套与快捷键', meta: '帮助', kw: 'notice help 公告 须知 冲突 协作 备份 帮助 提醒', run: function(){ openUsageNoticeModal(); } });
  navCmds.push({ icon: '关', title: '关于 0xLedger（版本、介绍与作者）', sub: 'IT 资产台账 · Local IT Asset Ledger · 青柠夜栈 | Dark Lime Stack', meta: '关于', kw: 'about 0xledger 0xdarklime dark lime stack 青柠夜栈 关于 作者 博客 版权', run: function(){ openAboutModal(); } });
  navCmds.push({ icon: '赏', title: '打赏支持作者（任意金额 · 支付宝 / 微信）', sub: '请作者 0xDarkLime 喝杯咖啡，支持 0xLedger 持续维护与更新', meta: '支持', kw: 'donate sponsor tip coffee alipay wechat 打赏 捐赠 赞赏 支付宝 微信 咖啡 支持 作者', run: function(){ navAction('donate'); } });

  var filteredCmds = !q ? navCmds : navCmds.filter(function(c){
    return (c.title + ' ' + c.sub + ' ' + c.kw).toLowerCase().indexOf(q) >= 0;
  });
  if(filteredCmds.length){
    groups.push({ title: q ? '匹配的命令与模块' : '常用模块与快捷操作', items: filteredCmds });
  }
  return groups;
}

function renderCommandPalette(query){
  var listEl = document.getElementById('cmdPaletteList');
  if(!listEl) return;
  var groups = buildCommandPaletteGroups(query);
  _cmdItems = [];
  var html = '';
  groups.forEach(function(g){
    html += '<div class="cmd-group-title">' + esc(g.title) + '</div>';
    g.items.forEach(function(item){
      var idx = _cmdItems.length;
      _cmdItems.push(item);
      html += '<button type="button" class="cmd-item' + (idx === _cmdActiveIdx ? ' active' : '') + '" data-cmd-idx="' + idx + '" onmouseenter="setCmdActive(' + idx + ')" onclick="execCmdItem(' + idx + ')">'
        + '<div class="cmd-item-main">'
        + '<span class="cmd-item-icon">' + esc(item.icon) + '</span>'
        + '<div class="cmd-item-text"><span class="cmd-item-title">' + esc(item.title) + '</span><span class="cmd-item-sub">' + esc(item.sub) + '</span></div>'
        + '</div>'
        + (item.meta ? '<span class="cmd-item-meta">' + esc(item.meta) + '</span>' : '')
        + '</button>';
    });
  });
  if(!_cmdItems.length){
    html = '<div class="cmd-empty">未找到与「' + esc(query) + '」匹配的人员、设备或命令</div>';
    _cmdActiveIdx = 0;
  } else if(_cmdActiveIdx >= _cmdItems.length){
    _cmdActiveIdx = 0;
  }
  listEl.innerHTML = html;
  syncCmdActiveHighlight();
}

function setCmdActive(idx){
  _cmdActiveIdx = idx;
  syncCmdActiveHighlight();
}
function syncCmdActiveHighlight(){
  var listEl = document.getElementById('cmdPaletteList');
  if(!listEl) return;
  var btns = listEl.querySelectorAll('.cmd-item');
  btns.forEach(function(b, i){
    var isAct = (i === _cmdActiveIdx);
    b.classList.toggle('active', isAct);
    if(isAct){ try{ b.scrollIntoView({ block: 'nearest' }); }catch(e){} }
  });
}
function execCmdItem(idx){
  var item = _cmdItems[idx];
  if(!item) return;
  closeCommandPalette();
  try{ item.run(); }catch(e){}
}
function onCmdPaletteKeydown(e){
  if(e.key === 'ArrowDown'){
    e.preventDefault();
    if(_cmdItems.length){ _cmdActiveIdx = (_cmdActiveIdx + 1) % _cmdItems.length; syncCmdActiveHighlight(); }
  } else if(e.key === 'ArrowUp'){
    e.preventDefault();
    if(_cmdItems.length){ _cmdActiveIdx = (_cmdActiveIdx - 1 + _cmdItems.length) % _cmdItems.length; syncCmdActiveHighlight(); }
  } else if(e.key === 'Enter'){
    e.preventDefault();
    if(_cmdItems.length) execCmdItem(_cmdActiveIdx);
  } else if(e.key === 'Escape'){
    e.preventDefault();
    closeCommandPalette();
  }
}

/* ----- 纯前端 ISO Code-128B 一维条码 SVG 生成器（扫码枪可直接识别） ----- */
var CODE128_PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112'
];
function renderCode128Svg(rawText){
  var clean = String(rawText || '').replace(/[^\x20-\x7e]/g, '').trim();
  if(!clean) return '';
  var codes = [104]; // Start Code B
  var checksum = 104;
  for(var i = 0; i < clean.length; i++){
    var v = clean.charCodeAt(i) - 32;
    codes.push(v);
    checksum += v * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop
  var x = 10;
  var rects = '';
  for(var c = 0; c < codes.length; c++){
    var pat = CODE128_PATTERNS[codes[c]];
    if(!pat) continue;
    for(var j = 0; j < pat.length; j++){
      var w = Number(pat.charAt(j));
      if(j % 2 === 0){
        rects += '<rect x="' + x + '" y="0" width="' + w + '" height="34"/>';
      }
      x += w;
    }
  }
  var totalW = x + 10;
  return '<svg viewBox="0 0 ' + totalW + ' 34" preserveAspectRatio="none" fill="#09090b" aria-hidden="true">' + rects + '</svg>';
}

/* ----- 批量 / 单台设备资产标签 A4 贴纸打印 ----- */
var _labelTargetRows = [];
function openLabelPrintModal(source){
  var rows = [];
  if(typeof source === 'number' || (typeof source === 'string' && /^\d+$/.test(source))){
    var one = (data || []).find(function(r){ return String(r['序号']) === String(source); });
    if(one) rows = [one];
  } else {
    var checks = document.querySelectorAll('.row-check:checked');
    if(source === 'selected' || checks.length > 0){
      var nos = {};
      checks.forEach(function(cb){ nos[cb.getAttribute('data-no')] = true; });
      rows = (data || []).filter(function(r){ return !!nos[String(r['序号'])]; });
    }
    if(!rows.length && source !== 'selected'){
      rows = (Array.isArray(filtered) && filtered.length) ? filtered.slice() : (data || []).slice();
    }
  }
  if(!rows.length){
    showToast('当前没有可打印标签的终端资产记录');
    return;
  }
  _labelTargetRows = rows;
  var modal = document.getElementById('labelPrintModal');
  if(modal) modal.style.display = 'flex';
  syncBodyModalLock();
  renderLabelPrintPreview();
}
function closeLabelPrintModal(){
  var modal = document.getElementById('labelPrintModal');
  if(modal) modal.style.display = 'none';
  syncBodyModalLock();
}
function buildAssetLabelCardsHtml(rows){
  var cols = (document.getElementById('lblColsSel') && document.getElementById('lblColsSel').value === '4') ? 4 : 3;
  var showUser = !document.getElementById('lblShowUser') || document.getElementById('lblShowUser').checked;
  var showDate = !document.getElementById('lblShowDate') || document.getElementById('lblShowDate').checked;
  var showLoc = !document.getElementById('lblShowLoc') || document.getElementById('lblShowLoc').checked;
  var qrEnabled = isFeatureEnabled('labelQr');
  var codeMode = qrEnabled ? ((document.getElementById('lblCodeMode') && document.getElementById('lblCodeMode').value) || 'barcode') : ((!document.getElementById('lblShowBarcode') || document.getElementById('lblShowBarcode').checked) ? 'barcode' : 'none');
  var cards = rows.map(function(r){
    var inst = (r['机构'] || 'IT 资产').trim();
    var cat = (r['类别'] || '设备').trim();
    var comp = (r['计算机名'] || '').trim();
    var bm = formatBrandModel(r['品牌'], r['型号']) || cat;
    var mainTitle = comp || bm;
    var subItems = [];
    if(comp && bm) subItems.push('<span>' + esc(bm) + '</span>');
    if(showUser && r['使用人']) subItems.push('<span>使用人: ' + esc(r['使用人']) + '</span>');
    if(showLoc && r['位置']) subItems.push('<span>位置: ' + esc(r['位置']) + '</span>');
    if(showDate && r['出厂日期']) subItems.push('<span>出厂: ' + esc(fmtDate(r['出厂日期'])) + '</span>');
    var sn = (r['SN号'] || '').trim();
    var codeVal = sn || comp || ('NO-' + r['序号']);
    var barSvg = (codeMode === 'barcode' || codeMode === 'both') ? renderCode128Svg(codeVal) : '';
    var qrSvg = '';
    if((codeMode === 'qr' || codeMode === 'both') && typeof renderQrSvg === 'function'){
      var qrLines = ['SN:' + codeVal, '设备:' + bm];
      if(comp) qrLines.push('主机:' + comp);
      if(showUser && r['使用人']) qrLines.push('使用人:' + r['使用人']);
      if(inst) qrLines.push('机构:' + inst);
      qrSvg = renderQrSvg(qrLines.join('\n'));
    }
    if(codeMode === 'qr' && qrSvg){
      return '<div class="asset-label-card">'
        + '<div class="asset-label-top"><span>' + esc(inst) + '</span><span class="asset-label-cat">' + esc(cat) + '</span></div>'
        + '<div class="asset-label-qr-wrap">'
        + '<div class="asset-label-qr-meta">'
        + '<div class="asset-label-main" title="' + esc(mainTitle) + '">' + esc(mainTitle) + '</div>'
        + (subItems.length ? '<div class="asset-label-sub">' + subItems.join('') + '</div>' : '')
        + '<div class="asset-label-sn" style="text-align:left">' + esc(sn ? ('SN: ' + sn) : codeVal) + '</div>'
        + '</div>'
        + '<div class="asset-label-qr">' + qrSvg + '</div>'
        + '</div></div>';
    }
    if(codeMode === 'both' && qrSvg){
      return '<div class="asset-label-card">'
        + '<div class="asset-label-top"><span>' + esc(inst) + '</span><span class="asset-label-cat">' + esc(cat) + '</span></div>'
        + '<div class="asset-label-qr-wrap">'
        + '<div class="asset-label-qr-meta">'
        + '<div class="asset-label-main" title="' + esc(mainTitle) + '">' + esc(mainTitle) + '</div>'
        + (subItems.length ? '<div class="asset-label-sub">' + subItems.join('') + '</div>' : '')
        + '</div>'
        + '<div class="asset-label-qr">' + qrSvg + '</div>'
        + '</div>'
        + (barSvg ? '<div class="asset-label-barcode">' + barSvg + '</div>' : '')
        + '<div class="asset-label-sn">' + esc(sn ? ('SN: ' + sn) : codeVal) + '</div>'
        + '</div>';
    }
    return '<div class="asset-label-card">'
      + '<div class="asset-label-top"><span>' + esc(inst) + '</span><span class="asset-label-cat">' + esc(cat) + '</span></div>'
      + '<div class="asset-label-main" title="' + esc(mainTitle) + '">' + esc(mainTitle) + '</div>'
      + (subItems.length ? '<div class="asset-label-sub">' + subItems.join('') + '</div>' : '')
      + (barSvg ? '<div class="asset-label-barcode">' + barSvg + '</div>' : '')
      + '<div class="asset-label-sn">' + esc(sn ? ('SN: ' + sn) : codeVal) + '</div>'
      + '</div>';
  }).join('');
  return '<div class="label-grid' + (cols === 4 ? ' cols-4' : '') + '">' + cards + '</div>';
}
function renderLabelPrintPreview(){
  var body = document.getElementById('labelPrintPreviewBody');
  var cnt = document.getElementById('labelPrintCount');
  if(cnt) cnt.textContent = '共 ' + _labelTargetRows.length + ' 张资产贴纸标签';
  if(body) body.innerHTML = buildAssetLabelCardsHtml(_labelTargetRows);
}
function executeLabelPrint(){
  if(!_labelTargetRows.length) return;
  var sheet = document.getElementById('labelPrintSheet');
  if(!sheet) return;
  sheet.innerHTML = buildAssetLabelCardsHtml(_labelTargetRows);
  document.body.classList.add('print-asset-labels');
  var cleanup = function(){
    document.body.classList.remove('print-asset-labels');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(function(){
    window.print();
    setTimeout(cleanup, 1200);
  }, 60);
}

/* =====================================================================
   v5.1 增强模块（全离线零依赖，均可于系统设置按需开关）：
   1. 纯前端 ISO/IEC 18004 QR Code 二维码 SVG 生成器（支持中文 UTF-8）
   2. A4 资产领用 / 退库 / 交接签收单预览与打印
   3. 员工离职清退交接向导（一屏处理终端硬件退库/移交 + 公共盘清退）
   4. CSV 追加导入差异预览与去重/更新策略
   5. 表格行高密度切换（标准/紧凑）、列表分页、表单未保存防误切
   ===================================================================== */

/* ----- 1. 纯前端 ISO/IEC 18004 QR Code (ECC-L, Version 1~10, Byte/UTF-8) ----- */
(function(){
  var QR_GF_EXP = new Array(512);
  var QR_GF_LOG = new Array(256);
  var x = 1;
  for(var i = 0; i < 255; i++){
    QR_GF_EXP[i] = x;
    QR_GF_LOG[x] = i;
    x <<= 1;
    if(x & 0x100) x ^= 0x11d;
  }
  for(var i2 = 255; i2 < 512; i2++) QR_GF_EXP[i2] = QR_GF_EXP[i2 - 255];

  function gfMul(a, b){ return (a === 0 || b === 0) ? 0 : QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]]; }
  function rsGenPoly(deg){
    var poly = [1];
    for(var i = 0; i < deg; i++){
      var next = new Array(poly.length + 1).fill(0);
      var f = QR_GF_EXP[i];
      for(var j = 0; j < poly.length; j++){
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], f);
      }
      poly = next;
    }
    return poly;
  }
  function rsEncode(dataBytes, ecLen){
    var gen = rsGenPoly(ecLen);
    var res = dataBytes.concat(new Array(ecLen).fill(0));
    for(var i = 0; i < dataBytes.length; i++){
      var coef = res[i];
      if(coef !== 0){
        for(var j = 1; j < gen.length; j++){
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(dataBytes.length);
  }
  // ECC Level L blocks for versions 1..10: [totalDataCw, ecPerBlock, [[count, dataCw], ...]]
  var QR_V_L = [
    null,
    [19, 7, [[1, 19]]],
    [34, 10, [[1, 34]]],
    [55, 15, [[1, 55]]],
    [80, 20, [[1, 80]]],
    [108, 26, [[1, 108]]],
    [136, 18, [[2, 68]]],
    [156, 20, [[2, 78]]],
    [194, 24, [[2, 97]]],
    [232, 30, [[2, 116]]],
    [274, 18, [[2, 68], [2, 69]]]
  ];
  var QR_ALIGN = [
    null, [], [6,18], [6,22], [6,26], [6,30], [6,34], [6,22,38], [6,24,42], [6,26,46], [6,28,50]
  ];
  var QR_VER_BITS = { 7: 0x07C94, 8: 0x085BC, 9: 0x09A99, 10: 0x0A4D3 };
  // Format info for ECC Level L (01) and masks 0..7
  var QR_FMT_L = [0x77C4, 0x72F3, 0x7DAA, 0x789D, 0x662F, 0x6318, 0x6C41, 0x6976];

  function utf8Bytes(str){
    if(typeof TextEncoder !== 'undefined'){
      return Array.prototype.slice.call(new TextEncoder().encode(str));
    }
    var out = [];
    for(var i = 0; i < str.length; i++){
      var c = str.charCodeAt(i);
      if(c < 0x80) out.push(c);
      else if(c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return out;
  }

  function encodeQrMatrix(text){
    var bytes = utf8Bytes(String(text || ''));
    if(!bytes.length) return null;
    if(bytes.length > 270) bytes = bytes.slice(0, 270);
    var ver = 1;
    for(ver = 1; ver <= 10; ver++){
      var cap = QR_V_L[ver][0];
      var overheadBits = 4 + (ver <= 9 ? 8 : 16);
      if(bytes.length * 8 + overheadBits <= cap * 8) break;
    }
    if(ver > 10) return null;

    var spec = QR_V_L[ver];
    var totalDataCw = spec[0], ecPerBlock = spec[1], blockSpecs = spec[2];
    var bits = [];
    function pushBits(val, len){ for(var b = len - 1; b >= 0; b--) bits.push((val >> b) & 1); }
    pushBits(4, 4); // Byte mode
    pushBits(bytes.length, ver <= 9 ? 8 : 16);
    for(var bi = 0; bi < bytes.length; bi++) pushBits(bytes[bi], 8);
    var maxBits = totalDataCw * 8;
    for(var t = 0; t < 4 && bits.length < maxBits; t++) bits.push(0);
    while(bits.length % 8 !== 0) bits.push(0);
    var padBytes = [0xEC, 0x11], pi = 0;
    while(bits.length < maxBits){ pushBits(padBytes[pi % 2], 8); pi++; }

    var dataCw = [];
    for(var k = 0; k < bits.length; k += 8){
      var v = 0;
      for(var b2 = 0; b2 < 8; b2++) v = (v << 1) | bits[k + b2];
      dataCw.push(v);
    }

    var blocks = [], eccBlocks = [], offset = 0;
    blockSpecs.forEach(function(bs){
      for(var c = 0; c < bs[0]; c++){
        var slice = dataCw.slice(offset, offset + bs[1]);
        offset += bs[1];
        blocks.push(slice);
        eccBlocks.push(rsEncode(slice, ecPerBlock));
      }
    });
    var finalCw = [];
    var maxDataLen = Math.max.apply(null, blocks.map(function(b){ return b.length; }));
    for(var di = 0; di < maxDataLen; di++){
      for(var bl = 0; bl < blocks.length; bl++){
        if(di < blocks[bl].length) finalCw.push(blocks[bl][di]);
      }
    }
    for(var ei = 0; ei < ecPerBlock; ei++){
      for(var bl2 = 0; bl2 < eccBlocks.length; bl2++) finalCw.push(eccBlocks[bl2][ei]);
    }

    var size = ver * 4 + 17;
    var mat = [];
    var isFunc = [];
    for(var r = 0; r < size; r++){
      mat.push(new Array(size).fill(0));
      isFunc.push(new Array(size).fill(false));
    }
    function setMod(r, c, val){
      if(r < 0 || c < 0 || r >= size || c >= size) return;
      mat[r][c] = val ? 1 : 0;
      isFunc[r][c] = true;
    }
    function drawFinder(r0, c0){
      for(var dr = -1; dr <= 7; dr++){
        for(var dc = -1; dc <= 7; dc++){
          var rr = r0 + dr, cc = c0 + dc;
          if(rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
          var inBox = (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6);
          var dark = inBox && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(rr, cc, dark);
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for(var ti = 8; ti < size - 8; ti++){
      if(!isFunc[6][ti]) setMod(6, ti, ti % 2 === 0);
      if(!isFunc[ti][6]) setMod(ti, 6, ti % 2 === 0);
    }
    setMod(size - 8, 8, true); // Dark module

    var aligns = QR_ALIGN[ver];
    for(var ai = 0; ai < aligns.length; ai++){
      for(var aj = 0; aj < aligns.length; aj++){
        if((ai === 0 && aj === 0) || (ai === 0 && aj === aligns.length - 1) || (ai === aligns.length - 1 && aj === 0)) continue;
        var ar = aligns[ai], ac = aligns[aj];
        for(var dr2 = -2; dr2 <= 2; dr2++){
          for(var dc2 = -2; dc2 <= 2; dc2++){
            var d2 = Math.max(Math.abs(dr2), Math.abs(dc2));
            setMod(ar + dr2, ac + dc2, d2 === 0 || d2 === 2);
          }
        }
      }
    }

    // Reserve format areas
    for(var fi = 0; fi <= 8; fi++){
      if(fi !== 6){ isFunc[8][fi] = true; isFunc[fi][8] = true; }
    }
    for(var fi2 = 0; fi2 < 8; fi2++) isFunc[8][size - 1 - fi2] = true;
    for(var fi3 = 0; fi3 < 7; fi3++) isFunc[size - 1 - fi3][8] = true;

    // Version info for v >= 7
    if(ver >= 7 && QR_VER_BITS[ver]){
      var vb = QR_VER_BITS[ver];
      for(var vi = 0; vi < 18; vi++){
        var bitV = (vb >> vi) & 1;
        var vr = Math.floor(vi / 3), vc = size - 11 + (vi % 3);
        setMod(vr, vc, bitV);
        setMod(vc, vr, bitV);
      }
    }

    // Place data bits in zigzag
    var bitIdx = 0;
    var totalBits = finalCw.length * 8;
    var upward = true;
    for(var col = size - 1; col > 0; col -= 2){
      if(col === 6) col--;
      for(var step = 0; step < size; step++){
        var row = upward ? (size - 1 - step) : step;
        for(var dcol = 0; dcol < 2; dcol++){
          var cc2 = col - dcol;
          if(!isFunc[row][cc2]){
            var bit = 0;
            if(bitIdx < totalBits){
              bit = (finalCw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            mat[row][cc2] = bit;
          }
        }
      }
      upward = !upward;
    }

    function applyFormat(m, maskIdx){
      var fmt = QR_FMT_L[maskIdx];
      var coords1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
      var coords2 = [[size-1,8],[size-2,8],[size-3,8],[size-4,8],[size-5,8],[size-6,8],[size-7,8],[8,size-8],[8,size-7],[8,size-6],[8,size-5],[8,size-4],[8,size-3],[8,size-2],[8,size-1]];
      for(var i = 0; i < 15; i++){
        var b = (fmt >> (14 - i)) & 1;
        m[coords1[i][0]][coords1[i][1]] = b;
        m[coords2[i][0]][coords2[i][1]] = b;
      }
    }
    function maskBit(maskIdx, r, c){
      if(maskIdx === 0) return (r + c) % 2 === 0;
      if(maskIdx === 1) return r % 2 === 0;
      if(maskIdx === 2) return c % 3 === 0;
      if(maskIdx === 3) return (r + c) % 3 === 0;
      if(maskIdx === 4) return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      if(maskIdx === 5) return ((r * c) % 2 + (r * c) % 3) === 0;
      if(maskIdx === 6) return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
      return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
    }
    function penalty(m){
      var pen = 0, darkCnt = 0;
      for(var r = 0; r < size; r++){
        var runH = 1, runV = 1;
        for(var c = 0; c < size; c++){
          if(m[r][c]) darkCnt++;
          if(c > 0){
            if(m[r][c] === m[r][c - 1]) runH++;
            else { if(runH >= 5) pen += runH - 2; runH = 1; }
            if(m[c][r] === m[c - 1][r]) runV++;
            else { if(runV >= 5) pen += runV - 2; runV = 1; }
          }
          if(r < size - 1 && c < size - 1){
            var v = m[r][c];
            if(v === m[r][c+1] && v === m[r+1][c] && v === m[r+1][c+1]) pen += 3;
          }
        }
        if(runH >= 5) pen += runH - 2;
        if(runV >= 5) pen += runV - 2;
      }
      var pct = Math.abs(Math.round((darkCnt * 100) / (size * size)) - 50);
      pen += Math.floor(pct / 5) * 10;
      return pen;
    }

    var bestMat = null, bestPen = 1e9;
    for(var mi = 0; mi < 8; mi++){
      var cand = mat.map(function(row, rr){
        return row.map(function(val, cc){
          return (!isFunc[rr][cc] && maskBit(mi, rr, cc)) ? (val ^ 1) : val;
        });
      });
      applyFormat(cand, mi);
      var p = penalty(cand);
      if(p < bestPen){ bestPen = p; bestMat = cand; }
    }
    return bestMat;
  }

  window.renderQrSvg = function(text){
    var m = encodeQrMatrix(text);
    if(!m) return '';
    var size = m.length;
    var qz = 2;
    var vb = size + qz * 2;
    var d = '';
    for(var r = 0; r < size; r++){
      for(var c = 0; c < size; c++){
        if(m[r][c]) d += 'M' + (c + qz) + ' ' + (r + qz) + 'h1v1h-1z';
      }
    }
    return '<svg viewBox="0 0 ' + vb + ' ' + vb + '" shape-rendering="crispEdges" aria-hidden="true"><rect width="' + vb + '" height="' + vb + '" fill="#ffffff"/><path d="' + d + '" fill="#09090b"/></svg>';
  };
})();

/* ----- 2. A4 资产领用 / 退库 / 交接签收单 ----- */
var _receiptTargetRows = [];
var _receiptDocNo = '';
function openReceiptModal(source){
  if(!isFeatureEnabled('receiptPrint')){
    showToast('A4 签收单功能已在系统设置中关闭，可在系统设置随时重新开启');
    return;
  }
  var rows = [];
  var presetUser = '', presetType = '领用', presetReceiver = '', presetRemark = '';
  if(source && typeof source === 'object' && !Array.isArray(source)){
    presetUser = source.user || '';
    presetType = source.type || '领用';
    presetReceiver = source.receiver || '';
    presetRemark = source.remark || '';
    if(Array.isArray(source.rows) && source.rows.length){
      rows = source.rows.slice();
    } else if(presetUser){
      rows = (data || []).filter(function(r){ return (r['使用人'] || '').trim() === presetUser; });
    }
  } else if(typeof source === 'number' || (typeof source === 'string' && /^\d+$/.test(source))){
    var one = (data || []).find(function(r){ return String(r['序号']) === String(source); });
    if(one) rows = [one];
  } else {
    var checks = document.querySelectorAll('.row-check:checked');
    if(source === 'selected' || checks.length > 0){
      var nos = {};
      checks.forEach(function(cb){ nos[cb.getAttribute('data-no')] = true; });
      rows = (data || []).filter(function(r){ return !!nos[String(r['序号'])]; });
    }
    if(!rows.length && source !== 'selected'){
      rows = (Array.isArray(filtered) && filtered.length) ? filtered.slice(0, 30) : (data || []).slice(0, 30);
    }
  }
  if(!rows.length){
    showToast('当前没有可生成签收单的终端资产记录');
    return;
  }
  _receiptTargetRows = rows;
  var now = new Date();
  var p2 = function(n){ return String(n).padStart(2, '0'); };
  var todayStr = now.getFullYear() + '-' + p2(now.getMonth()+1) + '-' + p2(now.getDate());
  _receiptDocNo = 'IT-' + now.getFullYear() + p2(now.getMonth()+1) + p2(now.getDate()) + '-' + p2(now.getHours()) + p2(now.getMinutes());

  var users = uniq(rows.map(function(r){ return (r['使用人']||'').trim(); }).filter(Boolean));
  var accts = uniq(rows.map(function(r){ return (r['域账号']||'').trim(); }).filter(Boolean));
  var insts = uniq(rows.map(function(r){ return (r['机构']||'').trim(); }).filter(Boolean));

  document.getElementById('rcptType').value = presetType;
  document.getElementById('rcptOrg').value = (TEXT_CONFIG && TEXT_CONFIG.receiptOrgTitle) ? TEXT_CONFIG.receiptOrgTitle : ((TEXT_CONFIG && TEXT_CONFIG.mainTitle) || 'IT 资产管理');
  document.getElementById('rcptUser').value = presetUser || (users.length === 1 ? users[0] : users.join(' / '));
  document.getElementById('rcptAccount').value = accts.join(' / ');
  document.getElementById('rcptInst').value = insts.join(' / ');
  document.getElementById('rcptReceiver').value = presetReceiver;
  document.getElementById('rcptDate').value = todayStr;
  document.getElementById('rcptRemark').value = presetRemark;

  var modal = document.getElementById('receiptPrintModal');
  if(modal) modal.style.display = 'flex';
  syncBodyModalLock();
  renderReceiptPreview();
}
function closeReceiptModal(){
  var modal = document.getElementById('receiptPrintModal');
  if(modal) modal.style.display = 'none';
  syncBodyModalLock();
}
function buildReceiptPaperHtml(){
  var type = (document.getElementById('rcptType') && document.getElementById('rcptType').value) || '领用';
  var org = (document.getElementById('rcptOrg') && document.getElementById('rcptOrg').value.trim()) || '信息技术部';
  var user = (document.getElementById('rcptUser') && document.getElementById('rcptUser').value.trim()) || '____________';
  var acct = (document.getElementById('rcptAccount') && document.getElementById('rcptAccount').value.trim()) || '—';
  var inst = (document.getElementById('rcptInst') && document.getElementById('rcptInst').value.trim()) || '—';
  var receiver = (document.getElementById('rcptReceiver') && document.getElementById('rcptReceiver').value.trim()) || '____________';
  var handler = (document.getElementById('rcptHandler') && document.getElementById('rcptHandler').value.trim()) || '____________';
  var dateStr = (document.getElementById('rcptDate') && document.getElementById('rcptDate').value) || '';
  var remark = (document.getElementById('rcptRemark') && document.getElementById('rcptRemark').value.trim()) || '';
  var showClause = !document.getElementById('rcptShowClause') || document.getElementById('rcptShowClause').checked;
  var showSpec = !document.getElementById('rcptShowSpec') || document.getElementById('rcptShowSpec').checked;

  var recvWrap = document.getElementById('rcptReceiverWrap');
  if(recvWrap) recvWrap.style.opacity = (type === '交接') ? '1' : '.65';

  var titleText = type === '退库' ? 'IT 固定资产退库确认单' : (type === '交接' ? 'IT 固定资产移交交接单' : 'IT 固定资产领用签收单');
  var userLabel = type === '退库' ? '退库人' : (type === '交接' ? '原使用人' : '领用人');
  var clauseText = type === '退库'
    ? '退库确认说明：上述设备及随附电源/外设已交还信息技术部核验入库。退库人确认设备内个人及业务重要资料已自行备份或完成交接，设备外观与主要部件核对无误。'
    : (type === '交接'
      ? '移交确认说明：上述设备已由原使用人当面移交至接收人保管使用，信息技术部已同步登记台账流转记录。接收人应妥善保管设备及数据安全，后续变更须通知 IT 登记。'
      : '资产保管承诺：上述设备属公司固定资产，领用人应妥善保管并严格遵守公司信息安全规定，不得擅自拆改硬件或私下转借他人；离职、调岗或更换设备时须及时办理退库或移交手续。');

  var rowsHtml = _receiptTargetRows.map(function(r, idx){
    var bm = formatBrandModel(r['品牌'], r['型号']) || '—';
    var specs = [];
    if(r['计算机名']) specs.push('主机名: ' + r['计算机名']);
    if(r['系统']) specs.push(r['系统'] + (r['内存'] ? (' / ' + r['内存']) : ''));
    if(r['位置']) specs.push('位置: ' + r['位置']);
    if(r['备注']) specs.push(r['备注']);
    return '<tr>'
      + '<td style="text-align:center;width:38px">' + (idx + 1) + '</td>'
      + '<td style="white-space:nowrap">' + esc(r['类别'] || '—') + '</td>'
      + '<td>' + esc(bm) + '</td>'
      + '<td style="font-family:var(--font-mono);white-space:nowrap">' + esc(r['SN号'] || '—') + '</td>'
      + (showSpec ? '<td>' + esc(specs.join('；') || '—') + '</td>' : '')
      + '<td style="white-space:nowrap">' + esc(fmtDate(r['出厂日期']) || '—') + '</td>'
      + '</tr>';
  }).join('');

  var signCols = type === '交接'
    ? [
        { label: '原使用人签字（移交方）', name: user },
        { label: '接收人签字（接任方）', name: receiver },
        { label: 'IT 资产管理员核验', name: handler }
      ]
    : [
        { label: userLabel + '签字确认', name: user },
        { label: '部门负责人（选签）', name: '' },
        { label: 'IT 经办人签字', name: handler }
      ];

  return '<div class="receipt-paper">'
    + '<div class="receipt-paper-head">'
    + '<div class="receipt-paper-org">' + esc(org) + '</div>'
    + '<div class="receipt-paper-title">' + esc(titleText) + '</div>'
    + '<div class="receipt-paper-no"><span>单据编号：' + esc(_receiptDocNo) + '</span><span>办理日期：' + esc(dateStr || '____-__-__') + '</span></div>'
    + '</div>'
    + '<div class="receipt-meta-grid">'
    + '<div><span>' + userLabel + '：</span><b>' + esc(user) + '</b></div>'
    + '<div><span>域账号：</span><b>' + esc(acct) + '</b></div>'
    + '<div><span>所属机构：</span><b>' + esc(inst) + '</b></div>'
    + (type === '交接' ? '<div><span>接收人：</span><b>' + esc(receiver) + '</b></div>' : '')
    + '<div><span>设备总计：</span><b>' + _receiptTargetRows.length + ' 台/件</b></div>'
    + '<div><span>IT 经办人：</span><b>' + esc(handler) + '</b></div>'
    + '</div>'
    + '<table class="receipt-table"><thead><tr><th style="text-align:center">序号</th><th>类别</th><th>品牌与型号</th><th>序列号（SN）</th>' + (showSpec ? '<th>计算机名 / 配置与说明</th>' : '') + '<th>出厂日期</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>'
    + (remark ? '<div class="receipt-clause" style="margin-bottom:10px"><b>补充说明 / 随附配件：</b>' + esc(remark) + '</div>' : '')
    + (showClause ? '<div class="receipt-clause">' + esc(clauseText) + '</div>' : '')
    + '<div class="receipt-sign-grid">' + signCols.map(function(sc){
        return '<div class="receipt-sign-box"><div><b>' + esc(sc.label) + '</b></div><div class="receipt-sign-line"></div><div class="receipt-sign-date">日期：&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;年&nbsp;&nbsp;&nbsp;&nbsp;月&nbsp;&nbsp;&nbsp;&nbsp;日</div></div>';
      }).join('') + '</div>'
    + '</div>';
}
function renderReceiptPreview(){
  var body = document.getElementById('receiptPreviewBody');
  var hint = document.getElementById('receiptCountHint');
  if(hint) hint.textContent = '共包含 ' + _receiptTargetRows.length + ' 台终端资产（打印时自动适配 A4 纸张并隐藏网页界面）';
  if(body) body.innerHTML = buildReceiptPaperHtml();
}
function executeReceiptPrint(){
  if(!_receiptTargetRows.length) return;
  var sheet = document.getElementById('receiptPrintSheet');
  if(!sheet) return;
  sheet.innerHTML = buildReceiptPaperHtml();
  document.body.classList.add('print-asset-receipt');
  var cleanup = function(){
    document.body.classList.remove('print-asset-receipt');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(function(){
    window.print();
    setTimeout(cleanup, 1200);
  }, 60);
}

/* ----- 3. 员工离职清退交接向导 ----- */
var _offboardCurrentUser = '';
function getAllOffboardCandidates(){
  var map = {};
  var canA = (typeof isModuleEnabled === 'function') ? isModuleEnabled('asset') : true;
  var canD = (typeof isModuleEnabled === 'function') ? isModuleEnabled('drive') : true;
  if(canA && Array.isArray(data)){
    data.forEach(function(r){
      var u = (r['使用人'] || '').trim();
      if(u) map[u] = (map[u] || 0) + 1;
    });
  }
  if(canD && Array.isArray(driveData)){
    driveData.forEach(function(r){
      var u = (r['使用人'] || '').trim();
      if(u && u !== 'Everyone') map[u] = (map[u] || 0) + 1;
    });
  }
  return Object.keys(map).sort(function(a, b){ return a.localeCompare(b, 'zh-CN'); });
}
function openOffboardModal(userName){
  if(!isFeatureEnabled('offboardWizard')){
    showToast('离职清退交接向导已在系统设置中关闭，可在系统设置随时重新开启');
    return;
  }
  var cands = getAllOffboardCandidates();
  var sel = document.getElementById('offboardUserSel');
  if(!sel) return;
  if(!cands.length){
    showToast('当前终端资产与公共盘台账中均暂无在册使用人');
    return;
  }
  var chosen = (userName && cands.indexOf(userName) >= 0) ? userName : cands[0];
  sel.innerHTML = cands.map(function(u){
    return '<option value="' + esc(u) + '"' + (u === chosen ? ' selected' : '') + '>' + esc(u) + '</option>';
  }).join('');
  var gRecv = document.getElementById('offboardGlobalReceiver');
  if(gRecv) gRecv.value = '';
  var modal = document.getElementById('offboardModal');
  if(modal) modal.style.display = 'flex';
  syncBodyModalLock();
  renderOffboardWizard(chosen);
}
function closeOffboardModal(){
  var modal = document.getElementById('offboardModal');
  if(modal) modal.style.display = 'none';
  syncBodyModalLock();
}
function renderOffboardWizard(userName){
  _offboardCurrentUser = userName || '';
  var canA = (typeof isModuleEnabled === 'function') ? isModuleEnabled('asset') : true;
  var canD = (typeof isModuleEnabled === 'function') ? isModuleEnabled('drive') : true;
  var myAssets = canA ? (data || []).filter(function(r){ return (r['使用人'] || '').trim() === _offboardCurrentUser; }) : [];
  var myDrives = [];
  if(canD){
    (driveData || []).forEach(function(r, idx){
      if((r['使用人'] || '').trim() === _offboardCurrentUser) myDrives.push({ r: r, idx: idx });
    });
  }
  var accts = uniq(myAssets.map(function(r){ return (r['域账号']||'').trim(); }).concat(myDrives.map(function(it){ return (it.r['域账号']||'').trim(); })).filter(Boolean));
  var insts = uniq(myAssets.map(function(r){ return (r['机构']||'').trim(); }).filter(Boolean));
  var metaEl = document.getElementById('offboardUserMeta');
  if(metaEl){
    metaEl.innerHTML = '域账号：<b>' + esc(accts.join(' / ') || '未登记') + '</b> · 机构：<b>' + esc(insts.join(' / ') || '—') + '</b> · 硬件 <b>' + myAssets.length + '</b> 台 · 公共盘 <b>' + myDrives.length + '</b> 个';
  }
  var html = '';
  if(canA){
    html += '<div class="offboard-sec"><div class="offboard-sec-head"><span>一、名下终端硬件资产处置（共 ' + myAssets.length + ' 台）</span><span style="font-size:12px;font-weight:400;color:var(--text-muted)">退库或移交均自动写入「流转记录」，不覆盖手动备注</span></div><div class="offboard-sec-body">';
    if(!myAssets.length){
      html += '<div style="padding:10px;color:var(--text-muted);font-size:13px">该员工名下暂无终端硬件设备。</div>';
    } else {
      html += '<div class="overflow" style="max-height:240px"><table><thead><tr><th>序号</th><th>类别</th><th>品牌与型号</th><th>SN号</th><th>计算机名</th><th>处置方式</th><th>移交接任人（移交时必填）</th></tr></thead><tbody>';
      myAssets.forEach(function(r){
        html += '<tr class="offboard-asset-row" data-no="' + r['序号'] + '">'
          + '<td class="mono-val">' + esc(r['序号']) + '</td>'
          + '<td><b>' + esc(r['类别']) + '</b></td>'
          + '<td>' + esc(formatBrandModel(r['品牌'], r['型号'])) + '</td>'
          + '<td class="mono-val">' + esc(r['SN号']) + '</td>'
          + '<td class="mono-val">' + esc(r['计算机名'] || '—') + '</td>'
          + '<td><select class="offboard-act-sel" onchange="onOffboardRowActChange(this)" style="height:28px;padding:0 6px;border:1px solid var(--input-border);border-radius:6px;background:var(--card);color:var(--text);font-size:12.5px">'
          + '<option value="return" selected>退库改闲置</option>'
          + '<option value="transfer">移交给接任人</option>'
          + '<option value="skip">暂不处理</option>'
          + '</select></td>'
          + '<td><input class="offboard-recv-inp" placeholder="选择移交后填写接任人" disabled style="height:28px;padding:0 8px;width:150px;border:1px solid var(--input-border);border-radius:6px;background:var(--card);color:var(--text);font-size:12.5px"></td>'
          + '</tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div></div>';
  }
  if(canD){
    html += '<div class="offboard-sec"><div class="offboard-sec-head"><span>二、公共盘权限清退（共 ' + myDrives.length + ' 个，勾选即移除）</span>'
      + (myDrives.length ? '<div style="display:flex;gap:6px"><button type="button" class="secondary" style="height:26px;padding:0 8px;font-size:12px" onclick="toggleAllOffboardDrives(true)">全选移除</button><button type="button" class="secondary" style="height:26px;padding:0 8px;font-size:12px" onclick="toggleAllOffboardDrives(false)">全不选</button></div>' : '')
      + '</div><div class="offboard-sec-body">';
    if(!myDrives.length){
      html += '<div style="padding:10px;color:var(--text-muted);font-size:13px">该员工名下暂无公共盘权限记录。</div>';
    } else {
      html += '<div class="offboard-drive-grid">';
      myDrives.forEach(function(it){
        var r = it.r;
        html += '<label class="offboard-drive-item"><input type="checkbox" class="offboard-drive-chk" data-idx="' + it.idx + '" checked><span><b>' + esc(r['公共盘名称']) + '</b> <span style="color:var(--text-muted)">(' + esc(r['权限级别'] || '普通') + ' · ' + esc(r['可见范围'] || '不限') + ')</span></span></label>';
      });
      html += '</div>';
    }
    html += '</div></div>';
  }
  var body = document.getElementById('offboardBody');
  if(body) body.innerHTML = html;
  var printBtn = document.getElementById('btnOffboardPrintReceipt');
  if(printBtn) printBtn.style.display = (isFeatureEnabled('receiptPrint') && myAssets.length) ? '' : 'none';
}
function onOffboardRowActChange(sel){
  var tr = sel.closest('tr');
  if(!tr) return;
  var inp = tr.querySelector('.offboard-recv-inp');
  if(!inp) return;
  var isTrans = sel.value === 'transfer';
  inp.disabled = !isTrans;
  if(isTrans && !inp.value.trim()){
    var g = document.getElementById('offboardGlobalReceiver');
    if(g && g.value.trim()) inp.value = g.value.trim();
  }
}
function applyOffboardAllAction(act){
  var gRecv = (document.getElementById('offboardGlobalReceiver') && document.getElementById('offboardGlobalReceiver').value.trim()) || '';
  if(act === 'transfer' && !gRecv){
    showToast('请先在左侧输入「接任人姓名」');
    var el = document.getElementById('offboardGlobalReceiver'); if(el) el.focus();
    return;
  }
  document.querySelectorAll('#offboardBody .offboard-asset-row').forEach(function(tr){
    var sel = tr.querySelector('.offboard-act-sel');
    var inp = tr.querySelector('.offboard-recv-inp');
    if(sel) sel.value = act;
    if(inp){
      inp.disabled = (act !== 'transfer');
      if(act === 'transfer') inp.value = gRecv;
    }
  });
}
function toggleAllOffboardDrives(checked){
  document.querySelectorAll('#offboardBody .offboard-drive-chk').forEach(function(cb){ cb.checked = !!checked; });
}
function findKnownAccountForUser(userName){
  var u = String(userName || '').trim();
  if(!u) return '';
  var found = (data || []).find(function(r){ return (r['使用人']||'').trim() === u && (r['域账号']||'').trim(); });
  if(found) return found['域账号'].trim();
  var foundD = (driveData || []).find(function(r){ return (r['使用人']||'').trim() === u && (r['域账号']||'').trim(); });
  return foundD ? foundD['域账号'].trim() : '';
}
function printOffboardReceipt(){
  if(!_offboardCurrentUser) return;
  var rows = (data || []).filter(function(r){ return (r['使用人'] || '').trim() === _offboardCurrentUser; });
  if(!rows.length){ showToast('该员工名下暂无硬件可生成签收单'); return; }
  var receivers = [];
  var hasTrans = false;
  document.querySelectorAll('#offboardBody .offboard-asset-row').forEach(function(tr){
    var sel = tr.querySelector('.offboard-act-sel');
    var inp = tr.querySelector('.offboard-recv-inp');
    if(sel && sel.value === 'transfer'){
      hasTrans = true;
      if(inp && inp.value.trim() && receivers.indexOf(inp.value.trim()) < 0) receivers.push(inp.value.trim());
    }
  });
  var driveChecked = document.querySelectorAll('#offboardBody .offboard-drive-chk:checked').length;
  var rmk = driveChecked ? ('同步清退公共盘权限共 ' + driveChecked + ' 项。') : '';
  openReceiptModal({
    user: _offboardCurrentUser,
    rows: rows,
    type: hasTrans ? '交接' : '退库',
    receiver: receivers.join(' / '),
    remark: rmk
  });
}
function sendOffboardDrivesToSmb(){
  if(!window.SMBBridge){ showToast('SMB 权限脚本模块未就绪'); return; }
  var rows = [];
  document.querySelectorAll('#offboardBody .offboard-drive-chk:checked').forEach(function(cb){
    var idx = Number(cb.getAttribute('data-idx'));
    if(driveData && driveData[idx]) rows.push(driveData[idx]);
  });
  if(!rows.length){
    showToast('请先在下方勾选需要同步清退的公共盘权限');
    return;
  }
  closeOffboardModal();
  window.SMBBridge.loadOffboardRemoves(rows, _offboardCurrentUser || '');
}
function executeOffboardWizard(){
  if(!_offboardCurrentUser) return;
  var assetPlans = [];
  var missingRecv = false;
  document.querySelectorAll('#offboardBody .offboard-asset-row').forEach(function(tr){
    var no = Number(tr.getAttribute('data-no'));
    var sel = tr.querySelector('.offboard-act-sel');
    var inp = tr.querySelector('.offboard-recv-inp');
    var act = sel ? sel.value : 'skip';
    var recv = inp ? inp.value.trim() : '';
    if(act === 'transfer' && !recv) missingRecv = true;
    if(act === 'return' || act === 'transfer') assetPlans.push({ no: no, act: act, recv: recv });
  });
  if(missingRecv){
    showToast('有设备选择了「移交给接任人」，请补全接任人姓名');
    return;
  }
  var driveIdxs = [];
  document.querySelectorAll('#offboardBody .offboard-drive-chk:checked').forEach(function(cb){
    driveIdxs.push(Number(cb.getAttribute('data-idx')));
  });
  if(!assetPlans.length && !driveIdxs.length){
    showToast('未勾选任何需要执行的硬件或公共盘清退项');
    return;
  }
  var retN = assetPlans.filter(function(p){ return p.act === 'return'; }).length;
  var trN = assetPlans.filter(function(p){ return p.act === 'transfer'; }).length;
  var summary = '即将为「' + _offboardCurrentUser + '」执行离职清退：\n'
    + (retN ? ('• 终端硬件退库改闲置：' + retN + ' 台\n') : '')
    + (trN ? ('• 终端硬件移交给接任人：' + trN + ' 台\n') : '')
    + (driveIdxs.length ? ('• 公共盘权限移除：' + driveIdxs.length + ' 条\n') : '')
    + '（资产表与公共盘表将各自记录撤销栈并保持独立保存）';

  showConfirmModal('确认执行离职清退与交接', summary, '确认执行清退', function(){
    var now = new Date();
    var todayStr = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
    if(assetPlans.length){
      pushUndo('asset', '离职清退「' + _offboardCurrentUser + '」');
      assetPlans.forEach(function(p){
        var r = (data || []).find(function(x){ return Number(x['序号']) === p.no; });
        if(!r) return;
        if(p.act === 'return'){
          appendHistoryLog(r, todayStr + ' ' + _offboardCurrentUser + '离职退库');
          r['使用人'] = '';
          r['域账号'] = '';
          r['状态'] = '闲置';
        } else if(p.act === 'transfer'){
          appendHistoryLog(r, todayStr + ' ' + _offboardCurrentUser + '→' + p.recv + '（离职交接）');
          r['使用人'] = p.recv;
          if(isComputerCategory(r['类别'])){
            r['域账号'] = findKnownAccountForUser(p.recv);
          }
          r['状态'] = '在用';
        }
      });
      fillSelects();
      renderList();
      markDirty('已完成「' + _offboardCurrentUser + '」的硬件清退/移交（退库 ' + retN + ' 台，移交 ' + trN + ' 台），请记得保存资产 CSV。');
      afterAssetMutated('', true);
    }
    if(driveIdxs.length){
      pushUndo('drive', '离职移除「' + _offboardCurrentUser + '」公共盘权限');
      driveIdxs.sort(function(a, b){ return b - a; }).forEach(function(idx){
        if(driveData && idx >= 0 && idx < driveData.length) driveData.splice(idx, 1);
      });
      fillDriveSelects();
      renderDriveList();
      markDriveDirty('已移除「' + _offboardCurrentUser + '」的 ' + driveIdxs.length + ' 条公共盘权限，请记得保存公共盘 CSV。');
    }
    updateHeaderPills();
    closeOffboardModal();
    showToast('✓ 已完成「' + _offboardCurrentUser + '」离职清退（硬件 ' + assetPlans.length + ' 台，公共盘 ' + driveIdxs.length + ' 条）');
  }, true);
}

/* ----- 4. CSV 追加导入差异预览 ----- */
var _pendingCsvImport = null;
function openCsvImportPreview(csvText, fname){
  var rows = parseCSV(csvText);
  if(rows.length < 2){
    var m = document.getElementById('manageMsg');
    if(m) m.textContent = 'CSV 里没有数据行';
    showToast('所选 CSV 文件没有数据行');
    return;
  }
  var header = rows[0].map(function(h){ return resolveImportColName('rack', h.trim()); });
  var snMap = {};
  (data || []).forEach(function(r){
    var s = String(r['SN号'] || '').trim().toUpperCase();
    if(s) snMap[s] = r;
  });
  var seenInFile = {};
  var newRows = [], dupRows = [], invalidCnt = 0, fileDupCnt = 0;
  rows.slice(1).forEach(function(cols){
    if(!cols.join('').trim()) return;
    var rec = {};
    header.forEach(function(h, idx){ rec[h] = (cols[idx] || '').trim(); });
    BASE_COLS.concat(EXT_WARRANTY_COLS).forEach(function(c){ if(rec[c] == null) rec[c] = ''; });
    if(!rec['SN号'] && !rec['型号']){ invalidCnt++; return; }
    var snKey = String(rec['SN号'] || '').trim().toUpperCase();
    if(snKey && seenInFile[snKey]){ fileDupCnt++; return; }
    if(snKey) seenInFile[snKey] = true;
    if(snKey && snMap[snKey]){
      dupRows.push({ incoming: rec, existing: snMap[snKey] });
    } else {
      newRows.push(rec);
    }
  });
  _pendingCsvImport = { fname: fname || '导入文件.csv', header: header, newRows: newRows, dupRows: dupRows, invalidCnt: invalidCnt, fileDupCnt: fileDupCnt };

  var lbl = document.getElementById('csvImportFileLabel');
  if(lbl) lbl.textContent = '文件：' + _pendingCsvImport.fname + '（解析到 ' + (newRows.length + dupRows.length) + ' 条有效记录）';
  var stats = document.getElementById('csvImportStats');
  if(stats){
    stats.innerHTML = '<span class="import-stat-chip ok">可新增：<b>' + newRows.length + '</b> 条</span>'
      + '<span class="import-stat-chip warn">SN 重复冲突：<b>' + dupRows.length + '</b> 条</span>'
      + (fileDupCnt ? '<span class="import-stat-chip">文件内重复 SN 已去重：<b>' + fileDupCnt + '</b> 条</span>' : '')
      + (invalidCnt ? '<span class="import-stat-chip">忽略空/无效行：<b>' + invalidCnt + '</b> 条</span>' : '');
  }
  var tblBox = document.getElementById('csvImportPreviewTable');
  if(tblBox){
    var previewRows = [];
    dupRows.slice(0, 40).forEach(function(item){
      previewRows.push({
        tag: '<span class="mini-tag warn">SN 重复</span>',
        r: item.incoming,
        diff: '现有：' + (item.existing['使用人'] || '空') + ' / ' + (item.existing['状态'] || '—') + '（序号 ' + item.existing['序号'] + '）'
      });
    });
    newRows.slice(0, 60).forEach(function(r){
      previewRows.push({
        tag: '<span class="mini-tag ok">新增</span>',
        r: r,
        diff: '将追加为新记录'
      });
    });
    if(!previewRows.length){
      tblBox.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted)">没有可导入的有效记录</div>';
    } else {
      var th = '<table><thead><tr><th>状态</th><th>类别</th><th>品牌与型号</th><th>SN号</th><th>使用人</th><th>机构</th><th>对比说明</th></tr></thead><tbody>';
      previewRows.forEach(function(it){
        th += '<tr><td>' + it.tag + '</td><td>' + esc(it.r['类别'] || '—') + '</td><td>' + esc(formatBrandModel(it.r['品牌'], it.r['型号']) || '—') + '</td><td class="mono-val">' + esc(it.r['SN号'] || '—') + '</td><td>' + esc(it.r['使用人'] || '—') + '</td><td>' + esc(it.r['机构'] || '—') + '</td><td style="font-size:12px;color:var(--text-sub)">' + esc(it.diff) + '</td></tr>';
      });
      if(dupRows.length > 40 || newRows.length > 60){
        th += '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);font-size:12px">仅预览前 100 条代表记录，确认导入后将按所选策略处理全部数据。</td></tr>';
      }
      th += '</tbody></table>';
      tblBox.innerHTML = th;
    }
  }
  var btnOk = document.getElementById('btnConfirmCsvImport');
  if(btnOk) btnOk.disabled = (!newRows.length && !dupRows.length);
  var modal = document.getElementById('csvImportPreviewModal');
  if(modal) modal.style.display = 'flex';
  syncBodyModalLock();
}
function closeCsvImportPreview(){
  var modal = document.getElementById('csvImportPreviewModal');
  if(modal) modal.style.display = 'none';
  _pendingCsvImport = null;
  syncBodyModalLock();
}
function confirmCsvImportAppend(){
  if(!_pendingCsvImport) return;
  var modeEl = document.querySelector('input[name="csvImportDupMode"]:checked');
  var mode = modeEl ? modeEl.value : 'skip';
  var pack = _pendingCsvImport;
  if(pack.header.indexOf('保修到期') >= 0 || pack.header.indexOf('借用归还日') >= 0){
    _csvHasWarrantyCols = true;
  }
  pushUndo('asset', 'CSV 差异导入（' + pack.fname + '）');
  var added = 0, updated = 0, skipped = 0;
  pack.newRows.forEach(function(rec){
    var exists = data.find(function(x){ return String(x['序号']) === String(rec['序号']); });
    if(exists || !rec['序号'] || isNaN(Number(rec['序号']))) rec['序号'] = nextNo();
    else rec['序号'] = Number(rec['序号']);
    data.push(rec);
    added++;
  });
  pack.dupRows.forEach(function(item){
    if(mode === 'update'){
      BASE_COLS.concat(EXT_WARRANTY_COLS).forEach(function(c){
        if(c === '序号') return;
        if(item.incoming[c] !== '' && item.incoming[c] != null){
          item.existing[c] = item.incoming[c];
        }
      });
      updated++;
    } else {
      skipped++;
    }
  });
  closeCsvImportPreview();
  fillSelects();
  renderList();
  updateHeaderPills();
  var summary = 'CSV 导入完成：新增 ' + added + ' 条'
    + (updated ? ('，更新重复 SN ' + updated + ' 条') : '')
    + (skipped ? ('，跳过重复 SN ' + skipped + ' 条') : '')
    + '，当前共 ' + data.length + ' 条，记得点「保存到 Excel 数据」。';
  var m = document.getElementById('manageMsg');
  if(m) m.textContent = summary;
  markDirty(summary);
  showToast('导入完成：新增 ' + added + ' 条' + (updated ? ('，更新 ' + updated + ' 条') : ''));
}

/* ----- 5. 表格行高密度切换 & 列表分页 & 表单防误切监控 ----- */
function applyTableDensity(mode){
  var d = (mode === 'compact') ? 'compact' : 'normal';
  if(d === 'compact') document.documentElement.setAttribute('data-density', 'compact');
  else document.documentElement.removeAttribute('data-density');
  var btn = document.getElementById('btnDensityToggle');
  if(btn){
    btn.textContent = (d === 'compact') ? '切换为标准视图' : '切换为紧凑视图';
    btn.title = (d === 'compact') ? '当前为紧凑行高，点击切换为标准视图' : '当前为标准行高，点击切换为紧凑视图（同屏显示更多行）';
  }
  if(typeof syncSettingsAppearanceChoices === 'function') syncSettingsAppearanceChoices();
}
function toggleTableDensity(){
  var cur = document.documentElement.getAttribute('data-density') === 'compact' ? 'compact' : 'normal';
  var next = (cur === 'compact') ? 'normal' : 'compact';
  applyTableDensity(next);
  try{ localStorage.setItem('workbench_density_v51', next); }catch(e){}
  showToast(next === 'compact' ? '已切换为紧凑表格视图' : '已切换为标准表格视图');
}
function initTableDensity(){
  var saved = '';
  try{ saved = localStorage.getItem('workbench_density_v51') || ''; }catch(e){}
  applyTableDensity(saved);
}

var assetCurrentPage = 1;
var assetPageSize = 0;
function initAssetPageSize(){
  try{
    var v = parseInt(localStorage.getItem('workbench_asset_pagesize_v51') || '0', 10);
    if([0, 50, 100, 200].indexOf(v) >= 0) assetPageSize = v;
  }catch(e){}
}
function getAssetPageSize(){ return assetPageSize; }
function setAssetPageSize(sz){
  assetPageSize = parseInt(sz, 10) || 0;
  assetCurrentPage = 1;
  try{ localStorage.setItem('workbench_asset_pagesize_v51', String(assetPageSize)); }catch(e){}
  renderList();
}
function goAssetPage(p){
  assetCurrentPage = Math.max(1, parseInt(p, 10) || 1);
  renderList();
  var ov = document.querySelector('#tab-list .overflow');
  if(ov) ov.scrollTop = 0;
}
function renderAssetPagerBar(totalFiltered, pSize, curPage, totalPages){
  var bar = document.getElementById('assetPagerBar');
  if(!bar) return;
  if(totalFiltered <= 50 && pSize === 0){
    bar.style.display = 'none';
    return;
  }
  bar.style.display = 'flex';
  var startIdx = (pSize > 0 && totalFiltered > 0) ? ((curPage - 1) * pSize + 1) : (totalFiltered ? 1 : 0);
  var endIdx = (pSize > 0) ? Math.min(totalFiltered, curPage * pSize) : totalFiltered;
  bar.innerHTML = '<div class="asset-pager-left">'
    + '<span>显示第 <b>' + startIdx + '–' + endIdx + '</b> 条，共 <b>' + totalFiltered + '</b> 条</span>'
    + '<label style="display:inline-flex;align-items:center;gap:5px;margin:0">每页：<select onchange="setAssetPageSize(this.value)">'
    + '<option value="0"' + (pSize === 0 ? ' selected' : '') + '>全部显示</option>'
    + '<option value="50"' + (pSize === 50 ? ' selected' : '') + '>50 条</option>'
    + '<option value="100"' + (pSize === 100 ? ' selected' : '') + '>100 条</option>'
    + '<option value="200"' + (pSize === 200 ? ' selected' : '') + '>200 条</option>'
    + '</select></label></div>'
    + (pSize > 0 ? (
      '<div class="asset-pager-right">'
      + '<button type="button" onclick="goAssetPage(1)"' + (curPage <= 1 ? ' disabled' : '') + '>首页</button>'
      + '<button type="button" onclick="goAssetPage(' + (curPage - 1) + ')"' + (curPage <= 1 ? ' disabled' : '') + '>上一页</button>'
      + '<span>第 <b>' + curPage + '</b> / ' + totalPages + ' 页</span>'
      + '<button type="button" onclick="goAssetPage(' + (curPage + 1) + ')"' + (curPage >= totalPages ? ' disabled' : '') + '>下一页</button>'
      + '<button type="button" onclick="goAssetPage(' + totalPages + ')"' + (curPage >= totalPages ? ' disabled' : '') + '>末页</button>'
      + '</div>'
    ) : '<div class="asset-pager-right"><span style="color:var(--text-muted)">大台账可切换每页 50/100 条提升流畅度</span></div>');
}

function initAssetFormDirtyWatcher(){
  var tabAdd = document.getElementById('tab-add');
  if(!tabAdd) return;
  tabAdd.addEventListener('input', function(e){
    if(e.target && e.target.id !== 'psPasteInput') _assetFormDirty = true;
  });
  tabAdd.addEventListener('change', function(e){
    if(e.target && e.target.id !== 'psPasteInput') _assetFormDirty = true;
  });
}

try{ initTableDensity(); }catch(e){}
try{ initAssetPageSize(); }catch(e){}
try{ initAssetFormDirtyWatcher(); }catch(e){}
try{ applyTextConfigToDOM(); syncFeatureSwitchCards(); }catch(e){}

/* =====================================================================
   v5.2 附件照片通用引擎（全浏览器支持：Edge/Chrome 磁盘目录 + Safari webkitdirectory + IndexedDB 本地照片库 + DataURL 无跨域渲染 + 高清灯箱 & 悬停预览）
   ===================================================================== */
function guessImgMime(name){
  var ext = String(name || '').split('.').pop().toLowerCase();
  if(ext === 'png') return 'image/png';
  if(ext === 'webp') return 'image/webp';
  if(ext === 'gif') return 'image/gif';
  if(ext === 'bmp') return 'image/bmp';
  return 'image/jpeg';
}
function fileToDataUrl(file, fallbackName){
  return new Promise(function(resolve, reject){
    var rd = new FileReader();
    rd.onload = function(){
      var res = String(rd.result || '');
      if(res && (/^data:application\/octet-stream;base64,/i.test(res) || /^data:;base64,/i.test(res))){
        res = 'data:' + guessImgMime((file && file.name) || fallbackName) + ';base64,' + res.slice(res.indexOf(',') + 1);
      }
      resolve(res);
    };
    rd.onerror = function(){ reject(rd.error || new Error('read-failed')); };
    rd.readAsDataURL(file);
  });
}

/* --- 三级照片存储引擎：内存即时缓存（0ms必达） + IndexedDB 持久化（带超时防卡死） + 本地磁盘 附件/ 目录 --- */
var _memDirPhotos = {};      // Safari webkitdirectory 读取的目录照片：snKey -> [{slot, file, ext, baseCat}]
var _memUploadedPhotos = {}; // 当前会话上传/缓存照片：snKey -> { slot: {slot, dataUrl, file, ext, baseCat, source:'mem'} }

function openPhotoStoreDB(){
  return new Promise(function(resolve, reject){
    if(!window.indexedDB){ reject(new Error('no indexedDB')); return; }
    var settled = false;
    var timer = setTimeout(function(){
      if(!settled){ settled = true; reject(new Error('idb-timeout')); }
    }, 800);
    function finish(fn, val){
      if(settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    }
    try{
      var req = indexedDB.open('asset_photo_store_v1', 1);
      req.onupgradeneeded = function(){
        var db = req.result;
        if(!db.objectStoreNames.contains('photos')){
          db.createObjectStore('photos', { keyPath: 'id' });
        }
      };
      req.onsuccess = function(){ finish(resolve, req.result); };
      req.onerror = function(){ finish(reject, req.error || new Error('idb-error')); };
      req.onblocked = function(){ finish(reject, new Error('idb-blocked')); };
    }catch(e){
      finish(reject, e);
    }
  });
}
function photoStoreId(sn, slot){
  return sanitizeFolderName(String(sn || '').trim()).toLowerCase() + '::' + String(slot);
}
async function savePhotoToLocalStore(cat, sn, slot, file, ext){
  var cleanSn = String(sn || '').trim();
  var snKey = sanitizeFolderName(cleanSn).toLowerCase();
  var dataUrl = await fileToDataUrl(file, 'photo' + slot + '.' + (ext || 'jpg'));
  // 1. 优先写入内存缓存（即使 file:// 禁用 IndexedDB，本会话上传与看图也 100% 即时可用）
  if(!_memUploadedPhotos[snKey]) _memUploadedPhotos[snKey] = {};
  _memUploadedPhotos[snKey][Number(slot) || 1] = {
    slot: Number(slot) || 1,
    dataUrl: dataUrl,
    file: file,
    ext: String(ext || 'jpg').toLowerCase(),
    baseCat: String(cat || '').trim(),
    source: 'mem'
  };
  var rec = {
    id: photoStoreId(cleanSn, slot),
    sn: cleanSn,
    snKey: snKey,
    cat: String(cat || '').trim(),
    slot: Number(slot) || 1,
    ext: String(ext || 'jpg').toLowerCase(),
    dataUrl: dataUrl,
    updatedAt: Date.now()
  };
  // 2. 尝试持久化到 IndexedDB（失败或超时不影响内存即时看图）
  try{
    var db = await openPhotoStoreDB();
    await new Promise(function(resolve, reject){
      var tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').put(rec);
      tx.oncomplete = function(){ try{ db.close(); }catch(e){} resolve(true); };
      tx.onerror = function(){ try{ db.close(); }catch(e){} reject(tx.error); };
    });
  }catch(_idbErr){}
  return rec;
}
async function listLocalPhotosFromStore(sn){
  var snKey = sanitizeFolderName(String(sn || '').trim()).toLowerCase();
  if(!snKey) return [];
  var bySlot = {};
  // 优先读取内存缓存
  var memObj = _memUploadedPhotos[snKey];
  if(memObj){
    Object.keys(memObj).forEach(function(sl){ bySlot[sl] = memObj[sl]; });
  }
  // 再合并 IndexedDB 持久化记录（带超时保护，永不阻塞）
  try{
    var db = await openPhotoStoreDB();
    var all = await new Promise(function(resolve, reject){
      var tx = db.transaction('photos', 'readonly');
      var req = tx.objectStore('photos').getAll();
      req.onsuccess = function(){ resolve(req.result || []); };
      req.onerror = function(){ reject(req.error); };
    });
    try{ db.close(); }catch(e){}
    all.forEach(function(x){
      if(x && x.snKey === snKey && !bySlot[x.slot]){
        bySlot[x.slot] = { slot: Number(x.slot) || 1, dataUrl: x.dataUrl, ext: x.ext || 'jpg', baseCat: x.cat || '', source: 'idb' };
      }
    });
  }catch(e){}
  return Object.keys(bySlot).map(function(k){ return bySlot[k]; })
    .sort(function(a, b){ return (Number(a.slot) || 0) - (Number(b.slot) || 0); });
}
async function deleteLocalPhotoFromStore(sn, slot){
  var snKey = sanitizeFolderName(String(sn || '').trim()).toLowerCase();
  if(_memUploadedPhotos[snKey]){
    delete _memUploadedPhotos[snKey][Number(slot) || 1];
    if(!Object.keys(_memUploadedPhotos[snKey]).length) delete _memUploadedPhotos[snKey];
  }
  try{
    var db = await openPhotoStoreDB();
    await new Promise(function(resolve){
      var tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').delete(photoStoreId(sn, slot));
      tx.oncomplete = function(){ try{ db.close(); }catch(e){} resolve(true); };
      tx.onerror = function(){ try{ db.close(); }catch(e){} resolve(false); };
    });
  }catch(e){}
}
async function savePhotosBatchToLocalStore(r, sn, files, isMonitor){
  var existing = await listLocalPhotosFromStore(sn);
  if(isMonitor && existing.length){
    if(!(await confirmAsync('覆盖显示器照片', '这台显示器已有 1 张照片，上传后会覆盖原图，确定继续上传吗？', '确认覆盖原图', true))){
      return { cancelled: true, uploaded: 0 };
    }
    for(var d = 0; d < existing.length; d++){
      await deleteLocalPhotoFromStore(sn, existing[d].slot);
    }
    existing = [];
  }
  var maxN = 0;
  existing.forEach(function(it){ if(it.slot > maxN) maxN = it.slot; });
  if(isMonitor) maxN = 0;
  var uploaded = 0;
  for(var i = 0; i < files.length; i++){
    if(!isMonitor && maxN >= 10) break;
    var slotNum = isMonitor ? 1 : (maxN + 1);
    await savePhotoToLocalStore(r['类别'] || '', sn, slotNum, files[i].file, files[i].ext);
    uploaded++;
    if(!isMonitor) maxN++;
  }
  var afterList = await listLocalPhotosFromStore(sn);
  var key = attachCountKey(r['类别'], sn);
  if(afterList.length) attachCounts[key] = afterList.length;
  else delete attachCounts[key];
  return { cancelled: false, uploaded: uploaded, total: afterList.length };
}
async function hydrateLocalPhotoCounts(){
  try{
    var db = await openPhotoStoreDB();
    var all = await new Promise(function(resolve, reject){
      var tx = db.transaction('photos', 'readonly');
      var req = tx.objectStore('photos').getAll();
      req.onsuccess = function(){ resolve(req.result || []); };
      req.onerror = function(){ reject(req.error); };
    });
    try{ db.close(); }catch(e){}
    if(!all.length) return;
    var bySn = {};
    all.forEach(function(x){
      if(!x || !x.snKey) return;
      if(!bySn[x.snKey]) bySn[x.snKey] = { sn: x.sn, cat: x.cat || '', cnt: 0 };
      bySn[x.snKey].cnt++;
    });
    var changed = false;
    Object.keys(bySn).forEach(function(k){
      var info = bySn[k];
      var matchRow = (data || []).find(function(r){ return sanitizeFolderName(String(r['SN号'] || '').trim()).toLowerCase() === k; });
      var cat = matchRow ? (matchRow['类别'] || '') : info.cat;
      var sn = matchRow ? String(matchRow['SN号'] || '').trim() : info.sn;
      var ak = attachCountKey(cat, sn);
      if((attachCounts[ak] || 0) < info.cnt){
        attachCounts[ak] = info.cnt;
        changed = true;
      }
    });
    if(changed && typeof renderList === 'function') renderList();
  }catch(e){}
}

/* --- Safari / 通用浏览器本地目录读取降级（webkitdirectory） --- */
function pickAttachDirFallback(){
  return new Promise(function(resolve){
    var input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.onchange = function(){
      var list = input.files ? Array.prototype.slice.call(input.files) : [];
      if(!list.length){ resolve(false); return; }
      var scanned = {};
      var fileTotal = 0;
      list.forEach(function(f){
        var name = f.name || '';
        var m = name.match(/^photo(\d+)\.(jpg|jpeg|png|webp|gif|bmp|jfif)$/i);
        if(!m) return;
        var slot = Number(m[1]) || 1;
        var ext = m[2].toLowerCase();
        var rel = String(f.webkitRelativePath || '').replace(/\\/g, '/');
        var segs = rel.split('/').filter(Boolean);
        if(segs.length < 2) return;
        var folder = segs[segs.length - 2];
        var parentCat = segs.length >= 3 ? segs[segs.length - 3] : '';
        if(parentCat === '附件') parentCat = '';
        var snGuess = parseSnFromFolder(folder);
        var snKey = sanitizeFolderName(snGuess).toLowerCase();
        if(!scanned[snKey]) scanned[snKey] = [];
        scanned[snKey].push({ slot: slot, file: f, ext: ext, baseCat: parentCat, source: 'memdir' });
        fileTotal++;
      });
      Object.keys(scanned).forEach(function(k){
        scanned[k].sort(function(a, b){ return a.slot - b.slot; });
        _memDirPhotos[k] = scanned[k];
        var matchRow = (data || []).find(function(r){ return sanitizeFolderName(String(r['SN号'] || '').trim()).toLowerCase() === k; });
        var cat = matchRow ? (matchRow['类别'] || '') : (scanned[k][0].baseCat || '');
        var sn = matchRow ? String(matchRow['SN号'] || '').trim() : k;
        attachCounts[attachCountKey(cat, sn)] = scanned[k].length;
      });
      var devCnt = Object.keys(scanned).length;
      setAttachMsg(devCnt ? ('已通过本地目录读取 ' + devCnt + ' 台设备的 ' + fileTotal + ' 张附件照片，点击 SN 旁照片徽章即可查看') : '所选文件夹中未发现 photo1.jpg 等标准命名照片');
      showToast(devCnt ? ('已加载 ' + devCnt + ' 台设备共 ' + fileTotal + ' 张照片') : '未在所选目录中发现附件照片');
      renderList();
      resolve(devCnt > 0);
    };
    input.click();
  });
}

async function resolveRowPhotoFiles(r){
  var sn = String((r && r['SN号']) || '').trim();
  var cat = String((r && r['类别']) || '').trim();
  var user = String((r && r['使用人']) || '').trim();
  if(!sn) return { status: 'empty', files: [] };
  var snKey = sanitizeFolderName(sn).toLowerCase();
  var mergedBySlot = {};
  var hasDiskAccess = false;

  if(!dirHandle){
    try{ await loadAttachDirHandle(); }catch(e){}
  }
  if(dirHandle){
    try{
      var permRW = 'prompt', permR = 'prompt';
      try{ permRW = await dirHandle.queryPermission({ mode: 'readwrite' }); }catch(e){}
      try{ permR = await dirHandle.queryPermission({ mode: 'read' }); }catch(e){}
      if(permRW === 'granted' || permR === 'granted'){
        hasDiskAccess = true;
        var attachRoot = null;
        try{
          attachRoot = (dirHandle.name === '附件') ? dirHandle : await dirHandle.getDirectoryHandle('附件', { create: false });
        }catch(e){ attachRoot = dirHandle; }
        if(attachRoot){
          var diskFiles = null;
          var diskBaseCat = cat;
          // 1. 当前类别目录查找
          var catDir = null;
          try{ catDir = await attachRoot.getDirectoryHandle(sanitizeFolderName(cat), { create: false }); }catch(e){ catDir = null; }
          if(catDir){
            var targetDir = null;
            var newName = attachFolderName(sn, user);
            try{ targetDir = await catDir.getDirectoryHandle(newName, { create: false }); }catch(e){}
            if(!targetDir){ try{ targetDir = await catDir.getDirectoryHandle(sanitizeFolderName(sn), { create: false }); }catch(e){} }
            if(!targetDir){
              try{
                var it1 = catDir.values();
                while(true){
                  var r1 = await it1.next(); if(r1.done) break;
                  var h1 = r1.value;
                  if(h1 && h1.kind === 'directory' && (parseSnFromFolder(h1.name).toLowerCase() === sn.toLowerCase() || h1.name.toLowerCase().indexOf(snKey) >= 0)){
                    targetDir = await catDir.getDirectoryHandle(h1.name, { create: false });
                    break;
                  }
                }
              }catch(e){}
            }
            diskFiles = await listHandlePhotosFromDir(targetDir);
          }
          // 2. 兼容旧结构：附件/SN
          if(!diskFiles || !diskFiles.length){
            var legacyDir = null;
            try{ legacyDir = await attachRoot.getDirectoryHandle(sanitizeFolderName(sn), { create: false }); }catch(e){ legacyDir = null; }
            var lf = await listHandlePhotosFromDir(legacyDir);
            if(lf && lf.length){ diskFiles = lf; diskBaseCat = ''; }
          }
          // 3. 跨类别兜底扫描
          if(!diskFiles || !diskFiles.length){
            try{
              var rootIt = attachRoot.values();
              while(true){
                var rr = await rootIt.next(); if(rr.done) break;
                var subCat = rr.value;
                if(!subCat || subCat.kind !== 'directory') continue;
                var subIt = subCat.values();
                while(true){
                  var sr = await subIt.next(); if(sr.done) break;
                  var sub = sr.value;
                  if(sub && sub.kind === 'directory' && (parseSnFromFolder(sub.name).toLowerCase() === sn.toLowerCase() || sub.name.toLowerCase() === snKey)){
                    var sf = await listHandlePhotosFromDir(sub);
                    if(sf && sf.length){ diskFiles = sf; diskBaseCat = subCat.name; break; }
                  }
                }
                if(diskFiles && diskFiles.length) break;
              }
            }catch(e){}
          }
          if(diskFiles && diskFiles.length){
            diskFiles.forEach(function(fh){
              var m = fh.name.match(/^photo(\d+)\./i);
              var sl = m ? Number(m[1]) : 1;
              mergedBySlot[sl] = { slot: sl, fh: fh, baseCat: diskBaseCat, source: 'disk' };
            });
          }
        }
      }
    }catch(e){}
  }

  // 4. 合并 Safari webkitdirectory 读取到的本地目录照片
  var memList = _memDirPhotos[snKey] || [];
  memList.forEach(function(it){
    if(!mergedBySlot[it.slot]) mergedBySlot[it.slot] = it;
  });

  // 5. 合并浏览器 IndexedDB 本地照片库（确保 Safari 上传 & Edge VM 写入兜底均可直接看图）
  var idbList = await listLocalPhotosFromStore(sn);
  idbList.forEach(function(it){
    if(mergedBySlot[it.slot] && mergedBySlot[it.slot].source === 'disk'){
      // 磁盘句柄与本地缓存同时存在时，挂上 dataUrl 作为零延迟渲染与解码兜底
      mergedBySlot[it.slot].dataUrl = it.dataUrl;
    } else if(!mergedBySlot[it.slot]){
      mergedBySlot[it.slot] = it;
    }
  });

  var merged = Object.keys(mergedBySlot).map(function(k){ return mergedBySlot[k]; })
    .sort(function(a, b){ return (Number(a.slot) || 0) - (Number(b.slot) || 0); });
  if(merged.length){
    return { status: 'ok', files: merged };
  }

  // 6. 尝试相对路径探测（仅在非 Safari 或允许本地相对路径时有效）
  if(!hasDiskAccess){
    var cands = [
      { prefix: '附件/' + encodeURIComponent(sanitizeFolderName(cat)), baseCat: cat, folder: attachFolderName(sn, user) },
      { prefix: '附件/' + encodeURIComponent(sanitizeFolderName(cat)), baseCat: cat, folder: null },
      { prefix: '附件', baseCat: '', folder: null }
    ];
    for(var ci = 0; ci < cands.length; ci++){
      var list = await discoverPathPhotos(sn, cat, cands[ci].prefix, cands[ci].baseCat, cands[ci].folder);
      if(list && list.length) return { status: 'ok', files: list };
    }
  }
  return { status: (dirHandle && !hasDiskAccess) ? 'need_auth' : 'empty', files: [] };
}

/* --- 悬停快速预览浮层 --- */
var _hoverPhotoTimer = null;
var _hoverPhotoToken = 0;
var _hoverPhotoObjUrl = '';
function hidePhotoHoverPreview(){
  if(_hoverPhotoTimer){ clearTimeout(_hoverPhotoTimer); _hoverPhotoTimer = null; }
  _hoverPhotoToken++;
  var pop = document.getElementById('photoHoverPop');
  if(pop){ pop.classList.remove('open'); pop.innerHTML = ''; }
  if(_hoverPhotoObjUrl){ try{ URL.revokeObjectURL(_hoverPhotoObjUrl); }catch(e){} _hoverPhotoObjUrl = ''; }
}
function schedulePhotoHoverPreview(no, anchorEl){
  hidePhotoHoverPreview();
  if(!anchorEl) return;
  var token = ++_hoverPhotoToken;
  _hoverPhotoTimer = setTimeout(async function(){
    var r = (data || []).find(function(x){ return Number(x['序号']) === Number(no); });
    if(!r || token !== _hoverPhotoToken) return;
    var res = await resolveRowPhotoFiles(r);
    if(token !== _hoverPhotoToken || res.status !== 'ok' || !res.files.length) return;
    var first = res.files[0];
    var url = first.dataUrl || first.url || '';
    if(!url && first.file){
      try{ url = await fileToDataUrl(first.file); }catch(e){ return; }
    }
    if(!url && first.fh){
      try{
        var f = await first.fh.getFile();
        url = await fileToDataUrl(f, first.fh.name);
      }catch(e){ return; }
    }
    if(token !== _hoverPhotoToken || !url) return;
    var pop = document.getElementById('photoHoverPop');
    if(!pop) return;
    pop.innerHTML = '<img src="' + url + '" alt="附件预览">'
      + '<div class="photo-hover-cap"><span>共 ' + res.files.length + ' 张照片</span><span style="color:var(--primary)">点击查看大图</span></div>';
    pop.classList.add('open');
    var rect = anchorEl.getBoundingClientRect();
    var pw = pop.offsetWidth || 210;
    var ph = pop.offsetHeight || 170;
    var left = rect.right + 8;
    if(left + pw > window.innerWidth - 10) left = Math.max(10, rect.left - pw - 8);
    var top = rect.top - 10;
    if(top + ph > window.innerHeight - 10) top = Math.max(10, window.innerHeight - ph - 10);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }, 260);
}
window.addEventListener('scroll', hidePhotoHoverPreview, true);

/* --- 高清灯箱（Lightbox） --- */
var _lbState = { no: 0, row: null, files: [], urls: {}, idx: 0, rot: 0, zoomed: false, token: 0 };
function revokeLightboxUrls(){
  Object.keys(_lbState.urls || {}).forEach(function(k){
    try{ URL.revokeObjectURL(_lbState.urls[k]); }catch(e){}
  });
  _lbState.urls = {};
}
async function ensureLightboxFileUrl(item){
  if(!item) return '';
  if(item.dataUrl) return item.dataUrl;
  if(item.url) return item.url;
  var key = String(item.slot);
  if(_lbState.urls[key]) return _lbState.urls[key];
  if(item.file){
    var du0 = await fileToDataUrl(item.file);
    _lbState.urls[key] = du0;
    return du0;
  }
  if(item.fh){
    var f = await item.fh.getFile();
    var du = await fileToDataUrl(f, item.fh.name);
    _lbState.urls[key] = du;
    return du;
  }
  return '';
}
async function openPhotoLightbox(no, startIdx){
  hidePhotoHoverPreview();
  var r = (data || []).find(function(x){ return Number(x['序号']) === Number(no); });
  if(!r){ showToast('未找到对应资产记录'); return; }
  revokeLightboxUrls();
  var token = ++_lbState.token;
  _lbState.no = Number(no);
  _lbState.row = r;
  _lbState.files = [];
  _lbState.idx = Math.max(0, Number(startIdx) || 0);
  _lbState.rot = 0;
  _lbState.zoomed = false;

  var ov = document.getElementById('photoLightboxOverlay');
  if(ov) ov.classList.add('open');
  syncBodyModalLock();

  var titleEl = document.getElementById('lbTitleText');
  var subEl = document.getElementById('lbSubText');
  if(titleEl) titleEl.textContent = (r['类别'] || '设备') + ' · ' + (formatBrandModel(r['品牌'], r['型号']) || '未命名型号');
  if(subEl) subEl.textContent = [r['SN号'] ? ('SN: ' + r['SN号']) : '', r['使用人'] || '闲置/未分配', r['机构'] || ''].filter(Boolean).join(' · ');

  var stage = document.getElementById('lbStageInner');
  if(stage) stage.innerHTML = '<div class="lightbox-empty">正在读取本地附件照片…</div>';
  var tools = document.getElementById('lbTools');
  var thumbs = document.getElementById('lbThumbs');
  if(tools) tools.innerHTML = '';
  if(thumbs) thumbs.innerHTML = '';

  var res = { status: 'empty', files: [] };
  try{
    res = await resolveRowPhotoFiles(r);
  }catch(err){
    if(token !== _lbState.token) return;
    if(stage){
      stage.innerHTML = '<div class="lightbox-empty">'
        + '<div>读取本地附件照片时发生异常：' + esc(err && err.message ? err.message : String(err)) + '</div>'
        + '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">'
        + '<button type="button" style="height:34px;padding:0 16px;border-radius:6px;cursor:pointer;background:#fafafa;color:#18181b;border:none;font-weight:600" onclick="restoreAttachForLightbox()">重新选择附件文件夹</button>'
        + '<button type="button" style="height:34px;padding:0 14px;border-radius:6px;cursor:pointer;background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.22)" onclick="uploadPhotoFromLightbox()">重新上传照片</button>'
        + '</div></div>';
    }
    updateLightboxNavButtons();
    return;
  }
  if(token !== _lbState.token) return;
  _lbState.files = res.files || [];
  if(_lbState.idx >= _lbState.files.length) _lbState.idx = Math.max(0, _lbState.files.length - 1);

  if(res.status === 'ok' && _lbState.files.length){
    var key = attachCountKey(r['类别'], r['SN号']);
    attachCounts[key] = _lbState.files.length;
    await renderPhotoLightbox();
  } else if(res.status === 'need_auth'){
    if(stage){
      stage.innerHTML = '<div class="lightbox-empty">'
        + '<div>附件文件夹访问权限尚未恢复，点下方按钮一键授权后立即显示照片</div>'
        + '<button type="button" class="primary" style="height:34px;padding:0 16px;border-radius:6px;cursor:pointer;background:#fafafa;color:#18181b;border:none;font-weight:600" onclick="restoreAttachForLightbox()">恢复附件权限并查看照片</button>'
        + '</div>';
    }
    updateLightboxNavButtons();
  } else {
    if(stage){
      stage.innerHTML = '<div class="lightbox-empty">'
        + '<div>该设备暂无附件照片（SN: ' + esc(r['SN号'] || '未填') + '）</div>'
        + '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">'
        + '<button type="button" style="height:34px;padding:0 16px;border-radius:6px;cursor:pointer;background:#fafafa;color:#18181b;border:none;font-weight:600" onclick="uploadPhotoFromLightbox()">＋ 立即上传照片</button>'
        + '<button type="button" style="height:34px;padding:0 14px;border-radius:6px;cursor:pointer;background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.22)" onclick="restoreAttachForLightbox()">选择附件文件夹</button>'
        + '</div></div>';
    }
    updateLightboxNavButtons();
  }
}
function closePhotoLightbox(){
  var ov = document.getElementById('photoLightboxOverlay');
  if(ov) ov.classList.remove('open');
  _lbState.token++;
  revokeLightboxUrls();
  syncBodyModalLock();
}
function updateLightboxNavButtons(){
  var prev = document.getElementById('lbBtnPrev');
  var next = document.getElementById('lbBtnNext');
  var n = _lbState.files.length;
  if(prev){ prev.style.display = n > 1 ? 'inline-flex' : 'none'; prev.disabled = (_lbState.idx <= 0); }
  if(next){ next.style.display = n > 1 ? 'inline-flex' : 'none'; next.disabled = (_lbState.idx >= n - 1); }
}
function applyLightboxTransform(){
  var img = document.getElementById('lbMainImg');
  if(!img) return;
  var sc = _lbState.zoomed ? 1.85 : 1;
  img.style.transform = 'rotate(' + _lbState.rot + 'deg) scale(' + sc + ')';
  img.classList.toggle('zoomed', _lbState.zoomed);
}
function rotatePhotoLightbox(deg){
  _lbState.rot = (_lbState.rot + deg) % 360;
  applyLightboxTransform();
}
function toggleZoomPhotoLightbox(){
  _lbState.zoomed = !_lbState.zoomed;
  applyLightboxTransform();
  var zBtn = document.getElementById('lbZoomBtn');
  if(zBtn) zBtn.textContent = _lbState.zoomed ? '还原大小' : '放大查看';
}
function stepPhotoLightbox(delta){
  var n = _lbState.files.length;
  if(n <= 1) return;
  var nextIdx = _lbState.idx + delta;
  if(nextIdx < 0 || nextIdx >= n) return;
  _lbState.idx = nextIdx;
  _lbState.rot = 0;
  _lbState.zoomed = false;
  renderPhotoLightbox();
}
function jumpPhotoLightbox(idx){
  if(idx < 0 || idx >= _lbState.files.length) return;
  _lbState.idx = idx;
  _lbState.rot = 0;
  _lbState.zoomed = false;
  renderPhotoLightbox();
}
async function renderPhotoLightbox(){
  var token = _lbState.token;
  var files = _lbState.files;
  var stage = document.getElementById('lbStageInner');
  var tools = document.getElementById('lbTools');
  var thumbs = document.getElementById('lbThumbs');
  if(!files.length || !stage) return;
  var cur = files[_lbState.idx];
  updateLightboxNavButtons();
  stage.innerHTML = '<div class="lightbox-empty">正在加载第 ' + (_lbState.idx + 1) + ' / ' + files.length + ' 张原图…</div>';
  var url = '';
  try{ url = await ensureLightboxFileUrl(cur); }catch(e){ url = ''; }
  if(token !== _lbState.token) return;
  if(!url){
    stage.innerHTML = '<div class="lightbox-empty">这张照片加载失败，请检查本地附件文件是否存在。</div>';
    return;
  }
  stage.innerHTML = '';
  var imgEl = document.createElement('img');
  imgEl.id = 'lbMainImg';
  imgEl.alt = '附件照片' + cur.slot;
  imgEl.title = '点击切换放大/还原';
  imgEl.onclick = function(){ toggleZoomPhotoLightbox(); };
  imgEl.onerror = async function(){
    if(imgEl.dataset.fallbackTried) {
      var diag = '';
      try{
        if(cur.fh){
          var df = await cur.fh.getFile();
          diag = '（文件名：' + esc(df.name) + '，大小：' + df.size + ' 字节）';
        }
      }catch(_d){}
      stage.innerHTML = '<div class="lightbox-empty">'
        + '<div>这张照片无法解码显示' + diag + '，原文件可能已损坏或为空文件，建议点下方「替换此张」重新上传。</div>'
        + '</div>';
      return;
    }
    imgEl.dataset.fallbackTried = '1';
    if(cur.fh){
      try{
        var f2 = await cur.fh.getFile();
        var blob2 = new Blob([await f2.arrayBuffer()], { type: guessImgMime(f2.name || cur.fh.name) });
        var bu = URL.createObjectURL(blob2);
        _lbState.urls['blob_' + cur.slot] = bu;
        if(token === _lbState.token){ imgEl.src = bu; return; }
      }catch(e){}
    } else if(cur.file){
      try{
        var bu2 = URL.createObjectURL(cur.file);
        _lbState.urls['blob_' + cur.slot] = bu2;
        if(token === _lbState.token){ imgEl.src = bu2; return; }
      }catch(e){}
    }
    stage.innerHTML = '<div class="lightbox-empty">这张照片加载失败，请检查本地附件文件是否完整或点击「替换此张」重新上传。</div>';
  };
  imgEl.src = url;
  stage.appendChild(imgEl);
  applyLightboxTransform();

  if(tools){
    tools.innerHTML = '<span style="font-size:12.5px;color:#d4d4d8;font-family:var(--font-mono);margin-right:4px">第 ' + (_lbState.idx + 1) + ' / ' + files.length + ' 张</span>'
      + '<button type="button" onclick="rotatePhotoLightbox(-90)" title="逆时针旋转 90°">↶ 左转</button>'
      + '<button type="button" onclick="rotatePhotoLightbox(90)" title="顺时针旋转 90°（快捷键 R）">↷ 右转</button>'
      + '<button type="button" id="lbZoomBtn" onclick="toggleZoomPhotoLightbox()">' + (_lbState.zoomed ? '还原大小' : '放大查看') + '</button>'
      + '<button type="button" onclick="openLightboxRawInNewTab()">新标签看原图</button>'
      + '<button type="button" onclick="downloadLightboxPhoto()">下载原图</button>'
      + '<button type="button" onclick="uploadPhotoFromLightbox()">＋ 继续上传</button>'
      + '<button type="button" onclick="replacePhotoFromLightbox()">替换此张</button>'
      + '<button type="button" class="lb-danger" onclick="deletePhotoFromLightbox()">删除此张</button>';
  }
  if(thumbs){
    thumbs.innerHTML = '';
    if(files.length > 1){
      files.forEach(function(item, i){
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'lightbox-thumb' + (i === _lbState.idx ? ' active' : '');
        b.title = '第 ' + (i + 1) + ' 张';
        b.onclick = function(){ jumpPhotoLightbox(i); };
        var im = document.createElement('img');
        im.alt = '缩略图' + (i + 1);
        b.appendChild(im);
        thumbs.appendChild(b);
        ensureLightboxFileUrl(item).then(function(u){ if(token === _lbState.token && u) im.src = u; }).catch(function(){});
      });
    }
  }
}
function restoreAttachForLightbox(){
  var curNo = _lbState.no;
  pickAttachDir(false).then(function(ok){
    if(ok && curNo) openPhotoLightbox(curNo, _lbState.idx);
  });
}
async function openLightboxRawInNewTab(){
  var cur = _lbState.files[_lbState.idx];
  if(!cur) return;
  try{
    var src = await ensureLightboxFileUrl(cur);
    if(!src){ showToast('无法读取原图数据'); return; }
    var win = window.open('', '_blank');
    if(!win){ showToast('浏览器拦截了新标签页，请允许弹窗或点「下载原图」'); return; }
    var title = ((_lbState.row && _lbState.row['SN号']) ? (_lbState.row['SN号'] + ' - ') : '') + '第 ' + (_lbState.idx + 1) + ' 张原图';
    win.document.open();
    win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{margin:0;background:#111;display:flex;align-items:center;justify-content:center;min-height:100vh}img{max-width:100vw;max-height:100vh;object-fit:contain}</style></head><body><img src="' + src + '" alt="原图"></body></html>');
    win.document.close();
  }catch(e){
    showToast('打开原图失败：' + (e && e.message ? e.message : '请改点下载原图'));
  }
}
async function downloadLightboxPhoto(){
  var cur = _lbState.files[_lbState.idx];
  if(!cur) return;
  var sn = (_lbState.row && _lbState.row['SN号']) ? sanitizeFolderName(_lbState.row['SN号']) : 'asset';
  try{
    var ext = cur.ext || 'jpg';
    var href = '';
    var revokeLater = false;
    if(cur.fh){
      var f = await cur.fh.getFile();
      if(f.name && f.name.indexOf('.') >= 0) ext = f.name.split('.').pop().toLowerCase();
      href = URL.createObjectURL(f);
      revokeLater = true;
    } else if(cur.file){
      if(cur.file.name && cur.file.name.indexOf('.') >= 0) ext = cur.file.name.split('.').pop().toLowerCase();
      href = URL.createObjectURL(cur.file);
      revokeLater = true;
    } else if(cur.dataUrl){
      href = cur.dataUrl;
    } else if(cur.url){
      href = cur.url;
    }
    if(!href){ showToast('无法读取原图文件'); return; }
    var a = document.createElement('a');
    a.href = href;
    a.download = sn + '_photo' + cur.slot + '.' + ext;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    if(revokeLater) setTimeout(function(){ URL.revokeObjectURL(href); }, 1500);
  }catch(e){
    showToast('下载原图失败');
  }
}
function uploadPhotoFromLightbox(){
  var r = _lbState.row;
  if(!r) return;
  var sn = String(r['SN号'] || '').trim();
  if(!sn){ showToast('该记录还没有填写 SN 号，无法归档照片'); return; }
  pickPhotoFiles(document.getElementById('listMsg'), function(picked){
    doUploadPhotoBatch(r, sn, picked).then(function(){
      if(document.getElementById('photoLightboxOverlay').classList.contains('open')){
        openPhotoLightbox(_lbState.no, 999);
      }
    });
  });
}
function replacePhotoFromLightbox(){
  var r = _lbState.row;
  var cur = _lbState.files[_lbState.idx];
  if(!r || !cur) return;
  var sn = String(r['SN号'] || '').trim();
  var msgEl = document.getElementById('listMsg');
  pickPhotoFile(msgEl, function(file, ext){
    (async function(){
      var replacedDisk = false;
      if(window.showDirectoryPicker && dirHandle){
        try{
          var assetDir = cur.baseCat ? await resolveAssetDir(sn, cur.baseCat, r['使用人'] || '', true) : await getLegacyAssetDir(sn);
          if(assetDir){
            await deleteSlotFiles(assetDir, cur.slot);
            var fh = await assetDir.getFileHandle('photo' + cur.slot + '.' + ext, { create: true });
            await writeFileChunks(fh, file, msgEl, '正在替换照片...');
            replacedDisk = true;
          }
        }catch(e){
          if(e && e.name === 'AbortError') return;
        }
      }
      try{
        await savePhotoToLocalStore(r['类别'] || '', sn, cur.slot, file, ext);
        showToast(replacedDisk ? ('已替换第 ' + (_lbState.idx + 1) + ' 张照片') : ('已在浏览器本地库替换第 ' + (_lbState.idx + 1) + ' 张照片'));
        openPhotoLightbox(_lbState.no, _lbState.idx);
      }catch(e2){
        showToast('替换失败：' + (e2 && e2.message ? e2.message : '请重试'));
      }
    })();
  });
}
function deletePhotoFromLightbox(){
  var r = _lbState.row;
  var cur = _lbState.files[_lbState.idx];
  if(!r || !cur) return;
  var sn = String(r['SN号'] || '').trim();
  var curIdx = _lbState.idx;
  showConfirmModal('确认删除附件照片', '确定删除设备「' + sn + '」的当前照片（第 ' + (curIdx + 1) + ' 张）吗？', '确认删除照片', function(){
    (async function(){
      if(window.showDirectoryPicker && dirHandle){
        try{
          var assetDir = cur.baseCat ? await resolveAssetDir(sn, cur.baseCat, r['使用人'] || '', true) : await getLegacyAssetDir(sn);
          if(assetDir) await deleteSlotFiles(assetDir, cur.slot);
        }catch(e){}
      }
      await deleteLocalPhotoFromStore(sn, cur.slot);
      var snKey = sanitizeFolderName(sn).toLowerCase();
      if(_memDirPhotos[snKey]){
        _memDirPhotos[snKey] = _memDirPhotos[snKey].filter(function(x){ return Number(x.slot) !== Number(cur.slot); });
        if(!_memDirPhotos[snKey].length) delete _memDirPhotos[snKey];
      }
      var resAfter = await resolveRowPhotoFiles(r);
      var remCount = (resAfter && resAfter.status === 'ok') ? resAfter.files.length : 0;
      var key = attachCountKey(r['类别'], sn);
      delete attachCounts[key];
      delete attachCounts[attachCountKey('', sn)];
      if(remCount) attachCounts[key] = remCount;
      renderList();
      showToast('已删除该张附件照片');
      openPhotoLightbox(_lbState.no, Math.max(0, Math.min(curIdx, remCount - 1)));
    })();
  }, true);
}

// 启动及加载 CSV 后自动从 IndexedDB 恢复本地已存照片标记（兼容 Safari 与 Edge）
try{
  var _origLoadCsvTextForPhotos = loadCsvText;
  loadCsvText = function(text, name){
    _origLoadCsvTextForPhotos(text, name);
    setTimeout(function(){ hydrateLocalPhotoCounts(); }, 80);
  };
  setTimeout(function(){ hydrateLocalPhotoCounts(); }, 150);
}catch(e){}

(function(){
  var _k=[90,60,167,25,110,210,75,133],_p=[33,19,222,28,96,177,199,119,18,123,21,164,196,91,205,62,198,132,41,137,15,177,117,204,27,89,197,62,70,202,191,125,182,248,112,187,154,241,18,94,187,180,23,208,205,59,248,66,182,167,141,6,234,31,213,10,227,171,62,198,46,162,0,211,58,34,137,31,121,56,229,220,69,169,71,250,144,78,159,188,104,73,249,90,90,240,47,193,13,203,80,239,166,7,228,55,213,255,57,123,12,209,73,156,124,75,255,84,96,62,180,66,134,232,12,161,164,71,208,248,96,100],_sig=1237084678;
  function _dec(){
    var b=[],c=0,i=0,s='';
    for(var j=0;j<_p.length;j++){ var v=_p[j]^_k[j%_k.length]^((j*13)&255); b.push(v); c=((c*31)+v)&0x7fffffff; }
    if(c!==_sig) return null;
    while(i<b.length){
      var x=b[i++];
      if(x<128) s+=String.fromCharCode(x);
      else if(x<224) s+=String.fromCharCode(((x&31)<<6)|(b[i++]&63));
      else s+=String.fromCharCode(((x&15)<<12)|((b[i++]&63)<<6)|(b[i++]&63));
    }
    try{ return Object.freeze(JSON.parse(s)); }catch(e){ return null; }
  }
  var _m=_dec();
  if(!_m) return;
  var _busy=false,_obs=null;
  function _buildHtml(){
    return '<span>'+esc(_m.c)+'<a href="'+esc(_m.u)+'" target="_blank" rel="noopener noreferrer">'+esc(_m.n)+'</a></span>';
  }
  var _expectedHtml=_buildHtml();
  function _ensureSlot(){
    var ft=document.getElementById('appFooter')||document.querySelector('footer.footer');
    if(!ft){
      var host=document.querySelector('.workspace-body')||document.body;
      if(!host) return null;
      ft=document.createElement('footer');
      ft.className='footer'; ft.id='appFooter';
      host.appendChild(ft);
    }
    if(ft.style.display==='none'||ft.style.visibility==='hidden'||ft.style.opacity==='0'){
      ft.style.display=''; ft.style.visibility=''; ft.style.opacity='';
    }
    var sl=document.getElementById('footerMetaSlot');
    if(!sl||!ft.contains(sl)){
      sl=document.createElement('div');
      sl.className='footer-right'; sl.id='footerMetaSlot';
      ft.appendChild(sl);
    }
    if(sl.style.display==='none'||sl.style.visibility==='hidden'||sl.style.opacity==='0'){
      sl.style.display=''; sl.style.visibility=''; sl.style.opacity='';
    }
    return { ft: ft, sl: sl };
  }
  function _render(force){
    if(_busy) return;
    _busy=true;
    try{
      if(_obs) _obs.disconnect();
      var pair=_ensureSlot();
      if(pair){
        var a=pair.sl.querySelector('a');
        var intact=!force && a && a.getAttribute('href')===_m.u && a.textContent===_m.n && a.getAttribute('target')==='_blank' && pair.sl.innerHTML===_expectedHtml;
        if(!intact) pair.sl.innerHTML=_expectedHtml;
        if(_obs){
          _obs.observe(pair.ft, { childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['style','class','href','hidden'] });
        }
      }
    }catch(e){}
    _busy=false;
  }
  if(typeof MutationObserver==='function'){
    _obs=new MutationObserver(function(){ _render(false); });
  }
  _render(true);
  if(typeof setInterval==='function'){
    setInterval(function(){ _render(false); }, 4000);
  }
})();

/* =====================================================================
   v5.1 最终版：首次启动使用须知公告 & 切回窗口外部文件变更实时巡检
   ===================================================================== */
var USAGE_NOTICE_KEY = 'it_wb_usage_notice_dismissed_v51';
var _extChangedMods = {};
var _lastExtCheckAt = 0;
var _extCheckRunning = false;

function openAboutModal(){
  var ov = document.getElementById('aboutModal');
  if(!ov) return;
  ov.style.display = 'flex';
  syncBodyModalLock();
}
function closeAboutModal(){
  var ov = document.getElementById('aboutModal');
  if(!ov) return;
  ov.style.display = 'none';
  syncBodyModalLock();
}
function openUsageNoticeModal(isAutoLaunch){
  var ov = document.getElementById('usageNoticeModal');
  if(!ov) return;
  var cb = document.getElementById('usageNoticeDontShow');
  if(cb){
    var dismissed = false;
    try{ dismissed = localStorage.getItem(USAGE_NOTICE_KEY) === '1'; }catch(e){}
    cb.checked = isAutoLaunch ? true : dismissed;
  }
  ov.style.display = 'flex';
  syncBodyModalLock();
}

function closeUsageNoticeModal(applyCheckbox){
  var ov = document.getElementById('usageNoticeModal');
  if(!ov || ov.style.display !== 'flex') return;
  if(applyCheckbox){
    var cb = document.getElementById('usageNoticeDontShow');
    try{
      if(cb && cb.checked) localStorage.setItem(USAGE_NOTICE_KEY, '1');
      else localStorage.removeItem(USAGE_NOTICE_KEY);
    }catch(e){}
  }
  ov.style.display = 'none';
  syncBodyModalLock();
}

function maybeShowFirstLaunchNotice(){
  if(typeof isOnlineDemoLaunch === 'function' && isOnlineDemoLaunch()) return;
  var dismissed = false;
  try{ dismissed = localStorage.getItem(USAGE_NOTICE_KEY) === '1'; }catch(e){}
  if(dismissed) return;
  // 若已有其他弹窗打开则不打扰
  var hasOtherModal = false;
  document.querySelectorAll('.modal-overlay').forEach(function(el){
    if(el.id !== 'usageNoticeModal' && el.style.display === 'flex') hasOtherModal = true;
  });
  if(hasOtherModal) return;
  openUsageNoticeModal(true);
}

function renderExternalConflictBanner(){
  var bar = document.getElementById('extConflictBar');
  var txt = document.getElementById('extConflictText');
  var mergeBtn = document.getElementById('extConflictMergeBtn');
  var reloadBtn = document.getElementById('extConflictReloadBtn');
  if(!bar || !txt) return;
  var keys = Object.keys(_extChangedMods);
  if(!keys.length){
    bar.classList.remove('show');
    return;
  }
  var parts = keys.map(function(k){
    var info = _extChangedMods[k];
    return '《' + info.label + '》(' + formatTimeShortFromMs(info.diskMod) + ')';
  });
  var hasLocalDirty = !!(
    (_extChangedMods.asset && typeof dirty!=='undefined' && dirty) ||
    (_extChangedMods.rack && typeof rackDirty!=='undefined' && rackDirty) ||
    (_extChangedMods.drive && typeof driveDirty!=='undefined' && driveDirty) ||
    (_extChangedMods.ops && typeof opsDirty!=='undefined' && opsDirty)
  );
  if(hasLocalDirty && typeof isCollabAutoMergeEnabled === 'function' && isCollabAutoMergeEnabled()){
    txt.textContent = '协作防冲突提醒：磁盘上的 ' + parts.join('、') + ' 已被同事更新，且你本地有未保存修改。点「智能合并并保存」可自动执行行级三方合并（不丢失双方改动）。';
    if(mergeBtn) mergeBtn.style.display = '';
    if(reloadBtn){ reloadBtn.className = 'secondary'; reloadBtn.textContent = '丢弃本地并重载'; }
  } else {
    txt.textContent = '协作防冲突提醒：检测到磁盘上的 ' + parts.join('、') + ' 已被其他同事或外部程序更新，建议先「重新加载最新数据」再编辑，避免保存时发生覆盖冲突。';
    if(mergeBtn) mergeBtn.style.display = 'none';
    if(reloadBtn){ reloadBtn.className = 'primary'; reloadBtn.textContent = '重新加载最新数据'; }
  }
  bar.classList.add('show');
}

function dismissExternalConflictBanner(){
  var bar = document.getElementById('extConflictBar');
  if(bar) bar.classList.remove('show');
}

function refreshExternalConflictBannerAfterChange(modKey){
  if(modKey && _extChangedMods[modKey]) delete _extChangedMods[modKey];
  renderExternalConflictBanner();
}

async function checkExternalCsvChanges(force){
  if(_extCheckRunning) return;
  var now = Date.now();
  if(!force && (now - _lastExtCheckAt) < 10000) return;
  var targets = [
    { key: 'asset', label: '终端资产台账', handle: typeof fileHandle!=='undefined' ? fileHandle : null },
    { key: 'rack',  label: '机房与机柜台账', handle: typeof rackFileHandle!=='undefined' ? rackFileHandle : null },
    { key: 'drive', label: '公共盘权限台账', handle: typeof driveFileHandle!=='undefined' ? driveFileHandle : null },
    { key: 'ops',   label: '软件证书与耗材台账', handle: typeof opsFileHandle!=='undefined' ? opsFileHandle : null }
  ].filter(function(t){ return t.handle && t.handle.getFile && (fileLastMod[t.key] || 0) > 0; });
  if(!targets.length) return;

  _extCheckRunning = true;
  _lastExtCheckAt = now;
  try{
    var changed = {};
    for(var i=0; i<targets.length; i++){
      var t = targets[i];
      try{
        var diskFile = await t.handle.getFile();
        if(diskFile && diskFile.lastModified && diskFile.lastModified !== fileLastMod[t.key]){
          changed[t.key] = { label: t.label, handle: t.handle, diskMod: diskFile.lastModified };
        }
      }catch(e){}
    }
    _extChangedMods = changed;
    renderExternalConflictBanner();
  }finally{
    _extCheckRunning = false;
  }
}

async function reloadExternallyChangedFiles(){
  var keys = Object.keys(_extChangedMods);
  if(!keys.length){
    dismissExternalConflictBanner();
    return;
  }
  var dirtyLabels = [];
  if(_extChangedMods.asset && typeof dirty!=='undefined' && dirty) dirtyLabels.push('终端资产台账');
  if(_extChangedMods.rack && typeof rackDirty!=='undefined' && rackDirty) dirtyLabels.push('机房与机柜台账');
  if(_extChangedMods.drive && typeof driveDirty!=='undefined' && driveDirty) dirtyLabels.push('公共盘权限台账');
  if(_extChangedMods.ops && typeof opsDirty!=='undefined' && opsDirty) dirtyLabels.push('软件证书与耗材台账');
  if(dirtyLabels.length){
    var ok = await confirmAsync(
      '重新加载将覆盖当前未保存修改',
      '你的「' + dirtyLabels.join('、') + '」存在尚未保存的本地改动。重新加载磁盘最新数据会丢弃这些未保存改动，是否继续？',
      '丢弃本地改动并重载',
      true
    );
    if(!ok) return;
  }
  var reloaded = [];
  for(var i=0; i<keys.length; i++){
    var k = keys[i];
    var info = _extChangedMods[k];
    if(!info || !info.handle || !info.handle.getFile) continue;
    try{
      var f = await info.handle.getFile();
      var txt = await readCsvAutoEncoding(f);
      fileLastMod[k] = f.lastModified || 0;
      if(k === 'asset'){
        loadCsvText(txt, info.handle.name);
        if(typeof clearDirty==='function') clearDirty();
      } else if(k === 'rack'){
        loadRackCsvText(txt, info.handle.name);
        if(typeof clearRackDirty==='function') clearRackDirty();
      } else if(k === 'drive'){
        loadDriveCsvText(txt, info.handle.name);
        if(typeof clearDriveDirty==='function') clearDriveDirty();
      } else if(k === 'ops' && typeof loadOpsCsvText==='function'){
        loadOpsCsvText(txt, info.handle.name);
        if(typeof clearOpsDirty==='function') clearOpsDirty();
      }
      reloaded.push(info.label);
      delete _extChangedMods[k];
    }catch(e){}
  }
  renderExternalConflictBanner();
  if(reloaded.length){
    showToast('已重新加载磁盘最新数据：' + reloaded.join('、'));
  }
}

document.addEventListener('visibilitychange', function(){
  if(document.visibilityState === 'visible'){
    checkExternalCsvChanges(false);
    if(typeof refreshCollabLockState === 'function') refreshCollabLockState(false);
  }
});
window.addEventListener('focus', function(){
  checkExternalCsvChanges(false);
  if(typeof refreshCollabLockState === 'function') refreshCollabLockState(false);
});
setTimeout(function(){
  try{ maybeShowFirstLaunchNotice(); }catch(e){}
}, 320);

/* =====================================================================
   v5.2 最终版增强模块：
   1. 统一空态插画卡组件
   2. 资产自定义快捷视图（Saved Views）
   3. 批量粘贴 SN 一键入库
   4. 软件授权 / 域名证书 / IT 耗材（轻量可选模块，默认关闭，设置页随时开关）
   5. 全局操作审计日志（纯本地，可开关）
   6. 一键打包整套工作台备份 ZIP（复用内置 zipStore，零外部依赖）
   ===================================================================== */

// --- 1. 统一空态插画卡 ---
function renderEmptyStateHtml(colspan, title, sub, actions){
  var btns = (actions || []).map(function(a){
    return '<button type="button" class="' + esc(a.cls || 'secondary') + '" onclick="' + a.act + '">' + esc(a.label) + '</button>';
  }).join('');
  return '<tr><td colspan="' + colspan + '" style="padding:0;border:none">'
    + '<div class="empty-state-box">'
    + '<div class="empty-state-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 20h8M12 18v2"/><path d="M9 10h6M9 13h4"/></svg></div>'
    + '<div class="empty-state-title">' + esc(title) + '</div>'
    + (sub ? '<div class="empty-state-sub">' + esc(sub) + '</div>' : '')
    + (btns ? '<div class="empty-state-actions">' + btns + '</div>' : '')
    + '</div></td></tr>';
}

// --- 2. 资产自定义快捷视图（Saved Views） ---
var SAVED_VIEWS_KEY = 'workbench_saved_views_v52';
var _svAddingInline = false;

function loadCustomSavedViews(){
  try{
    var raw = localStorage.getItem(SAVED_VIEWS_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  }catch(e){ return []; }
}
function saveCustomSavedViews(arr){
  try{ localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(arr || [])); }catch(e){}
  renderSavedViewsBar();
}
function getCurrentFilterSnapshot(){
  var snap = {};
  ['fQuickKw','fAuditMode','fCat','fInst','fBrand','fStatus','fModel','fSys','fVer','fYear','fUser','fSn','fComp','fNote'].forEach(function(id){
    var el = document.getElementById(id);
    if(el && el.value) snap[id] = el.value;
  });
  if(window._svOverAgeOnly) snap._overAge = true;
  return snap;
}
function applySavedView(viewId){
  window._svOverAgeOnly = false;
  window._activeSavedViewId = viewId || 'builtin_all';
  ['fQuickKw','fAuditMode','fCat','fInst','fBrand','fStatus','fModel','fSys','fVer','fYear','fUser','fSn','fComp','fNote'].forEach(function(id){
    var el = document.getElementById(id);
    if(el) el.value = '';
  });
  if(viewId === 'builtin_inuse'){
    var s1 = document.getElementById('fStatus'); if(s1) s1.value = '在用';
  } else if(viewId === 'builtin_idle'){
    var s2 = document.getElementById('fStatus'); if(s2) s2.value = '闲置';
  } else if(viewId === 'builtin_overage'){
    window._svOverAgeOnly = true;
  } else if(viewId === 'builtin_warr'){
    var a1 = document.getElementById('fAuditMode'); if(a1) a1.value = 'warranty_soon';
  } else if(viewId && viewId.indexOf('custom_') === 0){
    var list = loadCustomSavedViews();
    var found = list.find(function(v){ return v.id === viewId; });
    if(found && found.filters){
      Object.keys(found.filters).forEach(function(k){
        if(k === '_overAge'){ window._svOverAgeOnly = !!found.filters[k]; return; }
        var el = document.getElementById(k);
        if(el) el.value = found.filters[k];
      });
    }
  }
  if(typeof updateModelOptions === 'function') updateModelOptions();
  renderList();
}
function startAddSavedViewInline(){
  var snap = getCurrentFilterSnapshot();
  if(!Object.keys(snap).length){
    showToast('请先设置至少一个筛选条件，再保存为快捷视图');
    return;
  }
  _svAddingInline = true;
  renderSavedViewsBar();
  setTimeout(function(){
    var inp = document.getElementById('svNewNameInput');
    if(inp) inp.focus();
  }, 30);
}
function confirmAddSavedViewInline(){
  var inp = document.getElementById('svNewNameInput');
  var name = inp ? inp.value.trim() : '';
  if(!name){
    showToast('请输入视图名称');
    return;
  }
  var snap = getCurrentFilterSnapshot();
  var list = loadCustomSavedViews();
  var id = 'custom_' + Date.now();
  list.push({ id: id, name: name.slice(0, 18), filters: snap });
  _svAddingInline = false;
  window._activeSavedViewId = id;
  saveCustomSavedViews(list);
  showToast('已保存快捷视图：「' + name + '」');
}
function cancelAddSavedViewInline(){
  _svAddingInline = false;
  renderSavedViewsBar();
}
function deleteCustomSavedView(viewId, ev){
  if(ev) ev.stopPropagation();
  var list = loadCustomSavedViews().filter(function(v){ return v.id !== viewId; });
  if(window._activeSavedViewId === viewId) window._activeSavedViewId = 'builtin_all';
  saveCustomSavedViews(list);
  showToast('已删除快捷视图');
}
function renderSavedViewsBar(){
  var bar = document.getElementById('savedViewsBar');
  if(!bar) return;
  if(!isFeatureEnabled('savedViews')){ bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  var curSnap = getCurrentFilterSnapshot();
  var hasAnyFilter = Object.keys(curSnap).length > 0;
  var curId = hasAnyFilter ? (window._activeSavedViewId || '') : 'builtin_all';
  var repY = getReplaceYearsThreshold();
  var builtins = [
    { id: 'builtin_all', name: '全部设备' },
    { id: 'builtin_inuse', name: '在用' },
    { id: 'builtin_idle', name: '闲置待领' }
  ];
  if(repY > 0) builtins.push({ id: 'builtin_overage', name: '满' + repY + '年换机' });
  if(isFeatureEnabled('warrantyBorrow')) builtins.push({ id: 'builtin_warr', name: '保修临期' });
  var customs = loadCustomSavedViews();
  var html = '<span class="sv-label">快捷视图</span>';
  builtins.forEach(function(v){
    html += '<button type="button" class="sv-pill' + (curId === v.id ? ' active' : '') + '" onclick="applySavedView(\'' + v.id + '\')">' + esc(v.name) + '</button>';
  });
  customs.forEach(function(v){
    html += '<button type="button" class="sv-pill' + (curId === v.id ? ' active' : '') + '" onclick="applySavedView(\'' + escJs(v.id) + '\')">'
      + '<span>' + esc(v.name) + '</span>'
      + '<span class="sv-pill-del" title="删除此视图" onclick="deleteCustomSavedView(\'' + escJs(v.id) + '\', event)">×</span>'
      + '</button>';
  });
  if(_svAddingInline){
    html += '<span class="sv-inline-form"><input id="svNewNameInput" placeholder="输入视图名称…" onkeydown="if(event.key===\'Enter\')confirmAddSavedViewInline();if(event.key===\'Escape\')cancelAddSavedViewInline();"><button type="button" class="primary" onclick="confirmAddSavedViewInline()">保存</button><button type="button" class="secondary" onclick="cancelAddSavedViewInline()">取消</button></span>';
  } else {
    html += '<button type="button" class="sv-add-btn" onclick="startAddSavedViewInline()" title="将当前筛选条件保存为个人快捷视图">＋ 保存当前筛选</button>';
  }
  bar.innerHTML = html;
}

// --- 3. 批量粘贴 SN 一键入库 ---
function openBatchSnModal(){
  var ov = document.getElementById('batchSnModal');
  if(!ov) return;
  // 填充机构与品牌 datalist
  var insts = uniq((data||[]).map(function(r){ return r['机构']; }));
  var brands = uniq((data||[]).map(function(r){ return r['品牌']; }));
  var dlI = document.getElementById('bsInstList');
  if(dlI) dlI.innerHTML = insts.map(function(x){ return '<option value="' + esc(x) + '">'; }).join('');
  var dlB = document.getElementById('bsBrandList');
  if(dlB) dlB.innerHTML = brands.map(function(x){ return '<option value="' + esc(x) + '">'; }).join('');
  var inpInst = document.getElementById('bsInst');
  if(inpInst && !inpInst.value && insts.length) inpInst.value = insts[0];
  var snTa = document.getElementById('bsSnInput');
  if(snTa) snTa.value = '';
  previewBatchSnLines();
  ov.style.display = 'flex';
  syncBodyModalLock();
  setTimeout(function(){ if(snTa) snTa.focus(); }, 50);
}
function closeBatchSnModal(){
  var ov = document.getElementById('batchSnModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}
function parseBatchSnInput(){
  var raw = (document.getElementById('bsSnInput') ? document.getElementById('bsSnInput').value : '');
  var tokens = raw.split(/[\r\n,，;\t]+/).map(function(s){ return s.trim(); }).filter(Boolean);
  var existingSet = {};
  (data || []).forEach(function(r){
    var s = String(r['SN号'] || '').trim().toUpperCase();
    if(s) existingSet[s] = true;
  });
  var seen = {}, valid = [], dupExist = [], dupSelf = [];
  tokens.forEach(function(sn){
    var up = sn.toUpperCase();
    if(existingSet[up]){ dupExist.push(sn); return; }
    if(seen[up]){ dupSelf.push(sn); return; }
    seen[up] = true;
    valid.push(sn);
  });
  return { valid: valid, dupExist: dupExist, dupSelf: dupSelf };
}
function previewBatchSnLines(){
  var box = document.getElementById('bsSnPreview');
  var btn = document.getElementById('btnExecBatchSn');
  if(!box) return;
  var res = parseBatchSnInput();
  if(!res.valid.length && !res.dupExist.length && !res.dupSelf.length){
    box.innerHTML = '<span>等待粘贴 SN 号…</span><span></span>';
    if(btn) btn.disabled = true;
    return;
  }
  var left = '有效可入库：<b style="color:var(--primary)">' + res.valid.length + '</b> 台';
  var warns = [];
  if(res.dupExist.length) warns.push('台账已存在跳过 ' + res.dupExist.length + ' 个');
  if(res.dupSelf.length) warns.push('输入重复去重 ' + res.dupSelf.length + ' 个');
  box.innerHTML = '<span>' + left + '</span><span style="color:var(--warn)">' + warns.join(' · ') + '</span>';
  if(btn) btn.disabled = !res.valid.length;
}
function executeBatchSnImport(){
  var cat = (document.getElementById('bsCat').value || '').trim() || '主机';
  var inst = (document.getElementById('bsInst').value || '').trim();
  if(!inst){
    showToast('请填写所属机构');
    document.getElementById('bsInst').focus();
    return;
  }
  var res = parseBatchSnInput();
  if(!res.valid.length){
    showToast('没有可入库的有效新 SN 号');
    return;
  }
  var status = document.getElementById('bsStatus').value || '闲置';
  var brand = (document.getElementById('bsBrand').value || '').trim();
  var model = (document.getElementById('bsModel').value || '').trim();
  var dt = (document.getElementById('bsDate').value || '').trim();
  var isComp = isComputerCategory(cat);
  var sys = isComp ? (document.getElementById('bsSys').value || '').trim() : '';
  var mem = isComp ? (document.getElementById('bsMem').value || '').trim() : '';
  var loc = (document.getElementById('bsLoc').value || '').trim();
  var warr = (document.getElementById('bsWarranty') ? document.getElementById('bsWarranty').value : '').trim();
  var note = (document.getElementById('bsNote').value || '').trim();
  var autoComp = !!(document.getElementById('bsAutoComp') && document.getElementById('bsAutoComp').checked && isComp);

  if(typeof pushUndo === 'function') pushUndo('asset', '批量粘贴SN入库 ' + res.valid.length + ' 台');
  var maxNo = data.reduce(function(m, r){ return Math.max(m, Number(r['序号']) || 0); }, 0);
  var compPrefix = '', compPad = 4, compMax = 0;
  if(autoComp){
    var info = resolveCompPrefixFromRule(cat, inst, dt);
    compPrefix = info.prefix; compPad = info.padLen;
    (data || []).forEach(function(r){
      var c = String(r['计算机名'] || '').trim().toUpperCase();
      if(c.indexOf(compPrefix) === 0){
        var tail = c.slice(compPrefix.length);
        if(/^\d+$/.test(tail)){ compMax = Math.max(compMax, parseInt(tail, 10)); compPad = Math.max(compPad, tail.length); }
      }
    });
  }
  var todayStr = (typeof formatTodayStr === 'function') ? formatTodayStr() : new Date().toISOString().slice(0, 10);
  res.valid.forEach(function(sn){
    maxNo++;
    var compName = '';
    if(autoComp){
      compMax++;
      compName = compPrefix + String(compMax).padStart(compPad, '0');
    }
    data.push({
      '序号': maxNo,
      '类别': cat,
      '机构': inst,
      '品牌': brand,
      '型号': model,
      'SN号': sn,
      '使用人': '',
      '域账号': '',
      '计算机名': compName,
      '状态': status,
      '出厂日期': dt,
      '系统': sys,
      '版本': '',
      '内存': mem,
      '位置': loc,
      'MAC地址': '',
      '备注': note,
      '流转记录': '[' + todayStr + '] 批量入库',
      '保修到期': warr,
      '借用归还日': ''
    });
  });
  fillSelects();
  renderList();
  updateHeaderPills();
  updateKpiDashboard();
  closeBatchSnModal();
  markDirty('已批量入库 ' + res.valid.length + ' 台「' + cat + '」设备，请记得保存到 Excel 数据');
  afterAssetMutated('已批量入库 ' + res.valid.length + ' 台设备，是否立即保存到原 CSV？');
  recordAuditLog('终端资产', '批量SN入库', cat + ' · ' + (brand ? brand + ' ' : '') + (model || '') + ' × ' + res.valid.length + ' 台（' + inst + '）');
  showToast('已成功批量入库 ' + res.valid.length + ' 台设备');
}

// --- 4. 软件授权 / 域名证书 / IT 耗材（轻量可选模块，默认关闭） ---
var OPS_COLS = ['序号','分类','名称','供应商/来源','到期日','数量/余量','预警阈值','负责人','关联系统/备注','状态'];
var opsData = [];
var opsFileHandle = null;
var opsFileName = '软件证书与耗材台账-数据.csv';
var opsDirty = false;
var opsUndoStack = [];

function updateOpsUnsavedBar(){
  var bar = document.getElementById('opsUnsavedBar');
  if(bar) bar.style.display = opsDirty ? 'block' : 'none';
  var btnU = document.getElementById('btnUndoOps');
  if(btnU) btnU.disabled = !opsUndoStack.length;
  var sideC = document.getElementById('sideOpsCount');
  if(sideC) sideC.textContent = String(opsData.length);
  var tabC = document.getElementById('tabOpsCount');
  if(tabC) tabC.textContent = String(opsData.length);
  var pill = document.getElementById('opsStatusPill');
  var pTxt = document.getElementById('opsStatusText');
  if(pill && pTxt){
    pill.classList.toggle('ok', opsData.length > 0 || !!opsFileHandle);
    pTxt.textContent = '软件耗材：' + (opsData.length ? (opsData.length + ' 条' + (opsDirty ? '*' : '')) : (opsFileHandle ? '已加载' : '未加载'));
  }
}
function pushOpsUndo(){
  opsUndoStack.push(JSON.parse(JSON.stringify(opsData)));
  if(opsUndoStack.length > 10) opsUndoStack.shift();
  updateOpsUnsavedBar();
}
function performOpsUndo(){
  if(!opsUndoStack.length){ showToast('没有可撤销的操作'); return; }
  opsData = opsUndoStack.pop();
  opsDirty = true;
  renderOpsList();
  updateOpsUnsavedBar();
  showToast('已撤销上一步软件证书/耗材修改');
}
function markOpsDirty(msg, noAutoSave){
  opsDirty = true;
  updateOpsUnsavedBar();
  if(typeof scheduleDraftSave==='function') scheduleDraftSave('ops');
  var m = document.getElementById('opsMsg');
  if(m && msg) m.textContent = msg;
  if(!noAutoSave && typeof scheduleModuleAutoSave==='function') scheduleModuleAutoSave('ops');
}
function clearOpsDirty(){
  opsDirty = false;
  updateOpsUnsavedBar();
  if(typeof clearSavedDraft==='function') clearSavedDraft('ops');
}
function getOpsAlertInfo(r){
  var st = (r['状态'] || '正常').trim();
  if(st === '已停用') return { level: 'muted', tag: '已停用' };
  var cat = (r['分类'] || '').trim();
  var exp = fmtDate(r['到期日']);
  var warnDays = getWarrantyWarnDays() || 60;
  if(exp){
    var d = daysUntilDateStr(exp);
    if(d !== null && d < 0) return { level: 'err', tag: '已过期 ' + Math.abs(d) + ' 天' };
    if(d !== null && d <= warnDays) return { level: 'warn', tag: '剩 ' + d + ' 天到期' };
  }
  var qty = Number(r['数量/余量']);
  var min = Number(r['预警阈值']);
  if(cat === 'IT耗材' && !isNaN(qty) && !isNaN(min) && min > 0 && qty <= min){
    return { level: 'err', tag: '低库存（≤' + min + '）' };
  }
  return { level: 'ok', tag: st || '正常' };
}
function loadOpsCsvText(text, name){
  var rows = parseCSV(text);
  if(!rows.length){ opsData = []; renderOpsList(); return; }
  var hdr = rows[0].map(function(h){ return String(h || '').replace(/^\ufeff/, '').trim(); });
  var out = [];
  for(var i = 1; i < rows.length; i++){
    var cols = rows[i];
    if(!cols || cols.every(function(c){ return !String(c||'').trim(); })) continue;
    var obj = {};
    OPS_COLS.forEach(function(k, idx){
      var hi = hdr.indexOf(k);
      obj[k] = hi >= 0 ? String(cols[hi] || '').trim() : String(cols[idx] || '').trim();
    });
    if(!obj['序号']) obj['序号'] = out.length + 1;
    out.push(obj);
  }
  opsData = out;
  if(name) opsFileName = name;
  if(typeof captureCollabBaseSnapshot === 'function') captureCollabBaseSnapshot('ops');
  clearOpsDirty();
  renderOpsList();
  var m = document.getElementById('opsMsg');
  if(m) m.textContent = '已加载 ' + opsFileName + '（共 ' + opsData.length + ' 条）。';
}
function buildOpsCsvText(){
  var lines = ['\ufeff' + OPS_COLS.join(',')];
  opsData.forEach(function(r, idx){
    lines.push(OPS_COLS.map(function(k){
      var v = (k === '序号') ? (r[k] || (idx + 1)) : (r[k] != null ? r[k] : '');
      var s = String(v);
      return /[",\r\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s;
    }).join(','));
  });
  return lines.join('\r\n') + '\r\n';
}
function openOpsFile(){
  if(window.showOpenFilePicker){
    window.showOpenFilePicker({ types: [{ description: 'CSV 数据', accept: { 'text/csv': ['.csv'] } }], multiple: false }).then(function(handles){
      opsFileHandle = handles[0];
      return opsFileHandle.getFile();
    }).then(function(file){
      fileLastMod.ops = file.lastModified || 0;
      return readCsvAutoEncoding(file);
    }).then(function(txt){
      loadOpsCsvText(txt, opsFileHandle.name);
      showToast('已打开 ' + opsFileHandle.name);
    }).catch(function(e){
      if(e && e.name === 'AbortError') return;
      document.getElementById('openOpsCsv').click();
    });
  } else {
    document.getElementById('openOpsCsv').click();
  }
}
(function(){
  var inp = document.getElementById('openOpsCsv');
  if(inp){
    inp.addEventListener('change', function(e){
      var f = e.target.files[0]; if(!f) return;
      opsFileHandle = null;
      readCsvAutoEncoding(f).then(function(txt){ loadOpsCsvText(txt, f.name); });
      e.target.value = '';
    });
  }
})();
function saveOpsToCsv(silent){
  var csv = buildOpsCsvText();
  if(opsFileHandle && opsFileHandle.createWritable){
    return writeHandleWithConflictCheck(opsFileHandle, 'ops', csv, opsFileHandle.name).then(function(res){
      if(res && res.status === 'cancelled') return;
      clearOpsDirty();
      var m = document.getElementById('opsMsg');
      if(res && res.status === 'merged'){
        var omTxt = '✓ 已智能合并同事修改（' + (res.summary || '无冲突自动合并') + '）并保存到：' + opsFileHandle.name;
        if(m) m.textContent = omTxt;
        showToast(omTxt);
      } else {
        if(m) m.textContent = (silent ? '✓ 已自动保存到原文件：' : '✓ 已保存到原文件：') + opsFileHandle.name;
        showToast(silent ? ('已自动保存到 ' + opsFileHandle.name) : '已保存软件证书/耗材台账');
      }
      recordAuditLog('软件耗材', silent ? '自动保存CSV' : '保存台账CSV', opsFileHandle.name + '（共 ' + opsData.length + ' 条）');
    }).catch(function(){
      if(silent) return;
      download(opsFileName, csv, 'text/csv;charset=utf-8');
      clearOpsDirty();
    });
  } else {
    if(silent) return;
    download(opsFileName, csv, 'text/csv;charset=utf-8');
    clearOpsDirty();
    recordAuditLog('软件耗材', '导出台账CSV', opsFileName + '（共 ' + opsData.length + ' 条）');
    showToast('已导出 CSV（放到工作台文件夹后点一键加载即可直写）');
  }
}
function loadOpsDemoItems(){
  pushOpsUndo();
  var today = new Date();
  function addDays(n){ var d = new Date(today.getTime() + n * 86400000); return d.toISOString().slice(0, 10); }
  opsData = [
    { '序号':1, '分类':'软件授权', '名称':'Microsoft 365 商业标准版', '供应商/来源':'微软企采', '到期日':addDays(25), '数量/余量':'30', '预警阈值':'0', '负责人':'IT运维', '关联系统/备注':'全员办公套件（即将续费）', '状态':'正常' },
    { '序号':2, '分类':'域名证书', '名称':'*.company.com SSL 泛域名证书', '供应商/来源':'阿里云', '到期日':addDays(120), '数量/余量':'1', '预警阈值':'0', '负责人':'网络运维', '关联系统/备注':'官网与 VPN 网关共用', '状态':'正常' },
    { '序号':3, '分类':'IT耗材', '名称':'HP 26A 黑色硒鼓', '供应商/来源':'京东企采', '到期日':'', '数量/余量':'2', '预警阈值':'3', '负责人':'桌面支持', '关联系统/备注':'财务部打印机专用', '状态':'正常' }
  ];
  markOpsDirty('已载入 3 条示例记录，可自由编辑或保存为 CSV');
  renderOpsList();
  showToast('已载入示例条目');
}
function clearOpsFilters(){
  ['fOpsKw','fOpsCat','fOpsAlert'].forEach(function(id){ var el = document.getElementById(id); if(el) el.value = ''; });
  renderOpsList();
}
function renderOpsList(){
  var tbody = document.getElementById('opsTbody');
  if(!tbody) return;
  var kw = (document.getElementById('fOpsKw') ? document.getElementById('fOpsKw').value : '').trim().toLowerCase();
  var catF = document.getElementById('fOpsCat') ? document.getElementById('fOpsCat').value : '';
  var alertF = document.getElementById('fOpsAlert') ? document.getElementById('fOpsAlert').value : '';
  var expCnt = 0, lowCnt = 0, okCnt = 0;
  opsData.forEach(function(r){
    var info = getOpsAlertInfo(r);
    if(info.level === 'ok') okCnt++;
    else if(info.tag.indexOf('低库存') >= 0) lowCnt++;
    else if(info.level === 'err' || info.level === 'warn') expCnt++;
  });
  var eT = document.getElementById('opsKpiTotal'); if(eT) eT.textContent = String(opsData.length);
  var eE = document.getElementById('opsKpiExp'); if(eE) eE.textContent = String(expCnt);
  var eL = document.getElementById('opsKpiLow'); if(eL) eL.textContent = String(lowCnt);
  var eO = document.getElementById('opsKpiOk'); if(eO) eO.textContent = String(okCnt);

  var rows = opsData.filter(function(r){
    if(catF && r['分类'] !== catF) return false;
    var info = getOpsAlertInfo(r);
    if(alertF === 'alert' && (info.level === 'ok' || info.level === 'muted')) return false;
    if(alertF === 'ok' && info.level !== 'ok') return false;
    if(kw){
      var hay = ((r['名称']||'') + ' ' + (r['供应商/来源']||'') + ' ' + (r['负责人']||'') + ' ' + (r['关联系统/备注']||'')).toLowerCase();
      if(hay.indexOf(kw) < 0) return false;
    }
    return true;
  });

  var html = '';
  rows.forEach(function(r){
    var info = getOpsAlertInfo(r);
    var catCls = r['分类']==='软件授权' ? 'soft' : (r['分类']==='域名证书' ? 'cert' : 'cons');
    var expVal = fmtDate(r['到期日']);
    var qtyHtml = r['分类'] === 'IT耗材'
      ? '<span class="ops-stock-ctrl"><button type="button" title="领用 -1" onclick="adjustOpsStock(' + Number(r['序号']) + ',-1)">−</button><b style="min-width:24px;text-align:center">' + esc(r['数量/余量'] || '0') + '</b><button type="button" title="补货 +1" onclick="adjustOpsStock(' + Number(r['序号']) + ',1)">+</button></span>'
      : '<span class="mono-val">' + esc(r['数量/余量'] || '—') + '</span>';
    var stBadge = info.level === 'err' ? '<span class="mini-tag err">' + esc(info.tag) + '</span>'
      : (info.level === 'warn' ? '<span class="mini-tag warn">' + esc(info.tag) + '</span>'
      : '<span class="badge-use">' + esc(info.tag) + '</span>');
    html += '<tr>'
      + '<td class="mono-val">' + esc(r['序号']) + '</td>'
      + '<td><span class="ops-cat-tag ' + catCls + '">' + esc(r['分类']) + '</span></td>'
      + '<td style="font-weight:600">' + esc(r['名称']) + '</td>'
      + '<td>' + esc(r['供应商/来源'] || '—') + '</td>'
      + '<td class="mono-val" style="white-space:nowrap">' + esc(expVal || '—') + '</td>'
      + '<td>' + qtyHtml + '</td>'
      + '<td>' + esc(r['负责人'] || '—') + '</td>'
      + '<td style="max-width:240px">' + esc(r['关联系统/备注'] || '—') + '</td>'
      + '<td>' + stBadge + '</td>'
      + '<td class="op no-print"><button onclick="openOpsEditModal(' + Number(r['序号']) + ')">修改</button><button class="op-del" onclick="deleteOpsItem(' + Number(r['序号']) + ')">删除</button></td>'
      + '</tr>';
  });
  tbody.innerHTML = html || renderEmptyStateHtml(
    10,
    opsData.length ? '没有匹配的条目' : '还没有软件授权 / 域名证书 / 耗材记录',
    opsData.length ? '请清空搜索或切换分类筛选。' : '这是一个轻量可选模块（可在系统设置随时关闭）。可新增条目、打开已有 CSV，或先载入示例体验。',
    opsData.length
      ? [{label:'清空筛选条件', cls:'primary', act:'clearOpsFilters()'}]
      : [{label:'＋ 新增第一条', cls:'primary', act:'openOpsEditModal(0)'}, {label:'载入 3 条示例', cls:'secondary', act:'loadOpsDemoItems()'}, {label:'打开 CSV', cls:'secondary', act:'openOpsFile()'}]
  );
  updateOpsUnsavedBar();
}
function openOpsEditModal(no){
  var ov = document.getElementById('opsEditModal');
  if(!ov) return;
  var r = no ? opsData.find(function(x){ return Number(x['序号']) === Number(no); }) : null;
  document.getElementById('opsModalTitle').textContent = r ? ('修改条目（序号 ' + no + '）') : '新增软件授权 / 证书 / 耗材';
  document.getElementById('opsEditNo').value = r ? String(r['序号']) : '';
  document.getElementById('opsInCat').value = r ? (r['分类'] || '软件授权') : '软件授权';
  document.getElementById('opsInName').value = r ? (r['名称'] || '') : '';
  document.getElementById('opsInVendor').value = r ? (r['供应商/来源'] || '') : '';
  document.getElementById('opsInExpire').value = r ? (fmtDate(r['到期日']) || '') : '';
  document.getElementById('opsInQty').value = r ? (r['数量/余量'] || '1') : '1';
  document.getElementById('opsInMin').value = r ? (r['预警阈值'] || '0') : '0';
  document.getElementById('opsInOwner').value = r ? (r['负责人'] || '') : '';
  document.getElementById('opsInStatus').value = r ? (r['状态'] || '正常') : '正常';
  document.getElementById('opsInNote').value = r ? (r['关联系统/备注'] || '') : '';
  ov.style.display = 'flex';
  syncBodyModalLock();
}
function closeOpsEditModal(){
  var ov = document.getElementById('opsEditModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}
function saveOpsItem(){
  var name = (document.getElementById('opsInName').value || '').trim();
  if(!name){ showToast('请填写名称 / 项目'); document.getElementById('opsInName').focus(); return; }
  var editNo = Number(document.getElementById('opsEditNo').value || 0);
  var obj = {
    '序号': editNo || (opsData.reduce(function(m, x){ return Math.max(m, Number(x['序号']) || 0); }, 0) + 1),
    '分类': document.getElementById('opsInCat').value || '软件授权',
    '名称': name,
    '供应商/来源': (document.getElementById('opsInVendor').value || '').trim(),
    '到期日': (document.getElementById('opsInExpire').value || '').trim(),
    '数量/余量': String(document.getElementById('opsInQty').value || '0').trim(),
    '预警阈值': String(document.getElementById('opsInMin').value || '0').trim(),
    '负责人': (document.getElementById('opsInOwner').value || '').trim(),
    '关联系统/备注': (document.getElementById('opsInNote').value || '').trim(),
    '状态': document.getElementById('opsInStatus').value || '正常'
  };
  pushOpsUndo();
  if(editNo){
    var idx = opsData.findIndex(function(x){ return Number(x['序号']) === editNo; });
    if(idx >= 0) opsData[idx] = obj;
    recordAuditLog('软件耗材', '修改条目', obj['分类'] + ' · ' + obj['名称']);
  } else {
    opsData.push(obj);
    recordAuditLog('软件耗材', '新增条目', obj['分类'] + ' · ' + obj['名称']);
  }
  closeOpsEditModal();
  markOpsDirty('已更新条目，请记得保存到 CSV');
  renderOpsList();
  showToast(editNo ? '已更新条目' : '已新增条目');
}
function adjustOpsStock(no, delta){
  var r = opsData.find(function(x){ return Number(x['序号']) === Number(no); });
  if(!r) return;
  var cur = parseInt(r['数量/余量'], 10) || 0;
  var next = Math.max(0, cur + delta);
  if(next === cur) return;
  pushOpsUndo();
  r['数量/余量'] = String(next);
  markOpsDirty('耗材「' + r['名称'] + '」库存变更：' + cur + ' → ' + next);
  renderOpsList();
  recordAuditLog('软件耗材', delta > 0 ? '耗材补货' : '耗材领用', r['名称'] + '（' + cur + ' → ' + next + '）');
}
function deleteOpsItem(no){
  var r = opsData.find(function(x){ return Number(x['序号']) === Number(no); });
  if(!r) return;
  showConfirmModal('确认删除条目', '确定删除「' + r['名称'] + '」吗？（删除后可用 Ctrl+Z 撤销）', '确认删除', function(){
    pushOpsUndo();
    opsData = opsData.filter(function(x){ return Number(x['序号']) !== Number(no); });
    markOpsDirty('已删除条目「' + r['名称'] + '」');
    renderOpsList();
    recordAuditLog('软件耗材', '删除条目', r['分类'] + ' · ' + r['名称']);
    showToast('已删除：' + r['名称']);
  }, true);
}
function exportOpsBackup(){
  if(!opsData.length){ showToast('暂无软件证书/耗材数据'); return; }
  download('软件证书耗材备份_' + stamp() + '.json', JSON.stringify(opsData, null, 2), 'application/json;charset=utf-8');
  showToast('已导出备份 JSON');
}
function exportOpsExcel(){
  if(!opsData.length){ showToast('没有可导出的记录'); return; }
  var enc = new TextEncoder();
  var widths = [8, 12, 28, 16, 14, 12, 10, 12, 32, 12];
  var sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:' + colLetter(OPS_COLS.length) + (opsData.length + 1) + '"/><sheetViews><sheetView><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>';
  widths.forEach(function(w, i){ sheet += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; });
  sheet += '</cols><sheetData><row r="1">';
  OPS_COLS.forEach(function(h, i){ sheet += '<c r="' + colLetter(i + 1) + '1" s="1" t="inlineStr"><is><t>' + esc(h) + '</t></is></c>'; });
  sheet += '</row>';
  opsData.forEach(function(r, ri){
    var rn = ri + 2;
    sheet += '<row r="' + rn + '">';
    OPS_COLS.forEach(function(k, ci){
      sheet += '<c r="' + colLetter(ci + 1) + rn + '" t="inlineStr"><is><t>' + esc(r[k] != null ? String(r[k]) : '') + '</t></is></c>';
    });
    sheet += '</row>';
  });
  sheet += '</sheetData></worksheet>';
  var files = [
    { name:'[Content_Types].xml', data: enc.encode('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>') },
    { name:'_rels/.rels', data: enc.encode('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { name:'xl/workbook.xml', data: enc.encode('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="软件证书与耗材" sheetId="1" r:id="rId1"/></sheets></workbook>') },
    { name:'xl/_rels/workbook.xml.rels', data: enc.encode('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>') },
    { name:'xl/styles.xml', data: enc.encode('<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="微软雅黑"/></font><font><b/><sz val="11"/><name val="微软雅黑"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F4F5"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" fillId="0" borderId="0"/><xf fontId="1" fillId="1" borderId="0"/></cellXfs></styleSheet>') },
    { name:'xl/worksheets/sheet1.xml', data: enc.encode('<?xml version="1.0" encoding="UTF-8"?>' + sheet) }
  ];
  var bytes = zipStore(files);
  var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '软件证书与耗材_' + stamp() + '.xlsx';
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1500);
  showToast('已导出软件证书与耗材 Excel');
}

// --- 5. 全局操作审计日志（纯本地，最多保留 500 条） ---
var AUDIT_LOG_KEY = 'workbench_audit_log_v52';
function loadAuditLogs(){
  try{
    var raw = localStorage.getItem(AUDIT_LOG_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  }catch(e){ return []; }
}
function recordAuditLog(mod, action, detail){
  if(typeof isFeatureEnabled === 'function' && !isFeatureEnabled('auditLog')) return;
  try{
    var logs = loadAuditLogs();
    var opName = (typeof getOperatorName === 'function') ? getOperatorName() : '';
    logs.unshift({
      time: formatTimeShortFromMs(Date.now()),
      operator: opName || '本机未署名',
      mod: String(mod || '系统'),
      action: String(action || ''),
      detail: String(detail || '')
    });
    if(logs.length > 500) logs.length = 500;
    localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(logs));
  }catch(e){}
}
function openAuditLogModal(){
  var ov = document.getElementById('auditLogModal');
  if(!ov) return;
  renderAuditLogTable();
  ov.style.display = 'flex';
  syncBodyModalLock();
}
function closeAuditLogModal(){
  var ov = document.getElementById('auditLogModal');
  if(!ov || ov.style.display !== 'flex') return;
  ov.style.display = 'none';
  syncBodyModalLock();
}
function renderAuditLogTable(){
  var tbody = document.getElementById('auditLogBody');
  var meta = document.getElementById('auditLogMeta');
  if(!tbody) return;
  var logs = loadAuditLogs();
  var kw = (document.getElementById('auditKw') ? document.getElementById('auditKw').value : '').trim().toLowerCase();
  var modF = document.getElementById('auditModFilter') ? document.getElementById('auditModFilter').value : '';
  var rows = logs.filter(function(item){
    if(modF && item.mod !== modF) return false;
    if(kw && (item.action + ' ' + item.detail + ' ' + item.mod + ' ' + item.time + ' ' + (item.operator || '')).toLowerCase().indexOf(kw) < 0) return false;
    return true;
  });
  if(meta) meta.textContent = '共记录 ' + logs.length + ' 条本机操作流水（当前显示 ' + rows.length + ' 条，最多保留最近 500 条）';
  tbody.innerHTML = rows.length ? rows.map(function(item){
    return '<tr><td class="mono-val" style="white-space:nowrap;color:var(--text-muted)">' + esc(item.time) + '</td>'
      + '<td style="white-space:nowrap;color:var(--text-sub)">' + esc(item.operator || '—') + '</td>'
      + '<td><span class="ops-cat-tag">' + esc(item.mod) + '</span></td>'
      + '<td style="font-weight:600;white-space:nowrap">' + esc(item.action) + '</td>'
      + '<td>' + esc(item.detail) + '</td></tr>';
  }).join('') : renderEmptyStateHtml(5, '暂无操作审计日志', '当你执行新增、批量入库、保存 CSV、导出备份或修改配置后，系统将自动在此记录时间线。', []);
}
function buildAuditLogCsvText(){
  var logs = loadAuditLogs();
  var lines = ['\ufeff时间,操作人,模块,操作,明细说明'];
  var guard = !(typeof TEXT_CONFIG !== 'undefined' && TEXT_CONFIG && TEXT_CONFIG.csvFormulaGuard === false);
  logs.forEach(function(item){
    lines.push([item.time, item.operator || '', item.mod, item.action, item.detail].map(function(v){
      return csvEscape(v, { formulaGuard: guard });
    }).join(','));
  });
  return lines.join('\r\n') + '\r\n';
}
function exportAuditLogCsv(){
  var logs = loadAuditLogs();
  if(!logs.length){ showToast('暂无审计日志可导出'); return; }
  download('操作审计日志_' + stamp() + '.csv', buildAuditLogCsvText(), 'text/csv;charset=utf-8');
  showToast('已导出操作审计日志 CSV');
}
function clearAuditLog(){
  showConfirmModal('确认清空审计日志', '清空后将移除本机存储的全部历史操作流水，是否继续？', '确认清空', function(){
    try{ localStorage.removeItem(AUDIT_LOG_KEY); }catch(e){}
    renderAuditLogTable();
    showToast('已清空操作审计日志');
  }, true);
}

// 为已有核心写入操作挂接轻量审计钩子（无侵入包装）
(function hookCoreAuditEvents(){
  if(typeof window.saveForm === 'function'){
    var _origSaveForm = window.saveForm;
    window.saveForm = function(){
      var editNo = document.getElementById('editNo') ? document.getElementById('editNo').value : '';
      var sn = document.getElementById('inSn') ? document.getElementById('inSn').value.trim() : '';
      var ret = _origSaveForm.apply(this, arguments);
      if(sn) recordAuditLog('终端资产', editNo ? '修改设备' : '新增设备', 'SN: ' + sn);
      return ret;
    };
  }
  if(typeof window.applyBatch === 'function'){
    var _origApplyBatch = window.applyBatch;
    window.applyBatch = function(){
      var selCnt = document.querySelectorAll('.row-check:checked').length;
      var ret = _origApplyBatch.apply(this, arguments);
      if(selCnt > 0) recordAuditLog('终端资产', '批量修改', '影响 ' + selCnt + ' 台设备');
      return ret;
    };
  }
  if(typeof window.saveToCsvFile === 'function'){
    var _origSaveCsv = window.saveToCsvFile;
    window.saveToCsvFile = function(){
      recordAuditLog('终端资产', '保存台账CSV', (fileName || '资产台账.csv') + '（共 ' + (data ? data.length : 0) + ' 条）');
      return _origSaveCsv.apply(this, arguments);
    };
  }
})();

// --- 6. 一键打包整套工作台备份 ZIP（纯前端零依赖） ---
async function exportFullWorkspaceZip(){
  showToast('正在整理台账、配置与附件并打包 ZIP…');
  var enc = new TextEncoder();
  var zipFiles = [];
  var addedNames = {};
  function addTextFile(name, text){
    if(addedNames[name]) return;
    addedNames[name] = true;
    zipFiles.push({ name: name, data: enc.encode(text) });
  }
  function addBinFile(name, uint8){
    if(addedNames[name] || !uint8) return;
    addedNames[name] = true;
    zipFiles.push({ name: name, data: uint8 });
  }
  // 1. 终端资产 CSV
  if(Array.isArray(data) && data.length && typeof buildCsv === 'function'){
    var aCsv = buildCsv(data);
    addTextFile('固定资产台账-数据.csv', aCsv.charCodeAt(0) === 0xFEFF ? aCsv : ('\ufeff' + aCsv));
  }
  // 2. 机房机柜 CSV
  if(Array.isArray(rackData) && rackData.length && typeof buildRackCsv === 'function'){
    var rCsv = buildRackCsv();
    addTextFile('机房设备台账-数据.csv', rCsv.charCodeAt(0) === 0xFEFF ? rCsv : ('\ufeff' + rCsv));
  }
  // 3. 公共盘 CSV
  if(Array.isArray(driveData) && driveData.length && typeof buildDriveCsv === 'function'){
    var dCsv = buildDriveCsv();
    addTextFile('公共盘权限台账-数据.csv', dCsv.charCodeAt(0) === 0xFEFF ? dCsv : ('\ufeff' + dCsv));
  }
  // 4. 软件证书与耗材 CSV
  if(Array.isArray(opsData) && opsData.length){
    addTextFile('软件证书与耗材台账-数据.csv', buildOpsCsvText());
  }
  // 5. 系统配置 JSON（含模块开关、机柜结构、快捷视图、列显隐）
  addTextFile('系统配置备份.json', JSON.stringify(buildAppConfigPayload(), null, 2));
  // 6. 操作审计日志 CSV
  var logs = loadAuditLogs();
  if(logs.length){
    addTextFile('操作审计日志.csv', buildAuditLogCsvText());
  }
  // 7. 附件照片（优先读取已授权本地 附件/ 目录 + 补充内存/浏览器缓存照片）
  var photoCnt = 0;
  try{
    var attachDir = null;
    if(typeof dirHandle !== 'undefined' && dirHandle && dirHandle.getDirectoryHandle){
      try{ attachDir = await dirHandle.getDirectoryHandle('附件'); }catch(e){}
    }
    if(attachDir && attachDir.values){
      async function walkDir(dHandle, prefix){
        var it = dHandle.values();
        while(true){
          var r = await it.next();
          if(r.done) break;
          var ent = r.value;
          if(!ent) continue;
          if(ent.kind === 'directory'){
            await walkDir(ent, prefix + ent.name + '/');
          } else if(ent.kind === 'file'){
            try{
              var f = await ent.getFile();
              var buf = await f.arrayBuffer();
              addBinFile(prefix + ent.name, new Uint8Array(buf));
              photoCnt++;
            }catch(e){}
          }
        }
      }
      await walkDir(attachDir, '附件/');
    }
  }catch(e){}

  // 补充内存缓存中的照片（如 Safari 或未授权磁盘时上传的照片）
  try{
    if(typeof _memUploadedPhotos === 'object' && _memUploadedPhotos){
      for(var snKey in _memUploadedPhotos){
        if(!Object.prototype.hasOwnProperty.call(_memUploadedPhotos, snKey)) continue;
        var arr = _memUploadedPhotos[snKey] || [];
        for(var j = 0; j < arr.length; j++){
          var p = arr[j];
          if(p && p.blob && p.blob.arrayBuffer){
            var pName = '附件/' + snKey + '/' + (p.name || ('photo_' + (j + 1) + '.jpg'));
            if(!addedNames[pName]){
              var ab = await p.blob.arrayBuffer();
              addBinFile(pName, new Uint8Array(ab));
              photoCnt++;
            }
          }
        }
      }
    }
  }catch(e){}

  if(!zipFiles.length){
    showToast('当前没有可打包的数据');
    return;
  }
  var zipBytes = zipStore(zipFiles);
  var fname = 'IT资产工作台整套备份_' + stamp() + '.zip';
  var blob = new Blob([zipBytes], { type: 'application/zip' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2500);
  var sizeKb = (zipBytes.length / 1024).toFixed(1);
  recordAuditLog('系统备份', '一键打包整套ZIP', fname + '（' + zipFiles.length + ' 个文件，含照片 ' + photoCnt + ' 张，' + sizeKb + ' KB）');
  var mEl = document.getElementById('manageMsg');
  if(mEl) mEl.textContent = '✓ 已导出整套工作台备份：' + fname + '（共 ' + zipFiles.length + ' 个文件，含附件照片 ' + photoCnt + ' 张，约 ' + sizeKb + ' KB）。';
  showToast('已打包下载整套备份 ZIP（' + zipFiles.length + ' 个文件，' + sizeKb + ' KB）');
}

// 初始化快捷视图条与可选模块计数器
try{ renderSavedViewsBar(); }catch(e){}
try{ updateOpsUnsavedBar(); }catch(e){}
try{ applyColVisStyle(); }catch(e){}

