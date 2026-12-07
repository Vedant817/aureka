import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
const slides=[1,4,6];
const names=['Cover','Architecture','Journeys'];
const images=slides.map((n,i)=>`<img class="frame" ${i?'hidden':''} src="${path.join(dir,'renders',`Slide${n}.PNG`).replaceAll('\\','/')}" alt="${names[i]}">`).join('');
const html=`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:var(--font-sans);color:var(--foreground)}.frame{width:100%;height:auto;display:block}.frame[hidden]{display:none}.controls{display:flex;gap:8px;margin-top:10px}button{font:inherit;border:1px solid var(--border);background:var(--secondary);color:var(--foreground);border-radius:var(--radius);padding:8px 14px;cursor:pointer}button[aria-pressed=true]{background:var(--primary);color:var(--primary-foreground)}</style></head><body>${images}<div class="controls">${names.map((n,i)=>`<button aria-pressed="${i===0}" onclick="pick(${i})">${n}</button>`).join('')}</div><script>function pick(n){document.querySelectorAll('.frame').forEach((p,i)=>p.hidden=i!==n);document.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',i===n));}</script></body></html>`;
fs.writeFileSync(path.join(dir,'build/preview.html'),html);
