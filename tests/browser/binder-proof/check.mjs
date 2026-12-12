import { chromium } from '../../parity/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const browser = await chromium.launch({channel:'chrome'});
try {
 for (const colorScheme of ['light','dark']) for(const width of [390,720]) {
  for(const version of ['before','after']){
   const page=await browser.newPage({colorScheme,viewport:{width,height:850}});
   await page.setContent(`<html data-theme="${colorScheme}"><body style="margin:0"><div class="cr-binder-recipe__matrix">${readFileSync('brownies.html','utf8')}</div></body></html>`);
   for (const path of ['../../../assets/css/tokens.css','kind-tokens.css','recipe-matrix.css',version==='before'?'before.css':'../../../assets/css/cr-recipe-matrix.css']) await page.addStyleTag({path});
   const results=await page.evaluate(()=>{
    const rect=node=>node.getBoundingClientRect();
    const steps=[...document.querySelectorAll('td[data-stage]')];
    return [...document.querySelectorAll('[data-ingredient-guide]')].map(cell=>{
     const row=cell.previousElementSibling;
     const step=steps.find(s=>s.headers.split(' ').includes(row.id));
     return {span:cell.colSpan,aligned:rect(cell).left===rect(row).right&&rect(cell).right===rect(step).left&&rect(cell).top===rect(row).top,rule:getComputedStyle(cell).borderTopWidth,match:getComputedStyle(cell).borderTop===getComputedStyle(row).borderTop};
    });
   });
   console.log(version,width,colorScheme,JSON.stringify(results));
   assert.deepEqual(results.map(r=>r.span),[1,1,1,1,2]);
   for(const r of results){assert(r.aligned);assert.equal(r.rule,version==='before'?'0px':'1px');assert.equal(r.match,version==='after');}
   for(const cell of await page.locator('td[rowspan].pkiw-recipe-matrix__spacer').all()) assert.equal(await cell.evaluate(e=>getComputedStyle(e).borderTopWidth),'0px');
   await page.locator('.pkiw-recipe-matrix__scroll').screenshot({path:`${version}-${width}-${colorScheme}.png`});
   await page.close();
  }
 }
} finally {await browser.close();}
