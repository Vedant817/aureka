import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const DIR=path.dirname(fileURLToPath(import.meta.url));
const executablePath=['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(p=>fs.existsSync(p));
const browser=await chromium.launch({executablePath,headless:true});
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(pathToFileURL(path.join(DIR,'build/AUreka-interactive-deck.html')).href);
 await page.getByRole('button',{name:'Explore the idea',exact:true}).click();
 assert.equal(await page.locator('#counter').textContent(),'2 / 20');
 const cases=[['Ask about FD rates',13],['Understand an FD',14],['Report card misuse',15],['Get an exact loan quote',16]];
 for(const [label,slide] of cases){
  await page.evaluate(()=>show(5));
  await page.getByRole('button',{name:label,exact:true}).click();
  assert.equal(await page.locator('#counter').textContent(),`${slide} / 20`);
  await page.getByRole('button',{name:'Back to journeys',exact:true}).click();
  assert.equal(await page.locator('#counter').textContent(),'6 / 20');
 }
 for(const [label,slide] of [['Evidence',17],['Audit design',18],['Full scope',19]]){
  await page.evaluate(()=>show(11));
  await page.getByRole('button',{name:'Read sources',exact:true}).click();
  assert.equal(await page.locator('#links a').count(),13);
  await page.getByRole('button',{name:label,exact:true}).click();
  assert.equal(await page.locator('#counter').textContent(),`${slide} / 20`);
 }
 await page.keyboard.press('g');
 assert.equal(await page.locator('#grid .thumb').count(),20);
 await page.locator('#grid [data-close]').click();
 await page.keyboard.press('n');
 assert.ok((await page.locator('#noteBody').textContent()).includes('Sources'));
 await page.locator('#notes [data-close]').click();
 for(let i=0;i<20;i++){
  await page.evaluate(n=>show(n),i);
  await page.waitForFunction(()=>document.getElementById('slide').naturalWidth>0);
 }
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 const report={slides:20,journey_branches:4,reference_branches:3,source_links:13,notes:true,overview:true,all_slide_images_loaded:true,mobile_no_horizontal_overflow:true,page_or_console_errors:errors};
 fs.writeFileSync(path.join(DIR,'build/viewer-checks.json'),JSON.stringify(report,null,2));
 console.log(report);
}finally{await browser.close();}
