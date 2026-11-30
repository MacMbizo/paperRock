# Launch plan: putting paperRock out for the public

> Moved out of PROJECT.md (was §11) on 2026-11-30. Discussed 2026-11-10/11, NOT started.

The user's goal: learn from how a comparable product launches, then adapt it to paperRock: the **wording** that captures what the audience wants, a **site** where people can see it, and **where it lives / is downloaded** (GitHub vs a site). No monetisation needed; "if there is no audience, maybe people can benefit". The features of the reference product are a *separate* conversation.

### 11.1 The reference: skillsaggregator.com
Fetched with curl on 2026-11-10 (fetch tool could not resolve the host). What it is: a curated catalog of 500+ Claude skills and MCP servers; every entry security-scanned (they say with the NVIDIA SkillSpector ruleset; unverified), provenance tiers (Anthropic-official / vendor / community / in-house), a **Skill Checker** that runs in the browser (nothing uploaded; grade + SAFE/CAUTION), one-click install (copy command or download folder), "Ask AI" search, collections, creators, weekly hot picks, $99/year after a 2-day trial.
How its page sells (the part to copy): outcome-plus-number headline ("500+ Secure skills for Claude"); a trust subline; a fear-based problem line ("Skills are everywhere. Safe, vetted ones aren't.") with concrete harms; four benefit tiles; a stats strip; "From 'which skill?' to installed in three steps" (Find / Scan / Install); a "Straight answers" FAQ that handles objections (isn't it free on GitHub? affiliated with Anthropic? cancel? is my data safe? does it work with my setup?); one CTA repeated; a free tool as proof; an honest footer ("independent; Claude is a trademark of Anthropic"); a recurring content engine (weekly picks, creators, submit-a-skill). Lesson: people pay for curation and trust, not for the files.
Other launch reference from the design skill repo: one-sentence description, screenshot, one-command install, support list for many tools, MIT, donate button, language READMEs, listings in skill directories ([tessl](https://tessl.io/registry/skills/github/nextlevelbuilder/ui-ux-pro-max-skill), [agentskill.sh](https://agentskill.sh/@nextlevelbuilder/ui-ux-pro-max), [mdskills](https://www.mdskills.ai/skills/ui-ux-pro-max)).

### 11.2 Honest positioning (competition exists)
Memory MCP servers already exist: [Basic Memory](https://mcpservers.org/hi/servers/basicmachines-co/basic-memory) (local markdown, Claude Code plugin, AGPL), [claude-memory-mcp](https://claudelog.com/claude-code-mcps/memory-mcp/) (one plain file in the repo), Anthropic's reference knowledge-graph memory server, plus smaller markdown-vault servers. "Markdown memory over MCP" alone is not a pitch. paperRock's differentiators: a **desktop app** (not just a server); an **approval inbox** (nothing is remembered without consent, three write modes); **privacy tiers** (`local-only`/`never`; cloud clients never see personal notes; secrets refused); **guided one-click Claude Code setup** that previews the exact change, backs up, and can be undone; Health view; project exports for CLAUDE.md/AGENTS.md/Cursor/Copilot/Gemini; growth profile that stays local. Their pitch is "trust"; ours is **control and privacy**.

### 11.3 How their moves map to paperRock
| Their move | paperRock version |
|---|---|
| Outcome + number headline | Outcome only, no invented numbers |
| Fear-based problem line | "Your AI forgets you every session; the memory it has is locked in one tool, unreadable and not portable." |
| Four benefit tiles | Yours / Private by default / You stay in control / Works across tools |
| Find - Scan - Install | Install - Connect (one click) - Work (Claude starts every session knowing you) |
| FAQ for objections | "Doesn't Claude already have memory?", "What does it change on my computer?", "Is anything sent anywhere?" |
| Free tool as proof | A 60-second screen recording: correct Claude once; the next session remembers |
| Honest footer | Independent; "Claude" is a trademark of Anthropic; runs on your machine, no account |
| Content engine | Changelog + short posts of real lessons saved; shareable "packs" later |
Skip their stats strip and pricing; use true facts only: 100% local, no account, plain `.md` files, MIT.

### 11.4 Draft copy (first pass, edit freely)
- **Headline:** Give every AI you use the same memory, and keep it on your machine.
- **Subline:** paperRock is a local notes and memory app. Claude Code, Cursor and other AI tools read what they've learned about you. You approve what they add.
- **Problem:** AI assistants start every session from zero. The memory they do have is locked inside one tool, you can't read it, and you can't take it with you.
- **Tiles:** *Yours*: plain markdown files in a folder you own, with git history; no account. *Private by default*: personal notes never reach cloud models unless you allow it; secrets are refused. *You stay in control*: review, edit or reject what an AI wants to remember; every change is undoable. *Works across tools*: one memory for Claude Code and any MCP tool, plus exports for AGENTS.md, Cursor, Copilot and Gemini.
- **Three steps:** 1 Install paperRock. 2 Connect Claude Code (one click; it shows exactly what changes). 3 Work as usual: corrections become lessons, and every session starts already knowing you.
- **FAQ to write:** What does it change on my computer? (two files in your Claude folder, after a preview; backups; one click removes only what it added.) Is anything sent anywhere? (no account; personal notes are withheld from cloud models; meaning search uses your local Ollama.) Doesn't Claude already have memory? (it is per-tool and not yours to read, edit or carry.) Which tools work? (Claude Code via MCP + hook; others via MCP and exported files.) Is it affiliated with Anthropic? (No. Claude is a trademark of Anthropic.) Which systems? (Windows today.) Is it free? (Yes, MIT.)

### 11.5 Where it lives (options)
- **GitHub only** (repo + Releases): free, code visible (important: it edits the user's Claude config), but a README is weak marketing.
- **GitHub + GitHub Pages site (recommended):** free static landing page; Download button links to the latest Release; README links to it. Custom domain (~$10-15/yr) only if interest appears.
- **Package managers** (winget, Scoop): later, once there is interest. **Microsoft Store:** auto-signs, but extra MSIX packaging work; later.
- **Windows SmartScreen** warns on unsigned installers. Options: SignPath Foundation (free for open source), Azure Trusted Signing (~$10/month), or publish SHA256 checksums plus a short "More info > Run anyway" note.
- **Announce:** Claude/MCP communities, Show HN, r/ClaudeAI and r/LocalLLaMA (check self-promotion rules), MCP server directories/awesome lists, X. Keep it free; donations/Sponsors optional later.

### 11.6 Decisions still needed from the user
1. **Licence** (recommended MIT: trust is the product and people are letting it edit their Claude config; Basic Memory is AGPL). 2. **Name**: is "paperRock" final? Needs a trademark/availability check. 3. **Publisher**: GitHub account/handle, and whether the user's name appears on the site. 4. **Lead audience** (recommended: heavy Claude Code/Cursor users tired of repeating themselves; secondary: note-takers who want AI-ready notes).

### 11.7 Pre-publish checklist and the asset list
- Repo: LICENSE; README rewrite (hero, GIF, install, how it works, what it changes, privacy, FAQ, disclaimer); remove personal paths/data; `.gitignore` the `ui-ux-pro-max-skill/` clone; GitHub Actions to build the Windows installer on tag (optionally macOS/Linux) and attach SHA256; CHANGELOG; CONTRIBUTING/SECURITY notes.
- Product: test the installer on a clean machine; first-run walkthrough (reuse the memory checklist); finish the design pass (see "Suggested next steps").
- Assets (capture together with the user): a 60-second screen recording (correct Claude -> lesson saved -> next session remembers), screenshots of Inbox / Settings checklist / Health / project export, an icon/logo, a social preview image.
- Site: one page in `site/` (hero, problem, tiles, 3 steps, FAQ, footer disclaimer, Download + GitHub buttons), generated with the design skill (`--domain landing`) and checked against its pre-delivery checklist (contrast >= 4.5:1, focus states, reduced motion, 375/768/1024/1440px).
- Trademark wording: independent project, not affiliated with Anthropic; "Claude" is a trademark of Anthropic.

### 11.8 Parked: ideas borrowed from the reference product (a separate conversation)
**Skill Checker + provenance** for the Skills/Agents collections: local, offline scan before a skill/agent enters the library or syncs to `~/.claude` (prompt-injection phrases, reading keys/.env, network calls to unknown hosts, destructive commands, obfuscation, overly broad tool grants, hooks); report findings with evidence and a risk level, **never claim "safe"**; record origin (URL, commit, licence, date), trust tier and last scan on each skill; import from a GitHub link with the scan shown first; safe sync that skips/warns on unscanned items; library health (duplicates, unused, stale upstream); shareable packs (skills + agents + starter memories + scan report); an open `registry.json` of community-vetted skills in the repo instead of a hosted store. Recommended as the first slice if/when built, because it matches the user's own rule about unknown tools and demos well.
