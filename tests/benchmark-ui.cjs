'use strict';
const {launchBrowser}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {createApp}=await import('../server.js');
 const {loadConfig}=await import('../lib/config.js');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-benchmark-ui-'));
 const runtime=createApp({config:loadConfig({DATA_DIR:dir},dir)});
 const server=await new Promise(resolve=>{const s=runtime.app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 let browser,checks=0;
 const check=(value,message)=>{if(!value)throw new Error(message);checks++;};
 try{
  browser=await launchBrowser();
  const dataResponse=await fetch(base+'/benchmark/public-results.json'),taskResponse=await fetch(base+'/benchmark/tasks.json'),methodResponse=await fetch(base+'/benchmark/methodology.md'),externalResponse=await fetch(base+'/benchmark/external/leaderboards.json');
  check(dataResponse.status===200,'Public results route failed');check(taskResponse.status===200,'Task bank route failed');check(methodResponse.status===200,'Methodology route failed');check(externalResponse.status===200,'External leaderboard snapshot route failed');
  const publicData=await dataResponse.json(),publicTasks=await taskResponse.json(),externalData=await externalResponse.json();
  check(externalData.benchmarks.length===10,'Expected ten external reference cards');
  const usage=externalData.benchmarks.find(item=>item.id==='openrouter-usage-weekly');check(usage?.kind==='usage'&&usage?.sourceLicense==='CC BY 4.0','OpenRouter usage data must be labeled and licensed separately');
  check(publicData.models.length===13,'Expected product and base-model candidate groups');check(publicTasks.length===500,'Public task bank does not contain 500 pilot variants');
  const catalogResponse=await fetch(base+'/benchmark/model-catalog.json');check(catalogResponse.status===200,'Public model catalogue route failed');const catalog=await catalogResponse.json();
  check(catalog.models.length===89,'Expected historical/current model catalogue');
  check(new Set(catalog.models.map(x=>x.id)).size===catalog.models.length,'Model IDs must be unique');
  check(catalog.models.every(x=>Array.isArray(x.reasoning?.levels)),'Every model needs an explicit model-specific reasoning profile');
  const fixtureResponse=await fetch(base+'/benchmark/fixtures/docs/monthly-costs.csv'),imageFixtureResponse=await fetch(base+'/benchmark/fixtures/images/signup-bars.png');
  check(fixtureResponse.status===200,'Public document fixture route failed');check(imageFixtureResponse.status===200,'Public image fixture route failed');
  check(publicTasks.every(task=>!Object.hasOwn(task,'reference')),'Private reference answers leaked into the public task bank');
  for(const width of [320,390,1280]){
   const context=await browser.newContext({viewport:{width,height:844}});
   const page=await context.newPage(),errors=[];
   await page.route('**/benchmark/model-catalog.json',async route=>{const response=await route.fetch();const value=await response.json();value.models[0].source='javascript:alert(1)';value.retiredAliases[0].source='data:text/html,<script>alert(1)</script>';await route.fulfill({response,body:JSON.stringify(value)});});
   await page.route('**/benchmark/external/leaderboards.json',async route=>{const response=await route.fetch();const value=await response.json();value.benchmarks[0].sourceUrl='javascript:alert(1)';await route.fulfill({response,body:JSON.stringify(value)});});
   page.on('pageerror',error=>errors.push(error.message));
   try{
    const response=await page.goto(base+'/benchmark');
    check(response&&response.status()===200,'Benchmark page did not return HTTP 200');
    check(await page.title()==='Pongy Benchmark 1.0 — AI Leaderboard','Dedicated benchmark title is missing');
    await page.waitForFunction(()=>document.querySelectorAll('#externalBenchmarkGrid .external-benchmark-card').length===10);
    check(await page.locator('#externalBenchmarks').isVisible(),'External benchmark section is missing');
    check(await page.locator('#externalBenchmarkGrid .external-benchmark-card').count()===10,'External benchmark cards were not rendered');
    check(await page.locator('#externalBenchmarkGrid .external-benchmark-card a').count()===10,'External source links are missing');
    check(await page.locator('a[href="/benchmark/tasks.json"]').count()>=1,'Public task bank link is missing');
    check(await page.locator('#categoryComparison').isVisible(),'Category comparison panel is missing');
    check(await page.locator('#dimensionComparison').isVisible(),'Rubric dimension comparison panel is missing');
    await page.locator('#themeToggle').click();check(await page.locator('body').evaluate(el=>el.classList.contains('light')),'Theme toggle did not enable light theme');
    await page.locator('#themeToggle').click();check(!(await page.locator('body').evaluate(el=>el.classList.contains('light'))),'Theme toggle did not restore dark theme');
    await page.waitForFunction(()=>document.querySelectorAll('#modelList .model-option').length===5);
    check(await page.locator('#modelList .model-option').count()===5,'Service/API candidates missing');
    check((await page.locator('#selectedCount').textContent()).trim()==='3','Initial selected count is incorrect');
    check(await page.locator('thead th').count()===11,'Leaderboard metric columns are incomplete');
    check(await page.locator('#comparisonRows tr').count()===3,'Initial selected participants are not shown');
    await page.waitForFunction(()=>document.querySelectorAll('#modelCatalogList .model-catalog-card').length===89,{timeout:12000});check(await page.locator('#modelCatalogList .model-catalog-card').count()===89,'Full model catalogue cards are not rendered');check(await page.locator('#modelCatalogList .model-catalog-card').count()===89,'Full model catalogue cards are not rendered');
    check(await page.locator('#modelCatalogList .catalog-add-button').count()===89,'Each model needs its own add/remove control');
    const unsafeLinks=await page.evaluate(()=>({model:document.querySelector('#modelCatalogList .model-catalog-card a')?.getAttribute('href'),retired:document.querySelector('#retiredModelAliases a')?.getAttribute('href'),external:document.querySelector('#externalBenchmarkGrid .external-benchmark-card a')?.getAttribute('href')}));
    check(unsafeLinks.model==='#'&&unsafeLinks.retired==='#'&&unsafeLinks.external==='#','Untrusted benchmark source URLs must reject javascript: and data: schemes');
    check(await page.locator('#externalBenchmarkGrid .external-benchmark-card a').nth(1).evaluate(a=>a.protocol==='https:'),'Valid HTTPS benchmark sources must remain available');
    const usageCard=page.locator('#externalBenchmarkGrid .external-benchmark-card').nth(9);check((await usageCard.locator('.external-benchmark-head h3').textContent()).includes('OpenRouter'),'Usage source card is missing');check((await usageCard.locator('.external-benchmark-footer p').textContent()).includes('не оценка качества'),'Usage data was presented as quality');check((await usageCard.locator('.external-benchmark-license').textContent()).includes('CC BY 4.0'),'Usage source attribution is missing');
    check(await page.locator('#modelCatalogList select:not(:disabled)').count()>0,'No model-specific reasoning levels are selectable');
    await page.locator('#modelCatalogList .catalog-add-button').nth(0).click();
    await page.waitForFunction(()=>document.querySelectorAll('#modelList .model-option').length===9);
    check((await page.locator('#selectedCount').textContent()).trim()==='1','Adding a catalog model did not select it');
    for(let i=1;i<6;i++)await page.locator('#modelCatalogList .catalog-add-button').nth(i).click();
    check((await page.locator('#selectedCount').textContent()).trim()==='6','Model selection is still capped at four');
    check(await page.locator('#modelList .model-option').count()===14,'Selected catalogue models are not added to model comparison');
    await page.locator('[data-mode="product"]').click();
    check(await page.locator('#modelList .model-option').count()===5,'Service/API mode did not restore candidates');
    check((await page.locator('#selectedCount').textContent()).trim()==='0','Mode switch did not clear selection');
    check(await page.locator('.core-state').textContent()==='ПОКА НЕТ ПОЛНЫХ ОЦЕНОК','Page shows a result before verified data exists');
    check((await page.locator('.core-number').textContent()).replace(/\s/g,'')==='0/13','Verified participant counter is incorrect');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal page overflow at width '+width);
    check(errors.length===0,'Page errors: '+errors.join('; '));
   }finally{await context.close();}
  }
  console.log('Benchmark page responsive and interaction checks: '+checks);
 }finally{
  try{if(browser)await browser.close();}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
