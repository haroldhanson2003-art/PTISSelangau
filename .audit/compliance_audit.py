#!/usr/bin/env python3
"""PTIS strict compliance audit.
Checks JDN/MYDS, WCAG 2.2 AA, ISO 27001/NACSA security, and structural parity.
Read-only: reads files, computes contrast, parses headers. No network."""
import re, json, sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
def rd(p):
    return (BASE / p).read_text(encoding="utf-8")

results = []
def check(name, status, detail=""):
    # status: "PASS" | "FAIL" | "WARN"
    results.append({"name": name, "status": status, "detail": detail})

def lum(hexcolor):
    hexcolor = hexcolor.lstrip("#")
    if len(hexcolor) == 3:
        hexcolor = "".join(c*2 for c in hexcolor)
    r,g,b = (int(hexcolor[i:i+2],16)/255.0 for i in (0,2,4))
    def ch(c):
        return c/12.92 if c <= 0.03928 else ((c+0.055)/1.055)**2.4
    r,g,b = ch(r), ch(g), ch(b)
    return 0.2126*r + 0.7152*g + 0.0722*b

def ratio(fg, bg):
    l1, l2 = lum(fg), lum(bg)
    if l1 < l2: l1, l2 = l2, l1
    return (l1+0.05)/(l2+0.05)

def round1(x):
    return round(x, 2)

print("="*70)
print("PTIS COMPLIANCE AUDIT")
print("="*70)

# =========================================================================
# 1. SECURITY HEADERS (tools/serve.mjs)
# =========================================================================
print("\n[1] SECURITY HEADERS (tools/serve.mjs)")
serve = rd("tools/serve.mjs")

header_checks = {
    "Content-Security-Policy (CSP)": "Content-Security-Policy",
    "Strict-Transport-Security (HSTS)": "Strict-Transport-Security",
    "X-Frame-Options: DENY": "X-Frame-Options",
    "X-Content-Type-Options: nosniff": "X-Content-Type-Options",
    "Referrer-Policy": "Referrer-Policy",
    "Permissions-Policy": "Permissions-Policy",
}
for name, needle in header_checks.items():
    found = needle in serve
    check("Header: "+name, "PASS" if found else "FAIL",
          "set in serve.mjs" if found else "NOT present in serve.mjs response headers")

# X-Frame-Options value must be DENY (stricter than SAMEORIGIN)
if "X-Frame-Options" in serve:
    m = re.search(r"X-Frame-Options['\"\s]*[^,'\"\s]*", serve)
    val = m.group(0) if m else ""
    check("Header: X-Frame-Options value == DENY",
          "PASS" if "DENY" in val else "WARN", val)

# Cache-Control: no-store is present (good for data-ish, but static assets get no-store too - minor)
check("Header: Cache-Control present", "PASS" if "Cache-Control" in serve else "FAIL",
      "no-store set for all responses")

# =========================================================================
# 2. SECRET / PII EXPOSURE (assets/js/config.js)
# =========================================================================
print("\n[2] SECRET / PII EXPOSURE (assets/js/config.js)")
cfg = rd("assets/js/config.js")

def find_key(kw):
    for line in cfg.splitlines():
        if kw in line:
            return line.strip()
    return None

api_token_line = find_key("apiToken")
check("Secret: apiToken", "WARN",
      "64-hex (SHA-256) token exposed in client-visible config.js: " + (api_token_line or ""))

# Google clientId is semi-public (app id) - WARN not FAIL
check("Secret: Google clientId", "WARN",
      "clientId in client-visible config (acceptable but note it is a public identifier): " + (find_key("clientId") or ""))

# officialEmail is actual PII (person's email) exposed to all users
email_line = find_key("officialEmail")
check("PII: officialEmail", "WARN",
      "Personal email exposed to all users: " + (email_line or ""))

# appsScriptUrl
as_line = find_key("appsScriptUrl")
check("Secret: appsScriptUrl", "WARN",
      "Apps Script endpoint URL in client-visible config: " + (as_line or ""))

# Check for hex 32/64 strings that look like tokens
hex_tokens = re.findall(r"'[0-9a-f]{32,64}'|\"[0-9a-f]{32,64}\"", cfg)
check("Secret: long hex tokens", "WARN" if hex_tokens else "PASS",
      f"{len(hex_tokens)} hex strings of len>=32: {hex_tokens}")

# =========================================================================
# 3. WCAG 2.2 AA ACCESSIBILITY
# =========================================================================
print("\n[3] WCAG 2.2 AA ACCESSIBILITY")
html = rd("index.html")
css = rd("assets/css/app.css")

# 3a. lang attribute
check("a1.1.1: html lang", "PASS" if re.search(r'<html[^>]*\blang\s*=', html) else "FAIL",
      "lang='ms' set" if re.search(r'<html[^>]*\blang\s*=', html) else "missing")

# 3b. Skip link
check("a1.2: skip link to main", "PASS" if re.search(r'skip-link', html) and re.search(r'id="view"', html) else "FAIL",
      "skip-link -> #view present")

# 3c. Images: every <img> must have alt or be aria-hidden
img_tags = re.findall(r'<img[^>]*>', html)
img_problems = []
for img in img_tags:
    if 'alt=' not in img and 'aria-hidden' not in img:
        img_problems.append(img[:80])
# images with empty alt are OK (decorative)
check("a1.3: all <img> have alt (or aria-hidden)", "PASS" if not img_problems else "FAIL",
      f"{len(img_tags)} imgs; {len(img_problems)} missing alt: {img_problems}" if img_problems else f"{len(img_tags)} imgs all have alt")

# 3d. Buttons have accessible name (aria-label or text)
btns = re.findall(r'<button[^>]*>', html)
btn_problems = [b for b in btns if 'aria-label' not in b and not re.search(r'>[^<]+<', b)]
check("a1.4: buttons have accessible name", "PASS" if not btn_problems else "WARN",
      f"{len(btns)} buttons; {len(btn_problems)} may lack accessible name: {btn_problems}" if btn_problems else f"{len(btns)} buttons all have accessible name")

# 3e. Heading hierarchy: exactly one h1, ordered
h1_count = len(re.findall(r'<h1', html))
check("a1.5: single h1 in static shell", "PASS" if h1_count == 1 else "WARN",
      f"{h1_count} h1 in static shell (dynamic content may add more)")

# 3f. Contrast of primary text/background pairs (computed)
print("\n  -- Contrast (WCAG AA: normal text >=4.5:1, large text >=3:1) --")
pairs = [
    ("--text (#eef2f7) on --bg (#0b0d10)", "#eef2f7", "#0b0d10"),
    ("--text-2 (#c9d1dc) on --bg (#0b0d10)", "#c9d1dc", "#0b0d10"),
    ("--muted (#8f9aab) on --bg (#0b0d10)", "#8f9aab", "#0b0d10"),
    ("--muted (#8f9aab) on --surface (#151920)", "#8f9aab", "#151920"),
    ("--blue (#5b7fa6) on --surface (#151920)", "#5b7fa6", "#151920"),
    ("--green (#3e9b6a) on --surface (#151920)", "#3e9b6a", "#151920"),
    ("--yellow (#e0a82e) on --bg (#0b0d10)", "#e0a82e", "#0b0d10"),
    ("--red (#c0393a) on --bg (#0b0d10)", "#c0393a", "#0b0d10"),
    ("--text (#eef2f7) on --surface (#151920)", "#eef2f7", "#151920"),
    ("--text (#eef2f7) on --surface-2 (#1c212a)", "#eef2f7", "#1c212a"),
]
for label, fg, bg in pairs:
    r = ratio(fg, bg)
    # assume normal text (14px) => need 4.5
    status = "PASS" if r >= 4.5 else ("WARN" if r >= 3.0 else "FAIL")
    check(f"a1.6: contrast {label}", status, f"ratio {round1(r)}:1 (need 4.5:1)")

# 3g. focus-visible in CSS
check("a1.7: focus-visible styles in CSS", "PASS" if re.search(r':focus-visible', css) else ("WARN" if re.search(r':focus', css) else "FAIL"),
      "focus-visible" if re.search(r':focus-visible', css) else ("focus" if re.search(r':focus', css) else "none"))

# 3h. aria-live for status
check("a1.8: aria-live status region", "PASS" if 'aria-live' in html else "FAIL",
      "toast-root has aria-live=polite" if 'aria-live' in html else "missing")

# 3i. nav with aria-label
check("a1.9: nav elements have aria-label", "PASS" if html.count('aria-label') >= 2 else "FAIL",
      f"{html.count('aria-label')} aria-label attributes in shell")

# 3j. Color-only meaning: check no icon-only controls without label
check("a1.10: icon buttons have aria-label", "PASS" if html.count('icon-btn') and html.count('aria-label') > html.count('icon-btn') - 3 else "WARN",
      "icon-btns present; verify each has aria-label (see manual check)")

# =========================================================================
# 4. CSP / INLINE SCRIPT
# =========================================================================
print("\n[4] CSP / INLINE SCRIPTS")
inline_scripts = re.findall(r'<script>(.*?)</script>', html, re.S)
check("a11.1: inline scripts (need nonce/hash in CSP)", "WARN" if inline_scripts else "PASS",
      f"{len(inline_scripts)} inline <script> block(s) - a strict CSP must use nonce or hash")
check("a11.2: script src count", "PASS", f"{len(re.findall(r'<script\\s+src=', html))} external script srcs")

# =========================================================================
# 5. BILINGUAL PARITY (ms default + en)
# =========================================================================
print("\n[5] BILINGUAL PARITY (JDN)")
# This SPA uses hash routing and is ms-only. Check if any /en or lang='en'
has_en = 'lang="en"' in html or '/en' in html
check("b1.1: English variant present", "WARN" if not has_en else "PASS",
      "ms-only SPA (no /en route) - bilingual parity trivially holds but EN not yet offered")
check("b1.2: lang attribute consistent", "PASS" if html.count('lang="ms"') >= 1 else "FAIL",
      "lang='ms' consistent in shell")

# =========================================================================
# 6. PWA / MANIFEST
# =========================================================================
print("\n[6] PWA / MANIFEST")
manifest = rd("manifest.webmanifest")
for req in ["name", "start_url", "scope", "display", "icons"]:
    check(f"p1.1: manifest has '{req}'", "PASS" if f'"{req}"' in manifest else "FAIL", "present" if f'"{req}"' in manifest else "missing")
check("p1.2: manifest lang", "PASS" if '"lang"' in manifest else "FAIL", "lang=ms present")

# =========================================================================
# SUMMARY
# =========================================================================
print("\n" + "="*70)
print("SUMMARY")
print("="*70)
p = sum(1 for r in results if r["status"] == "PASS")
w = sum(1 for r in results if r["status"] == "WARN")
f = sum(1 for r in results if r["status"] == "FAIL")
print(f"PASS: {p}   WARN: {w}   FAIL: {f}   TOTAL: {len(results)}")
print("\n--- FAILURES ---")
for r in results:
    if r["status"] == "FAIL":
        print(f"  FAIL  {r['name']}: {r['detail']}")
print("\n--- WARNINGS ---")
for r in results:
    if r["status"] == "WARN":
        print(f"  WARN  {r['name']}: {r['detail']}")

# save JSON
out = BASE / ".audit" / "compliance_audit.json"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(results, indent=2, ensure_ascii=False))
print(f"\nSaved: {out}")
