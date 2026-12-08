# Invoice E2E smoke

This suite is intentionally separate from `pnpm test:e2e`.

```bash
SMOKE_BASE_URL=https://staging.example.com \
SMOKE_DATABASE_URL=postgres://.../helpful_staging \
SMOKE_EMAIL=... \
SMOKE_PASSWORD=... \
pnpm test:smoke
```

Set `SMOKE_BROWSER_PATH` to use a system Chrome instead of the bundled Chromium:

```bash
SMOKE_BROWSER_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" pnpm test:smoke
```

It creates a unique invoice/customer/free-line service, applies a total discount, pays it, amends the paid invoice, checks the print preview, then deletes the test rows.

Guards:

- production URL is refused unless `SMOKE_ALLOW_PRODUCTION=1`;
- a database URL containing `prod` is refused unless the same override is set;
- the regular Playwright config does not include `tests/smoke`.

Set `SMOKE_ALLOW_PRODUCTION=1` only for a deliberate, supervised production smoke with a disposable admin account.
