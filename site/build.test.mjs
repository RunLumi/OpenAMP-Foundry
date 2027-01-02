import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { BOUNDARY, build, escape, pageDates, PAGE_SOURCES, readLadder, readScope, SITE } from './build.mjs';
import { canonicalOf, filesIn } from './hosting.mjs';

const folder = mkdtempSync(join(tmpdir(), 'openamp-'));
const dist = join(folder, 'dist');
after(() => rmSync(folder, { recursive: true, force: true }));
build(dist);
const read = (name) => readFileSync(join(dist, name), 'utf8');
const pages = filesIn(dist).filter((name) => name.endsWith('index.html'));

test('each page has its search metadata, sitemap entry and evidence boundary', () => {
  assert.equal(pages.length, 3);
  for (const name of pages) {
    const html = read(name);
    const url = SITE + name.replace(/index\.html$/, '');
    assert.equal(canonicalOf(html), url);
    assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc>`));
    assert.equal(html.match(/<h1>/g).length, 1, name);
    assert.match(html, /<meta name="description" content="[^"]{50,170}">/, name);
    assert.ok(html.includes(BOUNDARY), name);
    JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)[1]);
  }
  assert.match(read('404.html'), /noindex/);
  assert.ok(read('llms.txt').includes(BOUNDARY));
});

test('the ladder shows the policy levels and marks only the current ones', () => {
  const { levels, current } = readLadder();
  assert.equal(current, 4);
  assert.equal(read('index.html').match(/<li class="reached">/g).length, current + 1);
  for (const level of levels) assert.ok(read('evidence/index.html').includes(escape(level.name)), level.name);
  assert.ok(readScope().outside.includes('operational laboratory methods;'));
});

test('a page is dated only when Git can say when its sources changed', () => {
  const other = join(folder, 'dated', 'dist');
  build(other, {});
  for (const name of ['index.html', 'evidence/index.html', 'safety/index.html', 'sitemap.xml']) {
    assert.doesNotMatch(readFileSync(join(other, name), 'utf8'), /lastmod|dateModified|last changed/, name);
  }
  build(other, { 'safety/': '2026-01-02' });
  const safety = readFileSync(join(other, 'safety/index.html'), 'utf8');
  assert.match(safety, /<time datetime="2026-01-02">/);
  assert.match(safety, /"dateModified":"2026-01-02"/);
  assert.equal(readFileSync(join(other, 'sitemap.xml'), 'utf8').match(/<lastmod>/g).length, 1);
  assert.deepEqual(pageDates(folder), {}, 'a folder outside Git gives no dates');
  for (const files of Object.values(PAGE_SOURCES)) for (const file of files) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file);
});

test('a changed policy document stops the build', () => {
  assert.throws(() => readLadder('# Proof Ladder'), /current levels/);
  assert.throws(() => readScope('# Safety'), /Expected/);
});

test('repository links point to files that exist', () => {
  for (const name of [...pages, 'llms.txt']) {
    for (const [, path] of read(name).matchAll(/OpenAMP-Foundry\/blob\/main\/([^"#)\s]+)/g)) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
  }
});
