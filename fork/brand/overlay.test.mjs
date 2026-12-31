import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from '../scripts/lib/paths.mjs';
import {
  NOTICES_FILE,
  applyCodeOverlay,
  buildOverlayFiles,
  countOccurrences,
  getPath,
  loadBrand,
  overlayLocale,
  overlayNotices,
  readJson,
  render,
  renderNoticeSections,
} from './overlay.js';

const brand = {
  displayName: 'Boron',
  repoUrl: 'https://example.com/repo',
  privacyUrl: 'https://example.com/privacy',
  termsUrl: 'https://example.com/terms',
};

const strings = {
  rename: {
    'a.title': {en: 'Welcome to PocketPal'},
    'a.list': {en: ['Pocket Pal AI helps', 'other']},
    'b.pun': {en: 'Your pal is ready', dropLocales: ['es']},
  },
  rewrite: {'a.support': {en: 'Support PocketPal AI', text: '{{displayName}} is a fork.'}},
  keep: {'c.plus': {en: 'PocketPal Plus', reason: 'never shown'}},
};

const en = {
  a: {title: 'Welcome to PocketPal', support: 'Support PocketPal AI', list: ['Pocket Pal AI helps', 'other']},
  b: {pun: 'Your pal is ready'},
  c: {plus: 'PocketPal Plus'},
};

function tempRepo(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'phoneagent-overlay-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), {recursive: true});
    writeFileSync(join(root, file), content);
  }
  return root;
}

test('render fills brand variables and rejects unknown ones', () => {
  assert.equal(render('{{displayName}} at {{repoUrl}}', brand), 'Boron at https://example.com/repo');
  assert.throws(() => render('{{nope}}', brand), /Unknown template variable \{\{nope\}\}/);
});

test('overlayLocale renames, rewrites, and keeps in English without mutating input', () => {
  const before = JSON.stringify(en);
  const result = overlayLocale('en', en, strings, brand);
  assert.equal(JSON.stringify(en), before);
  assert.equal(result.a.title, 'Welcome to Boron');
  assert.deepEqual(result.a.list, ['Boron helps', 'other']);
  assert.equal(result.a.support, 'Boron is a fork.');
  assert.equal(result.b.pun, 'Your pal is ready');
  assert.equal(result.c.plus, 'PocketPal Plus');
});

test('overlayLocale drops listed locales, deletes rewrites, and renames any spelling', () => {
  const es = {a: {title: 'Bienvenido a pocketpal', support: 'Apoya PocketPal'}, b: {pun: 'Tu PocketPal'}};
  const result = overlayLocale('es', es, strings, brand);
  assert.equal(result.a.title, 'Bienvenido a Boron');
  assert.equal(getPath(result, 'a.support'), undefined);
  assert.equal(getPath(result, 'b.pun'), undefined);
});

test('overlayLocale leaves locales without the keys unchanged', () => {
  assert.deepEqual(overlayLocale('fr', {}, strings, brand), {});
});

test('overlayNotices puts fork sections first', () => {
  assert.deepEqual(overlayNotices(['upstream'], ['fork-a', 'fork-b']), ['fork-a', 'fork-b', 'upstream']);
});

test('loadBrand rejects values that are unsafe in JS string literals', t => {
  const root = tempRepo(t, {'brand/brand.json': JSON.stringify({...brand, displayName: "Bad'Name"})});
  assert.throws(() => loadBrand(root), /displayName must use only/);
});

test('renderNoticeSections renders sorted .md files and expands includes', t => {
  const root = tempRepo(t, {
    'LICENSE': 'MIT text\n',
    'fork/licenses/10-b.md': '# {{displayName}} B\n\n{{include:LICENSE}}\n',
    'fork/licenses/00-a.md': '# A\n',
    'fork/licenses/notes.txt': 'ignored',
  });
  assert.deepEqual(renderNoticeSections(root, brand), ['# A', '# Boron B\n\nMIT text']);
});

test('renderNoticeSections refuses includes outside the repository', t => {
  const root = tempRepo(t, {'fork/licenses/00-a.md': '{{include:../outside.txt}}'});
  assert.throws(() => renderNoticeSections(root, brand), /outside the repository/);
});

test('applyCodeOverlay replaces exact literals and checks counts', () => {
  const code = {replace: [{file: 'src/x.ts', from: "'PocketPal AI'", to: "'{{displayName}}'", count: 1}], keep: []};
  assert.equal(applyCodeOverlay('src/x.ts', "const a = 'PocketPal AI';", code, brand), "const a = 'Boron';");
  assert.equal(applyCodeOverlay('src/y.ts', "'PocketPal AI'", code, brand), "'PocketPal AI'");
  assert.throws(() => applyCodeOverlay('src/x.ts', 'nothing', code, brand), /expected 1 occurrence/);
});

test('the real code overlay replaces the App Info heading and links', () => {
  const realBrand = loadBrand(forkDir);
  const code = readJson(join(forkDir, 'brand', 'code.json'));
  const file = 'src/screens/AboutScreen/AboutScreen.tsx';
  const result = applyCodeOverlay(file, readFileSync(join(repoRoot, file), 'utf8'), code, realBrand);
  assert.ok(!result.includes('PocketPal AI'));
  assert.ok(!result.includes('pocketpal.dev'));
  assert.ok(result.includes(realBrand.displayName));
  assert.ok(result.includes(`'${realBrand.privacyUrl}'`));
  assert.ok(result.includes(`'${realBrand.termsUrl}'`));
});

test('the real code overlay applies to every file in code.json', () => {
  const realBrand = loadBrand(forkDir);
  const code = readJson(join(forkDir, 'brand', 'code.json'));
  const files = [...new Set(code.replace.map(entry => entry.file))];
  assert.ok(files.length >= 4, 'code.json replaces text in several files');
  for (const file of files) {
    const source = readFileSync(join(repoRoot, file), 'utf8');
    const result = applyCodeOverlay(file, source, code, realBrand);
    assert.notEqual(result, source, file);
    for (const entry of code.replace.filter(item => item.file === file)) {
      assert.ok(!result.includes(entry.from), `${file} still holds ${entry.from}`);
      assert.ok(result.includes(render(entry.to, realBrand)), `${file} lacks the text for ${entry.from}`);
    }
  }
});

test('the search disclosure says where keys are stored and what Clear Key and Revoke do', () => {
  const realBrand = loadBrand(forkDir);
  const name = realBrand.displayName;
  const key = 'settings.internetSearch.description';
  const files = buildOverlayFiles(repoRoot);
  const en = getPath(JSON.parse(files.get('src/locales/en.json')), key);
  assert.equal(
    en,
    'Let Pals search the web with their own tools. Bring your own API key. ' +
      `${name} stores each key on this device and sends it only to the provider it belongs to. ` +
      `The maintainer of ${name} never receives your keys or queries. ` +
      'Clear Key removes a stored key; Revoke only turns search off.',
  );
  assert.ok(!/never holds your keys/i.test(en));
  // es is a registered locale with a real upstream translation of the text; de is not registered.
  const upstreamEs = getPath(readJson(join(repoRoot, 'src', 'locales', 'es.json')), key);
  assert.equal(typeof upstreamEs, 'string');
  assert.ok(upstreamEs.length > 0);
  assert.equal(getPath(JSON.parse(files.get('src/locales/es.json')), key), undefined);
  const de = JSON.parse(files.get('src/locales/de.json'));
  assert.equal(getPath(de, key), undefined);
});

test('buildOverlayFiles overlays every locale and the notices', () => {
  const realBrand = loadBrand(forkDir);
  const files = buildOverlayFiles(repoRoot);
  const enResult = JSON.parse(files.get('src/locales/en.json'));
  assert.equal(enResult.onboarding.screen1.eyebrow, `Welcome to ${realBrand.displayName}`);
  const esResult = JSON.parse(files.get('src/locales/es.json'));
  assert.equal(getPath(esResult, 'components.chatEmptyPlaceholder.gettingReadyDescription'), undefined);
  const notices = JSON.parse(files.get(NOTICES_FILE));
  const upstream = readJson(join(repoRoot, NOTICES_FILE));
  assert.equal(notices.length, upstream.length + 3);
  assert.ok(notices[0].startsWith(`# ${realBrand.displayName}`));
  assert.ok(notices[1].includes(readFileSync(join(repoRoot, 'LICENSE'), 'utf8').trimEnd()));
  assert.ok(notices[2].includes(readFileSync(join(forkDir, 'licenses', 'apache-2.0.txt'), 'utf8').trimEnd()));
  assert.ok(notices[2].includes(`Changes made by ${realBrand.displayName}:`));
});

test('real overlay delivers Boron and the renamed repository links', () => {
  const realBrand = loadBrand(forkDir);
  const files = buildOverlayFiles(repoRoot);
  const enResult = JSON.parse(files.get('src/locales/en.json'));
  assert.equal(enResult.onboarding.screen1.eyebrow, 'Welcome to Boron');
  assert.equal(realBrand.repoUrl, 'https://github.com/utkarshq/boron');
  assert.equal(realBrand.privacyUrl, 'https://github.com/utkarshq/boron/blob/app/fork/docs/privacy.md');
  assert.equal(realBrand.termsUrl, 'https://github.com/utkarshq/boron/blob/app/LICENSE');
  const xml = readFileSync(join(forkDir, 'android/res/values/strings.xml'), 'utf8');
  assert.match(xml, /<string name="app_name">Boron<\/string>/);
});

test('countOccurrences counts non-overlapping matches and rejects an empty literal', () => {
  assert.equal(countOccurrences('aaa', 'aa'), 1);
  assert.equal(countOccurrences('PocketPal and PocketPal', 'PocketPal'), 2);
  assert.throws(() => countOccurrences('abc', ''), /empty literal/);
});
