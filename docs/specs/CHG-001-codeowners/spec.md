# Spec: CHG-001-codeowners | Assign owners for framework-protected paths

Status: `implemented` | Level: `L3` | Level rationale: `L3: changes CI ownership (risk rule ci-governance)`.
Owner: `idaik-stuff` | Scope accepted by / date: `idaik-stuff`, 2026-11-09.
Related changes: CHG-000 framework install (PR #1).

## Problem and goal

Every pull request fails `sdd-policy` because `.github/CODEOWNERS` does not exist:
`check-ci-setup` reports "Missing .github/CODEOWNERS; customize the example first".
Goal: the CI setup check passes on later pull requests, with a real owner for every
framework-protected path.

## Context and current behavior

- The framework install shipped `.github/CODEOWNERS.example` with placeholder owners.
- Observed on PR #2: `sdd-policy` fails with the error above; `sdd-gate` fails as a result.
- The repository is private, owned by `idaik-stuff`, who is the only collaborator.
- No ruleset is active, so GitHub does not yet enforce code-owner reviews.

## Scope and non-goals

Includes: creating `.github/CODEOWNERS` from the example, with `@idaik-stuff` as owner of
every protected path, keeping the protected block last.

Does not include: activating the GitHub ruleset, required reviews or branch protection
(activation steps 2–4); product ownership lines (there is no product code yet).

## Expected behavior

- `check-ci-setup` finds no local errors.
- Every path in the example's protected block has exactly the real owner `@idaik-stuff`.
- No `@REPLACE-WITH-OWNER` placeholder remains.

## Acceptance criteria

| ID | Scenario / precondition | Action | Observable outcome |
| --- | --- | --- | --- |
| AC-01 | CODEOWNERS added | Run `python scripts/check-ci-setup` | `status: local-files-ready`, `errors: []` |
| AC-02 | CODEOWNERS added | Compare its paths with `.github/CODEOWNERS.example` | Same paths, same order, owner `@idaik-stuff`, no placeholder |
| AC-03 | This change merged into `main` | Re-run CI on a later PR (for example PR #2) | `sdd-policy` no longer fails on the missing CODEOWNERS |
| AC-04 | Boundary: this PR's own CI | CI runs with the base (`main`) policy | `sdd-policy` still fails here, because the base lacks the file; expected, not a defect |

## Constraints and compatibility

The protected block must stay last in the file (the framework's CI setup check and
the example require it). The owner must have write access to the repository.

## Acceptance and next steps

Scope acceptance: accepted by the owner on 2026-11-09 ("Yes, add CODEOWNERS", with
`@idaik-stuff` as owner).

Related plan: [plan.md](plan.md). States and completion rules: `docs/specs/README.md`.
