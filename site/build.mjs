#!/usr/bin/env node
// Build the public site: node site/build.mjs [output]
// The proof ladder and safety scope are read from their policy documents, so the
// site cannot claim more than docs/evidence/PROOF_LADDER.md and SAFETY.md allow.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
export const SITE = JSON.parse(read('hosting.json')).official;
const BASE = new URL(SITE).pathname;
const REPO = 'https://github.com/RunLumi/OpenAMP-Foundry';
const NAME = 'OpenAMP Foundry';
export const BOUNDARY = 'OpenAMP outputs are computational evidence and review aids. They are not biological proof, clinical advice or laboratory instructions.';

export const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inline = (text) => escape(text).replace(/`([^`]+)`/g, '<code>$1</code>');
const bullets = (text) => [...text.matchAll(/^- (.+)$/gm)].map((match) => match[1]);
const between = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Expected "${start}" before "${end}"`);
  return text.slice(from + start.length, to);
};

/** Levels with their evidence, allowed claim and limits, plus the current ceiling. */
export function readLadder(source = read('docs/evidence/PROOF_LADDER.md')) {
  const range = /Most repository outputs are currently Levels (\d+)–(\d+)\./.exec(source);
  if (!range) throw new Error('PROOF_LADDER.md no longer states the current levels');
  const levels = source.split(/^## Level /m).slice(1).map((section) => {
    const [, number, name] = /^(\d+) — (.+)$/m.exec(section);
    const part = (heading) => (section.split(`### ${heading}\n`)[1] ?? '').split(/\n##/)[0].trim();
    return { number: Number(number), name, evidence: part('Evidence'), allowed: part('Allowed claim'), limit: part('Not allowed') };
  });
  if (levels.length !== 11 || levels.some((level, i) => level.number !== i || !level.evidence || !level.allowed || !level.limit)) throw new Error('PROOF_LADDER.md no longer has 11 complete levels');
  return { levels, current: Number(range[2]), shortcuts: [...between(source, '## Forbidden shortcuts', '## Evidence downgrade rules').matchAll(/^Do not .+$/gm)].map((match) => match[0]) };
}

export function readScope(source = read('SAFETY.md')) {
  const scope = {
    inside: bullets(between(source, 'OpenAMP is in scope for:', 'OpenAMP is out of scope for:')),
    outside: bullets(between(source, 'OpenAMP is out of scope for:', '## Safety defaults')),
    defaults: bullets(between(source, '## Safety defaults', '## Disallowed contributions')),
    rejected: bullets(between(source, '## Disallowed contributions', '## Safety-sensitive changes')),
  };
  if (Object.values(scope).some((items) => !items.length)) throw new Error('SAFETY.md scope lists are missing');
  return scope;
}

/**
 * What each page's text comes from: its own blocks in this file and the policy
 * document it reads. The shared header and footer are left out.
 */
export const PAGE_SOURCES = {
  '': { code: ['const CHECKS', 'function homePage'], document: 'docs/evidence/PROOF_LADDER.md' },
  'evidence/': { code: ['function evidencePage'], document: 'docs/evidence/PROOF_LADDER.md' },
  'safety/': { code: ['function safetyPage'], document: 'SAFETY.md' },
};

/**
 * The day each page's sources last changed, from Git. A shallow clone or a
 * missing Git gives no date, so a page never claims one that cannot be checked.
 */
export function pageDates(cwd = root) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const lastChange = (...range) => git('log', '-1', '--no-patch', '--format=%cs', ...range);
  try {
    if (git('rev-parse', '--is-shallow-repository') !== 'false') return {};
    return Object.fromEntries(Object.entries(PAGE_SOURCES).map(([path, { code, document }]) => {
      // Each block runs from its first line to the next line that closes it.
      const blocks = code.map((start) => `-L/^${start}/,/^[]}]/:site/build.mjs`);
      return [path, [lastChange(...blocks), lastChange('--', document)].sort().at(-1)];
    }));
  } catch {
    return {};
  }
}

const list = (items) => `<ul>${items.map((item) => `<li>${inline(item.replace(/[;.]$/, ''))}</li>`).join('')}</ul>`;
const block = (text) => (bullets(text).length ? list(bullets(text)) : text.split(/\n\n+/).map((p) => `<p>${inline(p.replace(/^> /gm, '').replace(/\n/g, ' '))}</p>`).join(''));

function layout({ path, title, description, body, data, updated, noindex = false }) {
  const url = SITE + path;
  const link = (target, label) => `<a href="${BASE}${target}"${target === path ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${NAME}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}share.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`}
<meta name="theme-color" content="#f7c843">
<link rel="icon" href="${BASE}icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${BASE}style.css">
${data ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data, ...(updated && data['@type'] !== 'SoftwareSourceCode' && { dateModified: updated }) }).replaceAll('<', '\\u003c')}</script>` : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="wrap"><a class="brand" href="${BASE}">${NAME}</a><nav aria-label="Main">${link('evidence/', 'Evidence levels')}${link('safety/', 'Safety')}<a href="${REPO}">GitHub</a></nav></header>
<main id="main">
${body}
</main>
<footer><div class="wrap"><p>${BOUNDARY}</p>${updated ? `<p>Page last changed <time datetime="${updated}">${updated}</time>.</p>` : ''}<p class="links"><a href="${REPO}/blob/main/RESPONSIBLE_USE.md">Responsible use</a> <a href="${REPO}/blob/main/CONTRIBUTING.md">How to contribute</a> <a href="${REPO}/blob/main/CITATION.cff">Cite this project</a> <a href="${BASE}llms.txt">Text for AI tools</a> <a href="https://runlumi.app/">RunLumi</a></p></div></footer>
</body>
</html>
`;
}

const CHECKS = [
  ['Valid input', 'Sequences that cannot be parsed, and obvious duplicates, are dealt with first.'],
  ['Transparent scores', 'Activity-likeness, safety risk and feasibility come from simple baselines you can read.'],
  ['Novelty', 'Each candidate is compared with known reference peptides.'],
  ['Certificate', 'A JSON record keeps the inputs, scores, failure modes and unsupported claims together.'],
  ['Human review', 'Qualified people decide whether anything goes further.'],
];

function homePage({ levels, current }, updated) {
  const rungs = [...levels].reverse().map((level) => `<li class="${level.number <= current ? 'reached' : ''}"><a href="${BASE}evidence/#level-${level.number}"><b>${level.number}</b><span>${escape(level.name)}</span></a></li>`).join('');
  return layout({
    updated,
    path: '',
    title: `${NAME}: check antimicrobial peptide candidates before the lab`,
    description: 'Open-source Python tools that rank antimicrobial peptide candidates, record the evidence and its limits, and prepare them for qualified expert review.',
    data: {
      '@type': 'SoftwareSourceCode', '@id': SITE, url: SITE, name: NAME, codeRepository: REPO, programmingLanguage: 'Python', license: 'https://www.apache.org/licenses/LICENSE-2.0',
      description: `Dry-lab ranking and evidence records for antimicrobial peptide candidates. ${BOUNDARY}`,
    },
    body: `<section class="hero"><div class="wrap">
<div><h1>Check antimicrobial peptide candidates before the lab</h1>
<p class="lead">${NAME} is open-source Python software. It ranks peptide candidates, records why each one ranked where it did, and lists what the computer cannot know.</p>
<p class="actions"><a class="button" href="#run">Run the demo</a><a href="${BASE}evidence/">Read the evidence levels</a></p></div>
<div class="ladder"><h2>Most outputs today stop at level ${current}</h2><ol reversed start="${levels.length - 1}">${rungs}</ol></div>
</div></section>
<section class="plain"><div class="wrap two"><h2>Computers can rank a candidate. They cannot show that it works.</h2>
<div><p>AI can propose peptides quickly. Laboratory time is limited, so choosing what to test is the hard part.</p>
<p>${NAME} makes that choice repeatable and open to criticism. Laboratory assays are still required before anyone can claim activity.</p></div></div></section>
<section class="checks"><div class="wrap"><h2>What happens to each candidate</h2><ol>${CHECKS.map(([name, text]) => `<li><h3>${name}</h3><p>${text}</p></li>`).join('')}</ol></div></section>
<section class="run" id="run"><div class="wrap two"><div><h2>Run the demo on your computer</h2><p>You need Python 3.11 or later. The demo uses toy data and downloads no biological datasets.</p><p><a href="${REPO}/blob/main/docs/getting-started/FIRST_RUN_WALKTHROUGH.md">Follow the first-run guide</a></p></div>
<pre tabindex="0" aria-label="Commands to run the demo"><code>git clone ${REPO}.git
cd OpenAMP-Foundry
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
make demo</code></pre></div></section>
<section class="plain"><div class="wrap two"><h2>Read by role</h2><ul class="roles">
<li><a href="${REPO}/blob/main/docs/review/WET_LAB_HANDOFF.md">Laboratory and domain experts</a></li>
<li><a href="${REPO}/blob/main/docs/evidence/METRICS_CURRENT.md">Computational scientists: current metrics and known weaknesses</a></li>
<li><a href="${REPO}/blob/main/docs/trust/TRUST_CENTER.md">Safety reviewers</a></li>
<li><a href="${REPO}/blob/main/AGENTS.md">AI agents</a></li></ul></div></section>`,
  });
}

function evidencePage({ levels, current, shortcuts }, updated) {
  return layout({
    updated,
    path: 'evidence/',
    title: `Evidence levels for peptide candidates | ${NAME}`,
    description: 'Eleven levels, from a valid sequence to clinical relevance, with the evidence each one needs, the claim it allows and the claim it does not.',
    data: { '@type': 'TechArticle', '@id': `${SITE}evidence/`, url: `${SITE}evidence/`, headline: 'Evidence levels for peptide candidates', isPartOf: { '@id': SITE }, inLanguage: 'en' },
    body: `<section class="head"><div class="wrap"><h1>A claim may not be stronger than its evidence</h1><p class="lead">Most outputs of this project are at levels 0 to ${current}. Nothing made only on a computer may be described as level 6 or higher.</p></div></section>
<section><div class="wrap levels">${levels.map((level) => `<article id="level-${level.number}" class="${level.number <= current ? 'reached' : ''}"><h2><b>${level.number}</b> ${escape(level.name)}</h2><div><h3>Evidence needed</h3>${block(level.evidence)}</div><div><h3>You may say</h3>${block(level.allowed)}<h3>Limit</h3>${block(level.limit)}</div></article>`).join('\n')}</div></section>
<section class="plain"><div class="wrap two"><h2>Shortcuts the project forbids</h2><div>${list(shortcuts)}<p><a href="${REPO}/blob/main/docs/evidence/PROOF_LADDER.md">Read the full policy</a></p></div></div></section>`,
  });
}

function safetyPage(scope, updated) {
  const group = (title, items) => `<div><h2>${title}</h2>${list(items)}</div>`;
  return layout({
    updated,
    path: 'safety/',
    title: `Safety scope and release rules | ${NAME}`,
    description: 'What OpenAMP Foundry does and refuses to do: no laboratory methods, no medical use, and no release of unscreened peptide candidate lists.',
    data: { '@type': 'WebPage', '@id': `${SITE}safety/`, url: `${SITE}safety/`, name: 'Safety scope and release rules', isPartOf: { '@id': SITE }, inLanguage: 'en' },
    body: `<section class="head"><div class="wrap"><h1>What this project will and will not do</h1><p class="lead">It helps qualified people review computational evidence. It must not become a guide to unsupervised biological work.</p></div></section>
<section class="plain"><div class="wrap scope">${group('In scope', scope.inside)}${group('Out of scope', scope.outside)}${group('Safe by default', scope.defaults)}${group('Contributions that may be rejected', scope.rejected)}</div></section>
<section class="checks"><div class="wrap two"><h2>Report a safety concern</h2><p><a href="${REPO}/blob/main/SECURITY.md">Follow the reporting steps on GitHub</a></p></div></section>`,
  });
}

export function build(output, dates = pageDates()) {
  const ladder = readLadder();
  const pages = {
    'index.html': homePage(ladder, dates['']),
    'evidence/index.html': evidencePage(ladder, dates['evidence/']),
    'safety/index.html': safetyPage(readScope(), dates['safety/']),
  };
  const paths = Object.keys(pages).map((name) => name.replace(/index\.html$/, ''));
  const files = {
    ...pages,
    '404.html': layout({ path: '404.html', title: `Page not found | ${NAME}`, description: 'This page does not exist.', noindex: true, body: `<section class="head"><div class="wrap"><h1>This page does not exist</h1><p class="lead"><a href="${BASE}">Go to the ${NAME} home page</a></p></div></section>` }),
    'llms.txt': `# ${NAME}\n\n> Open-source Python software that ranks antimicrobial peptide candidates and records the evidence. ${BOUNDARY}\n\n- [Overview](${SITE})\n- [Evidence levels](${SITE}evidence/): most outputs are at levels 0 to ${ladder.current}\n- [Safety scope](${SITE}safety/)\n- [Agent guide](${REPO}/blob/main/AGENTS.md)\n- [Current metrics and known weaknesses](${REPO}/blob/main/docs/evidence/METRICS_CURRENT.md)\n- [Source code](${REPO})\n`,
    'robots.txt': `User-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`,
    'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((path) => `<url><loc>${SITE}${path}</loc>${dates[path] ? `<lastmod>${dates[path]}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`,
  };
  const target = resolve(output);
  if (basename(target) !== 'dist') throw new Error('The output folder must be named dist');
  rmSync(target, { recursive: true, force: true });
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(target, name)), { recursive: true });
    writeFileSync(join(target, name), text);
  }
  for (const name of readdirSync(join(here, 'public'))) copyFileSync(join(here, 'public', name), join(target, name));
  return paths.length;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(`Built ${build(process.argv[2] ?? join(here, 'dist'))} pages`);
