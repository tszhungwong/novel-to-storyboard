'use strict';

const path = require('node:path');

function episodeLayout(file) {
  const sourceDir = path.dirname(path.resolve(file));
  const episodeDir = path.dirname(sourceDir);
  const episodesDir = path.dirname(episodeDir);
  if (path.basename(sourceDir) !== 'source' || path.basename(episodesDir) !== 'episodes') return null;
  const sharedDir = path.join(path.dirname(episodesDir), 'shared');
  return {
    episode: path.basename(episodeDir),
    bible: path.join(sharedDir, 'bible.json'),
    sharedOut: path.join(sharedDir, 'out'),
    out: path.join(episodeDir, 'out'),
  };
}

function episodeOutputDir(source) {
  return episodeLayout(source)?.out ?? path.join(path.dirname(path.resolve(source)), 'out');
}

module.exports = { episodeLayout, episodeOutputDir };
