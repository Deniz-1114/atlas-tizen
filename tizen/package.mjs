import { execSync } from 'child_process';
import { existsSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, 'player', 'dist');
const TIZEN = __dirname;

// Read app version from player package.json
const playerPkg = JSON.parse(readFileSync(join(ROOT, 'player', 'package.json'), 'utf-8'));
const APP_VERSION = playerPkg.version;
// Tizen requires a numeric widget version even for prerelease builds.
const WIDGET_VERSION = APP_VERSION.split('-')[0];

// Get git info for build naming
const commitHash = execSync('git rev-parse --short HEAD', { encoding: 'utf-8' }).trim();
const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf-8' }).trim();
const versionType = branch === 'main' ? 'stable' : 'beta';
const WGT_NAME = `Atlas-Tizen-v${APP_VERSION}_${commitHash}.wgt`;
const OUTPUT_DIR = join(ROOT, versionType);
const unsignedMode = process.argv.includes('--unsigned');
if (!existsSync(OUTPUT_DIR)) mkdirSync(OUTPUT_DIR, { recursive: true });

function findOpenSSL() {
  const candidates = [
    'openssl',
    '"C:\\Program Files\\OpenSSL-Win64\\bin\\openssl.exe"',
    '"C:\\Program Files\\OpenSSL-Win32\\bin\\openssl.exe"',
    '"C:\\Program Files\\Git\\usr\\bin\\openssl.exe"',
  ];
  for (const cmd of candidates) {
    try {
      execSync(`${cmd} version`, { stdio: 'pipe' });
      return cmd;
    } catch {}
  }
  return null;
}

function findSDB() {
  const candidates = ['TizenSdb_v1.1.0.exe', '"C:\\Program Files\\TizenSDB\\TizenSdb_v1.1.0.exe"'];
  for (const cmd of candidates) {
    try {
      execSync(`${cmd} 2>nul`, { stdio: 'pipe' });
      return cmd;
    } catch {
      try {
        execSync(`${cmd} 2>&1`, { stdio: 'pipe' });
        return cmd;
      } catch {}
    }
  }
  return null;
}

// ─── Step 1: Verify prerequisites ────────────────────────────────────────

const OPENSSL = unsignedMode ? null : findOpenSSL();
if (!unsignedMode && !OPENSSL) {
  console.log('\n OpenSSL not found.\n  winget install OpenSSL.OpenSSL\n');
  process.exit(1);
}

const SDB = process.platform === 'win32' ? findSDB() : null;
if (!SDB) {
  console.log('\n TizenSdb not found — skipping SDB check (packaging only)\n');
}

console.log(` OpenSSL: ${unsignedMode ? 'not required (unsigned mode)' : OPENSSL}`);
console.log(` SDB: ${SDB}`);

// ─── Step 2: Ensure dist/ exists ─────────────────────────────────────────

if (!existsSync(DIST)) {
  console.log('\n dist/ not found. Run: npm run build\n');
  process.exit(1);
}

// ─── Step 3: Certificates ────────────────────────────────────────────────

const KEY_FILE = join(TIZEN, 'author-key.pem');
const CERT_FILE = join(TIZEN, 'author-cert.pem');

if (unsignedMode) {
  console.log(' Unsigned mode: no certificate will be used or generated');
} else if (!existsSync(KEY_FILE) || !existsSync(CERT_FILE)) {
  console.log('\n Generating developer certificate...');
  execSync(`${OPENSSL} genrsa -out "${KEY_FILE}" 2048`, { stdio: 'inherit' });
  execSync(
    `${OPENSSL} req -new -x509 -key "${KEY_FILE}" -out "${CERT_FILE}" ` +
      `-days 36500 -subj "/CN=AtlasTizen/O=Self/OU=Personal"`,
    { stdio: 'inherit' },
  );
} else {
  console.log(' Certificate found');
}

// ─── Step 4: Build and sign the WGT ──────────────────────────────────────

const TEMP = join(TIZEN, 'temp-wgt');
const OUTPUT = join(OUTPUT_DIR, WGT_NAME);
const UNSIGNED = join(TIZEN, 'unsigned.zip');

for (const p of [TEMP, OUTPUT]) {
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
}

console.log('\n Building .wgt...');

// Create temp dir with package structure
mkdirSync(TEMP, { recursive: true });

// Use the same app identity as Tizen Studio, including in local builds.
const configXml = readFileSync(join(TIZEN, 'config.xml'), 'utf8').replace(
  /(<widget[^>]*?\bversion=")[^"]+"/,
  `$1${WIDGET_VERSION}"`,
);
writeFileSync(join(TEMP, 'config.xml'), configXml);
cpSync(DIST, TEMP, { recursive: true });
cpSync(join(ROOT, 'LICENSE'), join(TEMP, 'LICENSE.txt'));

// Copy app icon (spec-size 512x423 launcher art — not the small test icon)
cpSync(join(TIZEN, 'icon.png'), join(TEMP, 'icon.png'));

// Create unsigned ZIP via Python helper
const ZIP_HELPER = join(TIZEN, 'ziphelper.py');
execSync(`python "${ZIP_HELPER}" unsigned "${TEMP}" "${UNSIGNED}"`, { stdio: 'inherit' });

if (!existsSync(UNSIGNED)) {
  console.log(' Failed to create unsigned package');
  process.exit(1);
}

if (unsignedMode) {
  cpSync(UNSIGNED, OUTPUT);
} else {
  console.log(' Signing...');
  const SIG_FILE = join(TEMP, 'signature.xml');
  execSync(
    `${OPENSSL} smime -sign -signer "${CERT_FILE}" -inkey "${KEY_FILE}" ` +
      `-outform DER -binary -in "${UNSIGNED}" -out "${SIG_FILE}"`,
    { stdio: 'inherit' },
  );

  // Create signed ZIP with signature.xml LAST
  execSync(`python "${ZIP_HELPER}" signed "${TEMP}" "${OUTPUT}" "${SIG_FILE}"`, { stdio: 'inherit' });
}

rmSync(TEMP, { recursive: true, force: true });
rmSync(UNSIGNED, { force: true });

const size = (readFileSync(OUTPUT).length / 1024).toFixed(1);
const signingStatus = unsignedMode ? 'Unsigned' : 'Signed';
console.log(`\n Done!  ${signingStatus} ${WGT_NAME}  (${size} KB)`);
console.log(`   ${OUTPUT}\n`);
