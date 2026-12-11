// Rip out big notes into their own files
//
// Usage: node scripts/extract-notes.mts [--dry-run]
//   --dry-run      report what would be extracted without changing anything

import fs from 'fs';
import path from 'path';
import { load } from 'js-yaml';
import slugify from 'slugify';

const minLines = 25;
const dryRun = process.argv.includes('--dry-run');

const bibliographyPath = 'content/bibliography.yaml';
const bibliography = fs.readFileSync(bibliographyPath, 'utf8');
const newline = bibliography.includes('\r\n') ? '\r\n' : '\n';
const lines = bibliography.split(/\r?\n/);

// Only touch the bibliography section
const biblioStart = lines.findIndex(l => l === 'bibliography:');
if (biblioStart === -1) throw new Error('bibliography: section not found');
const nextSection = lines.findIndex((l, i) => i > biblioStart && /^\S/.test(l));
const biblioEnd = nextSection === -1 ? lines.length : nextSection;

interface Extraction {
    title: string;
    file: string;
    start: number;
    end: number;
    keyIndent: number;
    content: string;
    lineCount: number;
}

const extractions: Extraction[] = [];
for (let i = biblioStart + 1; i < biblioEnd; i++) {
    const match = lines[i].match(/^(\s+)notes:\s*\|[+-]?\s*$/);
    if (!match) continue;
    const keyIndent = match[1].length;

    // The block is every following line that is blank or indented deeper than the key.
    let end = i;
    for (let j = i + 1; j < biblioEnd; j++) {
        if (lines[j].trim() === '') continue;
        if (lines[j].search(/\S/) <= keyIndent) break;
        end = j;
    }
    const block = lines.slice(i + 1, end + 1);
    if (block.length < minLines) continue;

    // Find the owning entry's title by scanning backwards.
    const titleLine = lines
        .slice(biblioStart, i)
        .reverse()
        .find(l => /^ {2}- title:/.test(l));
    if (!titleLine) throw new Error(`No title found for the notes block at line ${i + 1}`);
    const title = (load(titleLine.replace(/^ {2}- /, '')) as { title: string }).title;

    const indent = Math.min(...block.filter(l => l.trim()).map(l => l.search(/\S/)));
    const content =
        block
            .map(l => l.slice(indent))
            .join(newline)
            .trimEnd() + newline;
    const file = path.posix.join('content/notes', `${slugify(title, { lower: true, strict: true })}.md`);

    extractions.push({ title, file, start: i, end, keyIndent, content, lineCount: block.length });
}

if (extractions.length === 0) {
    console.log(`No inline notes blocks with >= ${minLines} lines found.`);
    process.exit(0);
}

// Apply bottom-up so earlier line numbers stay valid.
for (const ex of extractions.reverse()) {
    console.log(`${dryRun ? '[dry-run] ' : ''}${ex.title}\n  -> ${ex.file} (${ex.lineCount} lines)`);
    if (dryRun) continue;
    if (fs.existsSync(ex.file)) {
        console.log(`  !! ${ex.file} already exists, skipping`);
        continue;
    }
    fs.writeFileSync(ex.file, ex.content);
    lines.splice(ex.start, ex.end - ex.start + 1, `${' '.repeat(ex.keyIndent)}notes_file: ${ex.file}`);
}

if (!dryRun) {
    fs.writeFileSync(bibliographyPath, lines.join(newline));
    console.log('\ncontent/bibliography.yaml updated.');
}
