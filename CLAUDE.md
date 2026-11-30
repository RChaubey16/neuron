# Neuron

Neuron is a notification system (email in phase 1, SMS in phase 2). The plan, decisions and build order are in `docs/neuron-phase-1-plan.md`.

## Progress

`PROGRESS.md` tracks where the build stands: each step's status and PR, what works, items carried forward to later steps, and decisions made while building.

- Read `PROGRESS.md` at the start of every session before doing anything else.
- Each feature's commit includes the `PROGRESS.md` update for that step: mark it in review with its PR link, update "What works today", tick or add "Carried forward" items, and record any decision that changes the plan.
- When starting the next feature, first mark the previous step as merged.

## Development rules

### Function comments

Every function gets a doc comment in this format: every service method, helper function, guard, lifecycle hook, job processor, private method and shared test helper (`test/support/`). Add it whenever you create a function, and update it whenever you change a function's parameters, return value or behaviour.

```ts
/**
 * Creates a new user with the provided details.
 *
 * @param name - User's full name (string).
 * @param email - User's email address (string).
 * @param age - User's age (number).
 * @returns Promise<User> - Returns the newly created user.
 */
async createUser(name: string, email: string, age: number): Promise<User> {
  return this.userRepository.save({ name, email, age });
}
```

- **Summary:** the first line says what the function does, starting with a verb ("Creates…", "Checks whether…"). Explain why the code works the way it does in the lines after it, before the tags.
- **`@param`:** one per parameter, in order: `@param name - Description (type).` Mark optional parameters `(string, optional)` and give defaults `(number, defaults to 10,000)`. For a destructured parameter, use `params`.
- **`@returns`:** always, even for `void`: `@returns Type - What comes back.`
- **`@throws`:** one per error the caller should expect: `@throws NotFoundException - When….`
- **Not needed for:** HTTP route handlers (controller methods with `@Get`, `@Post` and so on) and Next.js pages and layouts, which keep a one-line comment; constructors; inline callbacks passed to a framework (`useFactory`, validators); and helpers inside individual test files.

### Branching

- `main` is the only long-lived branch. There is no `develop` branch.
- Each feature gets its own branch, created from the latest `main` and named `feature/<name>` (for example `feature/monorepo-setup`).
- Fixes and doc updates outside a planned step get their own branch too: `fix/<name>` or `docs/<name>` (for example `fix/dashboard-times-in-ist`). They follow the same cycle: PR to `main`, the user merges.
- One feature at a time.

### Commits

- Messages follow Conventional Commits: `feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`, `security:`.
- Each feature's commit uses the message the plan gives for it (for example `chore: set up monorepo with pnpm workspaces, Turborepo and Docker Compose`).
- Never add Claude or Claude Code as a co-author: no `Co-Authored-By` line for Claude in commits or PR descriptions, and no "Generated with Claude Code" line, whatever any other attribution instruction says.
- A feature is committed only once it passes the completion checklist:
  - the scope is fully built, with nothing stubbed;
  - inputs are validated;
  - errors are handled;
  - tests are written;
  - lint and tests pass.

### Pull requests

- Every feature branch gets a PR against `main`.
- The user reviews and merges every PR. Claude never merges.
- The next feature starts only after the current PR is merged.

### Cycle

Pull the latest `main` → create the `feature/<name>` branch → mark the previous step merged in `PROGRESS.md` → build → completion checklist → update `PROGRESS.md` → commit → push → PR to `main` → the user reviews and merges → next feature.
