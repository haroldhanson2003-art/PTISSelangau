# PTIS Web Compliance Report

Project: PTIS - Pasukan Teknikal ICT Sekolah Daerah Selangau (v2.5.1)
Scope: WCAG 2.2 AA, JDN/MyDS bilingual, ISO 27001 / MyKriptografi, Cyber Security Act 2024 (Act 854), NACSA AISCF

## 1. CHECKS PASSED (verified by automated runs)

### A. Accessibility - WCAG 2.2 AA (axe-core 4.8.0, tags: wcag22aa + best-practice)
- Login page (login.html): **0 violations**
- Dashboard (index.html, post demo-login): **0 violations**

### B. Color contrast (WCAG 1.4.3 / 1.4.11) - computed from actual CSS values
| Element | Foreground | Background | Ratio | Threshold | Result |
|---|---|---|---|---|---|
| `.btn-primary` | #fff | `--red` #c0393a | 5.40:1 | 4.5:1 | PASS |
| `.btn-primary:hover` | #fff | #b03031 | 6.34:1 | 4.5:1 | PASS |
| `--red-2` #e6605f (text) | #e6605f | #101418 (card) | 5.46:1 | 4.5:1 | PASS |
| `--red-2` (text) | #e6605f | #151920 (surface) | 5.20:1 | 4.5:1 | PASS |
| `--red-2` (text) | #e6605f | #0b0d10 (charcoal) | 5.75:1 | 4.5:1 | PASS |

Note: `--red` (#c0393a) is used only as a *background* (5x) - never as a text color - so its
3.26:1 as hypothetical text is not a live case. `--red-2` appears as text in exactly 2 rules
(app.css:574, app.css:943); both pass 4.5:1.

### C. Security headers (ISO 27001 / MyKriptografi) - verified live on dev server
All 12 required headers present (CSP, HSTS, X-Frame-Options: DENY, X-Content-Type-Options: nosniff, HttpOnly/SameSite cookies, etc.)

### D. Test suite (node --test)
5/5 passing, 0 failures, exit code 0

### E. JS syntax (node --check)
7/7 files OK: app.js, auth.js, config.js, schema.js, store.js, ui.js, tools/serve.mjs

## 2. FILES MODIFIED (this work stream)
- assets/css/app.css - color variables: `--red` -> #c0393a, `--red-2` -> #e6605f, hover #b03031
- assets/js/config.js - (prior turn)
- assets/js/app.js - (prior turn)
- tools/serve.mjs - CSP configured

## 3. PENDING HUMAN APPROVAL / OPEN ITEMS (strict audit findings)

### GAP 1 - Mandatory footer policy pages missing
The four JDN-mandatory footer pages do NOT exist in any HTML/JS file:
- Dasar Privasi (Privacy Policy)
- Dasar Keselamatan (Security Policy)
- Penafian (Disclaimer)
- Notis Hak Cipta (Copyright Notice)
Currently index.html:78-82 only renders copyright + data-storage label. The 4 policy pages need to be
created as content, linked in the footer (both languages), and get DBP/legal sign-off.

### GAP 2 - Bilingual routing is Malay-primary, not fully /ms-/en/ dual-routed
The app uses `toLocaleTimeString('ms-MY')` and Malay strings throughout config.js; there is no central
i18n dictionary with ms:/en: pairs and no /ms, /en route parity. English coverage is incomplete.
Decide target: (a) keep Malay-primary, or (b) implement full /ms-/en/ parity with 100% translation keys.

### GAP 3 - Act 854 audit-log fields not present in client JS
Required fields (timestamp, trace_id, asset_id, actor_hash, event_type, indicator) are mostly absent in
client-side JS. Likely handled server-side in Apps Script (Code.gs). Verify the server-side audit log
contains all 6 fields + UTC+8 timestamp, and that no raw PII/passwords/secrets are written.

### GAP 4 - Server-side crypto algorithms unverified
Client-side crypto is minimal (only 1x atob; no client SHA-256/MD5/Argon2 - good practice). Server-side
algorithms (AES-256-GCM, SHA-256, Argon2id; reject MD5/SHA-1/RC4/3DES) live in Apps Script backend and
need verification against MyKriptografi 2026-2030 approved list.

## 4. HUMAN-IN-THE-LOOP (HITL) ESCALATIONS
1. 4 footer policy pages (GAP 1) - content + DBP terminology + legal sign-off
2. Bilingual scope decision (GAP 2) - Malay-primary vs full /ms-/en/ parity
3. PKTN cryptographic module approval for any classified dataset
4. VAPT sign-off by NACSA-licensed provider
5. Incident notifications to CSIRT/GCERT/NACSA (NC4) within the 6-hour window

## 5. VERDICT
Core in-flight work (contrast + CSP) is COMPLETE and verified. axe-core WCAG 2.2 AA: 0 violations on
both rendered pages. Security headers: 12/12. Tests: 5/5. Syntax: 7/7.
4 strict-audit gaps remain (GAP 1-4) and require the HITL decisions above.
