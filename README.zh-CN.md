<p align="right"><a href="./README.md">English</a> | <strong>简体中文</strong></p>

# 0xLedger — 零账 · 本地离线 IT 资产与运维台账

> 纯本地离线运行的单文件 IT 资产与运维工作台（Single-File HTML + 本地 CSV，不联网、不装服务器、不建数据库，打开浏览器就能用）。

![Version](https://img.shields.io/badge/community-v6.0.1%20封板-10b981)
![License](https://img.shields.io/badge/license-Source--Available-2563eb)
![Offline](https://img.shields.io/badge/offline-100%25%20local-18181b)
![CSP](https://img.shields.io/badge/CSP-connect--src%20'none'-059669)
![Zero Dependency](https://img.shields.io/badge/runtime-zero%20dependencies-52525b)

---

## 3 秒免下载体验 & 商业专业版

- **在线演示沙箱（推荐先点这里）**：[https://reidliao.github.io/0xLedger/?demo=1](https://reidliao.github.io/0xLedger/?demo=1)（纯浏览器内存运行、零后端不落盘，自动载入终端、机房、租赁、折旧与 IPAM 完整样例）
- **零账 Pro（0xLedger Pro）商业专业版**：[查看 v7.0 产品介绍与早鸟计划 →](https://reidliao.github.io/0xLedger/pro.html)

---

## 界面预览（浅色 / 暗黑双主题）

> 以下均为内置「演示沙箱」真实渲染截图，访问 [在线演示沙箱](https://reidliao.github.io/0xLedger/?demo=1) 或下载后点击 **「体验演示沙箱」** 即可零门槛体验同款效果。

### 首页数据概览（浅色模式）
![0xLedger 首页数据概览（浅色模式）](./docs/screenshots/01-home-light.png)

### 终端资产台账（暗黑 Dark Lime 模式）
![0xLedger 终端资产台账（暗黑模式）](./docs/screenshots/02-assets-dark.png)

### 机房机柜立面图 & 轻量 IPAM 网段矩阵
| 机房与机柜 U 位可视化立面图 | 轻量 IPAM `/24` 网段地址矩阵 |
| :---: | :---: |
| ![机房机柜立面图](./docs/screenshots/03-rack-light.png) | ![轻量 IPAM 网段矩阵](./docs/screenshots/04-ipam-dark.png) |

---

## 双轨版本战略：社区开源版 vs 零账 Pro

自 **v6.0.1** 起，本项目执行清晰的 **Open Core 双轨演进**：

- **社区开源版（`0xLedger v6.0.1` 封板基线）**：采用 **Source-Available（源码公开 / 企业内免费自用）协议**（详见 [LICENSE](./LICENSE)），源码 100% 透明可审计，未来仅修复严重 Bug 与浏览器兼容问题，不再追加重型商业功能。
- **商业专业版（`零账 Pro` / `0xLedger Pro`，v7.0 起）**：独立私有仓库演进，定位为不取代 ERP/OA 的 **「IT 现场执行层与对账桥接层」**，坚持 **零服务器、纯本地加密、买断无年费焦虑**，补齐企业级桌面原生体验、旧表无痛迁移、无纸化闭环与局域网全量采集核查能力。

| 能力对比 | 社区开源版（`v6.0.1` 封板） | 零账 Pro 标准版（单抬头买断） | 零账 Pro 服务商/集团版（多抬头买断） |
| :--- | :--- | :--- | :--- |
| **授权与定价** | **¥0**（Source-Available 免费内用） | 早鸟 **¥299** / 正式 **¥599** | 早鸟 **¥899** / 正式 **¥1,599** |
| **运行形态** | 浏览器单文件 HTML（每次重开需重授权目录） | **Tauri 桌面版**（免重授权/直连 SMB）+ 便携 HTML 兜底 | 同左 + **原生静默在线热更新** |
| **品牌白标与授权书** | 固定社区界面 | 离线 Ed25519 `.lic` **锁 1 个企业抬头** + PDF 正式授权书 | **无限多子公司/多客户独立抬头白标切换** |
| **旧 Excel 零痛点迁移** | 固定模板导入 | **任意旧 Excel 智能列映射导入**（日期清洗/查重） | 同左 + 可选定制清洗与 ERP 模板 |
| **现场无纸化与三张纸** | 基础打印与工位盘点 | **Canvas 手写电子签收归档**（支持手机局域网扫码签）+ **实机校准 4 尺寸热敏标签** + **正式盘点差异报告** + **管理层月报** | 同左 + **多客户批量月报 & 租赁退租归档增强** |
| **局域网全量采集与合规** | 单机手动命令行采集 | **免管理员权限全量软硬件采集**（含 `HKCU` 软件）+ **基线快照 Diff 核查** + **盗版商业/违规远控软件排查** | 同左，适配多客户现场驻场审计 |
| **更新与售后保障** | GitHub Issue 社区互助 | 当前版永久可用 + 1 年免费更新（次年 ¥99/年自愿续更）+ 客户群标准答疑 | 同左 + 优先响应与专属路线图投票权 |

> 企业历史脏表人工清洗、定制单据/ERP 模板、多账套专项部署另提供 **¥1,500–¥5,000+** 专项交付服务。详见 [零账 Pro 产品介绍页](https://reidliao.github.io/0xLedger/pro.html)。

---

## 快速开始（3 步上手社区版）

1. 前往 [**Releases 页面**](https://github.com/ReidLiao/0xLedger/releases/latest) 下载最新的 `0xLedger-v6.0.1-release.zip` 并解压到本地任意文件夹（或直接访问 [在线演示沙箱](https://reidliao.github.io/0xLedger/?demo=1)）。
2. 使用 **Chrome 或 Edge** 浏览器直接打开 `0xLedger.html`。
3. 点击右上角 **「一键加载文件夹」** 选中解压目录即可开始维护；也可点击顶部 **「体验演示沙箱」** 零门槛预览全套功能（纯内存，不改动本地文件）。

> **常用快捷键**：`Ctrl + K` / `⌘ + K` 全局跨表速查与命令面板 · `/` 聚焦当前页搜索框 · `Ctrl + S` 保存写回原 CSV · `Ctrl + Z` 撤销上一步 · `Esc` 关闭弹窗。

---

## 社区版核心特性（v6.0.1）

### 1. 终端资产全生命周期管理
- 自定义字段、内置字段别名、快捷侧滑抽屉编辑、多条件筛选与自定义保存视图。
- **跨平台一键硬件采集**：支持 Windows (`PowerShell`) / macOS (`zsh`) / Linux (`bash`) 一行命令免 root 采集 SN、型号、CPU、内存、硬盘、显卡、MAC 与系统版本并自动解析填表。
- 批量 SN 一键入库、工位盘点（含摄像头实时扫码 & 离线拍照识码）、员工离职清退、A4 资产签收单、维保/借用到期提醒、条码/二维码资产标签批量打印。
- **固定资产批量报废向导 & A4 报废审批单**，打通资产从采购入库到报废处置的全周期闭环。

### 2. 按需启停的运维扩展模块（均可在「系统设置」一键开关）
- **机房与机柜管理**：可视化机柜 U 位立面图、快速上移/下移 1U、设备模板与导出。
- **公共盘权限管理**：公共盘权限对账、一键生成 Windows SMB 权限设置脚本。
- **设备租赁计费对账**：按硬件性能配置与使用时长自动核算月度账单并导出对账表。
- **软件授权 / 域名证书 / 耗材管理**：到期预警与库存追踪。
- **自有资产轻财务与直线折旧**：自动计算净值与已提折旧，支持导出多 Sheet 财务 `.xlsx`。
- **轻量 IPAM 网段地址池**：可视化 IPv4 `/24` 矩阵、一键分配与冲突检测。

### 3. 本地安全、协作防冲突与数据防丢
- **物理级离线安全**：内置严格 `Content-Security-Policy`（`connect-src 'none'`），零 `fetch` / `XHR` / `WebSocket` 外连，全部数据与照片附件只留在本地目录。
- **Web Crypto AES-256-GCM 离线加密归档**：支持将全部台账、配置与审计日志加密导出为 `.0xledger.enc` 合规归档并随时校验解密恢复。
- **挂载目录历史快照（本地时光机）**：每次保存写回正式 CSV 前自动备份上一版本至 `.0xledger_history/`，支持随时查看、下载与一键回滚。
- **多工作区 / 多公司账套切换**：顶栏一键在多个本地目录账套间切换，草稿与盘点按目录自动隔离。
- **多人局域网共享盘协作（无需账号密码）**：目录编辑软锁（`.0xledger.lock.json`）+ 行级三方合并（3-Way Merge）+ 共享目录团队审计日志（`.0xledger.audit.csv`）。
- **CSV 公式注入防护**：导出自动为 `=` / `+` / `@` 及非数字 `-` 开头单元格加安全转义，防止 Excel 打开时误执行公式。

---

## 完整性校验（企业内网安全审计）

每次发布均随附 `0xLedger.sha256` 与 `0xLedger-<version>-release.zip.sha256`，可在本地终端核验文件未被篡改：

```bash
# macOS / Linux
shasum -a 256 -c 0xLedger.sha256

# Windows (CMD / PowerShell)
certutil -hashfile 0xLedger.html SHA256
```

---

## 源码构建与自动化测试

本项目采用模块化源码结构，通过零依赖 Python 3 脚本编译为单文件离线 `0xLedger.html`：

```text
├── src/
│   ├── template.html      # 单文件组装模板
│   ├── css/               # 基础布局、主题系统、Dark Lime 品牌视觉
│   ├── html/              # 壳层、各功能页、全站弹窗
│   └── js/                # 核心台账、机房、SMB、协作合并、向导、v6.0 套件
├── scripts/
│   ├── build.py           # 零依赖单文件构建 -> 0xLedger.html + 0xLedger.sha256
│   ├── test.py            # 构建一致性、离线 CSP、JS 语法与核心逻辑单测
│   ├── release.py         # 一键构建 + 测试 + 打包 dist/ 用户发布压缩包
│   └── ui-smoke.mjs       # 可选 Playwright 浅色/暗黑双主题视觉巡检脚本
├── docs/
│   ├── pro.html           # 零账 Pro 商业版单页产品介绍页（可直接静态部署）
│   └── screenshots/       # 浅色 / 暗黑双主题真实渲染截图
├── 0xLedger.html          # 编译后的单文件成品（支持 ?demo=1 在线演示沙箱）
├── 0xLedger.sha256        # 单文件 SHA-256 校验值
└── 更新与修复记录.md       # v1.x → v6.0.1 完整版本演进日志
```

常用开发命令（仅需 Python 3，零第三方依赖）：

```bash
# 1. 从 src/ 重新构建 0xLedger.html 并刷新 0xLedger.sha256
python3 scripts/build.py

# 2. 运行自动化校验与核心单测（需要 macOS jsc 或 node）
python3 scripts/test.py

# 3. 一键构建、测试并生成 dist/0xLedger-<version>-release.zip
python3 scripts/release.py
```

---

## 更新日志与许可声明

- 完整版本演进记录请查看 [更新与修复记录.md](./更新与修复记录.md)。
- **使用许可（Source-Available）**：详见 [LICENSE](./LICENSE) —— 面向个人与企业内部 IT 运维免费使用与源码审计；未经书面授权，禁止去除品牌标识后二次商业打包售卖或对外提供收费 SaaS 服务。
- 企业采购、早鸟意向登记与定制迁移，请访问 [零账 Pro 产品介绍页](https://reidliao.github.io/0xLedger/pro.html) 或联系 [hi@reidliao.dev](mailto:hi@reidliao.dev)。
