# Contributing to Anvecon PDF

Thank you for your interest. Bug reports, translations and pull requests are welcome.

## Before you start

- For anything larger than a small fix, open an issue first so we can agree on the approach.
- Check [ROADMAP.md](ROADMAP.md); in-place editing of existing PDF text is out of scope.

## Rules

The full rules for contributors and AI coding agents are in [AGENTS.md](AGENTS.md). The most
important ones:

- **i18n:** no hardcoded user-visible strings. Add every new key to `locales/tr.ts` (source)
  and to **all 14 locales**; `npm run typecheck` fails otherwise. See
  [src/renderer/src/i18n/README.md](src/renderer/src/i18n/README.md).
- **Licenses:** dependencies must be MIT, Apache-2.0, BSD or ISC (fonts: OFL). No GPL or AGPL
  code or packages. List bundled components in [NOTICE](NOTICE) and the About dialog.
- **Tests:** add or update tests in `test/` for changed behavior.
- **No real documents:** samples and fixtures are generated. Never commit invoices, scans or
  personal data.
- **Security:** keep `contextIsolation`, `sandbox` and `nodeIntegration: false`; new
  privileged features go through a narrow, typed preload API.
- **Name:** the product is written "Anvecon PDF".

## Checks

Before every commit or pull request, all three must pass:

```bash
npm run typecheck
npm test
npm run build
```

Keep commits small and focused, with English commit messages.

## License

By contributing you agree that your contribution is licensed under the
[Apache License 2.0](LICENSE), like the rest of the project.
