import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { sceneGridPng } from './scene_grid.mjs';

const { sin, cos, tan, atan2, PI, round, abs, min, max, ceil, floor } = Math, deg = PI / 180;
const digest = input => createHash('sha256').update(input).digest('hex');
const vector = (v,n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const load = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));

// Coordinates use plan X right, Y down, Z up. Clip in camera space and
// interpolate inverse depth so overlapping faces obey the same visibility test.
function render({width:W,height:H,faces:polys}, {label,eye:[x,y,z],lookXY:[tx,ty],fov,pitch}) {
 const ss=2,w=W*ss,h=H*ss;
 let a=atan2(ty-y,tx-x),p=pitch*deg,F=w/2/tan(fov*deg/2);
 const transform=([X,Y,Z])=>{
  let along=(X-x)*cos(a)+(Y-y)*sin(a);
  return [-(X-x)*sin(a)+(Y-y)*cos(a),(Z-z)*cos(p)-along*sin(p),along*cos(p)+(Z-z)*sin(p)];
 };
 const proj=([u,v,d])=>[w/2+F*u/d,h/2-F*v/d,1/d];
 let depth=new Float32Array(w*h),idMap=new Uint16Array(w*h),buf=Buffer.alloc(w*h*3),ids=['sky'];
 for(let j=0;j<h;j++){
  let b=round(22*min(1,abs(j-h/2-F*tan(p))/h*1.8));
  buf.fill(Buffer.from([232-b*2,241-b,245-b]),j*w*3,(j+1)*w*3)
 }
 function tri(A,B,C,col,key){
  let [ax,ay,az]=A,[bx,by,bz]=B,[cx,cy,cz]=C;
  let det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
  if(abs(det)<1e-7)return;
  let x0=max(0,ceil(min(ax,bx,cx))),x1=min(w-1,floor(max(ax,bx,cx))),y0=max(0,ceil(min(ay,by,cy))),y1=min(h-1,floor(max(ay,by,cy)));
  for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
   let l=((by-cy)*(i-cx)+(cx-bx)*(j-cy))/det,m=((cy-ay)*(i-cx)+(ax-cx)*(j-cy))/det,n=1-l-m;
   if(min(l,m,n)<-1e-8)continue;
   let k=j*w+i,d=l*az+m*bz+n*cz;
   if(d<depth[k])continue;
   depth[k]=d;idMap[k]=key;
   buf[k*3]=col[0];buf[k*3+1]=col[1];buf[k*3+2]=col[2]
  }
 }
 for(const [pts,col,id] of polys){
  let v=pts.map(transform),cl=[];
  for(let i=0;i<v.length;i++){
   let A=v[i],B=v[(i+1)%v.length];
   if(A[2]>=1)cl.push(A);
   if((A[2]>=1)!=(B[2]>=1))cl.push(A.map((t,k)=>t+(B[k]-t)*(1-A[2])/(B[2]-A[2])))
  }
  if(!ids.includes(id))ids.push(id);
  let s=cl.map(proj);
  for(let i=2;i<s.length;i++)tri(s[0],s[i-1],s[i],col,ids.indexOf(id))
 }
 let ranges=Object.create(null);
 for(let k=0;k<w*h;k++){
  let tag=ids[idMap[k]],i=k%w,j=floor(k/w);
  let r=ranges[tag]??=[w,h,0,0,0];
  r[0]=min(r[0],i);r[1]=min(r[1],j);r[2]=max(r[2],i);r[3]=max(r[3],j);r[4]++
 }
 for(let key in ranges)ranges[key]=ranges[key].map((v,j)=>round(v/(j===4?ss*ss:ss)));
 // Box-filter four subpixels into a single RGB sample.
 const pixels=Buffer.alloc(W*H*3);
 for(let j=0;j<H;j++) for(let i=0;i<W;i++) for(let channel=0;channel<3;channel++){
  const a=(j*2*w+i*2)*3+channel,b=a+w*3;
  pixels[(j*W+i)*3+channel]=round((buf[a]+buf[a+3]+buf[b]+buf[b+3])/4);
 }
 return {png:sceneGridPng(pixels,W,H),info:{label,eye:[x,y,z],lookXY:[tx,ty],fov,pitch,bearing:round(a/deg*10)/10,ranges}};
}

function readModel(file,layout) {
  const model=load(file);
  if(model.schema!==1 || model.layoutDigest!==digest(fs.readFileSync(layout))) throw Error('俯視圖已變更，請重新校準白模');
  if(![model.width,model.height].every(n=>Number.isInteger(n)&&n>=16&&n<=2048)) throw Error('白模尺寸無效');
  if(!Number.isFinite(model.tolerance)||model.tolerance<=0||model.tolerance>10) throw Error('請指定白模容差（百分點）');
  if(!Array.isArray(model.cameras)||model.cameras.length!==9||model.cameras.some(c=>
    !c?.label || !vector(c.eye,3)||!vector(c.lookXY,2)||c.eye.slice(0,2).every((x,i)=>x===c.lookXY[i])||
    !Number.isFinite(c.fov)||c.fov<=0||c.fov>=175||!Number.isFinite(c.pitch)||abs(c.pitch)>=90)) throw Error('請指定九個有效白模相機');
  if(!Array.isArray(model.faces)||!model.faces.length||model.faces.length>30000||model.faces.some(f=>
    !Array.isArray(f)||!Array.isArray(f[0])||f[0].length<3||f[0].some(p=>!vector(p,3))||
    !vector(f[1],3)||typeof f[2]!=='string')) throw Error('白模幾何無效');
  const ids=new Set(model.faces.map(f=>f[2]));
  if(!model.landmarks || !Object.keys(model.landmarks).length || Object.keys(model.landmarks).some(k=>!ids.has(k)||k==='sky')) throw Error('請指定白模固定地標');
  return model;
}

function viewSpec(model,index) {
  const {png,info}=render(model,model.cameras[index]);
  const points=Object.fromEntries(Object.entries(model.landmarks).map(([key,name])=>{
    const r=info.ranges[key];
    return [key,{name,xy:r?[round((r[0]+r[2])*50/model.width),round((r[1]+r[3])*50/model.height)]:null}];
  }));
  if(!Object.values(points).some(p=>p.xy)) throw Error('白模機位缺少可見地標 '+(index+1));
  return {png,view:{cell:index+1,camera:model.cameras[index],guideDigest:digest(png),points}};
}

export function renderBlockout(file,layout){
  const model=readModel(file,layout);
  const outputs = ['projection.json',...model.cameras.map((_,i)=>'view-'+(i+1)+'.png')];
  if (outputs.some(n => [path.resolve(file),path.resolve(layout)].includes(path.resolve(path.dirname(file),n))))
    throw Error('請勿讓白模輸出覆蓋模型或俯視圖');
  const frames=model.cameras.map((_,i)=>viewSpec(model,i));
  for(const [i,{png}] of frames.entries()) fs.writeFileSync(path.join(path.dirname(file),'view-'+(i+1)+'.png'),png);
  const manifest={modelDigest:digest(fs.readFileSync(file)),layoutDigest:model.layoutDigest,views:frames.map(f=>f.view)};
  fs.writeFileSync(path.join(path.dirname(file),'projection.json'),JSON.stringify(manifest,null,2)+'\n');
  return manifest;
}

export function verifyBlockout(file,layout,aspect){
  const model=readModel(file,layout),dir=path.dirname(file),manifest=load(path.join(dir,'projection.json'));
  const [a,b]=aspect.split(':').map(Number);
  if(model.width*b!==model.height*a) throw Error('白模畫幅與機位不符');
  if(manifest.modelDigest!==digest(fs.readFileSync(file)) || manifest.layoutDigest!==model.layoutDigest || manifest.views?.length!==9)
    throw Error('請用目前的俯視圖與模型重算九格白模');
  return model.cameras.map((cam,i)=>{
    const spec=manifest.views[i], guide=path.join(dir,'view-'+(i+1)+'.png');
    if(spec.cell!==i+1 || JSON.stringify(cam)!==JSON.stringify(spec.camera) || digest(fs.readFileSync(guide))!==spec.guideDigest ||
      !spec.points || Object.keys(model.landmarks).some(k=>!Object.prototype.hasOwnProperty.call(spec.points,k))) throw Error('白模取景已變更 '+(i+1));
    // The manifest alone cannot establish that the frame came from this camera.
    const expected = viewSpec(model,i).view;
    if (JSON.stringify(expected)!==JSON.stringify(spec)) throw Error('白模幾何與投影不符 '+(i+1));
    return {guide,check:{...spec,modelDigest:manifest.modelDigest,layoutDigest:model.layoutDigest,tolerance:model.tolerance}};
  });
}

export function checkObservations(spec,observed) {
  if(!observed || Object.keys(observed).length !== Object.keys(spec.points).length || typeof observed!=='object' || Array.isArray(observed)) throw Error('請附實圖地標的觀測百分比 JSON');
  for(const [id,{name,xy}] of Object.entries(spec.points)){
    const point=Object.prototype.hasOwnProperty.call(observed,id) ? observed[id] : undefined;
    if(xy===null ? point!==null : !vector(point,2)||point.some((v,i)=>v<0||v>100||abs(v-xy[i])>spec.tolerance))
      throw Error('機位地標偏離白模或可見性不符：'+name);
  }
}
