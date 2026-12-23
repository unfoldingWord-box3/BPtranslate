---
id: admin-observe
title: Observing exports and service health (admin)
routes: [observe]
roles: [admin]
keywords: [observe, health, status, export, nightly, cron, schedule, context pack, pipeline, monitoring, spare workspace pool, check now, dashboard, help searches, missing topics]
screenshots:
  - admin-observe-1 #/admin/observe
---

**Observe** is a read-only dashboard for the technical side of the project: nightly exports, AI jobs, service health, the context pack, and Help searches that found nothing. Only an admin can open it. Use it to check that things are working. It does not change your translation.

![The Observe page with its status tiles](../screenshots/en/admin-observe-1.png)

## The tiles at the top
- **Health** shows **OK** or **DOWN** after you check, or **not checked yet**.
- **Context pack** shows if the pack the AI reads from is ready.
- **Pipeline jobs** counts running, queued and failed AI jobs. Press **Open AI studio** to manage them (see [AI studio](#help:admin-ai)).
- **Last nightly export** shows the latest export and how many rows it wrote.

## Check that the service is up
1. Find the **Health check** panel.
2. Press **Check now**.
3. Read **Response** and **Last check**. The check needs no sign-in and changes nothing.

## Check the exports
**Nightly export runs** lists recent exports. A row marked **needs attention** failed. A row marked **committed** reached Door43, the git server where your files are published. Each row shows the number of rows exported and the branch. To start an export yourself, use **Run export now…** on the Workflow page (see [Workflow](#help:admin-workflow)).

## Read the context pack status
**Context pack status** shows whether the pack is ready, when it finished, and how many terms and examples it holds. If it says **Last run failed** or **Never generated**, open Style and export it again (see [Style](#help:admin-style)).

## See what people could not find in Help
**Help searches that found nothing** lists what people typed in **Search help** when no guide article matched, with the most common first. Each row shows how many times it was searched, the guide language, and when it was last searched. Use it to see which topics the guide is missing.

The list shows up to 50 searches from the last 90 days. Only the searched words, the guide language and the time are kept, never who searched. Older searches are deleted automatically every night. Questions typed in **Ask AI** are never in this list.

## Cron schedule
**Cron schedule** lists the jobs the server starts on its own. You cannot start or change them here. The times come from the server configuration, so the list does not show whether a job ran. Times are in UTC (world standard time).

- **Context export** runs once a day and updates the context pack the AI reads, including approved notes and questions as examples.
- **Export** runs once a night and sends each book's files to their own branches on Door43. It also updates the context pack, so where it is on, the separate context export is not needed.
- **Pipeline poll** runs every 5 minutes and moves AI jobs forward, even when nobody has the app open.
- **Reimport** is not in use yet.

A job marked **live** runs on this deployment. If automatic nightly exports are not enabled, the page says so. Then use **Run export now** to publish. The context export still runs every day.

## Spare workspace pool
This panel is for a super-admin only. Other admins see a note that the data is not visible to them.
