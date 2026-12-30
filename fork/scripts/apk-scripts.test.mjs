import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync, chmodSync, existsSync} from 'node:fs';
import {join, delimiter} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import {repoRoot} from './lib/paths.mjs';

const bash = process.platform === 'win32' ? process.env.FORK_TEST_BASH : 'bash';
const opts = {skip: !bash};
const cert = 'ab'.repeat(32);
const {displayName, privacyUrl: url} = JSON.parse(readFileSync(join(repoRoot, 'fork/brand/brand.json'), 'utf8'));
const wrongLabel = displayName === 'Other' ? 'Different' : 'Other';
const entries = ['assets/index.android.bundle', 'lib/arm64-v8a/librnllama.so', 'lib/arm64-v8a/librnllama_jni.so', 'lib/arm64-v8a/librnllama_v8_2_dotprod.so', 'lib/arm64-v8a/librnllama_jni_v8_2_dotprod.so'].join('\n');
const bundle = [url, `Welcome to ${displayName}`, `Changes made by ${displayName}:`].join('\n');
function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'phoneagent-apk-'));
  const tools = join(dir, 'tools'); mkdirSync(tools); mkdirSync(join(tools, 'lib'));
  function stub(name, text) { const path = join(tools, name); writeFileSync(path, '#!/usr/bin/env bash\n' + text + '\n'); chmodSync(path, 0o755); }
  stub('aapt', 'if [[ "${FAIL_AAPT:-}" == 1 ]]; then echo "stub aapt failure" >&2; exit 8; fi\nprintf "%s\\n" "package: name=\x27io.github.utkarshq.phoneagent\x27 versionCode=\x2716301\x27 versionName=\x271.25.1-fork.1\x27" "native-code: \x27arm64-v8a\x27"\n[[ "${NO_LABEL:-}" == 1 ]] || echo "application-label:\x27$DISPLAY_NAME\x27"\n[[ -z "${BAD_LABEL:-}" ]] || echo "application-label-fr:\x27$BAD_LABEL\x27"\nexit 0');
  stub('java', 'if [[ "${FAIL_VERIFY:-}" == 1 && "$*" == *" verify "* && "$*" == *signed.apk* && "$*" != *unsigned.apk* ]]; then echo "stub apksigner verify failure" >&2; exit 7; fi\nif [[ "$*" == *" sign "* ]]; then while [[ $# -gt 0 ]]; do if [[ "$1" == --out ]]; then shift; cp "$APK_FILE" "$1"; break; fi; shift; done; exit 0; fi\nif [[ "$*" == *"--print-certs"* ]]; then printf "%s\\n" "${SIGNER_OUTPUT:-Signer #1 certificate SHA-256 digest: $CERT}"; exit 0; fi\nif [[ "$*" == *" verify "* && "$*" == *signed.apk* && "$*" != *unsigned.apk* ]]; then exit 0; fi\necho "Missing META-INF/MANIFEST.MF"; exit 1');
  stub('unzip', 'if [[ "${FAIL_UNZIP:-}" == 1 ]]; then echo "stub unzip failure" >&2; exit 9; fi\nif [[ "$1" == -Z1 ]]; then printf "%s\\n" "$ENTRIES"; elif [[ "$3" == assets/index.android.bundle ]]; then printf "%s" "$BUNDLE"; else printf "explicit-post"; fi');
  stub('zipalign', 'if [[ "$1" == -c ]]; then if [[ "${FAIL_ALIGN:-}" == 1 && "$*" == *signed.apk* && "$*" != *unsigned.apk* ]]; then echo "stub zipalign failure" >&2; exit 1; fi; else cp "${@: -2:1}" "${@: -1}"; fi');
  stub('node', 'if [[ "${FAIL_NODE:-}" == 1 ]]; then echo "stub node failure" >&2; exit 3; fi\nexec "$REAL_NODE" "$@"');
  stub('mktemp', 'if [[ "${FAIL_MKTEMP:-}" == 1 ]]; then echo "stub mktemp failure" >&2; exit 4; fi\nexec "$REAL_MKTEMP" "$@"');
  const apk = join(dir, 'unsigned.apk'); const key = join(dir, 'test.p12'); const output = join(dir, 'signed.apk');
  writeFileSync(apk, 'apk'); writeFileSync(key, 'key');
  const env = {...process.env, STUB_DIR: tools.replaceAll('\\', '/'), ANDROID_BUILD_TOOLS: tools.replaceAll('\\', '/'), APK_FILE: apk.replaceAll('\\', '/'), REAL_NODE: process.execPath.replaceAll('\\', '/'), DISPLAY_NAME: displayName, CERT: cert, ENTRIES: entries, BUNDLE: bundle, RELEASE_KEYSTORE_PASSWORD: 'dummy'};
  const run = (script, args, vars = {}) => spawnSync(bash, ['-c', 'export REAL_MKTEMP="$(command -v mktemp)"; export PATH="$(cd "$STUB_DIR" && pwd):$PATH"; if [[ "${MERGE_LOG:-}" == 1 ]]; then source "$@" 2>&1; else source "$@"; fi', '--', 'fork/scripts/' + script, ...args.map(x => x.replaceAll('\\', '/'))], {cwd: repoRoot, encoding: 'utf8', env: {...env, ...vars}});
  const verify = (vars = {}, more = []) => run('verify-apk.sh', ['--apk', apk, '--version-name', '1.25.1-fork.1', '--version-code', '16301', ...more], vars);
  const sign = vars => run('sign-apk.sh', ['--in', apk, '--out', output, '--keystore', key], vars);
  try { fn({verify, sign, output}); } finally { rmSync(dir, {recursive: true, force: true}); }
}
function rejected(result, text, code = 1) { assert.equal(result.status, code, result.stdout + result.stderr); assert.ok((result.stdout + result.stderr).includes(text), result.stdout + result.stderr); }
test('verify-apk passes a well-formed unsigned APK', opts, () => fixture(({verify}) => assert.equal(verify().status, 0)));
test('verify-apk passes a signed APK with the expected certificate and names a wrong one', opts, () => fixture(({verify}) => {
  assert.equal(verify({}, ['--cert-sha256', cert]).status, 0); rejected(verify({}, ['--cert-sha256', '00'.repeat(32)]), cert);
}));
test('verify-apk rejects an empty embedded bundle', opts, () => fixture(({verify}) => rejected(verify({BUNDLE: ''}), 'The embedded JS bundle is empty')));
test('verify-apk rejects a bundle without the privacy URL, the welcome line, or the patch notice', opts, () => fixture(({verify}) => {
  for (const missing of [url, `Welcome to ${displayName}`, `Changes made by ${displayName}:`]) {
    rejected(verify({BUNDLE: bundle.replace(missing, '')}), 'The embedded JS bundle lacks: ' + missing);
  }
}));
test('verify-apk rejects a llama.rn library outside the variant list', opts, () => fixture(({verify}) => rejected(verify({ENTRIES: entries + '\nlib/arm64-v8a/librnllama_extra.so'}), 'Found a llama.rn library outside the variant list: lib/arm64-v8a/librnllama_extra.so')));
test('verify-apk rejects a localized launcher label that is not the display name', opts, () => fixture(({verify}) => rejected(verify({BAD_LABEL: wrongLabel}), `Expected the launcher label ${displayName} in every locale, found: application-label-fr:'${wrongLabel}'`)));
test('verify-apk rejects a forged digest line beside one it cannot read', opts, () => fixture(({verify}) => rejected(verify({SIGNER_OUTPUT: 'unreadable certificate SHA-256 digest: ' + 'cd'.repeat(32) + '\nSigner #1 certificate SHA-256 digest: ' + cert}, ['--cert-sha256', cert]), 'Expected exactly one signer with certificate SHA-256 ' + cert)));
test('verify-apk exits 2 for an empty or malformed certificate argument', opts, () => fixture(({verify}) => {
  for (const c of ['', 'ab:cd', 'g'.repeat(64)]) {
    rejected(verify({FAIL_NODE: '1', FAIL_MKTEMP: '1', FAIL_AAPT: '1'}, ['--cert-sha256', c]), '--cert-sha256 must be 64 hex characters', 2);
  }
}));
test('verify-apk prints one error line and exits 1 when aapt or unzip fails', opts, () => fixture(({verify}) => {
  for (const [vars, detail] of [[{FAIL_AAPT: '1'}, 'stub aapt failure'], [{FAIL_UNZIP: '1'}, 'stub unzip failure']]) {
    const r = verify({...vars, MERGE_LOG: '1'});
    assert.equal(r.status, 1, r.stdout);
    assert.equal((r.stdout.match(/::error::/g) || []).length, 1, r.stdout);
    assert.ok(r.stdout.includes(detail), r.stdout);
    assert.ok(r.stdout.indexOf(detail) < r.stdout.indexOf('::error::'), r.stdout);
  }
}));
test('sign-apk checks the alignment of the signed file and removes it on failure', opts, () => fixture(({sign, output}) => {
  const r = sign({FAIL_ALIGN: '1'});
  rejected(r, '::error::');
  assert.ok(r.stdout.indexOf('stub zipalign failure') >= 0, r.stdout);
  assert.ok(r.stdout.indexOf('stub zipalign failure') < r.stdout.indexOf('::error::'), r.stdout);
  assert.equal(existsSync(output), false);
}));
for (const [title, vars, name] of [
  ['verify-apk reports a node failure', {FAIL_NODE: '1'}, 'node'],
  ['verify-apk reports a mktemp failure', {FAIL_MKTEMP: '1'}, 'mktemp'],
  ['verify-apk reports missing SDK settings', {ANDROID_BUILD_TOOLS: '', ANDROID_HOME: ''}, 'ANDROID_BUILD_TOOLS'],
]) {
  test(title, opts, () => fixture(({verify}) => {
    const r = verify(vars);
    rejected(r, name);
    assert.equal((r.stdout.match(/::error::/g) || []).length, 1, r.stdout);
    assert.match(r.stdout, new RegExp(`^::error::.*${name}`, 'm'));
  }));
}
test('verify-apk reports the missing default label', opts, () => fixture(({verify}) => {
  rejected(verify({NO_LABEL: '1'}), `Expected the launcher label ${displayName} in every locale, found: missing default label`);
}));
test('verify-apk reports the count and full signer log for multiple digests', opts, () => fixture(({verify}) => {
  const line = `Signer #1 certificate SHA-256 digest: ${cert}`;
  const r = verify({SIGNER_OUTPUT: `${line}\n${line}`}, ['--cert-sha256', cert]);
  rejected(r, `Expected exactly one signer with certificate SHA-256 ${cert}, found: 2`);
  assert.ok(r.stdout.includes(line), r.stdout);
}));
test('verify-apk prints an unexpected signer format before rejecting it', opts, () => fixture(({verify}) => {
  const unexpected = `Unknown signer certificate SHA-256 digest: ${cert}`;
  const wrongFormat = verify({SIGNER_OUTPUT: unexpected}, ['--cert-sha256', cert]);
  rejected(wrongFormat, `Expected exactly one signer with certificate SHA-256 ${cert}, found: ${cert}`);
  assert.ok(wrongFormat.stdout.includes(unexpected), wrongFormat.stdout);
}));
test('sign-apk reports a failed signature verification and deletes the output', opts, () => fixture(({sign, output}) => {
  const r = sign({FAIL_VERIFY: '1'});
  rejected(r, '::error::apksigner could not verify the signed APK');
  assert.ok(r.stdout.indexOf('stub apksigner verify failure') >= 0, r.stdout);
  assert.ok(r.stdout.indexOf('stub apksigner verify failure') < r.stdout.indexOf('::error::'), r.stdout);
  assert.equal(existsSync(output), false);
}));
test('sign-apk signs and reports the output', opts, () => fixture(({sign}) => { const r = sign({}); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /Signed:/); }));

test('release Sign, Check, and Publish use the same Boron APK filename', () => {
  const workflow = readFileSync(join(repoRoot, '.github/workflows/fork-apk.yml'), 'utf8');
  const release = workflow.split(/^  release:\s*$/m)[1];
  assert.ok(release, 'release job must exist');
  const filename = 'boron-$VERSION_NAME-arm64-v8a.apk';
  for (const [stepName, expected] of [
    ['Sign', `--out "$RUNNER_TEMP/dist/${filename}"`],
    ['Check the signed APK', `--apk "$RUNNER_TEMP/dist/${filename}"`],
    ['Publish the prerelease', `apk="${filename}"`],
  ]) {
    const step = release.split(`      - name: ${stepName}\n`)[1]?.split(/^      - /m)[0];
    assert.ok(step?.includes(expected), `${stepName} must use ${expected}`);
  }
});

test("the release job's Sign step clears the encoded keystore before signing", opts, () => {
  const workflow = readFileSync(join(repoRoot, '.github/workflows/fork-apk.yml'), 'utf8');
  const release = workflow.split(/^  release:\s*$/m)[1];
  assert.ok(release, 'release job must exist');
  const step = release.split(/^      - name: Sign\s*$/m)[1]?.split(/^      - /m)[0];
  assert.ok(step, 'Sign step must exist');
  const body = step.match(/^        run: \|\r?\n((?: {10}.*(?:\r?\n|$)|[ \t]*\r?\n)*)/m)?.[1];
  assert.ok(body, 'Sign step must have a run body');

  const dir = mkdtempSync(join(tmpdir(), 'phoneagent-sign-step-'));
  try {
    const tools = join(dir, 'tools');
    const scripts = join(dir, 'fork', 'scripts');
    mkdirSync(tools); mkdirSync(join(tools, 'lib')); mkdirSync(scripts, {recursive: true});
    mkdirSync(join(dir, 'unsigned'));
    writeFileSync(join(dir, 'unsigned', 'app-prod-release-unsigned.apk'), 'dummy apk');
    copyFileSync(join(repoRoot, 'fork/scripts/sign-apk.sh'), join(scripts, 'sign-apk.sh'));
    const stub = (name, text) => {
      const path = join(tools, name);
      writeFileSync(path, '#!/usr/bin/env bash\nset -e\n' + text + '\n');
      chmodSync(path, 0o755);
    };
    stub('zipalign', 'if [[ "$1" != -c ]]; then cp "${@: -2:1}" "${@: -1}"; fi');
    stub('java', 'env >> "$JAVA_ENV"\nif [[ "$*" == *" sign "* ]]; then\n  input=${@: -1}\n  while [[ $# -gt 0 ]]; do\n    case "$1" in\n      --ks) shift; cp "$1" "$COPIED_KEY" ;;\n      --out) shift; cp "$input" "$1" ;;\n    esac\n    shift\n  done\nfi');
    const script = join(dir, 'step.sh');
    const scriptBody = body.replace(/\r/g, '').replace(/^ {10}/gm, '');
    assert.doesNotMatch(scriptBody, /\r/, 'extracted script must use LF');
    writeFileSync(script, scriptBody);
    const posix = path => path.replaceAll('\\', '/');
    const env = {
      PATH: tools + delimiter + process.env.PATH,
      STUB_DIR: posix(tools), ANDROID_BUILD_TOOLS: posix(tools),
      JAVA_ENV: posix(join(dir, 'java-env.txt')), COPIED_KEY: posix(join(dir, 'copied-key')), RUNNER_TEMP: posix(dir),
      VERSION_NAME: '1.0-test', RELEASE_KEYSTORE_PASSWORD: 'dummy-password',
      RELEASE_KEYSTORE_B64: Buffer.from('dummy-key').toString('base64'),
    };
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    const result = spawnSync(bash, ['-e', '-o', 'pipefail', '-c', 'export PATH="$(cd "$STUB_DIR" && pwd):$PATH"; source "$1"', '--', posix(script)], {cwd: dir, env, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(existsSync(join(dir, 'dist', 'boron-1.0-test-arm64-v8a.apk')), true);
    assert.equal(readFileSync(join(dir, 'copied-key'), 'utf8'), 'dummy-key');
    const recorded = readFileSync(join(dir, 'java-env.txt'), 'utf8');
    assert.equal((recorded.match(/^RELEASE_KEYSTORE_PASSWORD=dummy-password$/gm) || []).length, 2);
    assert.equal(/^RELEASE_KEYSTORE_B64=/m.test(recorded), false, 'java must not inherit RELEASE_KEYSTORE_B64');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
