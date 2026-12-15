# Contributing

## Git Workflow

Submit feature and fix PRs against `develop`, the default development branch.
Reserve `main` for stable releases. The release workflow fast-forwards `main` from `develop`.

Sign off commits with DCO:

```
Signed-off-by: Your Name <your.email@example.com>
```

## Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

Format: `type(scope): message`

Scope is optional but recommended for clarity (e.g., `fix(webcam): ...`, `feat(console): ...`).

Types:

- `feat` - New feature
- `fix` - Bug fix
- `docs` - Documentation
- `refactor` - Code refactoring
- `style` - Formatting changes
- `test` - Adding tests
- `chore` - Maintenance

## Before Submitting

```bash
npm run format
npm run lint:fix
npm run test:unit
```
