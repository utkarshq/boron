import {BRAND_PATTERN, countOccurrences, getPath, overlayLocale, render} from '../../brand/overlay.js';

const SECTIONS = ['rename', 'rewrite', 'keep'];
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\{\/\*)/;
const SOURCE_MENTION = /Pocket\s*Pal/;
const SCANNED_SOURCE = /\.[jt]sx?$/;
const TEST_SOURCE = /(^|\/)(__tests__|__mocks__)\/|\.(test|spec)\.[jt]sx?$/;

function* stringsIn(node, key = '') {
  if (typeof node === 'string') {
    yield [key, node];
  } else if (Array.isArray(node)) {
    for (const item of node) {
      yield* stringsIn(item, key);
    }
  } else if (node && typeof node === 'object') {
    for (const [child, value] of Object.entries(node)) {
      yield* stringsIn(value, key ? `${key}.${child}` : child);
    }
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function checkStrings({strings, locales}) {
  const failures = [];
  const en = locales.get('en');
  const classified = new Map();
  for (const section of SECTIONS) {
    for (const [key, entry] of Object.entries(strings[section] ?? {})) {
      if (classified.has(key)) {
        failures.push(`fork/brand/strings.json: ${key} is in both ${classified.get(key)} and ${section}`);
      }
      classified.set(key, section);
      const current = getPath(en, key);
      if (current === undefined) {
        failures.push(`fork/brand/strings.json: ${section} key ${key} no longer exists in src/locales/en.json`);
      } else if (!same(current, entry.en)) {
        failures.push(
          `fork/brand/strings.json: upstream changed the English text of ${key}; review the entry, then set "en" to ${JSON.stringify(current)}`,
        );
      }
      if (section === 'rewrite' && typeof entry.text !== 'string') {
        failures.push(`fork/brand/strings.json: rewrite key ${key} needs a "text"`);
      }
      if (section === 'keep' && !entry.reason) {
        failures.push(`fork/brand/strings.json: keep key ${key} needs a "reason"`);
      }
      for (const locale of entry.dropLocales ?? []) {
        if (!locales.has(locale)) {
          failures.push(`fork/brand/strings.json: ${key} drops unknown locale ${locale}`);
        }
      }
    }
  }
  for (const [locale, data] of locales) {
    for (const [key, value] of stringsIn(data)) {
      if (BRAND_PATTERN.test(value) && !classified.has(key)) {
        failures.push(
          `src/locales/${locale}.json: ${key} mentions PocketPal but has no rename, rewrite, or keep entry in fork/brand/strings.json`,
        );
      }
    }
  }
  return failures;
}

export function checkOverlay({strings, locales, brand}) {
  const failures = [];
  for (const [locale, data] of locales) {
    const result = overlayLocale(locale, data, strings, brand);
    for (const key of Object.keys(strings.rename)) {
      const value = getPath(result, key);
      if (value !== undefined && BRAND_PATTERN.test(JSON.stringify(value))) {
        failures.push(`src/locales/${locale}.json: ${key} still mentions PocketPal after the overlay`);
      }
    }
    for (const [key, entry] of Object.entries(strings.rewrite)) {
      const expected = locale === 'en' ? render(entry.text, brand) : undefined;
      if (getPath(result, key) !== expected) {
        failures.push(`src/locales/${locale}.json: the rewrite of ${key} did not apply`);
      }
    }
  }
  return failures;
}

export function checkCode({code, readSource}) {
  const failures = [];
  const entries = [
    ...code.replace.map(entry => ({...entry, literal: entry.from, kind: 'replace'})),
    ...code.keep.map(entry => ({...entry, kind: 'keep'})),
  ];
  for (const entry of entries) {
    const source = readSource(entry.file);
    if (source === null) {
      failures.push(`fork/brand/code.json: ${entry.file} no longer exists`);
      continue;
    }
    const found = countOccurrences(source, entry.literal);
    if (found !== entry.count) {
      failures.push(
        `fork/brand/code.json: expected ${entry.count} occurrence(s) of ${JSON.stringify(entry.literal)} in ${entry.file}, found ${found}`,
      );
    }
    if (!entry.reason) {
      failures.push(`fork/brand/code.json: the ${entry.kind} entry for ${JSON.stringify(entry.literal)} needs a "reason"`);
    }
  }
  return failures;
}

export function isScannedSource(file) {
  return file.startsWith('src/') && SCANNED_SOURCE.test(file) && !TEST_SOURCE.test(file);
}

export function checkSourceMentions({code, sources}) {
  const literals = new Map();
  const add = (file, literal) => literals.set(file, [...(literals.get(file) ?? []), literal]);
  code.replace.forEach(entry => add(entry.file, entry.from));
  code.keep.forEach(entry => add(entry.file, entry.literal));
  const failures = [];
  for (const {file, text} of sources) {
    const fileLiterals = (literals.get(file) ?? []).filter(Boolean);
    text.split(/\r?\n/).forEach((line, index) => {
      if (COMMENT_LINE.test(line)) {
        return;
      }
      const rest = fileLiterals.reduce((masked, literal) => masked.split(literal).join('#'), line);
      if (SOURCE_MENTION.test(rest)) {
        failures.push(`${file}:${index + 1} mentions PocketPal without a replace or keep entry in fork/brand/code.json`);
      }
    });
  }
  return failures;
}

export function checkAndroidLabel({stringsXml, brand}) {
  const match = /<string name="app_name">([^<]*)<\/string>/.exec(stringsXml ?? '');
  if (!match) {
    return ['fork/android/res/values/strings.xml must define app_name'];
  }
  if (match[1] !== brand.displayName) {
    return [`fork/android/res/values/strings.xml sets app_name to ${match[1]}, but fork/brand/brand.json says ${brand.displayName}`];
  }
  return [];
}
