# Changelog

What changed in each version of Underlings, newest first. Each line is a merged change: `npm run release` drafts the next section from the ones merged since the last release.

## 1.11.0 (2026-12-23)

### New

- Claude and the browser's tabs dock as columns at the dashboard's left or right edge, as many as fit, or float over it: drag a tab onto another group to join it, to an edge for a column of its own, or onto the dashboard to float it; ⌘T opens a browser tab beside the one in use, and an open drawer now comes in front of a floating browser

## 1.10.0 (2026-12-17)

### New

- Browser in the rail, under Ask Claude, or B, opens a browser on the dashboard that floats like the Claude panel or pins to the right edge with the dashboard moved over beside it; it hides while anything is in front of it, and while it is open the links clicked in Claude Code open in it

## 1.9.0 (2026-12-17)

### New

- The globe in the Claude Code window pins a browser to its right, for a dev server, a preview or an MR: the window widens to make room, links clicked in Claude Code open there while it is pinned, and it stays pinned on its page across restarts

## 1.8.0 (2026-12-16)

### New

- Open session in an agent's window resumes its own session there as Claude Code's full interface, so slash commands and /mcp work; a working agent is stopped first, and a follow-up sent meanwhile goes once the session ends

## 1.7.2 (2026-12-15)

### Fixed

- An approval full auto held back, on a running pipeline or threads not yet resolved, is asked again once its MR moves on, so it goes when the pipeline is green and the threads are resolved; one you approved by hand meanwhile is dropped

## 1.7.1 (2026-12-10)

### Changed

- Full auto approves past your open nits, NABs, Considers and FYIs; a CRITICAL, MAJOR, MINOR, QUESTION or unlabelled thread of yours still holds the approval

### Fixed

- A Jira search acli gave up on after a minute is asked once more, and if Jira is slow again the standup says so instead of "failed to search work items"
- A standup group whose source failed reads failed, not none, with Try again, which reads that source alone and keeps your ticks
- While a standup is worked out, each group shows a spinner until its source answers, and the page names what it is still waiting on
- Copy for Slack and the short standup leave a blank line before each heading, so Slack keeps Today off the last bullet

## 1.7.0 (2026-11-25)

### New

- Shorten on the Standup page asks Claude for a short version of the ticked lines, still as bullets, with every review in one line that opens with totals Underlings counts itself, and Copy short for Slack copies it
- The Standup page says when the full standup runs past 2,500 characters, too long to post or read

## 1.6.1 (2026-11-24)

### Changed

- A fix agent replies on every thread it works through: what it fixed or moved to a ticket is resolved, an answer or a push back is left open for the reviewer
- Resolve threads once fixed, under Settings, Your MRs, is on by default; off leaves resolving to the reviewer

## 1.6.0 (2026-11-24)

### Changed

- Full auto reviews every open MR of a person on its list, not only those where you are a requested reviewer; drafts, ones you approved and your own are still left alone

## 1.5.5 (2026-11-21)

### Fixed

- Update now pressed in a second workspace no longer reopens every workspace as that one, sharing its settings

## 1.5.4 (2026-11-21)

### Fixed

- Tickets from GitHub Issues load with the GitHub CLI's usual token while no Project is named; one named without the read:project scope says how to add it

## 1.5.3 (2026-11-20)

### Fixed

- Full auto no longer reviews a head you have just reviewed yourself; it waits for the next push or reply
- Full auto no longer replies "not fixed" on a thread the author has not answered; the point waits on them
- Full auto drafts no approval while a thread of yours is open or you have requested changes

## 1.5.2 (2026-11-19)

### Changed

- Homebrew no longer warns about the cask's syntax when it installs or upgrades the app

### Look and feel

- The app icon fills its tile in the Dock on macOS 26 and later, instead of sitting in a light frame

## 1.5.1 (2026-11-19)

### Look and feel

- The logo is now a dark underling with a yellow antenna, in the app's rail, the intro and the app icon

## 1.5.0 (2026-11-19)

### New

- Update now on What's new updates a copy Homebrew installed: the app quits, Homebrew installs the new version and the app opens again

### Look and feel

- A new logo and app icon: a yellow underling with both arms up

## 1.4.1 (2026-11-18)

### Fixed

- Full auto per person lists everyone you have switched on, at nought when none of their MRs asked for your review
- The Overview tiles fill the width of the window

## 1.4.0 (2026-11-18)

### New

- Run several workspaces side by side, each with its own Claude account through cswap, its own tokens, settings, agents and window, all polling and running full auto at once, with a switcher at the top of the rail
- Post findings and replies, approve, hold, merge, update the branch and retry checks on GitHub pull requests, and run review and fix agents and full auto on them
- Take tickets from GitHub Issues, with a GitHub Project's Status as the board
- Switch GitLab off for a workspace that has none
- Narrow Needs you to one repo
- Pick the Code folder with the Mac's folder picker

### Fixed

- A failing read of your MRs no longer asks again every second

### Changed

- The review agent and the worktrees Clean up removes are no longer called workspaces

## 1.3.0 (2026-11-17)

### New

- Show the routines on your Claude account in a read-only Scheduled view

### Fixed

- Show your MRs from a repo found after the daily look

### Changed

- Run every agent as Claude Code in the app, with Orca no longer needed: the Orca plugin mode and the Running agents setting are gone, and Workspace root is now called Code folder

## 1.2.1 (2026-11-16)

### New

- Install and update Underlings with Homebrew: `brew install --cask thenightproject/tap/underlings`, then `brew upgrade --cask underlings`

### Changed

- Re-record the README media in dark mode

## 1.2.0 (2026-11-11)

### New

- Gamify Underlings: XP, coins, levels, quests, and a shop and wardrobe in the office
- Open the tickets and MRs Claude Code names in its terminal, at their agent when they have one
- Show the agents as a little 3D office, with a card that answers and acts on them
- Action a Slack message or email thread with an agent that proposes your reply
- Make the Claude panel the real Claude Code in the app, carrying on the panel's chat

### Fixed

- Keep an agent working while its builders run in the background, and say what they are doing
- Keep the office's name tags inside the scene and its card inside its column

### Look and feel

- Underline the tickets and MRs in Claude Code's terminal in amber, without waiting for a hover

## 1.1.0 (2026-11-10)

### New

- Read the conversation around a Slack message, and reply to it from there
- Keep the graph turning while the page loads, and light a branch of it for each step
- Open published artifacts in a window of the app's own, signed in to claude.ai once
- Sign Slack messages sent from Underlings' own Claude sessions
- Open the page with a 3D graph that gathers into the logo and flies into the rail
- Show the Slack messages that need you, read through Claude Code's own connector
- Pick the cswap account Claude Code runs as from Settings
- Run the real Claude Code in a window of the app, with Underlings' tools, ask rules and banners
- Show the email that needs you, read from Gmail through Claude Code's own connector

### Fixed

- Let Google's sign-in hop through its own account hosts in the artifact window
- Read a DM or channel conversation in Slack's own shape, with sender and time in the heading
- Read Jira in turns, so your tickets load while the QA board builds
- Do not report an update as failed once a later build has replaced it
- Reopen the app on its own once an update has installed

### Changed

- Slow the intro down, hold the logo until the page has loaded, and replay it on request

## 1.0.0 (2026-11-10)

### New

- Show what changed in each version, and update Underlings from the page
- A Claude panel: one long-lived session that can read and act on Underlings
- Show QA at a glance on the Overview, with the repos where tickets pile up
- Add a QA view that shows where tickets are piling up in testing
- Work out what is waiting in QA, for how long, and which merged MRs it came from
- Drive the page from the keyboard, with a palette and a shortcuts sheet, and give the app hotkeys
- Add a Standup view that works out the day and copies it for Slack
- Work out a day's standup from GitLab, Jira and a calendar
- Send a test banner from Settings, so the app's first one makes macOS list it
- A headless engine for Underlings, with full auto shared through one lock
- Run review agents as Claude Code in the background, behind an agent host Orca also implements
- Start a ticket with the kickoff agent, and read your open tickets with their descriptions and moves
- Banners come from the app while it runs, and MR descriptions read as Markdown
- Show a Claude Code review agent's conversation in the Agent tab, and answer it there
- Add a board to Tickets, and suggest each ticket's status from its MRs
- Run Underlings as a macOS app of its own
- Tickets view and drawer: move a ticket and start it with an agent in place
- Add a Board layout to Merge requests
- Show review text as formatted markdown, built only from elements and text nodes

### Fixed

- Find acli and glab when the app is opened from Finder, and give the app an icon
- Keep a markdown link whole when its URL has a route group's parentheses
- Filter merge requests by author, not by everyone involved

### Changed

- Move the review engine into this repo, and ship it inside the app
- Run agents in Claude Code's auto mode, so only a risky action asks
- Run every agent as Claude Code, and keep daily re-reviews in the state folder
- Show Claude Code agents, not Orca's, and let nothing about agents ask Orca

### Look and feel

- Put the dark merge-ring icon back on the app, and use it as the page's logo
- Give the app the page's radar logo, and sign it ad hoc so macOS lists it under Notifications
