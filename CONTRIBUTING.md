# Working on letsMeet

```
git clone https://github.com/lttjiong/letsMeet && cd letsMeet
npm test                    # needs Node 22, nothing to install
npm start                   # the web version, at http://localhost:3000
npm run demo                # the simulated phones, at http://localhost:8123/demo/
```

- Read [README.md](README.md) for how it works, [TODO.md](TODO.md) for what's next and [docs/DATA.md](docs/DATA.md) for storage. To try real texts, see [docs/TEST.md](docs/TEST.md).
- `main` has the latest working version. Make a branch, open a pull request into `main`, and have the other person look before merging.
- Add a test for every bug you fix. Run `npm run cases` afterwards to refresh `EDGE_CASES.md`.
- Add an entry to [CHANGELOG.md](CHANGELOG.md) with every push: what changed, why, and what isn't tested.
- Shared logic goes in `core/`. The demo in `demo/` has to keep working.
- Never commit API keys, real phone numbers or real calendars. The repo is public.
