// node still.mjs outprefix WxH spec...   spec: film seconds, or place:N, or name={json pose}
import { createRequire } from 'module'; import fs from 'fs';
const { chromium } = createRequire('/var/home/david/.npm/_npx/9833c18b2d85bc59/node_modules/')('playwright-core');
const [,, out, wh, ...specs] = process.argv; const [w,h]=wh.split('x').map(Number);
const b = await chromium.connectOverCDP('http://localhost:9333');
const p = await b.newPage({ viewport: { width: w, height: h } });
const seen=new Set(); p.on('console', m => { const t=m.text(); if (/error|warn/i.test(m.type()) && !/404/.test(t) && !seen.has(t.slice(0,80))) { seen.add(t.slice(0,80)); console.log('[page]', t.slice(0,1500)); }});
p.on('pageerror', e => console.log('[err]', e.stack.slice(0,500)));
const t0=Date.now(); await p.goto('http://localhost:5199/?manual&scale=1');
await p.waitForFunction(()=>window.invearth,null,{timeout:15000}).catch(()=>{console.log('never started');process.exit(1)});
console.log('ready',Date.now()-t0);
for (const s of specs) {
  const r = await p.evaluate(async (s) => {
    const I=window.invearth; let name;
    if (/^[\d.]+$/.test(s)) { I.seek(Number(s)); name='t'+s; }
    else if (s.startsWith('place:')) { I.explore(); I.view.bend=1; I.arrive(I.PLACES[s.slice(6)]); name='p'+s.slice(6); }
    else { const i=s.indexOf('='); name=s.slice(0,i); const o=JSON.parse(s.slice(i+1)); I.explore(); I.view.bend=o.bend??1; I.arrive({heading:0,pitch:0,sun:[0,0],...o}); }
    const t0=performance.now(); let n=0;
    do { I.frame(1/30,{offline:true}); await new Promise(r=>setTimeout(r,10)); n++; } while ((n<8||!I.terrain.isSettled) && performance.now()-t0<14000);
    const settled=I.terrain.isSettled, ms=performance.now()-t0;
    const gl=I.renderer.getContext(), px=new Uint8Array(4); const f0=performance.now();
    for(let i=0;i<24;i++){I.frame(1/30,{offline:true}); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);}
    const fms=(performance.now()-f0)/24; I.frame(1/30,{offline:true});
    return {name,settled,settleMs:Math.round(ms),frameMs:+fms.toFixed(1),err:gl.getError(),img:I.renderer.domElement.toDataURL('image/jpeg',.93)};
  }, s).catch(e=>({name:'fail',e:e.message.slice(0,400)}));
  if (r.img) fs.writeFileSync(`${out}-${r.name}.jpg`, Buffer.from(r.img.split(',')[1],'base64')); delete r.img; console.log(JSON.stringify(r));
}
await p.close(); process.exit(0);
