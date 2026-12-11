'use strict';

const path = require('node:path');
const { episodeLayout } = require('./project_layout.cjs');

function parseEpisodeName(value) {
  const match = /^(?:EP(\d+)|S(\d+)E(\d+)|第\s*(\d+)\s*集)(?:-(\d+))?/i.exec(value || '');
  if (!match) return null;
  const [, flat, season, episode, chinese, part] = match;
  return { id: match[0].toUpperCase(), number: Number(flat ?? episode ?? chinese),
    season: season == null ? null : Number(season), part: part == null ? null : Number(part),
    flatNumber: season == null ? null : Number(season + episode) };
}

function episodesConflict(a, b) {
  if (!a || !b) return false;
  if (a.part !== b.part) return true;
  if (a.season != null && b.season != null) return a.season !== b.season || a.number !== b.number;
  // A flat filename may encode the season, for example EP101.json for S1E01.
  return a.number !== b.number && a.flatNumber !== b.number && b.flatNumber !== a.number;
}

function classifyProjectFile(file) {
  const base = path.basename(file);
  if (base === 'bible.json') return 'bible';
  if (base === 'series.json') return 'series';
  const stem = path.parse(base).name;
  const groupedId = episodeLayout(file)?.episode;
  if (!parseEpisodeName(stem) && !(groupedId && (stem === groupedId || stem.startsWith(groupedId + '-')))) return null;
  if (/-script\.md$/i.test(base)) return 'script';
  if (/-workbench\.json$/i.test(base)) return 'workbench';
  if (/-(?:director-treatment|production)\.json$/i.test(base)) return null;
  return /\.json$/i.test(base) ? 'episode' : null;
}

module.exports = { parseEpisodeName, episodesConflict, classifyProjectFile };
