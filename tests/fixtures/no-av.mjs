// Default CI permits still-image checks but rejects audio and video outputs in test processes.
import fs from 'node:fs';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const denied = what => {
  const msg='blocked by default CI: '+what;
  if (process.env.STORYBOARD_BLOCKED_MEDIA) append(process.env.STORYBOARD_BLOCKED_MEDIA,msg+'\n');
  throw Error(msg);
};
const append=fs.appendFileSync;
const dest = path => {
  if (/\.(?:mp4|mov|m4v|mkv|webm|avi|mpg|mpeg|ogv|aac|wav|ogg|opus|flac|m4a|mp3|aac|aiff?|wma|mid|pcm|mxf|m3u8|3gp|caf|ac3|m4s|ts)(?:$|[.?#])/i.test(String(path))) denied(path);
};
function wrap(obj,key,guard){
  const fn=obj[key]; if (!fn) return;
  obj[key]=function(...a){guard(...a);return fn.apply(this,a)};
}
for(const obj of [fs,fs.promises]){
  for(const name of ['writeFile','appendFile','createWriteStream','truncate','mkdtemp','copyFile','rename','cp','open']) for(const end of ['','Sync']){
    const target=['cp','copyFile','rename'].includes(name)?1:0;
    wrap(obj,name+end,(...a)=>{
      if (name==='open' && (a[1]==='r'||a[1]===0||a[1]==null)) return;
      dest(a[target]);
    });
  }
}
for (const name of ['spawn','exec','execFile','fork']) for(const end of ['','Sync']) wrap(cp,name+end,(exe,args)=>{
  if (/ffmpeg[^\\/]*?(?:\.exe)?$/i.test(String(exe))) {
    const last=args?.at(-1);
    const still=Array.isArray(args) && args.filter((_,i)=>args[i-1]==='-i');
    const version=args?.length===1 && last==='-version';
    const inspect=still?.length===1 && /\.(?:png|jpe?g|webp)$/i.test(still[0]) && last==='-' && args.at(-2)==='null' && args.includes('0:V:0');
    const images=still?.length>0 && still.every(x=>/\.(?:png|jpe?g|webp)$/i.test(x) ||
      /^color=c=0x[0-9a-f]{6}:s=\d+x\d+,format=rgb24$/i.test(x) ||
      (x==='pipe:0' && args.includes('rawvideo') && args.some(a=>/^rgba(?:64be)?$/.test(a))));
    const single=images && args.includes('-frames:v') && args[args.indexOf('-frames:v')+1]==='1';
    const raster=single && (/\.(?:png|jpe?g|webp)$/i.test(last) || (args.includes('rawvideo') &&
      args.some(a=>/^rgb(?:24|a|a64be)$/.test(a)) && (/\.rgb$/i.test(last)||last==='-'||last==='pipe:1')));
    if (!version && !inspect && !raster) denied(exe+' '+JSON.stringify(args));
  }
  if (Array.isArray(args) && args.some(x=>/(?:^|[\\/])(?:render_animatic|generate_audio|assemble_media|generate_video)\.(?:mjs|py)$/i.test(x))) denied(exe+' '+args.join(' '));
});
syncBuiltinESMExports();
