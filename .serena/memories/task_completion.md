# Arrivio — Task Completion

When a coding task is complete, run these in order:

```powershell
npx tsc --noEmit                    # TypeScript check
npm run lint                         # ESLint
```

If lint/typecheck passes, work is done. Do NOT commit unless explicitly asked.

## Pre-commit checks

```powershell
git status                           # Review staged/unstaged
git diff                             # Review pending changes
git log --oneline -10                # Review recent history
```

## Commit style

- Conventional Commits format: `type(scope): message`
- Subject ≤50 chars, body only when "why" isn't obvious.
- Message in English, describe the "why".
