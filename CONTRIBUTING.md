# Working on letsMeet

```
git clone https://github.com/ltt026/letsMeet && cd letsMeet
npm test                    # needs Node 22, nothing to install
python3 -m http.server 8123 # then open http://localhost:8123
```

- Read [README.md](README.md) for how it works, [TODO.md](TODO.md) for what's next and [docs/DATA.md](docs/DATA.md) for storage.
- Make a branch, open a pull request into `main`, and have the other person look before merging.
- Add a test for every bug you fix. Run `npm run cases` afterwards to refresh `EDGE_CASES.md`.
- Never commit API keys, real phone numbers or real calendars. The repo is public.
