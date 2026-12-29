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
const url = 'https://github.com/utkarshq/phoneagent/blob/app/fork/docs/privacy.md';
const entries = ['assets/index.android.bundle', 'lib/arm64-v8a/librnllama.so', 'lib/arm64-v8a/librnllama_jni.so', 'lib/arm64-v8a/librnllama_v8_2_dotprod.so', 'lib/arm64-v8a/librnllama_jni_v8_2_dotprod.so'].join('\n');
const bundle = [url, 'Welcome to PhoneAgent', 'Changes made by PhoneAgent:'].join('\n');
function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'phoneagent-apk-'));
  const tools = join(dir, 'tools'); mkdirSync(tools); mkdirSync(join(tools, 'lib'));
  function stub(name, text) { const path = join(tools, name); writeFileSync(path, '#!/usr/bin/env bash\n' + text + '\n'); chmodSync(path, 0o755); }
  stub('aapt', 'if [[ "${FAIL_AAPT:-}" == 1 ]]; then exit 8; fi\nprintf "%s\\n" "package: name=\x27io.github.utkarshq.phoneagent\x27 versionCode=\x2716301\x27 versionName=\x271.25.1-fork.1\x27" "native-code: \x27arm64-v8a\x27" "application-label:\x27PhoneAgent\x27"\n[[ -z "${BAD_LABEL:-}" ]] || echo "application-label-fr:\x27Other\x27"');
  stub('java', 'if [[ "$*" == *" sign "* ]]; then while [[ $# -gt 0 ]]; do if [[ "$1" == --out ]]; then shift; cp "$APK_FILE" "$1"; break; fi; shift; done; exit 0; fi\nif [[ "$*" == *"--print-certs"* ]]; then printf "%s\\n" "${SIGNER_OUTPUT:-Signer #1 certificate SHA-256 digest: $CERT}"; exit 0; fi\nif [[ "$*" == *" verify "* && "$*" == *signed.apk* && "$*" != *unsigned.apk* ]]; then exit 0; fi\necho "Missing META-INF/MANIFEST.MF"; exit 1');
  stub('unzip', '[[ "${FAIL_UNZIP:-}" != 1 ]] || exit 9\nif [[ "$1" == -Z1 ]]; then printf "%s\\n" "$ENTRIES"; elif [[ "$3" == assets/index.android.bundle ]]; then printf "%s" "$BUNDLE"; else printf "explicit-post"; fi');
  stub('zipalign', 'if [[ "$1" == -c ]]; then [[ "${FAIL_ALIGN:-}" != 1 || "$*" != *signed.apk* || "$*" == *unsigned.apk* ]]; else cp "${@: -2:1}" "${@: -1}"; fi');
  const apk = join(dir, 'unsigned.apk'); const key = join(dir, 'test.p12'); const output = join(dir, 'signed.apk');
  writeFileSync(apk, 'apk'); writeFileSync(key, 'key');
  const env = {...process.env, PATH: tools + delimiter + process.env.PATH, STUB_DIR: tools.replaceAll('\\', '/'), ANDROID_BUILD_TOOLS: tools.replaceAll('\\', '/'), APK_FILE: apk.replaceAll('\\', '/'), CERT: cert, ENTRIES: entries, BUNDLE: bundle, RELEASE_KEYSTORE_PASSWORD: 'dummy'};
  const run = (script, args, vars = {}) => spawnSync(bash, ['-c', 'export PATH="$(cd "$STUB_DIR" && pwd):$PATH"; source "$@"', '--', 'fork/scripts/' + script, ...args.map(x => x.replaceAll('\\', '/'))], {cwd: repoRoot, encoding: 'utf8', env: {...env, ...vars}});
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
  for (const missing of [url, 'Welcome to PhoneAgent', 'Changes made by PhoneAgent:']) rejected(verify({BUNDLE: bundle.replace(missing, '')}), 'The embedded JS bundle lacks: ' + missing);
}));
test('verify-apk rejects a llama.rn library outside the variant list', opts, () => fixture(({verify}) => rejected(verify({ENTRIES: entries + '\nlib/arm64-v8a/librnllama_extra.so'}), 'Found a llama.rn library outside the variant list: lib/arm64-v8a/librnllama_extra.so')));
test('verify-apk rejects a localized launcher label that is not the display name', opts, () => fixture(({verify}) => rejected(verify({BAD_LABEL: '1'}), "Expected the launcher label PhoneAgent in every locale, found: application-label-fr:'Other'")));
test('verify-apk rejects a forged digest line beside one it cannot read', opts, () => fixture(({verify}) => rejected(verify({SIGNER_OUTPUT: 'unreadable certificate SHA-256 digest: ' + 'cd'.repeat(32) + '\nSigner #1 certificate SHA-256 digest: ' + cert}, ['--cert-sha256', cert]), 'Expected exactly one signer with certificate SHA-256 ' + cert)));
test('verify-apk exits 2 for an empty or malformed certificate argument', opts, () => fixture(({verify}) => {
  for (const c of ['', 'ab:cd', 'g'.repeat(64)]) rejected(verify({}, ['--cert-sha256', c]), '--cert-sha256 must be 64 hex characters', 2);
}));
test('verify-apk prints one error line and exits 1 when aapt or unzip fails', opts, () => fixture(({verify}) => {
  for (const vars of [{FAIL_AAPT: '1'}, {FAIL_UNZIP: '1'}]) { const r = verify(vars); assert.equal(r.status, 1, r.stderr); assert.equal((r.stdout.match(/::error::/g) || []).length, 1, r.stdout + r.stderr); }
}));
test('sign-apk checks the alignment of the signed file and removes it on failure', opts, () => fixture(({sign, output}) => { rejected(sign({FAIL_ALIGN: '1'}), '::error::'); assert.equal(existsSync(output), false); }));
test('sign-apk signs and reports the output', opts, () => fixture(({sign}) => { const r = sign({}); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /Signed:/); }));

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
    stub('java', 'env >> "$JAVA_ENV"\nif [[ "$*" == *" sign "* ]]; then\n  input=${@: -1}\n  while [[ $# -gt 0 ]]; do\n    if [[ "$1" == --out ]]; then shift; cp "$input" "$1"; break; fi\n    shift\n  done\nfi');
    const script = join(dir, 'step.sh');
    writeFileSync(script, body.replace(/^ {10}/gm, ''));
    const posix = path => path.replaceAll('\\', '/');
    const env = {
      PATH: tools + delimiter + process.env.PATH,
      STUB_DIR: posix(tools), ANDROID_BUILD_TOOLS: posix(tools),
      JAVA_ENV: posix(join(dir, 'java-env.txt')), RUNNER_TEMP: posix(dir),
      VERSION_NAME: '1.0-test', RELEASE_KEYSTORE_PASSWORD: 'dummy-password',
      RELEASE_KEYSTORE_B64: Buffer.from('dummy-key').toString('base64'),
    };
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    const result = spawnSync(bash, ['-e', '-o', 'pipefail', '-c', 'export PATH="$(cd "$STUB_DIR" && pwd):$PATH"; source "$1"', '--', posix(script)], {cwd: dir, env, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const recorded = readFileSync(join(dir, 'java-env.txt'), 'utf8');
    assert.equal((recorded.match(/^RELEASE_KEYSTORE_PASSWORD=dummy-password$/gm) || []).length, 2);
    assert.equal(/^RELEASE_KEYSTORE_B64=/m.test(recorded), false, 'java must not inherit RELEASE_KEYSTORE_B64');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
