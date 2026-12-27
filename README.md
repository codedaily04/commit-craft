# commit-craft-cli

AI-powered git commit messages, right from your terminal.

Stage your changes, run `commit-craft commit`, and get a [Conventional Commits](https://www.conventionalcommits.org/) message generated instantly. Accept it, edit it, regenerate it, or bail — all without leaving the terminal.

---

## Features

- **AI commit messages** — generates clean, meaningful commit messages from your staged diff
- **Multi-commit splitting** — splits a large staged diff into multiple logical commits automatically
- **PR description generator** — writes a PR title and description from your branch's commit history
- **Interactive prompt** — Accept, Edit, Regenerate, or Bail on every suggestion
- **Configurable preferences** — customize commit scope, language, subject length, and Groq model globally or per project

---

## Installation

```bash
npm install -g @lukewarm/commit-craft
```

---

## Setup

Get a free API key from [Groq](https://console.groq.com) (takes 2 minutes, no billing required).

Then run:

```bash
commit-craft config --key your_groq_api_key
```

That's it. Your key is saved locally and used for all future commands.

---

## Usage

### Generate a commit message

```bash
git add .
commit-craft commit
```

Reads your staged diff, generates a Conventional Commits message, and shows you an interactive prompt:

```
Suggested commit message:

  feat: add user authentication

? What do you want to do? (Use arrow keys)
❯ Accept
  Edit
  Regenerate
  Bail
```

---

### Split staged changes into multiple commits

```bash
git add .
commit-craft split
```

Analyzes your staged diff and groups changes into logical commits automatically:

```
Found 3 logical commits:

  1. feat: add login endpoint
     - src/auth.ts
     - src/routes.ts
  2. fix: handle empty password validation
     - src/validators.ts
  3. chore: update dependencies
     - package.json

? Proceed with these commits? Yes
 feat: add login endpoint
 fix: handle empty password validation
 chore: update dependencies
```

---

### Generate a PR description

```bash
commit-craft pr
```

Reads all commits ahead of `main` and generates a PR title and description in markdown, ready to paste into GitHub.

If your base branch is not `main`:

```bash
commit-craft pr --base master
```

---

### Configuration & Preferences

View your current resolved configuration:

```bash
commit-craft config
```

Update your API key (stored securely in `~/.commit-craft/config.json` with `0600` permissions):

```bash
commit-craft config --key your_new_api_key
```

Set preferences globally (`~/.commit-craft/config.json`) or per project (`<repo-root>/.commit-craft.json`):

```bash
commit-craft config set scope backend
commit-craft config set language hindi
commit-craft config set max-length 60
commit-craft config set model llama-3.3-70b-versatile
```

By default, `config set` and `config reset` target the current Git repository (`.commit-craft.json`) when inside a repo, or global config otherwise. You can override this with `--global` or `--local`:

```bash
commit-craft config set language english --global
commit-craft config reset --local
```

**Supported preferences:**

| Key | Description | Default |
|---|---|---|
| `scope` | Default Conventional Commit scope (max 50 chars) | `""` |
| `max-length` | Max subject/title length (`20`–`100`) | `72` |
| `language` | Output language (max 30 chars) | `"english"` |
| `model` | Groq model ID (max 100 chars) | `"qwen/qwen3.6-27b"` |

**Precedence:** `Project (.commit-craft.json) > Global (~/.commit-craft/config.json) > Defaults`.  
`commit-craft config reset` restores defaults without deleting your `GROQ_API_KEY`.

---

## Conventional Commits format

All generated messages follow the [Conventional Commits](https://www.conventionalcommits.org/) spec:

| Prefix | When to use |
|--------|-------------|
| `feat` | new feature |
| `fix` | bug fix |
| `chore` | maintenance, dependencies |
| `docs` | documentation changes |
| `refactor` | code restructure, no behaviour change |
| `test` | adding or updating tests |
| `style` | formatting, no logic change |

---

## Powered by

- [Groq](https://groq.com) — fast, free LLM inference
- [qwen/qwen3.6-27b](https://groq.com) — default model (configurable via `commit-craft config set model <model>`)

---

## Development

```bash
npm run build
npx vitest run
```

---

## License

ISC