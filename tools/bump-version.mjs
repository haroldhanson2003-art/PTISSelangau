#!/usr/bin/env node
/* PTIS · penaik taraf versi aset
   Guna: node tools/bump-version.mjs 2.4.0

   Mengemas kini semua tempat versi dirujuk supaya cache PWA (sw.js) dan
   parameter ?v= pada <link>/<script> sentiasa sepadan. Fail ditulis sebagai
   UTF-8 tanpa BOM — jangan guna Set-Content PowerShell kerana ia menukar
   pengekodan dan merosakkan aksara '·'. */

import { readFileSync, writeFileSync } from 'node:fs';

const next = process.argv[2];
if (!next || !/^\d+\.\d+\.\d+$/.test(next)) {
  console.error('Guna: node tools/bump-version.mjs <major.minor.patch>');
  process.exit(1);
}

const configPath = 'assets/js/config.js';
const configSrc = readFileSync(configPath, 'utf8');
const found = configSrc.match(/version:\s*'(\d+\.\d+\.\d+)'/);
if (!found) {
  console.error('Tidak menjumpai version: di ' + configPath);
  process.exit(1);
}
const from = found[1];

const edits = [
  { path: configPath, find: `version: '${from}'`, replace: `version: '${next}'` },
  { path: 'sw.js', find: `ptis-v${from}`, replace: `ptis-v${next}` },
  { path: 'index.html', find: `?v=${from}`, replace: `?v=${next}`, all: true },
  { path: 'login.html', find: `?v=${from}`, replace: `?v=${next}`, all: true },
  { path: 'index.html', find: `Versi ${from}`, replace: `Versi ${next}`, all: true }
];

let changed = 0;
for (const edit of edits) {
  const src = readFileSync(edit.path, 'utf8');
  if (!src.includes(edit.find)) continue;
  const out = edit.all
    ? src.split(edit.find).join(edit.replace)
    : src.replace(edit.find, edit.replace);
  writeFileSync(edit.path, out, 'utf8');
  changed += 1;
  console.log(`  ${edit.path}: ${edit.find} -> ${edit.replace}`);
}

if (!changed) {
  console.error(`Tiada rujukan kepada ${from} dijumpai.`);
  process.exit(1);
}
console.log(`Versi ${from} -> ${next} selesai.`);
