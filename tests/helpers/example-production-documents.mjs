import fs from 'node:fs';
import path from 'node:path';

/** Keep registered example sources alongside the JSON copied into a test project. */
export function copyExampleProductionDocuments(sourceDir, destinationDir, project, episode = 'EP01') {
  if (!project.director_plan) return;
  for (const file of [project.director_plan, episode + '-director-treatment.md', episode + '-performance.md']) {
    fs.copyFileSync(path.join(sourceDir, file), path.join(destinationDir, file));
  }
}
