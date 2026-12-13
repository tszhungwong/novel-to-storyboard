import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

export function sceneOverlay(dir, tasks) {
  const link = file => {
    const rel = path.relative(dir, file);
    return path.isAbsolute(rel) ? pathToFileURL(file).href : rel.split(path.sep).map(encodeURIComponent).join('/');
  };
  const rows = tasks.filter(t => t.task.sceneView?.blockout && t.sceneReviewSignature).map(t => ({
    title: t.task.label, guide: link(t.inputs[0].file), plate: link(t.registeredFile),
    signature: t.sceneReviewSignature, points: t.task.sceneView.blockout.points, review: t.sceneReview,
  }));
  if (!rows.length) throw Error('尚無已登記的白模機位圖');
  const data = JSON.stringify(rows).replace(/</g,'\\u003c');
  const file = path.join(dir,'overlay-'+createHash('sha256').update(data).digest('hex').slice(0,16)+'.html');
  fs.writeFileSync(file,`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>场景机位 · 白模叠图</title>
<style>
body{margin:auto;padding:18px;max-width:1080px;background:#131e24;color:#e7e5de;font:15px/1.6 system-ui,sans-serif}
h1{font-size:22px;margin:0}nav,section{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}
button,select{background:#24353c;color:inherit;padding:5px 9px;border:1px solid #4c6166;border-radius:5px;font:inherit;cursor:pointer}
[aria-pressed=true]{background:#d1a163;color:#172127}input{flex:1;accent-color:#edbd7f}
figure{margin:0;position:relative;cursor:crosshair}img{width:100%;display:block}#mask{position:absolute;inset:0;height:100%;pointer-events:none}
p{margin:6px 0}code,output{color:#fed096;overflow-wrap:anywhere}small{color:#b4c7cd;word-break:break-all}
</style><h1>场景机位 · 白模叠图</h1><nav></nav>
<section>实图<input aria-label="白模透明度" type="range" value="35" min="0" max="100">白模</section>
<figure><img id="plate" alt="机位实图"><img id="mask" alt="相机投影"></figure>
<section><select aria-label="地标"></select><button id="out">标为不可见</button>点击可见部分的中心记录坐标<output></output></section>
<p id="target"></p><p>实测　<code></code></p><p id="note"></p><small></small>
<script>
const rows=${data}, $=s=>document.querySelector(s), obs=rows.map(t=>({...t.review?.observations}));
let i=0;
const update=()=>{$('code').textContent=JSON.stringify(obs[i])};
function select(n){
  i=n;const r=rows[i];
  document.querySelectorAll('nav button').forEach((b,k)=>b.setAttribute('aria-pressed',String(k===n)));
  $('#plate').src=r.plate;$('#mask').src=r.guide;
  $('select').replaceChildren(...Object.entries(r.points).map(([k,v])=>new Option(v.name,k)));
  $('#target').textContent='白模　'+Object.values(r.points).map(v=>v.name+' '+(v.xy?v.xy.join('%, ')+'%':'不可见')).join('　');
  $('#note').textContent=r.review?.note||'待核对透视、遮挡和地标位置';
  $('small').textContent=r.signature;update()
}
rows.forEach((row,j)=>{const b=document.createElement('button');b.textContent=row.title;b.onclick=()=>select(j);$('nav').append(b)});
$('input').oninput=()=>$('#mask').style.opacity=$('input').value/100;
function point(e){const r=$('figure').getBoundingClientRect();return [Math.round((e.clientX-r.left)/r.width*100),Math.round((e.clientY-r.top)/r.height*100)]}
$('figure').onmousemove=e=>$('output').textContent=point(e).join('%, ')+'%';
$('figure').onclick=e=>{obs[i][$('select').value]=point(e);update()};
$('#out').onclick=()=>{obs[i][$('select').value]=null;update()};
select(0);$('input').oninput();
</script></html>`);
  return { file, count:rows.length };
}
