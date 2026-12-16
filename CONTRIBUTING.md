# Contributing

Thanks for helping! Bug reports, fixes and new checks are all welcome.

1. Fork the repository and create a branch.
2. `npm install`, then make your change.
3. `npm test` and `npm run build` must pass. Try `plugin.zip` in Acode if you changed the editor or the dry run.
4. Add a line to `CHANGELOG.md` for anything users will notice.
5. Open a pull request.

[DEVELOPING.md](DEVELOPING.md) explains how the code is laid out and the rules worth keeping (for example, never bundle `@codemirror/*`).

## Sources and licences
- Language behaviour must come from public documentation or from testing real devices. Don't paste text from paid or copyrighted material into the code or docs.
- Momentum firmware files (such as `.kl` keyboard layouts) are GPL-licensed. Don't add them to this MIT-licensed repository.

## Responsible use
This project is for writing and checking payloads you are allowed to run. Contributions aimed at attacking people or systems without permission won't be accepted.
