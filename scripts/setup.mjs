/**
 * One-time local setup for the server and panel.
 *   npm run setup
 *
 * 1. creates apps/server/.env from .env.example and fills JWT_SECRET / MASTER_KEY
 *    with random values when they are empty or still the placeholder
 * 2. builds packages/shared
 * 3. generates the Prisma client and applies the database migrations
 * 4. loads the demo data (demo@dropallnight.app / demo1234)
 *
 * Safe to run again: existing secrets are kept, migrations and seed are idempotent.
 */
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = path.join(root, 'apps', 'server');
const envFile = path.join(serverDir, '.env');
const envExample = path.join(serverDir, '.env.example');

const step = (title) => console.log(`\n=== ${title} ===`);
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit', shell: true });

step('1/4 apps/server/.env');
if (!fs.existsSync(envFile)) {
  fs.copyFileSync(envExample, envFile);
  console.log('.env.example kopyalandı.');
}
let env = fs.readFileSync(envFile, 'utf8');
const fill = (name, bytes, placeholder) => {
  const re = new RegExp(`^${name}=(.*)$`, 'm');
  const current = env.match(re)?.[1]?.trim() ?? '';
  if (current && current !== placeholder) { console.log(`${name} zaten ayarlı, korundu.`); return; }
  const value = randomBytes(bytes).toString('base64');
  env = re.test(env) ? env.replace(re, `${name}=${value}`) : `${env.trimEnd()}\n${name}=${value}\n`;
  console.log(`${name} üretildi.`);
};
fill('JWT_SECRET', 48, 'change-me-to-a-long-random-string');
fill('MASTER_KEY', 32, '');
fs.writeFileSync(envFile, env);
fs.mkdirSync(path.join(serverDir, 'data'), { recursive: true });

step('2/4 Ortak paket derleniyor');
run('npm run build --workspace=packages/shared');

step('3/4 Veritabanı hazırlanıyor');
run('npx prisma generate', serverDir);
run('npx prisma migrate deploy', serverDir);

step('4/4 Demo verisi yükleniyor');
run('npm run db:seed --workspace=apps/server');

console.log('\nKurulum tamam. Sunucuyu başlatmak için:  npm run dev:server');
console.log('Panel için ikinci pencerede:              npm run dev:web');
console.log('Giriş: demo@dropallnight.app / demo1234');
