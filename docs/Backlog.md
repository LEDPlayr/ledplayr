# Backlog

Ideas to come back to. Larger pieces of work have their own plan in this directory.

## Lip sync

Has its own plan: `docs/LipSync.md`.

## Buttons

Has its own plan: `docs/Buttons.md`.

## Documentation, after buttons

The files in `docs/` are mostly plans with milestones, written for building things, not
for reading. Once buttons are done, either drop them or turn the useful ones into user
documentation: how to use the layout, the sequence editor, pictures, lip sync, syncing and
buttons, and the button protocol.

Then publish it on the website, `ledplayr.github.io`, which is a separate GitHub repo
(checked out next to this one locally). It's a SvelteKit site with hand-written pages
(getting started, about, developers, roadmap, screenshots) and its own GitHub Pages
workflow. The docs stay in this repo, with the code, and the site pulls them in when it
builds: its workflow checks out this repo, which needs no token while this repo is public,
and this repo's own workflow can tell it to rebuild when `docs/` changes, with a
`repository_dispatch` event and a token that's allowed to trigger it. The site is
also due:

- a dependency update (last done 2025-05-02),
- new screenshots,
- its roadmap and getting started brought up to date with the README.
