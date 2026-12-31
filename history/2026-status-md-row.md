# Project history — JJCTech workspace dashboard row prose

Append-only record of dashboard detail that was **moved out of** `/workspace/STATUS.md`
so the workspace dashboard can stay one line per project (see
`/workspace/web-business/WORKFLOW.md` — "`STATUS.md` holds one line per project:
name, runbook path, status token, next action. **No details.**").

Each block below preserves the prose that used to sit in the dashboard row, so nothing
was deleted — it was relocated to the runbook, which is the record.

---

## STATUS.md row prose (moved 2026-12-21)

The workspace dashboard row for this project carried its history inline. Per
`/workspace/web-business/WORKFLOW.md` the runbook is the record and the dashboard holds
one line per project, so this prose was **moved here rather than deleted**.

Source: `/workspace/STATUS.md` row for Plex Payment (Overseerr webhook → email), as of 2026-12-21.

**Dashboard Status column (as written before 2026-12-21):**

Active

**Dashboard Next column (as written before 2026-12-21):**

Docker Hub image `thecarter34/plex-payment:latest` (auto-built by `.github/workflows/docker-hub.yml`). **2026-10-03 icon shipped:** replaced credit-card + play-triangle mark with popcorn bucket + dollar-coin design (`icon.svg`, `icon.png` 192×192, `icon-512.png`). TrueNAS tile now points at `https://raw.githubusercontent.com/thecarter34/plex-payment/main/icon.png` (CORP=cross-origin, safe). metadata.yaml title→"Plex Payment", description updated. App `app.update` job 56237 SUCCESS, container stayed RUNNING.

**Dashboard Blocker column (as written before 2026-12-21):**

🟢 None
