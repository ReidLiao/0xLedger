<p align="right"><strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a></p>

# 0xLedger — Local-First, Single-File IT Asset & Ops Ledger

> A 100% offline, single-file IT asset management and operations workbench (Single-File HTML + local CSV). Zero servers, zero databases, zero cloud lock-in—open in your browser and start managing immediately.

![Version](https://img.shields.io/badge/community-v6.0.1%20Baseline-10b981)
![License](https://img.shields.io/badge/license-Source--Available-2563eb)
![Offline](https://img.shields.io/badge/offline-100%25%20local-18181b)
![CSP](https://img.shields.io/badge/CSP-connect--src%20'none'-059669)
![Zero Dependency](https://img.shields.io/badge/runtime-zero%20dependencies-52525b)

---

## Instant Online Demo & Commercial Edition

- **Live Online Sandbox (No Download Required)**: [https://reidliao.github.io/0xLedger/?demo=1](https://reidliao.github.io/0xLedger/?demo=1) — runs 100% in browser memory with zero backend and preloaded sample data (endpoints, racks, leases, depreciation, and IPAM).
- **0xLedger Pro (零账 Pro · v7.0 Commercial Edition)**: [Explore Pro Features & Early-Bird Access →](https://reidliao.github.io/0xLedger/pro.html)

---

## Interface Preview (Light & Dark Themes)

> All screenshots below are captured directly from the built-in Demo Sandbox. Try it instantly via the [Online Sandbox](https://reidliao.github.io/0xLedger/?demo=1).

### Executive Overview Dashboard (Light Mode)
![0xLedger Overview Dashboard (Light Mode)](./docs/screenshots/01-home-light.png)

### Endpoint Asset Inventory (Dark Lime Mode)
![0xLedger Endpoint Asset Inventory (Dark Mode)](./docs/screenshots/02-assets-dark.png)

### Server Rack Elevation & Lightweight IPAM `/24` Matrix
| Interactive Server Rack U-Slot View | Lightweight IPv4 `/24` Subnet Matrix |
| :---: | :---: |
| ![Server Rack Elevation](./docs/screenshots/03-rack-light.png) | ![IPAM Matrix](./docs/screenshots/04-ipam-dark.png) |

---

## Open Core Strategy: Community Baseline vs. 0xLedger Pro

Starting from **v6.0.1**, 0xLedger follows a transparent **Open Core** dual-track roadmap:

- **Community Edition (`0xLedger v6.0.1` Frozen Baseline)**: Released under a **Source-Available (Free Internal Use)** license (see [LICENSE](./LICENSE)). All source code remains public for enterprise security auditing; future maintenance focuses on critical bug fixes and browser compatibility.
- **Commercial Edition (`0xLedger Pro` / `零账 Pro`, starting v7.0)**: Developed in a private repository as a **zero-server, local-encrypted, perpetual-license IT Field Execution & Reconciliation Layer**—designed to complement (not replace) existing ERP and OA systems.

| Capability | Community (`v6.0.1` Baseline) | 0xLedger Pro Standard (Single Entity) | 0xLedger Pro MSP / Group (Multi-Entity) |
| :--- | :--- | :--- | :--- |
| **Pricing & License** | **Free** (Source-Available internal use) | Early Bird **¥299** / Regular **¥599** | Early Bird **¥899** / Regular **¥1,599** |
| **Delivery Format** | Single-file browser HTML (re-authorize folder per restart) | **Native Tauri Desktop App** (instant local/SMB mount) + Portable HTML fallback | Same + **signed silent auto-updates** |
| **Offline Licensing & White-Label** | Fixed community branding | Offline Ed25519 `.lic` locked to **1 company header** + official PDF certificate | **Unlimited subsidiary / client white-label headers** |
| **Legacy Excel Migration** | Fixed template import | **Smart column-mapping importer** for any `.xlsx/.xls/.csv` (date cleanup & dedupe) | Same + optional custom ERP templates |
| **Paperless Field Ops** | Basic print & desk inventory | **Canvas handwritten e-signatures** (with LAN phone QR sign-off) + **4 calibrated thermal label presets** + **formal audit discrepancy & executive PDF reports** | Same + **multi-client monthly reports & lease return sign-offs** |
| **LAN Auto-Inventory & Compliance** | Manual one-liner per machine | **No-admin full HW/SW inventory** (incl. `HKCU` apps) + **baseline diff audit** + **commercial license & unauthorized remote-tool scan** | Same, built for on-site MSP audits |
| **Updates & Support** | GitHub Issues | Perpetual fallback license + 1 year free updates (optional ¥99/yr renewal) + customer group support | Same + priority roadmap voting |

> Bespoke legacy spreadsheet cleanup, custom print/ERP templates, and multi-entity onboarding services are available from **¥1,500–¥5,000+**. See the [0xLedger Pro Product Page](https://reidliao.github.io/0xLedger/pro.html) for details.

---

## Quick Start (Community Edition)

1. Download the latest `0xLedger-v6.0.1-release.zip` from [**GitHub Releases**](https://github.com/ReidLiao/0xLedger/releases/latest) and unzip it to any local folder (or try the [Online Sandbox](https://reidliao.github.io/0xLedger/?demo=1) right away).
2. Open `0xLedger.html` directly in **Chrome or Edge**.
3. Click **「一键加载文件夹」 (Load Folder)** in the top bar to mount your CSV directory, or click **「体验演示沙箱」 (Demo Sandbox)** to explore with in-memory sample data.

> **Keyboard Shortcuts**: `Ctrl + K` / `⌘ + K` Global Search & Command Palette · `/` Focus Table Search · `Ctrl + S` Save to CSV · `Ctrl + Z` Undo · `Esc` Close Modal.

---

## Community Core Features (v6.0.1)

### 1. Full Endpoint Lifecycle Management
- Custom fields, built-in field aliases, slide-over quick edit drawer, multi-filter queries, and saved views.
- **Cross-Platform Hardware Collector**: Zero-root one-liner scripts for Windows (`PowerShell`), macOS (`zsh`), and Linux (`bash`) to capture SN, model, CPU, RAM, disk, GPU, MAC, and OS details.
- Batch SN onboarding, barcode/QR camera & offline photo inventory checks, employee offboarding clearance, printable A4 handover forms, warranty/loan expiration alerts, and batch asset label printing.
- **Batch Asset Disposal Wizard & Printable A4 Scrap Approval Forms**.

### 2. Modular IT Ops Extensions (Toggleable in Settings)
- **Server Room & Rack Management**: Interactive U-slot elevation diagram, 1U nudge controls, templates, and exports.
- **Shared Drive / SMB Permissions**: Permission reconciliation, offboarding removal checks, and Windows SMB script generation.
- **Equipment Lease Billing & Reconciliation**: Automated monthly billing based on hardware tier and lease duration.
- **Software Licenses, Domains/Certs & Consumables**: Expiry alerts and stock tracking.
- **Lightweight Asset Finance & Straight-Line Depreciation**: Net value calculations and multi-sheet `.xlsx` export.
- **Lightweight IPAM**: Visual IPv4 `/24` address pool grid with conflict detection.

### 3. Local-First Security, LAN Collaboration & Data Safety
- **Physical-Grade Offline CSP**: Enforces `Content-Security-Policy: connect-src 'none'` with zero `fetch`, `XHR`, or `WebSocket` calls—every byte stays inside your local folder.
- **Web Crypto AES-256-GCM Encrypted Archives**: Export/restore full ledgers, settings, and audit trails as `.0xledger.enc` files.
- **Directory History Snapshots (Time Machine)**: Automatically snapshots prior CSV states to `.0xledger_history/` before each save with instant rollback.
- **Multi-Workspace / Multi-Company Switcher**: Switch cleanly across isolated local directories from the top bar.
- **Zero-Server LAN Collaboration**: Soft directory locks (`.0xledger.lock.json`), row-level 3-Way Merge, and shared team audit logs (`.0xledger.audit.csv`).
- **CSV Formula Injection Guard**: Safely escapes leading `=`, `+`, `@`, and non-numeric `-` cells on export.

---

## Integrity Verification (Enterprise Security Audit)

Every release ships with `0xLedger.sha256` so your security team can verify integrity locally:

```bash
# macOS / Linux
shasum -a 256 -c 0xLedger.sha256

# Windows (CMD / PowerShell)
certutil -hashfile 0xLedger.html SHA256
```

---

## Source Build & Automated Testing

The single-file `0xLedger.html` is compiled from modular sources in `src/` via a zero-dependency Python 3 build pipeline:

```text
├── src/
│   ├── template.html      # Single-file assembly template
│   ├── css/               # Layout, shadcn theme, Dark Lime design system
│   ├── html/              # App shell, pages, and modals
│   └── js/                # Core ledger, rack, SMB, collab merge, wizards, v6.0 suite
├── scripts/
│   ├── build.py           # Zero-dependency builder -> 0xLedger.html + 0xLedger.sha256
│   ├── test.py            # Build sync, offline CSP, JS syntax & core unit tests
│   ├── release.py         # Build + test + bundle dist/ release archive
│   └── ui-smoke.mjs       # Optional Playwright visual smoke checker
├── docs/
│   ├── pro.html           # 0xLedger Pro static product landing page
│   ├── assets/            # Static landing page media assets
│   └── screenshots/       # Light & Dark UI preview screenshots
├── 0xLedger.html          # Compiled single-file bundle (supports ?demo=1 online sandbox)
├── 0xLedger.sha256        # SHA-256 checksum
├── README.md              # English README (Default)
└── README.zh-CN.md        # Simplified Chinese README
```

Development commands (Python 3 only, zero third-party packages):

```bash
# 1. Rebuild 0xLedger.html and refresh 0xLedger.sha256
python3 scripts/build.py

# 2. Run automated integrity, CSP, JS syntax, and core unit tests
python3 scripts/test.py

# 3. Build, test, and package dist/0xLedger-<version>-release.zip
python3 scripts/release.py
```

---

## Changelog, License & Contact

- Full version history: [更新与修复记录.md](./更新与修复记录.md)
- **License (Source-Available)**: See [LICENSE](./LICENSE) — free for personal and internal organizational IT asset management; unauthorized commercial repackaging, rebranding, or resale is prohibited.
- **Commercial Licensing & Inquiries**: Visit [0xLedger Pro](https://reidliao.github.io/0xLedger/pro.html) or email [hi@reidliao.dev](mailto:hi@reidliao.dev).
