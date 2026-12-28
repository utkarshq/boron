import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  checkAndroidLabel,
  checkCode,
  checkOverlay,
  checkSourceMentions,
  checkStrings,
  isScannedSource,
} from './brand-check.mjs';

const brand = {
  displayName: 'PhoneAgent',
  repoUrl: 'https://example.com/repo',
  privacyUrl: 'https://example.com/privacy',
  termsUrl: 'https://example.com/terms',
};

const strings = {
  rename: {'a.title': {en: 'Welcome to PocketPal'}, 'b.pt': {en: 'Talk aloud.'}},
  rewrite: {'a.support': {en: 'Support PocketPal AI', text: '{{displayName}} is a fork of PocketPal AI.'}},
  keep: {'c.plus': {en: 'PocketPal Plus', reason: 'never shown'}},
};

const locales = () =>
  new Map([
    ['en', {a: {title: 'Welcome to PocketPal', support: 'Support PocketPal AI'}, b: {pt: 'Talk aloud.'}, c: {plus: 'PocketPal Plus'}, d: {plain: 'Hello'}}],
    ['pt', {a: {title: 'Bem-vindo ao PocketPal'}, b: {pt: 'O PocketPal fala.'}, c: {plus: 'PocketPal Plus'}}],
  ]);

test('checkStrings passes when every mention is classified and English matches', () => {
  assert.deepEqual(checkStrings({strings, locales: locales()}), []);
});

test('checkStrings reports English drift and missing keys', () => {
  const data = locales();
  data.get('en').a.title = 'Welcome aboard PocketPal';
  delete data.get('en').c.plus;
  const failures = checkStrings({strings, locales: data});
  assert.equal(failures.length, 2);
  assert.match(failures[0], /upstream changed the English text of a\.title/);
  assert.match(failures[1], /keep key c\.plus no longer exists/);
});

test('checkStrings reports an unclassified mention in any locale', () => {
  const data = locales();
  data.get('pt').d = {plain: 'Ola do PocketPal'};
  assert.deepEqual(checkStrings({strings, locales: data}), [
    'src/locales/pt.json: d.plain mentions PocketPal but has no rename, rewrite, or keep entry in fork/brand/strings.json',
  ]);
});

test('checkStrings reports duplicates, missing text or reason, and unknown drop locales', () => {
  const broken = {
    rename: {'a.title': {en: 'Welcome to PocketPal', dropLocales: ['xx']}},
    rewrite: {'a.title': {en: 'Welcome to PocketPal'}},
    keep: {'c.plus': {en: 'PocketPal Plus'}},
  };
  const failures = checkStrings({strings: broken, locales: locales()}).join('\n');
  assert.match(failures, /a\.title drops unknown locale xx/);
  assert.match(failures, /a\.title is in both rename and rewrite/);
  assert.match(failures, /rewrite key a\.title needs a "text"/);
  assert.match(failures, /keep key c\.plus needs a "reason"/);
});

test('checkOverlay passes for a working overlay and reports residue', () => {
  assert.deepEqual(checkOverlay({strings, locales: locales(), brand}), []);
  const nested = {...strings, rename: {...strings.rename, 'a.group': {en: {x: 'PocketPal'}}}};
  const data = locales();
  data.get('en').a.group = {x: 'PocketPal'};
  assert.deepEqual(checkOverlay({strings: nested, locales: data, brand}), [
    'src/locales/en.json: a.group still mentions PocketPal after the overlay',
  ]);
});

test('checkCode verifies counts, files, and reasons', () => {
  const code = {
    replace: [{file: 'src/a.ts', from: "'PocketPal AI'", to: "'{{displayName}}'", count: 1, reason: 'title'}],
    keep: [{file: 'src/b.ts', literal: 'PocketPal/', count: 2, reason: 'user agent'}],
  };
  const files = {'src/a.ts': "x = 'PocketPal AI';", 'src/b.ts': 'PocketPal/ PocketPal/'};
  const readSource = file => files[file] ?? null;
  assert.deepEqual(checkCode({code, readSource}), []);
  files['src/a.ts'] = "x = 'PocketPal AI'; y = 'PocketPal AI';";
  delete files['src/b.ts'];
  assert.deepEqual(checkCode({code, readSource}), [
    `fork/brand/code.json: expected 1 occurrence(s) of "'PocketPal AI'" in src/a.ts, found 2`,
    'fork/brand/code.json: src/b.ts no longer exists',
  ]);
  const noReason = {replace: [], keep: [{file: 'src/a.ts', literal: 'x', count: 1}]};
  assert.match(checkCode({code: noReason, readSource}).join('\n'), /needs a "reason"/);
});

test('isScannedSource covers app source and skips tests', () => {
  assert.equal(isScannedSource('src/utils/a.ts'), true);
  assert.equal(isScannedSource('src/screens/B.tsx'), true);
  assert.equal(isScannedSource('src/utils/__tests__/a.test.ts'), false);
  assert.equal(isScannedSource('src/utils/a.test.ts'), false);
  assert.equal(isScannedSource('src/__mocks__/x.ts'), false);
  assert.equal(isScannedSource('src/locales/en.json'), false);
  assert.equal(isScannedSource('e2e/x.ts'), false);
});

test('checkSourceMentions requires an entry for every non-comment mention', () => {
  const code = {replace: [{file: 'src/a.ts', from: "'PocketPal AI'"}], keep: [{file: 'src/b.ts', literal: 'PocketPal/'}]};
  const sources = [
    {file: 'src/a.ts', text: "// PocketPal comment\nconst t = 'PocketPal AI';\n"},
    {file: 'src/b.ts', text: '  * Pocket Pal docs\nconst ua = `PocketPal/1`;\nconst other = "PocketPal";\n'},
  ];
  assert.deepEqual(checkSourceMentions({code, sources}), [
    'src/b.ts:3 mentions PocketPal without a replace or keep entry in fork/brand/code.json',
  ]);
});

test('checkSourceMentions checks what is left of a line after its classified literals', () => {
  const code = {replace: [{file: 'src/a.ts', from: "'PocketPal AI Chat Export'"}], keep: []};
  const sources = [
    {file: 'src/a.ts', text: "const t = 'PocketPal AI Chat Export';\nconst u = 'PocketPal AI Chat Export'; const v = 'PocketPal';\n"},
    {file: 'src/c.ts', text: "const w = 'Pocket  Pal';\n"},
  ];
  assert.deepEqual(checkSourceMentions({code, sources}), [
    'src/a.ts:2 mentions PocketPal without a replace or keep entry in fork/brand/code.json',
    'src/c.ts:1 mentions PocketPal without a replace or keep entry in fork/brand/code.json',
  ]);
});

test('checkAndroidLabel compares the launcher label with the display name', () => {
  const xml = name => `<resources><string name="app_name">${name}</string></resources>`;
  assert.deepEqual(checkAndroidLabel({stringsXml: xml('PhoneAgent'), brand}), []);
  assert.match(checkAndroidLabel({stringsXml: xml('PocketPal'), brand})[0], /sets app_name to PocketPal/);
  assert.match(checkAndroidLabel({stringsXml: null, brand})[0], /must define app_name/);
});
