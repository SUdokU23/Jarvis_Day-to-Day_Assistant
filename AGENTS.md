# Jarvis development workflow

- Before starting each issue, check for local changes and preserve unrelated work.
- Run `git fetch origin`, switch to main and always pull the latest changes with `git pull --ff-only origin main`.
- Create a fresh issue branch from updated main. Document any unmerged dependencies.
- Verify the changes, push the branch, and open a draft pull request against main with the issue link, test results and outstanding checks. Leave merging to the user.
- After GitHub confirms the PR merged into main, move each linked issue still in Backlog to In Review on GitHub Project 3. Verify the new status. Leave other statuses unchanged and report any board access blocker.
