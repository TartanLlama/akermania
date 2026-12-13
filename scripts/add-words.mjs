import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cspellBin = fileURLToPath(import.meta.resolve('cspell/bin.mjs'));
const cspellArgs = ['--no-progress', '--words-only', '--unique', 'content/**/*.yaml', 'content/**/*.md'];
const output = execFileSync(process.execPath, [cspellBin, ...cspellArgs], { encoding: 'utf8' });

const wordsFile = '.config/project-words.txt';
const existingWords = readFileSync(wordsFile, 'utf8')
    .split(/\r?\n/)
    .map(word => word.trim())
    .filter(Boolean);
const detectedWords = output
    .split(/\r?\n/)
    .map(word => word.trim())
    .filter(Boolean);
const words = [...new Set([...existingWords, ...detectedWords])];
const collator = new Intl.Collator('en', { sensitivity: 'base', ignorePunctuation: true });

words.sort((a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0));
writeFileSync(wordsFile, `${words.join('\n')}\n`, 'utf8');
