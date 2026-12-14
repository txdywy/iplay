import { readFile } from 'node:fs/promises';

// Inspect the styles actually imported into the build, excluding Tailwind and
// the generated output. Keep source selectors intact for the contract tests.
const entry = new URL('../../css/input.css', import.meta.url);
const input = await readFile(entry, 'utf8');
const modules = [...input.matchAll(/^@import "(\.\/[^"]+\.css)";/gm)];
const contents = await Promise.all(modules.map(([, path]) => readFile(new URL(path, entry), 'utf8')));
export const styles = [...contents, input].join('\n');
