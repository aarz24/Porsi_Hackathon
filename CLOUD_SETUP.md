# Set up a private Porsi pilot

Porsi runs as a [Vercel function](https://vercel.com/docs/functions/runtimes/node-js) with a separate Supabase project. The function serves one team. Supabase keeps its accounts and PostgreSQL data after Vercel restarts or this laptop shuts down. This repository contains the deployment code. You still need to provision the services and test the live deployment.

## 1. Choose accounts with available capacity

- You can use different emails and GitHub accounts for these services. This setup manages Supabase through its dashboard and uses no [Supabase GitHub integration](https://supabase.com/docs/guides/deployment/branching/github-integration).
- For a private repository on [Vercel Hobby](https://vercel.com/docs/git), use a personal GitHub repo and the GitHub identity connected to its Hobby owner. Check that your author email belongs to that GitHub account before pushing. Keep your existing account connections intact. You can grant the Vercel GitHub app access to just Porsi.
- Check the actual limit in each dashboard. [Supabase](https://supabase.com/docs/guides/platform/billing-on-supabase) counts two free projects across organizations where you are an owner or administrator. Paused projects are excluded. Check for users and back up any project before deciding to pause it. A pause takes that service offline.
- [Vercel Hobby](https://vercel.com/docs/plans/hobby) is for personal, non-commercial use. Many usage limits recover after 30 days. Follow the [acceptable use policy](https://vercel.com/legal/acceptable-use-policy) and avoid using additional accounts to bypass limits. Check costs before changing plans or adding services.

## 2. Prepare a dedicated Supabase project

1. Open the [Supabase dashboard](https://supabase.com/dashboard). Choose an eligible project dedicated to Porsi. Store its database password in your password manager. The Vercel app never needs this password.
2. In SQL Editor, run [001_porsi.sql](supabase/migrations/001_porsi.sql) as the database administrator. The project needs the Data API with the `public` schema exposed. The migration creates three tables, enables row-level security and limits `porsi_commit` to the server role.
3. In Authentication, enable email/password, disable public sign-ups and anonymous sign-ins, and set the minimum password length to 15. Use **Users → Add user → Create new user** for your own verified email with a strong unique password. Confirm your account and copy the user's UUID. The app accepts new passwords of at least 15 characters and at most 72 UTF-8 bytes.
4. In SQL Editor replace the placeholder below with that UUID. Pick a permanent lowercase username of 3–32 letters, digits, underscores, hyphens or dots. Activity records retain it.

```sql
insert into public.porsi_members (user_id, username, role)
values ('REPLACE_WITH_OWNER_UUID'::uuid, 'coordinator', 'owner');
```

There is one owner slot. Add a teammate by creating their Auth account and adding their UUID with a distinct username and role `'member'`. Use a secure password setup or reset flow so each person controls their own credentials. An Auth account alone grants no shift access. Project administrators manage membership in Supabase. Every approved team member can read, edit and reset every team shift.

To revoke a member, remove their row from `public.porsi_members` by UUID in the dashboard, then disable their Auth account if appropriate. Future requests recheck membership. Previously downloaded information cannot be recalled.

## 3. Configure Vercel

1. Use a repository you control. Verify the active GitHub login and local author privately with `git remote -v` and `git log -1 --format=%ae`. If future commits need a different verified address, set it only in this repository with `git config --local user.email "YOUR_VERIFIED_ADDRESS"`. This leaves existing commits and other projects unchanged.
2. Import the repository into [Vercel](https://vercel.com/new) with the project root as the root directory. Choose **Other** for framework and Node.js 24. [vercel.json](vercel.json) configures `npm run build:cloud`, `dist/` and the browser headers. Uploading only `dist/` leaves out the API. Use a fresh hostname so an old offline worker cannot intercept the page.
3. Under project settings, set these four environment variables **for Production only**. Get the project URL and the new [API keys](https://supabase.com/docs/guides/getting-started/api-keys) from Supabase. Mark the secret key as sensitive. Never commit keys, put them in frontend code, send them over chat or add them to the GitHub workflow.
4. Deploy. If the production hostname was assigned during the first build, update `PORSI_ORIGIN` to the actual value and redeploy. Use that canonical hostname. The function rejects alternate hosts, preview environments and incomplete configuration.

| Production variable | Required value |
| --- | --- |
| `PORSI_ORIGIN` | Exact HTTPS origin such as `https://your-project.vercel.app`, without a path or trailing slash |
| `SUPABASE_URL` | `https://YOUR_PROJECT_REF.supabase.co` using the actual lowercase project reference, without a trailing slash |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` |
| `SUPABASE_SECRET_KEY` | `sb_secret_…`, used only by the server for the commit procedure |

The browser sends same-origin requests to `/api/porsi`. Sign-in uses secure, host-only, HTTP-only cookies. The server verifies the user with Supabase, checks membership and uses the user's identity for database reads. It recomputes confirmed changes and calls the SQL function to check membership and revision, save the new journal and record the activity in one transaction. Reset clears the selected shift's prior activity. The latest 30 revisions are retained.

## 4. Enable password recovery

Set the Supabase Auth **Site URL** to the same value as `PORSI_ORIGIN`. In the **Reset Password** [email template](https://supabase.com/docs/guides/auth/auth-email-templates), use this link.

```html
<a href="{{ .SiteURL }}/#recover={{ .TokenHash }}">Reset your Porsi password</a>
```

The app clears the recovery fragment and exchanges the one-use value through its API. Keep email link tracking disabled for this flow. Set up [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) before inviting external users. Supabase's default sender restricts delivery to project team addresses. The app gives the same reset acknowledgement for registered and unknown emails. Verify actual delivery separately.

## 5. Verify before sharing

Open the public demo and the team site in separate browser profiles. The public site serves the `docs/` folder on [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). Vercel builds the team site from the repository root. Keep the two origins separate so the public service worker cannot intercept team requests.

With Python and Playwright installed, replace both example addresses below. Each flag can also run on its own.

```sh
python scripts/verify_launch.py --demo https://OWNER.github.io/porsi/ --team https://PROJECT.vercel.app/
```

The public check exercises two cancellations, offline reload, undo and reset in disposable browser profiles. The signed-out team check uses only GET requests. It confirms that a visitor cannot read shifts. A successful session response without a user never contacts Supabase. Verify a real write separately using the checklist below.

- [ ] Review [Supabase's production checklist](https://supabase.com/docs/guides/deployment/going-into-prod), enable MFA on administrator accounts, review Auth rate limits, and configure appropriate Vercel firewall limits for sign-in and recovery requests.
- [ ] Check that a signed-out browser sees sign-in, that an unlisted Auth user cannot open a shift, and that previews cannot read production data.
- [ ] Sign in as the owner and choose **Create Jakarta shift**. The original fictional shift matches 148 meals. Cancel Raka and Bimo. A second signed-in browser should see 88 after reloading. Verify **Agent log → Shift activity**.
- [ ] Test stale edits with two tabs. The older revision should be rejected. Test logout, a real reset email, one-time use of the link and revocation of a test member.
- [ ] Verify the hosted site from a second device with the local Node server stopped. Review Vercel function errors, Supabase logs, email delivery and actual usage. Set operational alerts and check plan availability before relying on the service.
- [ ] Set up [database backups](https://supabase.com/docs/guides/platform/backups) and test restoration in an isolated project, including Auth identities and membership. On Free, plan regular off-site exports. A Porsi JSON export contains a simulation and cannot restore accounts or server activity.

## 6. Recover from a bad release

Record the working public commit, team deployment and canonical team origin before each update. Revert a faulty Pages change with a new commit and wait for Pages to rebuild. In an existing browser that has the previous app cached, finish any draft and choose **Update**. For the team site, use the Vercel project's previous working production deployment. Confirm that its configuration and database schema are compatible first. On an initial failed launch, keep the team URL private and fix the deployment before inviting anyone.

Rerun both browser checks and verify a signed-in test shift after recovery. Code rollback does not roll back database writes. Preserve the database and investigate any discrepancy before making data changes.

## Existing local data

The cloud starts empty. Your SQLite file stays at `data/porsi.sqlite`. To copy a fictional network, choose **Agent log → Save JSON** in the old app. In the hosted app open **Saved shifts** and choose **Network from a Porsi JSON export**. This recalculates assignments from the most recent network and strategy. It creates a fresh history and leaves the original intact. SQLite accounts and invitations stay local.

For a dry run without cloud credentials, use the [local checks](README.md#build-and-test). The cloud browser test uses disposable PostgreSQL, mocked Auth and a local REST adapter. It cannot verify real cloud provisioning, platform quotas, backups, email delivery or production traffic. The dispatch model still uses a fixed fictional network. Keep the pilot on synthetic data.
