const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QA_ORIGIN || 'http://127.0.0.1:3000';
const base = process.env.QA_BASE || '/website';
const executablePath = process.env.CHROMIUM_PATH || undefined;
const routes = ['/', '/mobil/fronx/', '/harga/', '/simulasi-kredit/'];
const med = values => values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
(async () => {
  const browser = await chromium.launch({executablePath,args:executablePath?['--no-sandbox']:[]});
  try {
    for (const route of routes) {
      const runs = [];
      for (let i=0;i<3;i++) {
        const context = await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,reducedMotion:'reduce'});
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
        await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:100,downloadThroughput:200000,uploadThroughput:93750});
        await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
        await page.addInitScript(() => {
          window.siteLab = { lcp:0, cls:0 };
          new PerformanceObserver(list => {
            const last = list.getEntries().at(-1);
            if (last) window.siteLab.lcp=last.startTime;
          }).observe({type:'largest-contentful-paint',buffered:true});
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.siteLab.cls+=entry.value;
          }).observe({type:'layout-shift',buffered:true});
        });
        await page.goto(origin+base+route,{waitUntil:'load'});
        await page.evaluate(async()=>{await document.fonts.ready;});
        await page.waitForFunction(()=>window.siteLab.lcp>0);
        const metrics=await page.evaluate(()=>{
          const resources=performance.getEntriesByType('resource');
          return {...window.siteLab, bytes:resources.reduce((sum,r)=>sum+r.transferSize,0)+performance.getEntriesByType('navigation')[0].transferSize,
            script:resources.filter(r=>new URL(r.name).pathname.endsWith('.js')).reduce((sum,r)=>sum+r.transferSize,0)};
        });
        runs.push(metrics);
        await context.close();
      }
      console.log(JSON.stringify({route,runs,medianLcpMs:Math.round(med(runs.map(x=>x.lcp))),medianCls:med(runs.map(x=>x.cls)),medianTransferredBytes:med(runs.map(x=>x.bytes)),medianJsBytes:med(runs.map(x=>x.script))}));
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
