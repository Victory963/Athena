# security-audit-skill (vendored, unmodified)

- Source: https://github.com/cloudflare/security-audit-skill
- Commit: `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8` (2026-09-14)
- License: MIT, see [LICENSE](LICENSE). Copyright belongs to its authors.
- Vendored on 2026-11-14. No file was changed. `MANIFEST.json` lists the sha256 of every file; Athena checks the files it uses against that list before a security-audit run and refuses to run if one differs.

Athena never downloads this skill at runtime. To update it, replace this folder with a newer commit, regenerate `MANIFEST.json`, and re-run `npm run check`.

What Athena uses from it: the phase documents and attack-class blocks (copied verbatim into prompts), `report-schema.json`, and the two validators (`validate-findings.cjs`, `validate-coverage-ledger.cjs`), which only read the file they are given. How Athena uses it, and what it deliberately does not do, is in `docs/SECURITY-AUDIT.*.md`.
