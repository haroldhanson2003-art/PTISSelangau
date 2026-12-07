#!/usr/bin/env node
/**
 * Pelayan statik pembangunan (tanpa dependensi).
 * Guna: npm run dev   →   http://localhost:5173
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

// Nonce per request, injected into the inline <script>/<style> in index.html
// and echoed in the Content-Security-Policy so the app stays strict without
// 'unsafe-inline' (the standard PWA/SPA CSP pattern).
function generateNonce() {
  return crypto.randomBytes(16).toString('base64').replace(/[^A-Za-z0-9]+/g, '');
}

// Strict Content-Security-Policy for the PTIS SPA.
//  - 'self' for all local scripts/styles/images/fonts
//  - nonce for the single inline <script> (recovery) + <style> (fallback color)
//  - connect-src restricted to the Google Apps Script backend + Google OAuth.
//    script.googleusercontent.com is required because /macros/.../exec answers
//    with a 302 to that host, and Chrome applies connect-src across redirects.
//  - object-src 'none' (no plugin content) + frame-ancestors 'none' (clickjacking)
//  - report-uri 'self' (legacy, still honoured by Chrome/Firefox)
// HSTS (Strict-Transport-Security) is deliberately NOT set here: this is a plain
// HTTP dev server, browsers ignore HSTS on http://localhost and caching it would
// poison localhost. Set it on the production HTTPS host instead.
function buildCSP(nonce) {
  return [
    "default-src 'self'",
    "script-src 'self' 'nonce-" + nonce + "' https://accounts.google.com",
    "style-src 'self' 'nonce-" + nonce + "'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self' https://script.google.com https://script.googleusercontent.com https://accounts.google.com https://www.googleapis.com https://mail.google.com",
    "form-action 'self' https://accounts.google.com https://script.google.com",
    "frame-src 'self' https://accounts.google.com https://www.googleapis.com",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "child-src 'self' https://accounts.google.com https://www.googleapis.com",
    "report-uri 'self'"
  ].join('; ');
}

// Inject the per-request nonce into the inline <script> and <style> tags of the
// served HTML so the CSP nonce actually matches. No-op for non-HTML responses.
function injectNonce(html, nonce) {
  if (typeof html !== 'string') return html;
  const n = ' nonce="' + nonce + '"';
  return html
    .replace(/<script(?![^>]*nonce=)([^>]*)>/gi, '<script' + n + '$1>')
    .replace(/<style(?![^>]*nonce=)([^>]*)>/gi, '<style' + n + '$1>');
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.gs': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf'
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';

    const filePath = path.resolve(root, '.' + pathname);
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Akses ditolak.');
      return;
    }

    let target = filePath;
    const info = await stat(target).catch(() => null);
    if (info && info.isDirectory()) target = path.join(target, 'index.html');

    const data = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';

    // For HTML pages, inject the per-request nonce into inline <script>/<style>
    // and build the matching strict CSP; other assets carry the same headers.
    let body = data;
    let csp;
    const relPath = path.relative(root, target).split(path.sep).join('/');
    // Halaman ujian di tests/ menjalankan Code.gs melalui new Function(), yang
    // memerlukan 'unsafe-eval' dan tidak boleh hidup di bawah CSP ketat app.
    const isTestHarness = relPath.startsWith('tests/');
    if (ext === '.html' && !isTestHarness) {
      const nonce = generateNonce();
      body = injectNonce(data.toString('utf-8'), nonce);
      csp = buildCSP(nonce);
    }

    const headers = {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    };
    if (csp) headers['Content-Security-Policy'] = csp;

    res.writeHead(200, headers);
    res.end(body);
  } catch (err) {
    const notFound = err && (err.code === 'ENOENT' || err.code === 'EISDIR');
    res.writeHead(notFound ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(notFound ? 'Fail tidak dijumpai.' : 'Ralat pelayan: ' + err.message);
  }
});

server.listen(port, host, () => {
  console.log('');
  console.log('  PTIS sedang berjalan:');
  console.log('  → http://localhost:' + port);
  console.log('');
  console.log('  Tekan Ctrl+C untuk berhenti.');
});
