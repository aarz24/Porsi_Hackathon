# Porsi · Food rescue dispatch

A volunteer carrying 60 meals cancels. The standby driver can take only 48. Can a coordinator still cover all 148 meals before the kitchens close?

Porsi reads English and Indonesian updates, checks pickup and arrival deadlines, and finds a new plan for a fictional Jakarta shift. A coordinator reviews each change before it takes effect.

**[Try Porsi in your browser](https://aarz24.github.io/Porsi_Hackathon/)** · [Measured results](evaluation/RESULTS.md) · [How it works](#how-it-works) · [Team setup](CLOUD_SETUP.md)

## Try the cancellation

1. Open **Dispatch** in a fresh browser profile. Choose **Test cancellation** and leave Raka selected. The two surviving routes cover **88 meals**.
2. Check the highlighted changes. Bimo takes Cikini Café, freeing Dewi to take the smaller Senen Market pickup. Confirm to see **148 of 148** scheduled again.
3. Cancel Bimo too. Coverage falls to **88 of 148**. Inspect **Why are meals unmatched?** or open **Agent log** to see how the plan changed. **Reset** restores the original shift.

To try message intake, select **New message** and paste `Raka, maaf motor mogok. Aku nggak bisa ikut antar.` Check the proposed cancellation before confirming. The browser demo needs no account or API keys. Each visitor's edits stay in that browser profile.

## Choose where to keep shifts

| Edition | Where the data lives | How to start |
| --- | --- | --- |
| Local team | `data/porsi.sqlite` on this computer | `npm start` |
| Cloud team | PostgreSQL in your Supabase project, with Supabase Auth and a Vercel function | [Set up a private cloud pilot](CLOUD_SETUP.md) |
| Browser or standalone | Storage in each browser profile | Open `Porsi.html` or serve `docs/` |

The cloud edition requires a separate deployment. It starts empty and requires explicit membership. It never uploads your SQLite file, users or passwords. The hosted version can run while this computer is off. All editions use the same fictional Jakarta network.

## Run with SQLite

Use Node.js 24 or newer. Run this in the project folder and keep the process running while using the app. No package install is needed.

```sh
npm start
```

Open [Porsi on this computer](http://127.0.0.1:3127/). In Windows PowerShell, use `npm.cmd start` if script execution is restricted. The [server](server/start.js) listens on loopback. It creates `data/porsi.sqlite` on first use and opens the same database after a restart. Set `PORT` or `PORSI_DB` to choose a different port or database file.

Select **Jakarta** in the top bar to open **Saved shifts**. Each shift has its own network, strategy and history. Start with the original network, copy the current network or use a Porsi JSON export. Bookmark a shift's URL to open it directly. Reset asks for confirmation and affects only the selected shift.

To transfer a shift from the browser edition, open **Agent log → Save JSON** in that edition. In the database app, open **Saved shifts**, enter a new name and choose **Network from a Porsi JSON export**. Porsi reads the latest network and strategy, recalculates assignments and starts a separate history. The browser's original history remains in that browser.

### Team access

On first launch the database runs in single-user mode. On this computer open [Team access](http://127.0.0.1:3127/#team) or select **Settings → Team access**. Set a username and a unique 15–128 character password. Save the password in a password manager. There is no email reset. This is a one-time setup for the whole database. It preserves existing shifts and requires sign-in on subsequent visits.

1. The owner can create a one-time invitation in **Team access**. Copy the code and share it privately. It expires after 24 hours. Select **Cancel invitations** to invalidate all unused codes.
2. A new member opens the same server, chooses **Join with an invitation code**, and creates their own credentials. For a local trial, use a private window on this computer. Anyone on the team can view, edit, undo or reset any shift. Only the owner can invite or remove members.
3. Open **Agent log → Shift activity** to see the latest 30 revisions with usernames and WIB timestamps. Earlier anonymous changes appear as local sessions. Upgrading preserves legacy runs without inventing earlier activity. Reset clears that shift's prior activity.
4. Use **Team access** to change your password or sign out. Password changes invalidate other sessions. Removing a member ends all their sessions. Each session lasts up to seven days.

The [account service](server/accounts.js) uses a separate random salt per password and Node's built-in scrypt. SQLite stores digests of random session and invitation tokens. Browser sessions use HTTP-only, same-site cookies. For design references see the OWASP guides to [password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) and [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

### Optional access from a second device

By default the app is reachable only from this computer. The local address on another device refers to that other device. Keep the default unless you want to operate an HTTPS service.

After creating the owner locally, a server operator can configure an HTTPS reverse proxy on the same machine. Set `PORSI_PUBLIC_ORIGIN` to the exact HTTPS origin without a trailing slash, for example `https://dispatch.example.org`, and restart Porsi. The server refuses that configuration without an owner. Use a hostname you control and a certificate trusted by the other device. Preserve the incoming Host header and set `X-Forwarded-Proto` to `https`. Keep Node bound to loopback. Do not forward the raw Node port. The origin setting alone does not publish Porsi.

For [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy), a minimal configuration with the default Porsi port is below. Replace the example hostname with the one you control. Check [automatic HTTPS prerequisites](https://caddyserver.com/docs/automatic-https) before going online.

```caddyfile
dispatch.example.org {
    reverse_proxy 127.0.0.1:3127
}
```

Verify the sign-in screen from a second device before distributing an invitation. Keep the server and its SQLite storage on one persistent host. A static site or the standalone file cannot host team accounts.

### Storage and recovery

- [SQLite](server/database.js) stores the replay journal and relational tables for shifts, drivers, pickups, receivers, runs, confirmed events and assignments. Each write updates them together in one transaction. The [API](server/api.js) validates structured commands and recomputes the route plan on the server. The browser sends confirmed message fields and classifier summaries. Raw chat and handwritten brief edits stay in the page.
- The app checks for newer revisions while an idle view is visible and again on writes. If another session saved first, reload and review the new plan before reapplying the edit. On a lost connection, restart the server if necessary and select **Reload shift** to check the saved outcome. The app never silently switches to a different storage mode.
- Run `npm run backup` to save a timestamped, integrity-checked SQLite snapshot under `data/backups/` or the backup directory next to a custom database. To inspect or recover that snapshot without overwriting the live file, make a working copy, set `PORSI_DB` to the copy and restart the server. The database and backups are excluded from Git and the application archives.
- Backups retain user accounts and password hashes. They exclude sessions and pending invitations. Protect the database and backups as private files. Use fictional inputs. Software running on the same computer can access the local API without credentials until the owner is set up.

## Browser-only editions

Download or open `Porsi.html` in a modern browser. It includes the code, sample data, illustrations, typefaces and font licenses. It can run entirely offline. Local file storage support varies by browser.

For the modular version, serve the `docs/` directory from the repository root.

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory docs
```

Open [Porsi on localhost](http://127.0.0.1:8080/). On localhost or HTTPS, a service worker caches the app after the first successful load in supported browsers. Check **Settings** for “Offline cache active” before disconnecting. The toolbar offers an update when a new version is ready. Finish pending edits before accepting a reload.

The standalone file and static site store changes in the browser, separately from SQLite. Both work without credentials, billing, a backend or external inference requests. The static site uses relative paths and also runs in a subdirectory. Use a separate port from the database server so the offline cache remains isolated.

## Work a shift

1. On **Dispatch**, each pickup has a numbered kitchen ticket. Select an assigned ticket to edit, copy or print the driver brief. **Test cancellation** starts with Raka, who has the largest load. Before confirming, check the surviving routes and the coverage recovered by replanning. After saving, compare **Before** and **Current** on the map or timeline. **Compare plans** shows each pickup next to its nearest-first alternative. The calculation includes both deadlines and three minutes of loading. Unassigned and partially covered pickups move to the front of the ticket queue.
2. Cancel Bimo as well. The remaining drivers can carry 88 meals in total. Open **Why are meals unmatched?** to test each affected pickup in isolation. Choose **Preview change** to try a recovery option on a separate copy. **Discard** keeps the live plan intact.
3. Choose **Reset**, then open **Inbox**. Paste up to five fictional updates, one per line. Try the following together.

   ```text
   Raka, maaf motor mogok. Aku nggak bisa ikut antar.
   Bimo baru bisa berangkat jam 16.10.
   Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30.
   ```

   Review the highlighted evidence, current values and proposed changes. Correct missing details or exclude conflicting lines. The combined preview covers 136 of 178 meals. Confirm once to apply all included updates. **Undo** reverses the batch as a unit.
4. Reset, then open **Simulation** and select **Raka cancels, Bimo is 10 min late**. With Bimo delayed by nine minutes the plan still covers 148 meals. Select **+10 min** and **+13 min** under the chart to see coverage fall to 136 and 88. Tap the chart or use the delay slider to compare fixed routes with replanning. Open **Compare pickups** to see the affected sites, quantities, drivers and times. To compare speed with deadline margin, select **Menteng pickup by 16:09**.

   Use **Add change** to include a manual edit. Each pending field and the extra delay has its own undo button. The toolbar’s **Undo** acts on the saved shift. **Apply changes** shows the effective edits and how they affect each pickup. Gold marks changed quantities, assignments and times. Cancel to keep editing your preview. Leaving Simulation discards the preview.

5. In **Network**, edit a driver, pickup or receiver. Check the new meal count, timing margin and assignments before saving. Only fields that changed are recorded. Times use WIB and range from 16:00 to 23:59. Meal counts and capacities range from 1 to 500. Deactivate a site to remove it from the wave. The two tables mark each assigned travel time in gold. Select either leg to open that driver's brief.
6. **Insights** shows coverage by run, capacity use, deadline buffers and pickup shortages. Select a deadline to open its driver brief. The delay shortcut tests one minute beyond the tightest buffer when that falls within the 30-minute window. Select a capacity row or a pickup with unmatched meals to open its editor in Simulation. Expand the history for runs before the two most recent ones.
7. **Agent log** shows the change in matched meals, assignments and times for each saved run. Expand **Rejected options** for plan checks. Compare saved runs or restore an earlier one as a new verified run. The restore preview always compares against your current shift, even if you were inspecting two earlier runs. **Back to run** returns to your comparison. You can also reopen the run for a confirmed batch from **Inbox**. Export the current assignments as CSV from Dispatch and the run log as JSON from Agent log or Settings.

Switch between English and Indonesian in the toolbar. Use Tab to move between controls, Enter or Space to select a route and Escape to dismiss a dialog or mobile menu.

## Understand the example

| Pickup | Meals | Initial driver | After Raka cancels | Revised pickup → arrival (WIB) | Receiver |
| --- | ---: | --- | --- | --- | --- |
| Menteng Hall | 40 | Sari | Sari | 16:06 → 16:18 | Rumah Melati |
| Senen Market | 48 | Bimo | Dewi | 16:10 → 16:22 | Pos Pelita |
| Cikini Café | 60 | Raka | Bimo | 16:11 → 16:25 | Dapur Kita |

On the fresh shift Porsi matches 148 meals and nearest-first matches 120. That is a **28-meal advantage** under the same starting conditions. Once Raka cancels, keeping the two surviving assignments would cover 88 meals. Replanning **recovers 60 meals** by moving Bimo to Cikini and Dewi to Senen. The comparisons have different starting points. Adding Aula TIM on its own after a reset brings the total to 178.

## How it works

| Stage | What to inspect |
| --- | --- |
| Interpret | A [local classifier](docs/core/intake.js) proposes changes. The [review screen](docs/inbox.js) lets the coordinator correct or exclude them. |
| Plan and check | The [solver](docs/core/planner.js) searches feasible assignments. A [separate verifier](docs/core/verify.js) checks the result before the [agent](docs/core/agent.js) accepts it. |
| Save | The public demo uses [browser storage](docs/core/persistence.js). For shared shifts the [API](api/porsi.js) checks membership and recomputes each command on the server. A [PostgreSQL transaction](supabase/migrations/001_porsi.sql) checks the revision and writes the shift and activity together. |
| Inspect | The [run comparison](docs/review.js) shows what changed at each pickup. Undo and restore preserve the ability to inspect alternatives. |

- [Intake](docs/core/intake.js) trains two multinomial Naive Bayes feature channels locally from [360 original messages](docs/data/utterances.js). It combines word and word-pair evidence with weighted character trigrams after masking known names, times and quantities. Six intents cover offers, receiving requests, cancellation, availability, departure delay and unrelated messages. A low log-score gap or insufficient evidence triggers review. A gap is a ranking signal, never a probability. Separate rules check names, polarity, dates, counts and clocks. Relative delays use 16:00 as their origin.
- [Planning](docs/core/planner.js) enumerates eligible driver, pickup and receiver combinations and searches assignments with pruning. Each driver and pickup can appear once. Receivers share capacity across trips. Partial loads are allowed. Both deadlines are inclusive. Waiting before departure is excluded from driver minutes. Nearest-first processes pickups by deadline and chooses the closest feasible free driver, then the closest feasible receiver with space.
- **Efficient**, **Resilient** and **Stable** all maximize matched meals. Efficient then minimizes driving and loading time. Resilient first maximizes the smallest deadline buffer. Stable first minimizes pickup assignments added, dropped or changed to a different driver or receiver. Stable reserves one meal per selected trip before allocating remaining space, so a smaller receiving limit can preserve multiple commitments. Ties resolve by driver minutes and stable route IDs.
- [Verification](docs/core/verify.js) recomputes arrival times, loads, uniqueness, cumulative limits, unmatched totals and the score against nearest-first. The [agent](docs/core/agent.js) commits only a checked plan. A failed search can fall back to verified nearest-first assignments with the advantage hidden. A failed baseline blocks dispatch and stale briefs until recovery.
- [Simulation](docs/core/analysis.js) uses copies of the network. It tests each minute of additional delay from 0 to 30, comparing fixed assignments with reallocation. It ranks single changes by potential gain and searches for the smallest relaxation that achieves each peak gain. Separate recovery estimates can overlap. Confirm changed limits with the coordinator before applying them.
- The [versioned journal](docs/core/state.js) retains 30 runs per shift and rechecks them before use. In the browser-only editions, [storage](docs/core/persistence.js) uses IndexedDB with a temporary localStorage copy for pending writes and fallback. Existing v1 journals migrate on load. The app warns if it must run in memory. Reset leaves language and navigation preferences intact.

## Build and test

The [GitHub Actions example](.github/ci.yml.example) shows how to run the same checks in CI. It is inactive in this release.

Use Node.js 24. The runtime and builds use built-in APIs. Tests use PGlite as a development dependency for a disposable PostgreSQL database. In Windows PowerShell, use `npm.cmd` if script execution is restricted.

```sh
npm ci --ignore-scripts
npm run build
npm run build:cloud
npm test
npm run demo
npm run evaluate
npm run report
npm run test:browser
npm run test:database
npm run test:team
npm run test:cloud
```

- **Build** refreshes both `Porsi.html` and the offline asset list and version in `docs/sw.js`. Run it after changing the site. Restart the SQLite server to load the rebuilt assets.
- **Cloud build** generates the browser files in `dist/`. Deploy the project root so Vercel also builds `api/porsi.js`. Cloud browser checks use the actual handler and migration with a simulated Supabase Auth and REST interface. They require no credentials or external project.
- **Database browser checks** launch the Node server with a disposable database, exercise conflicting edits across separate browser sessions, import a network, disconnect during a write and restart the server to verify retention.
- **Team browser checks** use two separate browser profiles and disposable credentials for setup, joining, editing, attribution, sign-out and revocation across a restart.
- **Test** runs unit, integration, independent solver, storage, worker and rendering checks. **Demo** prints the reference route calculations. **Evaluate** prints the benchmarks. **Report** regenerates [the evaluation report](evaluation/RESULTS.md) with local timings, confusion matrices, errors and abstentions.
- **Browser checks** use Python 3, Playwright and Chromium or Microsoft Edge. If needed, install with `python -m pip install playwright` and `python -m playwright install chromium`. The [browser runner](scripts/browser.py) starts a temporary loopback server and uses disposable contexts. It checks the subdirectory version at 360, 390, 768, 1024, 1440 and 1920 px and the standalone file at 1280 px. These are desktop viewport simulations.

## Evidence and limits

The [exhaustive reference](tests/reference.test.js) checks all integer loads on 500 small networks for each strategy. In [1,000 synthetic shifts](evaluation/planner.js), Efficient matched more meals than nearest-first 609 times, tied 391 times and never lost. The difference was 13,192 proposed meals across these generated shifts. No invariant failures were observed.

The [held-out set](evaluation/messages.js) yielded 109 correct intents out of 120, with 10 mistakes and one abstention. Of 100 actionable messages, 93 produced exact proposals and 86 exact proposals reached human confirmation without correction. None of the 20 unrelated examples reached confirmation. These authored examples do not establish real-world accuracy.

Porsi models one wave before departure, four registered drivers, four pickups and four receivers. SQLite supports multiple local sessions with revision checks. Use one tab at a time in the browser-only versions. Search can grow exponentially beyond this network. Travel times are fictional fixed estimates. The map is illustrative. There is no GPS, live traffic, chat integration or automatic sending. A proposed match says nothing about food safety, driver acceptance or actual delivery. Use fictional inputs.

## Design and credits

The A2 design pairs the supplied [Porsi logo](docs/porsi.jpg) with butter yellow `#FFEFC8`, paper `#FFFAF0`, brown `#401F15`, paprika `#BC301B` and gold `#FFC447`. The header frames the wordmark inside the original square JPEG. The install icon and favicon use the full artwork. Numbered slips show each pickup, and stamps and labels call out unassigned meals. The shared paper, typography and color settings live in [styles.css](docs/styles.css). [workspace.css](docs/workspace.css) defines the secondary page headings, roster and run history. [Inbox](docs/inbox.css), [Simulation](docs/lab.css) and [Insights](docs/insights.css) each have a dedicated stylesheet.

[Plus Jakarta Sans](https://fontsource.org/fonts/plus-jakarta-sans) and [DM Sans](https://fontsource.org/fonts/dm-sans) are bundled locally under the SIL Open Font License. See the [Plus Jakarta Sans license](docs/fonts/plus-jakarta-sans-LICENSE.txt) and [DM Sans license](docs/fonts/dm-sans-LICENSE.txt). The illustrations, route schematic, training examples and synthetic scenarios are part of this project. ChatGPT and Codex assisted with design, implementation, testing and documentation. The browser runs the local classifier and deterministic solver.
