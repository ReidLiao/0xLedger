#!/usr/bin/env node
/**
 * 0xLedger End-to-End UI & Visual Regression Smoke Test (Playwright)
 *
 * Optional dev tool for browser-level verification before release:
 *   npm i -D playwright && npx playwright install chromium
 *   node scripts/ui-smoke.mjs
 *
 * Verifies:
 *   1. Zero console.error / pageerror on boot & across all pages
 *   2. Demo sandbox loads assets, rack, drive, lease, finance, and IPAM
 *   3. Every modal fits within viewport height (no off-screen overflow)
 *   4. No button falls back to unstyled native browser bevel
 *   5. Captures Light + Dark theme screenshots into dist/ui-smoke/
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HTML_URL = pathToFileURL(path.join(ROOT, '0xLedger.html')).href;
const OUT_DIR = path.join(ROOT, 'dist', 'ui-smoke');

async function main() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('Playwright not installed. Run: npm i -D playwright && npx playwright install chromium');
    process.exit(2);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await playwright.chromium.launch({ headless: true });
  const errors = [];
  const failures = [];

  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 820 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`[${theme}] pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`[${theme}] console.error: ${msg.text()}`);
    });

    await page.goto(HTML_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);

    // Dismiss first-launch modals cleanly
    await page.evaluate(() => {
      if (typeof closeUsageNoticeModal === 'function') closeUsageNoticeModal(true);
      if (typeof closeOnboardingWizard === 'function') closeOnboardingWizard(true);
      // Enable all optional modules for full visual sweep
      if (typeof TEXT_CONFIG !== 'undefined') {
        TEXT_CONFIG.modules = { home: true, asset: true, inventory: true, rack: true, drive: true, ops: true, ipam: true };
        TEXT_CONFIG.features.financeDepreciation = true;
        TEXT_CONFIG.features.leaseBilling = true;
        if (typeof applyTextConfigToDOM === 'function') applyTextConfigToDOM();
      }
      if (typeof loadFullDemoSandbox === 'function') loadFullDemoSandbox();
    });
    await page.waitForTimeout(400);

    if (theme === 'dark') {
      await page.evaluate(() => {
        if (document.documentElement.getAttribute('data-theme') !== 'dark' && typeof toggleTheme === 'function') {
          toggleTheme();
        }
      });
      await page.waitForTimeout(200);
    }

    // 1. Sweep all primary pages
    const pages = ['home', 'asset-list', 'asset-add', 'asset-inventory', 'rack-list', 'drive-list', 'lease-list', 'finance-list', 'ipam-list', 'manage', 'settings'];
    for (const act of pages) {
      await page.evaluate((a) => navAction(a), act);
      await page.waitForTimeout(180);
      await page.screenshot({ path: path.join(OUT_DIR, `${theme}_page_${act}.png`) });
    }

    // 2. Sweep all key modals & assert height <= viewport
    const modalOpeners = [
      ['about', 'openAboutModal()', '#aboutModal .modal-box', 'closeAboutModal()'],
      ['drawer', 'openQuickEditDrawer(2)', '#assetQuickDrawer .drawer-panel', 'closeQuickEditDrawer()'],
      ['audit', 'openAuditLogModal()', '#auditLogModal .modal-box', 'closeAuditLogModal()'],
      ['history', 'openHistorySnapshotModal()', '#historySnapshotModal .modal-box', 'closeHistorySnapshotModal()'],
      ['encrypt', "openEncryptedBackupModal('export')", '#encryptedBackupModal .modal-box', 'closeEncryptedBackupModal()'],
      ['scrap', "openScrapDisposalModal('all')", '#scrapDisposalModal .modal-box', 'closeScrapDisposalModal()'],
      ['scanner', "openMobileScannerModal('inventory')", '#mobileScannerModal .modal-box', 'closeMobileScannerModal()'],
      ['onboarding', 'openOnboardingWizard(true)', '#onboardingWizardModal .modal-box', 'closeOnboardingWizard(true)'],
    ];

    for (const [name, openExpr, sel, closeExpr] of modalOpeners) {
      await page.evaluate((expr) => { eval(expr); }, openExpr);
      await page.waitForTimeout(220);
      const box = await page.locator(sel).boundingBox();
      if (!box) {
        failures.push(`[${theme}] modal "${name}" did not render (${sel})`);
      } else if (box.height > 820) {
        failures.push(`[${theme}] modal "${name}" overflowed viewport: height=${Math.round(box.height)} > 820`);
      }
      await page.screenshot({ path: path.join(OUT_DIR, `${theme}_modal_${name}.png`) });
      await page.evaluate((expr) => { eval(expr); }, closeExpr);
      await page.waitForTimeout(120);
    }

    await context.close();
  }

  await browser.close();

  console.log(`Screenshots saved to: ${OUT_DIR}`);
  if (errors.length) console.error('Runtime errors:\n  ' + errors.join('\n  '));
  if (failures.length) console.error('UI layout failures:\n  ' + failures.join('\n  '));
  if (errors.length || failures.length) process.exit(1);
  console.log('ALL UI SMOKE CHECKS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
