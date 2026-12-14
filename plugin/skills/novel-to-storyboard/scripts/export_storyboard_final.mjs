#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { eventText } from './take_review.mjs';
import { filmMarkdown } from './film_review.mjs';
import { directionMarkdown } from './action_direction.mjs';
import { sceneMarkdown } from './scene_direction.mjs';
import { directorMarkdown } from './director_supervision.mjs';

const labels = {
  zh: {
    title: '最終分鏡', model: '影片模型', aspect: '畫幅', total: '成片', shots: '逐鏡', merges: '合併生成',
    scene: '場景', generated: '生成', seconds: '秒', cuts: '組內時間', refs: '素材（依任務輸入順序）',
    optionalRefs: '選掛素材', use: '用途', ignore: '忽略', negative: '負面提示詞', prompt: '提示詞',
  },
  en: {
    title: 'Final storyboard', model: 'Video model', aspect: 'Aspect ratio', total: 'Final cut', shots: 'Shots',
    merges: 'Merged clips', scene: 'Scene', generated: 'Generation', seconds: 's', cuts: 'Clip timing',
    refs: 'Media in task input order', optionalRefs: 'Optional media', use: 'Use', ignore: 'Ignore',
    negative: 'Negative prompt', prompt: 'Prompt',
  },
};

// Use a longer fence if the prompt itself contains Markdown. Keep the entire prompt between the delimiters.
function promptBlock(value) {
  let length = 3;
  for (const match of value.matchAll(/`{3,}/gu)) length = Math.max(length, match[0].length + 1);
  const fence = '`'.repeat(length);
  return `${fence}text\n${value}\n${fence}`;
}

function formatMediaNote(label, fragment, languages) {
  const values = new Set(languages.map(language => typeof fragment === 'string' ? fragment : fragment?.[language]).filter(Boolean));
  return values.size ? `${label} ${[...values].join(' / ')}` : '';
}

export function renderStoryboardFinal(plan, language) {
  if (plan?.schemaVersion !== 1 || !Array.isArray(plan.shots) || !Array.isArray(plan.tasks) || !Array.isArray(plan.languages)) {
    throw new Error('請使用 build_storyboard.mjs 匯出的單集製作清單。');
  }
  const languages = language ? [language] : plan.languages;
  if (!languages.length || languages.some(item => !['zh', 'en'].includes(item) || !plan.languages.includes(item))) {
    throw new Error(`製作清單缺少指定語言。可用語言：${plan.languages.join(', ')}`);
  }
  const lang = labels[languages[0]];
  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  const getTask = id => {
    const task = tasks.get(id);
    if (!task) throw new Error(`製作清單缺少任務 ${id}`);
    return task;
  };
  const seconds = value => `${value} ${lang.seconds}`;
  const total = Number(plan.shots.reduce((sum, shot) => sum + shot.duration, 0).toPrecision(12));
  const sections = [`# ${plan.episode} · ${lang.title}`];
  const videoModel = plan.models?.video_tool;
  sections.push([
    videoModel && `- ${lang.model} ${videoModel}`,
    plan.aspect && `- ${lang.aspect} ${plan.aspect}`,
    `- ${lang.total} ${seconds(total)}`,
  ].filter(Boolean).join('\n'));

  if (plan.directorSupervision) sections.push(directorMarkdown(plan.directorSupervision,languages[0]));
  if (plan.filmReview) sections.push(filmMarkdown(plan.filmReview,languages[0]));
  if (plan.sceneDirection) sections.push(sceneMarkdown(plan.sceneDirection, languages[0]));
  if (plan.actionDirection) sections.push(directionMarkdown(plan.actionDirection, languages[0]));

  function addMedia(heading, inputs) {
    if (!inputs?.length) return;
    sections.push(heading, inputs.map((input, i) => {
      const media = getTask(input.taskId);
      return `${i + 1}. ` + [
        input.role, input.sourceFile || media.sourceFile || media.label || media.id,
        formatMediaNote(lang.use, input.use, languages), formatMediaNote(lang.ignore, input.ignore, languages),
      ].filter(Boolean).join(' · ');
    }).join('\n'));
  }

  function addTask(task) {
    sections.push(`#### ${task.label || task.id}`);
    if (task.model && task.model !== videoModel) sections.push(`- ${lang.model} ${task.model}`);
    addMedia(`**${lang.refs}**`, task.inputs);
    addMedia(`**${lang.optionalRefs}**`, task.optionalReferences);
    const generated = ['video_t2v', 'video_i2v', 'image', 'image_edit'].includes(task.kind);
    if (!generated) {
      if (task.instructions) sections.push(task.instructions);
      return;
    }
    for (const item of languages) {
      const prompt = task.prompts?.[item];
      if (typeof prompt !== 'string' || !prompt.length) throw new Error(`${task.id} 缺少 ${item} 提示詞。`);
      sections.push(`**${labels[item].prompt} · ${item}**`, promptBlock(prompt));
      const negative = task.negativePrompts?.[item];
      if (negative) sections.push(`**${labels[item].negative} · ${item}**`, promptBlock(negative));
    }
  }

  sections.push(`## ${lang.shots}`);
  for (const shot of plan.shots) {
    const video = getTask(shot.video);
    sections.push(`### ${shot.id}`);
    sections.push([
      shot.scene && `- ${lang.scene} ${shot.scene}`,
      `- ${lang.total} ${seconds(shot.duration)}`,
      video.kind.startsWith('video_') && `- ${lang.generated} ${seconds(video.duration)}`,
    ].filter(Boolean).join('\n'));
    for (const id of [shot.firstFrame, shot.tailFrame, ...(shot.keyframes || []).map(frame => frame.taskId)]) {
      if (!id) continue;
      const frame = getTask(id);
      if (frame.kind === 'image' || frame.kind === 'image_edit') addTask(frame);
    }
    if (shot.takeReview) {
      const notes=shot.takeReview.events.map(e=>eventText(e,languages[0]));
      for (const [a,b,gap] of shot.takeReview.before || []) notes.push(a+' → '+b+(gap?' ≥ '+gap+'s':''));
      sections.push(notes.map(s=>'- '+s.replace(/[\r\n]+/g,' ').replaceAll('<','&lt;').replaceAll('>','&gt;')).join('\n'));
    }
    addTask(video);
  }

  if (plan.merges?.length) sections.push(`## ${lang.merges}`);
  for (const group of plan.merges || []) {
    const video = getTask(group.video);
    sections.push(`### ${group.id} · ${group.from} → ${group.to}`);
    sections.push([
      `- ${lang.total} ${seconds(group.duration)}`,
      `- ${lang.generated} ${seconds(video.duration)}`,
      `- ${lang.cuts} ${group.shots.map(shot => `${shot.start}–${shot.end} ${lang.seconds} ${shot.id}`).join(' / ')}`,
    ].join('\n'));
    addTask(video);
  }
  return sections.join('\n\n') + '\n';
}

function cli() {
  const usage = '用法：node export_storyboard_final.mjs <plan.json> [--out storyboard_final.md] [--lang zh|en]';
  const [planPath, ...args] = process.argv.slice(2);
  if (planPath === '--help' && !args.length) {
    console.log(usage);
    return;
  }
  if (!planPath || planPath.startsWith('--')) throw new Error(usage);
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i], value = args[i + 1];
    if (!['--out', '--lang'].includes(flag) || !value || value.startsWith('--') || options.has(flag)) throw new Error(usage);
    options.set(flag, value);
  }
  const out = options.get('--out');
  const markdown = renderStoryboardFinal(JSON.parse(fs.readFileSync(planPath, 'utf8').replace(/^\uFEFF/u, '')), options.get('--lang'));
  if (!out) {
    process.stdout.write(markdown);
    return;
  }
  if (!path.relative(planPath, out)) throw new Error('輸出路徑不可和製作清單相同。');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, markdown, 'utf8');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    cli();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
