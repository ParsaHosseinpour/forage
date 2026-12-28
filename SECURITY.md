# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Forage (including auth/RLS isolation, `api/mcp`, `api/barcode`, `api/import-recipe`, or `api/recipe-meta`), please **do not** open a public GitHub issue.

Instead, report it privately through **GitHub Security Advisories**:

- https://github.com/ParsaHosseinpour/forage/security/advisories/new

If GitHub Security Advisories is unavailable or you need to reach the maintainer about an urgent disclosure, open a minimal public issue asking for a private contact channel without sharing exploit details or sensitive data.

## What to Include

- Affected URL, endpoint, or file path
- Steps to reproduce (or a minimal proof of concept)
- Potential impact (data exposure, SSRF, auth bypass, etc.)
- Any suggested fix if you have one

## Scope

In scope:
- `https://forages.cv` and its serverless endpoints (`/api/*`)
- Companion app `https://check.forages.cv` (`ParsaHosseinpour/forage-check`) shares the same Supabase project — please mention if an issue affects shared auth or `fridge_items`

Out of scope:
- Automated volumetric DoS / free-tier exhaustion tests against live production services
- Vulnerabilities requiring physical access to an unlocked user device

## Response Expectations

Forage is maintained as an independent open-source project. Reports are reviewed on a best-effort basis and patched as quickly as practical, typically within a few days for high-severity issues.
