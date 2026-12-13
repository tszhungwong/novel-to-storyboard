import { renderBlockout } from './scene_blockout.mjs';
const [model,layout]=process.argv.slice(2);
if(!model || !layout) throw Error('render_scene_blockout.mjs model.json layout.png');
console.log(JSON.stringify(renderBlockout(model,layout)));
