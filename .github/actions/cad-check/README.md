# Arrow CAD check

One shared CAD check for Arrow's project repositories. A project's pull request workflow calls it
instead of pinning its own copy of the checker, so Arrow's daily SolidCraft upgrade is one change
here rather than a pull request in every repository.

It fetches the pull request's base and head into a bare, blobless clone (nothing is checked out
and no code from the pull request runs) and finds their merge base: where the pull request
branched off, or its last merge from the base branch. Comparing with the merge base rather than
the base branch's tip checks what the pull request itself changes; a pull request that is behind
would otherwise seem to undo every CAD change merged since. When no section file changed since
the merge base it says so and passes at once, without installing SolidCraft. Otherwise it runs
[`app/scripts/cad/check/verify.py`](../../../app/scripts/cad/check/verify.py) `ci MERGE_BASE HEAD`
from this action's own copy of arrow-superapp. That rebuilds every published section with the
SolidCraft release in [`app/scripts/cad/solidcraft.json`](../../../app/scripts/cad/solidcraft.json)
and writes the result to the job summary. Today it checks Caribou PT1.5's sections; other
projects follow once their sections are in the checker.

```yaml
# .github/workflows/cad.yml in a project repository
name: CAD
on:
  pull_request:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: cad-${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  rebuild:
    name: Rebuild CAD
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: Arrow-air/arrow-superapp/.github/actions/cad-check@main
```

- Use the `pull_request` event, not `pull_request_target`: the check needs no token or secrets.
- Leave out a `paths` filter: a required check has to report on every pull request (one whose
  workflow a filter skipped waits for it and can't merge), and the action passes in seconds when
  no section changed.
- `@main` follows Arrow's current SolidCraft release. A repository that must not move can pin a
  commit SHA of arrow-superapp instead, and then has to bump it itself.
- Inputs `base-sha`, `head-sha` and `pull-request` default to the pull request in the event.
