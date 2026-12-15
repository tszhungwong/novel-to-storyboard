// Conservative horizontal separation of two tagged sets of white-model faces.
// A small lower bound is inconclusive. It never proves a pose or a sight line.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

export function landmarkDistance(model, from, to) {
  if (!Array.isArray(model?.faces) || !from || !to || from === to) throw Error('請指定白模及兩個不同的表面標籤');
  function bounds(tag) {
    const min = [Infinity,Infinity], max = [-Infinity,-Infinity];
    for (const face of model.faces) {
      if (face?.[2] !== tag) continue;
      if (!Array.isArray(face[0]) || face[0].length < 3) throw Error('表面資料不完整 '+tag);
      for (const point of face[0]) {
        if (!Array.isArray(point) || !point.slice(0,2).every(Number.isFinite) || point.length < 2) throw Error('座標無效 '+tag);
        for (const axis of [0,1]) {
          min[axis] = Math.min(min[axis],point[axis]);
          max[axis] = Math.max(max[axis],point[axis]);
        }
      }
    }
    if (!Number.isFinite(min[0])) throw Error('找不到白模表面標籤 '+tag);
    return {tag,min,max};
  }
  const a = bounds(from), b = bounds(to);
  const gap = [0,1].map(i=>Math.max(0,a.min[i]-b.max[i],b.min[i]-a.max[i]));
  return {from:a,to:b,gap,minimumXY:Math.hypot(...gap),unit:'model',
    note:'平面外接矩形距離下限。零不代表可接觸，仍需核對當前版本、站位、尺度及遮擋。'};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [file,a,b] = process.argv.slice(2);
    if (!file || !a || !b) throw Error('用法：node landmark_distance.mjs model.json <標籤一> <標籤二>');
    console.log(JSON.stringify(landmarkDistance(JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')),a,b),null,2));
  } catch (e) { console.error(e.message); process.exitCode=1; }
}
