# Fresh system reset — 2026-12-04

User requested a clean system for live use.

## Kept

- users / roles
- service catalog (204 services, 12 categories)
- suppliers / product styles
- system settings

## Cleared

- customers: 0
- invoices / invoice versions / lines / payment plans: 0
- payments / receipts: 0
- work orders / assignments / deductions / extra works: 0
- municipal orders / lines: 0
- cancellation cases: 0
- custom work requests: 0
- transactional files: 0
- notifications: 0
- audit logs: 0
- number sequences: 0 (next document numbers restart)

## Backup

Before deletion:

```text
/tmp/helpful-full-reset-2026-12-04T03-10-26-942Z.json
```

## Notes

- Browser-local demo data (`homeflow-state-v1`) is separate from Supabase and may still show in demo mode.
- Live customer picker now reads `/customers`, not demo engine.
