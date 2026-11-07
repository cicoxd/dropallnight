/**
 * Hardens the main-process build:
 *   1. javascript-obfuscator over every dist/main/*.js
 *   2. bytenode compiles each module to V8 bytecode (.jsc) inside a real
 *      Electron main process, then the .js sources are deleted
 *   3. dist/main/index.js becomes a two-line loader
 *
 * Run after `npm run build`. Output is what electron-builder packs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import JavaScriptObfuscator from 'javascript-obfuscator';

const require = createRequire(import.meta.url);
const bytenode = require('bytenode');
const here = path.dirname(fileURLToPath(import.meta.url));
const mainDir = path.join(here, '..', 'dist', 'main');

const files = fs.readdirSync(mainDir).filter(f => f.endsWith('.js'));
if (!files.length) throw new Error('dist/main boş; önce npm run build çalıştırın.');

const options = {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.75,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 0.4,
  // debugProtection is off on purpose: in an Electron main process it becomes a
  // 100% CPU loop before the window exists (verified on Electron 45).
  debugProtection: false,
  // Console stays on so a failed start still prints why.
  disableConsoleOutput: false,
  identifierNamesGenerator: 'hexadecimal',
  numbersToExpressions: true,
  renameGlobals: false,
  // selfDefending verifies its own source via Function.prototype.toString; bytenode
  // blanks the source, so the check fails silently. Bytecode replaces it anyway.
  selfDefending: false,
  simplify: true,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayCallsTransform: true,
  stringArrayEncoding: ['rc4'],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayWrappersCount: 2,
  stringArrayWrappersType: 'function',
  stringArrayThreshold: 0.9,
  transformObjectKeys: true,
  unicodeEscapeSequence: false,
  target: 'node',
};

for (const f of files) {
  const p = path.join(mainDir, f);
  // tsc emits require("./x.js"); once x.js is deleted only require("./x") resolves to x.jsc.
  const src = fs.readFileSync(p, 'utf8').replace(/require\((['"])\.\/([A-Za-z0-9_-]+)\.js\1\)/g, 'require($1./$2$1)');
  const out = JavaScriptObfuscator.obfuscate(src, options).getObfuscatedCode();
  fs.writeFileSync(p, out);
  console.log('obfuscated', f);
}

for (const f of files) {
  const p = path.join(mainDir, f);
  const jsc = p.replace(/\.js$/, '.jsc');
  await bytenode.compileFile({ filename: p, output: jsc, electronMain: true, compileAsModule: true });
  console.log('bytecode', path.basename(jsc));
}

for (const f of files) fs.unlinkSync(path.join(mainDir, f));

// The only readable source left in the main process.
fs.writeFileSync(path.join(mainDir, 'index.js'), "require('bytenode');\nmodule.exports = require('./index.jsc');\n");
console.log('loader written; protected build ready');
