# Update branches with enabled auto-merge action

Inputs:
 - token (required) - Github token required to push the commit to the branch
 - head (required)  - Name of yours main branch which needs to be updated

Use example: 

```sh
name: PR update

on:
  push:
    branches:
      - "master"

jobs:
    autoupdate:
        runs-on: ubuntu-latest
        steps:
            - uses: actions/checkout@v3
            - name: Update AutoMerged Pull Request
              uses: GithubActionTestingOrg/AutoMergeAction@v2.1
              with:
                  token: ${{ secrets.GH_TOKEN }}
                  head: 'master'
```

## Testing dependency updates

Run with Node.js 24:

```sh
COREPACK_ENABLE_AUTO_PIN=0 corepack yarn@1.22.22 install --frozen-lockfile --non-interactive
npm test
```

The tests build the action with the installed dependencies and run it against
mock GitHub API responses. They need no GitHub token and do not change `bin/index.js`.
The **Action tests** workflow runs the same suite on pull requests and pushes.
