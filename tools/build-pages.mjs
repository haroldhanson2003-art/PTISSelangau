#!/usr/bin/env node
/* Salin fail awam sahaja ke folder output (lalai: dist). Guna Node supaya
   berjalan sama pada Windows dan pembina Linux (Cloudflare/GitHub). */
import { cpSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] || 'dist';
const files = ['index.html','login.html','privacy.html','security.html','disclaimer.html',
               'copyright.html','manifest.webmanifest','sw.js','_headers'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of files) { try { cpSync(f, join(out, f)); } catch (e) { console.error('skip', f); } }
cpSync('assets', join(out, 'assets'), { recursive: true });
cpSync('.nojekyll', join(out, '.nojekyll')); 
console.log('built', out, '->', readdirSync(out).join(' '));
