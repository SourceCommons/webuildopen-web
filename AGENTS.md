# Working on We Build Open

For everyone who changes this site, with or without an AI assistant.

**Read [DECISIONS.md](DECISIONS.md) first.** It holds the purpose of the site and the choices in force: design, journeys,
privacy, writing and words. A change follows them.

- **Ask first for a new important feature**, or for a change that departs from a choice in `DECISIONS.md`: open a draft
  pull request with a first small commit, describe the idea in a few lines, and wait for the agreement of the owner of the
  site.
- **This repository does not use issues.** Propose a fix or an idea in a pull request.
- **Write in English**: code, comments, guides, commit messages and pull requests. Keep it short and simple.
- **Everything here is public.** Never add a secret, a personal detail or the name of a person.
- **The site speaks French and English.** Change both texts together, in `app/content`.
- **Test before you propose a change**: `npm run check`, then `npm run test:e2e` when a page changes.
- **Propose every change in a pull request.** What reaches `main` goes online once the tests pass. Never run
  `npm run deploy` for the live site.
- **Keep the guides true.** Correct or remove any line that your change makes wrong, in the same pull request.

[README.md](README.md) explains how to run the site. [docs/PRODUCTION.md](docs/PRODUCTION.md) covers the live site and the
database: read it before you add a migration.
