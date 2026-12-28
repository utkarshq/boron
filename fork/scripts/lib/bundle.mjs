import {BRAND_PATTERN, render} from '../../brand/overlay.js';

const MIN_FORBIDDEN_LENGTH = 20;

export function encodings(text) {
  const json = JSON.stringify(text).slice(1, -1);
  const escaped = upper =>
    json.replace(/[\u007f-\uffff]/g, char => {
      const hex = char.charCodeAt(0).toString(16).padStart(4, '0');
      return `\\u${upper ? hex.toUpperCase() : hex}`;
    });
  return [...new Set([text, json, escaped(false), escaped(true)])];
}

export function bundleIncludes(bundle, text) {
  return encodings(text).some(form => bundle.includes(form));
}

const unquote = literal => literal.replace(/^'([^']*)'$/, '$1');

function lineStartingWith(text, prefix, source) {
  const line = text
    .split(/\r?\n/)
    .map(item => item.trim())
    .find(item => item.startsWith(prefix));
  if (!line) {
    throw new Error(`${source} has no line starting with ${JSON.stringify(prefix)}`);
  }
  return line;
}

export function bundleExpectations({brand, strings, code, noticeSections, licenses}) {
  const required = [
    {label: 'display name', text: brand.displayName},
    {label: 'privacy URL', text: brand.privacyUrl},
    {label: 'terms URL', text: brand.termsUrl},
    ...Object.entries(strings.rewrite).map(([key, entry]) => ({label: `rewritten ${key}`, text: render(entry.text, brand)})),
    ...noticeSections.map((section, index) => ({label: `notice section ${index + 1}`, text: section.split('\n')[0]})),
    {label: 'PocketPal AI copyright notice', text: lineStartingWith(licenses.mit, 'Copyright', 'LICENSE')},
    {label: 'MIT permission notice', text: lineStartingWith(licenses.mit, 'Permission is hereby granted', 'LICENSE')},
    {
      label: 'Apache License terms',
      text: lineStartingWith(licenses.apache, 'TERMS AND CONDITIONS FOR USE', 'fork/licenses/apache-2.0.txt'),
    },
    {
      label: 'Apache License end of terms',
      text: lineStartingWith(licenses.apache, 'END OF TERMS AND CONDITIONS', 'fork/licenses/apache-2.0.txt'),
    },
    {label: 'Loyal patch modification statement', text: `Changes made by ${brand.displayName}:`},
  ];
  const forbidden = [];
  for (const entry of code.replace) {
    const literal = unquote(entry.from);
    if (/^https?:\/\//.test(literal)) {
      forbidden.push({label: `retired URL from ${entry.file}`, text: literal});
    } else if (literal.length >= MIN_FORBIDDEN_LENGTH && BRAND_PATTERN.test(literal)) {
      forbidden.push({label: `replaced text from ${entry.file}`, text: literal});
    }
  }
  for (const section of ['rename', 'rewrite']) {
    for (const [key, entry] of Object.entries(strings[section])) {
      if (typeof entry.en === 'string' && entry.en.length >= MIN_FORBIDDEN_LENGTH && BRAND_PATTERN.test(entry.en)) {
        forbidden.push({label: `original English of ${key}`, text: entry.en});
      }
    }
  }
  return {required, forbidden};
}

export function checkBundle(bundle, {required, forbidden}) {
  const failures = [];
  for (const {label, text} of required) {
    if (!bundleIncludes(bundle, text)) {
      failures.push(`The bundle lacks the ${label}: ${JSON.stringify(text)}`);
    }
  }
  for (const {label, text} of forbidden) {
    if (bundleIncludes(bundle, text)) {
      failures.push(`The bundle still contains the ${label}: ${JSON.stringify(text)}`);
    }
  }
  return failures;
}
