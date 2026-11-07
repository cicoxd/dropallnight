import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:../data/test.db'; // relative to prisma/
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-test-secret';
process.env.MASTER_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.LOG_LEVEL = 'silent';
process.env.CORS_ORIGIN = 'http://localhost:5173';

const root = path.resolve(import.meta.dirname, '..');
// Fresh throwaway database per test file: remove the file, then push the schema.
for (const f of ['test.db', 'test.db-journal']) { try { fs.unlinkSync(path.join(root, 'data', f)); } catch { /* absent */ } }
execSync('npx prisma db push --skip-generate', { cwd: root, stdio: 'ignore', env: { ...process.env } });
