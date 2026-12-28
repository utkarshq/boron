# Handoffs

A handoff is a contract between sessions: work one session leaves for another. Open handoffs live in `active/`, one file each, named `<work ID>-<slug>.md`. The pull request that completes the work deletes the file.

Each file has these sections:

- **Work ID and title**
- **From and to:** the role that wrote it and the role that picks it up
- **State:** what is done, with commit SHAs or pull request links
- **Next:** the exact next steps
- **Pass/fail contract:** the commands or observations that prove the work is done
- **Blockers:** what waits on the owner or on another work ID
