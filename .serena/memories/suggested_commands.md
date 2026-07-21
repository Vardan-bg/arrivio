# Arrivio — Suggested Commands

## Dev server

```powershell
npx expo start --web --clear
```

Runs in a SEPARATE visible console window. URL: `http://localhost:8081`.
Log file: `.logs/expo_run.log` or root `expo_run.log` (gitignored, may be locked by process).

## Test

```powershell
npm test                          # Jest unit tests
npm run test:watch                # Jest watch mode
npm run test:e2e                  # Playwright e2e (starts web server automatically)
```

## Lint / typecheck

```powershell
npm run lint                      # ESLint (expo lint — flat config)
npx tsc --noEmit                  # TypeScript check
npx prettier --check .            # Prettier format check (if run separately)
npx prettier --write .            # Prettier format write (as needed)
```

## Windows shell notes

- Shell is **PowerShell 5.1** — NOT bash.
- `&&` does NOT work in PS 5.1. Use `; if ($?) { next-command }` for sequential chaining.
- `head` / `tail` are not available. Use `Select-Object -First N` / `Select-Object -Last N`.
- `grep` is not available. Use `Select-String -Pattern` (but prefer the Grep tool in opencode).
- File paths with special chars like `()` must be quoted: `"src/app/(app)/file.tsx"`.

## Supabase

```powershell
supabase start                    # Local Supabase stack
supabase db diff                  # Generate migration from local changes
supabase migration list           # List local migrations
```

## Git

```powershell
git status
git diff
git log --oneline -10
git commit -m "type(scope): message"
git push origin main
```
