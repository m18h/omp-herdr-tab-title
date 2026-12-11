# omp-herdr-tab-title

An [omp](https://omp.sh) extension that names the [herdr](https://herdr.dev) tab an omp session runs in after the session's title, the heading omp shows above the prompt. The title's icon is dropped, so a session titled `LOCK: Discuss Terraform state locking` names its tab exactly that.

Herdr never derives tab names from the terminal title: a tab shows its position until someone renames it. Herdr's own omp integration (`herdr integration install omp`) reports agent state and the session for restore, but does not touch tab names. This extension fills that gap and works alongside it.

## Install

Clone the repository into omp's user extensions directory; omp loads the `omp.extensions` entry of its `package.json` at startup:

```bash
git clone https://github.com/m18h/omp-herdr-tab-title ~/.omp/agent/extensions/herdr-tab-title
```

Restart omp to load it. Outside herdr it does nothing.

## Behavior

- The tab follows the title within about two seconds of any change: the automatic title after the first prompt, `/rename`, switching or resuming sessions.
- Names you give a tab by hand are kept. The extension only replaces a label that is still herdr's automatic one (the tab's position) or the one it wrote itself, which it records on the pane, so a new omp in the same pane takes the tab over again.
- With two omp panes in one tab, the first to name the tab keeps it.
- Only the interactive root session names the tab; subagents and an omp started from another omp's shell do not.
- Labels are capped at 40 characters.
- When omp exits the tab keeps its last name: herdr's API cannot return a tab to automatic naming.

Tested with herdr 0.9.5 and omp 19.5.0.
