// Checks that every external link in the built site is alive.
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { parse } from 'node-html-parser';
import linkCheck from 'link-check';

const check = promisify(linkCheck);

const html = readFileSync('dist/index.html', 'utf8');
const links = [
    ...new Set(
        parse(html)
            .querySelectorAll('a[href]')
            .map(anchor => anchor.getAttribute('href') as string)
            .filter(href => /^https?:/.test(href)),
    ),
].sort();

// Some sites block non-browser clients outright, so a 403 can't be
// distinguished from a live page; report it but don't fail.
// Also, why are user agents so cursed???
const options = {
    timeout: '15s',
    retryOn429: true,
    user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const results = await Promise.all(links.map(link => check(link, options)));
const unknown = results.filter(result => result.statusCode === 403);
const dead = results.filter(result => result.status !== 'alive' && result.statusCode !== 403);

for (const result of unknown) {
    console.warn(`???? (403): ${result.link}`);
}
for (const result of dead) {
    console.error(`DEAD (${result.statusCode}): ${result.link}${result.err ? ` — ${result.err}` : ''}`);
}
console.log(`Checked ${links.length} external links: ${dead.length} dead, ${unknown.length} unknown (bot-blocked).`);
if (dead.length > 0) process.exit(1);
