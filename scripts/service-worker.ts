import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

/** Writes `sw.js` after the build, with the exact files to save and a version made from their contents. */
export function serviceWorker(): AstroIntegration {
  return {
    name: 'service-worker',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const files = (await readdir(root, { recursive: true, withFileTypes: true }))
          .filter((f) => f.isFile())
          .map((f) => `${f.parentPath}/${f.name}`.slice(root.length).replace(/^\/+/, ''))
          // Challenges and the engine have caches of their own. Preview images are only for other sites.
          .filter((f) => !/^(challenges|engine|previews)\/|^(sw\.js|404\.html|CNAME)$/.test(f))
          .sort();
        const template = await readFile(new URL('./sw.template.js', import.meta.url), 'utf8');
        const hash = createHash('sha256').update(template);
        for (const file of files) hash.update(file).update(await readFile(`${root}/${file}`));
        const version = hash.digest('hex').slice(0, 12);
        const script = template.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files));
        await writeFile(`${root}/sw.js`, script);
        logger.info(`sw.js ${version} saves ${files.length} files`);
      },
    },
  };
}
