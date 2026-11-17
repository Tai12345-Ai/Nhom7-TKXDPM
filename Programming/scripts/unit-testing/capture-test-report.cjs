// Genuine screenshots of the report built from the recorded node:test execution.
// This is not terminal emulation and never creates synthetic PASS lines.
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(path.resolve('Programming/node_modules/@playwright/test'));
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
(async()=>{
  const run=JSON.parse(await fs.readFile('Programming/tests/evidence/unit-results.json','utf8'));
  const cases=JSON.parse(await fs.readFile('Programming/tests/evidence/test-cases.json','utf8'));
  const suites=['ProductDetail','ProductSearch','ProductCUD','VietQR','PayPal','PlaceOrder'];
  await fs.mkdir('UnitTesting/Images',{recursive:true});
  await fs.mkdir('Programming/tests/evidence/reports',{recursive:true});
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    for(const suite of suites){
      const rows=cases.filter(c=>c.suite===suite);
      const html=`<!doctype html><meta charset="utf-8"><title>AIMS ${escape(suite)} execution report</title><style>body{font:15px Segoe UI,Arial;margin:40px;color:#172b3d;max-width:1320px}h1{font-size:30px;margin-bottom:8px}.tag{color:#11744d;font-weight:700}header{border-bottom:3px solid #efbf9e;padding-bottom:20px}code{font-size:12px;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;margin-top:24px}th{text-align:left;background:#fce4d6}td,th{padding:12px;border:1px solid #ccd3d8;vertical-align:top}small{color:#52616c}.note{background:#edf4f7;padding:15px}</style><header><small>TEAM-07 • AIMS • actual automated execution report</small><h1>${escape(suite)}</h1><div class="tag">${rows.filter(c=>c.pass==='Pass').length} / ${rows.length} PASS</div><p>${escape(rows[0].owner)} · ${escape([...new Set(rows.flatMap(c=>c.useCases))].join(', '))}</p></header><p>Node ${escape(run.nodeVersion)} · Finished UTC ${escape(run.finishedAt)} · Overall unit exit code ${run.exitCode}</p><p class="note">Screenshot of a report generated from <b>unit-results.json</b> and actual assertion metadata. External fetch/TCP are disabled. These are logical reporting groups; Node top-level test methods are recorded with suites=0. This screenshot does not prove live gateway integration.</p><table><tr><th>Case / actual method</th><th>Unit</th><th>Observed assertion result</th><th>Result</th></tr>${rows.map(c=>`<tr><td><b>${escape(c.id)}</b><br>${escape(c.name)}<br><small>${escape(c.source)}</small></td><td>${escape(c.unit)}</td><td>${escape(c.actual)}</td><td class="tag">${escape(c.pass)}<br><small>${c.durationMs??'n.a.'} ms</small></td></tr>`).join('')}</table><p><code>Execution command: ${escape(run.command)}</code></p><p>Original TAP: Programming/tests/evidence/unit.tap. Source hashes: unit-results.json. Screenshot produced by headless Google Chrome / Playwright from this HTML file.</p>`;
      const htmlPath=path.resolve(`Programming/tests/evidence/reports/${suite}.html`);
      await fs.writeFile(htmlPath,html,'utf8');
      const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
      await page.goto(pathToFileURL(htmlPath).href);
      await page.screenshot({path:`UnitTesting/Images/${suite}.png`,fullPage:true});
      await page.close();console.log(`${suite}: ${rows.length} recorded tests; screenshot saved`);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
