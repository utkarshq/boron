import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {loadBrand, readJson, renderNoticeSections} from '../../brand/overlay.js';
import {bundleExpectations, bundleIncludes, checkBundle, encodings} from './bundle.mjs';
import {forkDir, repoRoot} from './paths.mjs';

const brand = {
  displayName: 'PhoneAgent',
  repoUrl: 'https://example.com/repo',
  privacyUrl: 'https://example.com/privacy',
  termsUrl: 'https://example.com/terms',
};

const licenses = {
  mit: 'MIT License\n\nCopyright (c) 2024 Someone\n\nPermission is hereby granted, free of charge, to any person\n',
  apache: '   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION\n\n   END OF TERMS AND CONDITIONS\n',
};
const realLicenses = () => ({
  mit: readFileSync(join(repoRoot, 'LICENSE'), 'utf8'),
  apache: readFileSync(join(forkDir, 'licenses', 'apache-2.0.txt'), 'utf8'),
});

test('encodings cover raw, JSON-escaped, and \\u-escaped forms', () => {
  assert.deepEqual(encodings('a \u2014 "b"'), ['a \u2014 "b"', 'a \u2014 \\"b\\"', 'a \\u2014 \\"b\\"']);
  assert.deepEqual(encodings('\u00e9'), ['\u00e9', '\\u00e9', '\\u00E9']);
  assert.ok(bundleIncludes('x="it\\u2019s"', 'it\u2019s'));
  assert.ok(!bundleIncludes('x="its"', 'it\u2019s'));
});

test('bundleExpectations forbids retired URLs and long branded originals only', () => {
  const strings = {
    rename: {
      'a.long': {en: 'Download a model to start chatting with PocketPal'},
      'a.short': {en: 'PocketPal'},
      'a.unbranded': {en: 'We will let you know when your pal can chat.'},
    },
    rewrite: {'a.support': {en: 'If you enjoy using PocketPal AI, please support it', text: '{{displayName}} is a fork.'}},
    keep: {},
  };
  const code = {
    replace: [
      {file: 'src/A.tsx', from: 'PocketPal AI', to: '{{displayName}}'},
      {file: 'src/A.tsx', from: "'https://pocketpal.dev/terms'", to: "'{{termsUrl}}'"},
      {file: 'src/b.ts', from: "'PocketPal AI Chat Export'", to: "'{{displayName}} Chat Export'"},
    ],
    keep: [],
  };
  const {required, forbidden} = bundleExpectations({
    brand,
    strings,
    code,
    noticeSections: ['# PhoneAgent notice\n\nbody'],
    licenses,
  });
  assert.deepEqual(
    required.map(item => item.text),
    [
      'PhoneAgent',
      'https://example.com/privacy',
      'https://example.com/terms',
      'PhoneAgent is a fork.',
      '# PhoneAgent notice',
      'Copyright (c) 2024 Someone',
      'Permission is hereby granted, free of charge, to any person',
      'TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION',
      'END OF TERMS AND CONDITIONS',
      'Changes made by PhoneAgent:',
    ],
  );
  assert.deepEqual(
    forbidden.map(item => item.text),
    [
      'https://pocketpal.dev/terms',
      'PocketPal AI Chat Export',
      'Download a model to start chatting with PocketPal',
      'If you enjoy using PocketPal AI, please support it',
    ],
  );
});

test('checkBundle reports missing required and present forbidden strings', () => {
  const expectations = {
    required: [{label: 'display name', text: 'PhoneAgent'}],
    forbidden: [{label: 'retired URL', text: 'https://pocketpal.dev/terms'}],
  };
  assert.deepEqual(checkBundle('var a="PhoneAgent";', expectations), []);
  assert.deepEqual(checkBundle('var a="https://pocketpal.dev/terms";', expectations), [
    'The bundle lacks the display name: "PhoneAgent"',
    'The bundle still contains the retired URL: "https://pocketpal.dev/terms"',
  ]);
});

test('checkBundle requires the license texts, not just the notice headings', () => {
  const realBrand = loadBrand(forkDir);
  const noticeSections = renderNoticeSections(repoRoot, realBrand);
  const expectations = bundleExpectations({
    brand: realBrand,
    strings: {rename: {}, rewrite: {}, keep: {}},
    code: {replace: [], keep: []},
    noticeSections,
    licenses: realLicenses(),
  });
  const headingsOnly = JSON.stringify([
    realBrand.displayName,
    realBrand.privacyUrl,
    realBrand.termsUrl,
    ...noticeSections.map(section => section.split('\n')[0]),
  ]);
  const failures = checkBundle(headingsOnly, expectations).join('\n');
  assert.match(failures, /lacks the PocketPal AI copyright notice/);
  assert.match(failures, /lacks the MIT permission notice/);
  assert.match(failures, /lacks the Apache License terms/);
  assert.match(failures, /lacks the Loyal patch modification statement/);
  assert.deepEqual(checkBundle(JSON.stringify(noticeSections.concat(realBrand.privacyUrl, realBrand.termsUrl)), expectations), []);
});

test('bundleExpectations fails loudly when a license text lacks its marker line', () => {
  assert.throws(
    () => bundleExpectations({brand, strings: {rename: {}, rewrite: {}, keep: {}}, code: {replace: [], keep: []}, noticeSections: [], licenses: {mit: 'MIT License\n', apache: licenses.apache}}),
    /LICENSE has no line starting with "Copyright"/,
  );
});

test('the real expectations reject upstream text', () => {
  const realBrand = loadBrand(forkDir);
  const expectations = bundleExpectations({
    brand: realBrand,
    strings: readJson(join(forkDir, 'brand', 'strings.json')),
    code: readJson(join(forkDir, 'brand', 'code.json')),
    noticeSections: renderNoticeSections(repoRoot, realBrand),
    licenses: realLicenses(),
  });
  const upstreamText = [
    readFileSync(join(repoRoot, 'src', 'locales', 'en.json'), 'utf8'),
    readFileSync(join(repoRoot, 'src', 'screens', 'AboutScreen', 'AboutScreen.tsx'), 'utf8'),
  ].join('\n');
  const failures = checkBundle(upstreamText, expectations).join('\n');
  assert.match(failures, /lacks the display name/);
  assert.match(failures, /lacks the Apache License terms/);
  assert.match(failures, /still contains the retired URL/);
  assert.match(failures, /still contains the original English of onboarding\.screen1\.eyebrow/);
});
