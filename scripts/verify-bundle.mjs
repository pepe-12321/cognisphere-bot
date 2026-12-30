#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const bundleCandidates = [
  'src-tauri/target/release/bundle',
  'src-tauri/target/universal-apple-darwin/release/bundle',
  'src-tauri/target/aarch64-apple-darwin/release/bundle',
  'src-tauri/target/x86_64-apple-darwin/release/bundle',
  'src-tauri/target/x86_64-pc-windows-msvc/release/bundle',
];
const bundleRoot = bundleCandidates
  .map((candidate) => path.resolve(candidate))
  .find((candidate) => fs.existsSync(candidate));
const distRoot = path.resolve('dist');
if (!bundleRoot) {
  console.error(
    'No existe ningún bundle en src-tauri/target/{release,universal-apple-darwin/release,...}. Ejecuta primero npm run tauri:build.',
  );
  process.exit(1);
}
if (!fs.existsSync(distRoot)) {
  console.error('No existe dist/. Ejecuta primero npm run build.');
  process.exit(1);
}

const forbidden = [
  'cognisphere-store.json',
  'cognisphere-store.backup.json',
  'cognisphere-session.json',
  'cognisphere-secrets.json',
  'cognisphere-byok.json',
  'cognisphere-mcp.json',
  'cognisphere-master.key',
  '.env',
  '.env.local',
];
const forbiddenExtensions = ['.cogni'];

const secretPatterns = [
  { label: 'clave OpenRouter', regex: /sk-or-v1-[a-zA-Z0-9]{24,}/ },
  { label: 'clave OpenAI', regex: /sk-(?:proj|svcacct)-[A-Za-z0-9_-]{20,}/ },
  { label: 'clave Anthropic', regex: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { label: 'token GitHub', regex: /gh[pousr]_[A-Za-z0-9]{30,}/ },
  { label: 'PAT GitHub', regex: /github_pat_[A-Za-z0-9_]{20,}/ },
  { label: 'clave Google API', regex: /AIza[0-9A-Za-z_-]{35}/ },
  { label: 'clave privada PEM', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { label: 'JWT service_role', regex: /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/ },
];

const homeDir = os.homedir();
// En los runners efímeros de GitHub Actions el compilador incrusta la ruta del
// usuario del runner (p. ej. C:\Users\runneradmin en el binario de Windows).
// Esa ruta no es dato personal del desarrollador; se ignora solo en CI y solo
// para los nombres de usuario estándar de runner.
const isCiRunnerHome =
  process.env.CI === 'true' && /^(runner|runneradmin)$/i.test(path.basename(homeDir || ''));
const homeNeedle =
  !isCiRunnerHome && homeDir && homeDir.length > 3 ? homeDir : null;

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

const violations = [];
const bundleFiles = walk(bundleRoot);
for (const file of bundleFiles) {
  const base = path.basename(file);
  if (forbidden.includes(base)) violations.push(`Archivo sensible empaquetado: ${file}`);
  if (forbiddenExtensions.some((ext) => base.endsWith(ext))) {
    violations.push(`Copia de seguridad empaquetada: ${file}`);
  }
  if (/^sk-or-v1-[a-f0-9]{20,}/i.test(base)) violations.push(`Clave en nombre de archivo: ${file}`);
}

function scanContent(file, relativeLabel) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return;
  }
  if (!stat.isFile() || stat.size > 8 * 1024 * 1024) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const pattern of secretPatterns) {
    // Un JWT largo puede ser la anon/publishable key pública de Supabase; solo
    // se marca como violación si su payload contiene "service_role".
    if (pattern.label === 'JWT service_role') {
      const matches = text.match(new RegExp(pattern.regex.source, 'g')) ?? [];
      for (const token of matches) {
        try {
          const payload = JSON.parse(
            Buffer.from(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
          );
          if (payload?.role === 'service_role') {
            violations.push(`${pattern.label} incrustada en ${relativeLabel}`);
          }
        } catch {
          // Un JWT que no se puede decodificar no se considera prueba de secreto.
        }
      }
      continue;
    }
    if (pattern.regex.test(text)) {
      violations.push(`${pattern.label} incrustada en ${relativeLabel}`);
    }
  }
  if (homeNeedle && text.includes(homeNeedle)) {
    violations.push(`Ruta personal del equipo incrustada (${homeNeedle}) en ${relativeLabel}`);
  }
}

const distFiles = walk(distRoot);
for (const file of distFiles) {
  scanContent(file, `dist/${path.relative(distRoot, file)}`);
}

// Escanea también los archivos de texto pequeños del bundle (desktop files,
// configuraciones, scripts de empaquetado) y el binario principal si existe.
const bundleTextExtensions = new Set([
  '.json', '.js', '.mjs', '.cjs', '.html', '.htm', '.css', '.txt', '.md',
  '.yml', '.yaml', '.toml', '.desktop', '.service', '.plist', '.sh',
]);
for (const file of bundleFiles) {
  if (bundleTextExtensions.has(path.extname(file).toLowerCase())) {
    scanContent(file, `bundle/${path.relative(bundleRoot, file)}`);
  }
}
const binaryCandidates = [
  'src-tauri/target/release/cognisphere-bot',
  'src-tauri/target/release/cognisphere-bot.exe',
  'src-tauri/target/universal-apple-darwin/release/cognisphere-bot',
  'src-tauri/target/aarch64-apple-darwin/release/cognisphere-bot',
  'src-tauri/target/x86_64-apple-darwin/release/cognisphere-bot',
  'src-tauri/target/x86_64-pc-windows-msvc/release/cognisphere-bot.exe',
];
for (const candidate of binaryCandidates) {
  const mainBinary = path.resolve(candidate);
  if (fs.existsSync(mainBinary)) {
    scanContent(mainBinary, `binario principal (${path.relative(process.cwd(), mainBinary)})`);
  }
}

if (violations.length > 0) {
  console.error('❌ El bundle contiene datos de usuario o secretos:');
  for (const violation of violations) console.error(' -', violation);
  process.exit(1);
}

if (bundleFiles.length === 0) {
  console.error('❌ El bundle está vacío.');
  process.exit(1);
}
if (distFiles.length === 0) {
  console.error('❌ dist/ está vacío.');
  process.exit(1);
}

console.log(
  `✅ Bundle verificado: ${bundleFiles.length} archivos, sin datos de usuario ni secretos; ` +
    `${distFiles.length} archivos de frontend escaneados en busca de secretos.`,
);
for (const file of bundleFiles.slice(0, 20)) {
  console.log('  ·', path.relative(bundleRoot, file));
}
