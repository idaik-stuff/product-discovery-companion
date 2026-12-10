# Plan: CHG-001-codeowners | Assign owners for framework-protected paths

Status: `completed` | Technical owner: `idaik-stuff` | Accepted by / date: `idaik-stuff`, 2026-11-09.
Spec: [spec.md](spec.md) | Verification scope: `broad`.

## System inspection

- `.github/CODEOWNERS.example`: 10 protected paths with `@REPLACE-WITH-OWNER`.
- `scripts/check-ci-setup`: requires `.github/CODEOWNERS` and real owners.
- CI log of PR #2 (run 42632900486): `sdd-policy` exit 3 on the missing file.
- `gh repo view`: private repository owned by `idaik-stuff`.

## Technical approach

Copy the example's protected block, replace the placeholder with `@idaik-stuff`, and
drop the example's "Not active" header comment. Rejected: a team owner (there is no
organization or team); adding product paths (no product code exists yet).

## Affected components and contracts

| Area / path | Proposed change | Impact / consumer |
| --- | --- | --- |
| `.github/CODEOWNERS` | New file, 10 protected paths owned by `@idaik-stuff` | GitHub review requests; `check-ci-setup` in CI |
| `docs/specs/CHG-001-codeowners/` | This change record | Reviewers |

## Risk-proportionate strategy

| Area | Decision, check, or reason it is not affected |
| --- | --- |
| Compatibility and consumers | Only GitHub and `check-ci-setup` read the file; same paths as the shipped example. |
| Data, integrity, and migration | Not affected: no data or schema. |
| Permissions, security, and privacy | Owner is the sole collaborator with write access; no ruleset is active, so nothing blocks merges yet. |
| Failures, load, and availability | Not affected: no runtime code. |
| Change observability | `sdd-policy` output on the next PR shows the setup status. |
| Rollout and feasible recovery | Revert the commit to remove the file; no other state changes. |

## Implementation steps

1. Create `.github/CODEOWNERS` from the example with the real owner; run `check-ci-setup`.
2. After merge, re-run CI on PR #2 to confirm AC-03.

## Verification plan and traceability

| AC / risk | Test, check, or manual procedure | Command / location / environment | Expected result |
| --- | --- | --- | --- |
| AC-01 | CI setup check | `python scripts/check-ci-setup`, local Windows | `local-files-ready`, no errors |
| AC-02 | Manual comparison | `.github/CODEOWNERS` vs `.github/CODEOWNERS.example` | Same 10 paths, real owner |
| AC-03 | CI on a later PR after merge | GitHub Actions, PR #2 | `sdd-policy` passes the CODEOWNERS check |
| AC-04 | This PR's CI | GitHub Actions | Fails on missing base file (expected) |
| Framework integrity | Broad framework verification | `python scripts/verify broad --target framework` | Passed |

## Affected documentation

None beyond this change record.

## Deviations and decisions during execution

None.

## Completion evidence

Verified version or diff: merged as 39d456c (PR #3). Relevant environment: Windows 11, Python 3.13.

| AC / check | Result | Evidence summary / reference |
| --- | --- | --- |
| AC-01 | Passed | `check-ci-setup`: `local-files-ready`, `errors: []` |
| AC-02 | Passed | Same 10 paths in the same order; `@idaik-stuff`; no placeholder |
| AC-03 | Passed | After merge (39d456c), PR #2 CI run 42635347554: `sdd-policy`, `sdd-verify`, `sdd-gate` passed |
| AC-04 | Passed | PR #3 CI run 42634084562: `sdd-policy` failed on the missing base file, as expected |
| Framework integrity | Passed | `verify broad --target framework`: docs passed; 248 tests OK, 12 skipped |

Independent review: the owner (`idaik-stuff`), not the author, merged PR #3; no separate
review comments were recorded. The change was written by Claude Code.

Outstanding items / exceptions: GitHub ruleset not activated (activation steps 2–4).

Delivery: not deployed; repository configuration only.
