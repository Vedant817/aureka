import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const DIR=path.dirname(fileURLToPath(import.meta.url));
const spec=JSON.parse(fs.readFileSync(path.join(DIR,'deck.json'),'utf8'));
const num=t=>spec.slides.find(s=>s.title===t).number;
const total=spec.slides.length;
const journeys=num('Explore the four proposed journeys');
const sources=num('Sources and supporting detail');
const sourceLinks=spec.slides[sources-1].items.filter(e=>e.url).length;
const closing=spec.slides.findIndex(s=>s.items.some(e=>e.text==='Read sources'));
const pitchTarget=spec.slides[0].items.find(e=>e.target).target;
const executablePath=['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(p=>fs.existsSync(p));
const browser=await chromium.launch({executablePath,headless:true});
const errors=[];
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(pathToFileURL(path.join(DIR,'build/AUreka-interactive-deck.html')).href);
 await page.getByRole('button',{name:'Explore the idea',exact:true}).click();
 assert.equal(await page.locator('#counter').textContent(),`${pitchTarget} / ${total}`);
 const cases=[['Ask about FD rates','Answer only from the applicable terms'],['Understand an FD','Keep the FD context and label the balance'],['Report card misuse','Block the card, then hand over the report'],['Get an exact loan quote','Carry the quote request to loans']];
 for(const [label,title] of cases){
  const slide=num(title);
  await page.evaluate(n=>show(n),journeys-1);
  await page.getByRole('button',{name:label,exact:true}).click();
  assert.equal(await page.locator('#counter').textContent(),`${slide} / ${total}`);
  await page.getByRole('button',{name:'Back to journeys',exact:true}).click();
  assert.equal(await page.locator('#counter').textContent(),`${journeys} / ${total}`);
 }
 for(const [label,title] of [['Evidence','The second attack gate failed'],['Audit design','Keep a record the bank can check'],['Full scope','The expanded idea covers eighteen needs']]){
  const slide=num(title);
  await page.evaluate(n=>show(n),closing);
  await page.getByRole('button',{name:'Read sources',exact:true}).click();
  assert.equal(await page.locator('#links a').count(),sourceLinks);
  await page.getByRole('button',{name:label,exact:true}).click();
  assert.equal(await page.locator('#counter').textContent(),`${slide} / ${total}`);
 }
 await page.keyboard.press('g');
 assert.equal(await page.locator('#grid .thumb').count(),total);
 await page.locator('#grid [data-close]').click();
 await page.keyboard.press('n');
 assert.ok((await page.locator('#noteBody').textContent()).includes('Sources'));
 await page.locator('#notes [data-close]').click();
 for(let i=0;i<total;i++){
  await page.evaluate(n=>show(n),i);
  await page.waitForFunction(()=>document.getElementById('slide').naturalWidth>0);
 }
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 const report={slides:total,journey_branches:4,reference_branches:3,source_links:sourceLinks,notes:true,overview:true,all_slide_images_loaded:true,mobile_no_horizontal_overflow:true,page_or_console_errors:errors};
 fs.writeFileSync(path.join(DIR,'build/viewer-checks.json'),JSON.stringify(report,null,2));
 console.log(report);
}finally{await browser.close();}
