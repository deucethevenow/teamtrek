# Contributing

1. Set up as described in [README.md](README.md#development).
2. Rules go in `shared/challenge.ts` (used by both Slack and the website); season settings go in `challenge.config.ts`.
3. Before pushing, run `npm run typecheck`, `npm run build` and `npm test` with `TEST_DATABASE_URL` set.
4. Never commit passwords, tokens or `.env` files.
