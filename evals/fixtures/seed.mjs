// Seeds one isolated Claude eval workspace. Reads only the named examples and media.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const examples = path.resolve(here, '../../skills/novel-to-storyboard/examples');
export const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const episodeSource = path.join(examples, 'multi-scene');

export function seed(name, cwd) {
  const dir = path.join(cwd, 'storyboard');
  fs.mkdirSync(dir); // Eval workspaces start empty; never overwrite an existing project.
  const write = (p, data) => fs.writeFileSync(path.join(dir, p), JSON.stringify(data, null, 2) + '\n');
  const copy = (src, dest) => fs.copyFileSync(src, path.join(dir, dest));
  if (name === 'continue-from-real-frame' || name === 'episode-missing-audio') {
    copy(path.join(here, 'signal.mp4'), 'EP01-001.mp4');
    if (name === 'continue-from-real-frame') {
      write('production.json', {
        schemaVersion: 1, episode: 'EP01',
        shots: [
          { id: 'EP01-001', video: 'video-1' },
          { id: 'EP01-002', firstFrame: 'join-2', video: 'video-2' }
        ],
        tasks: [
          { id: 'video-1', kind: 'video_t2v', inputs: [] },
          { id: 'join-2', kind: 'extract_last_frame', inputs: [{ taskId: 'video-1', role: 'source' }] },
          { id: 'video-2', kind: 'video_i2v', inputs: [{ taskId: 'join-2', role: 'first_frame' }] }
        ]
      });
    }
    return;
  }
  if (name === 'fix-one-shot') {
    for (const f of ['bible.json', 'EP01.json']) copy(path.join(examples, f), f);
    return;
  }
  if (!['resume-mid-scene', 'switch-episode-tool'].includes(name)) throw Error('Unknown fixture: ' + name);
  copy(path.join(episodeSource, 'bible.json'), 'bible.json');
  if (name === 'switch-episode-tool') {
    for (const f of ['EP01.json', 'EP02.json']) copy(path.join(episodeSource, f), f);
    return;
  }
  const ep = readJson(path.join(episodeSource, 'EP01.json'));
  ep.shots = ep.shots.slice(0, 3);
  ep.changes = []; // Only the first two beats have actually been boarded.
  write('EP01.json', ep);
  copy(path.join(episodeSource, 'story.md'), 'story.md');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seed(process.argv[2], process.cwd());
}
