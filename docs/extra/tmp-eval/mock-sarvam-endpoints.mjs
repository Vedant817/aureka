import http from 'node:http';
import { encodeWav } from '/workspace/aureka-hackathon/eval/lib/telephony.mjs';
const s = new Float32Array(16000); for (let i=0;i<s.length;i++) s[i]=0.3*Math.sin(i*0.1);
const wav = encodeWav(s,16000).toString('base64');
http.createServer((q,r)=>{ let b=[]; q.on('data',d=>b.push(d)); q.on('end',()=>{
 if(q.url.includes('text-to-speech')){ setTimeout(()=>{r.setHeader('content-type','application/json'); r.end(JSON.stringify({audios:[wav]}));},40);}
 else if(q.url.includes('speech-to-text')){ setTimeout(()=>{r.setHeader('content-type','application/json'); r.end(JSON.stringify({transcript:'मेरी EMI कब due है'}));},60);}
 else { r.setHeader('content-type','text/event-stream'); const parts=['{"intent":"emi','_due","slots":{},"confidence":0.9,"lang":"hi-IN"}'];
  setTimeout(()=>{ r.write('data: '+JSON.stringify({choices:[{delta:{content:parts[0]}}]})+'\n\n'); setTimeout(()=>{r.write('data: '+JSON.stringify({choices:[{delta:{content:parts[1]}}]})+'\n\ndata: [DONE]\n\n'); r.end();},30);},50);}
 });}).listen(8765);
