# The live site

The site runs on Cloudflare Workers, with a Supabase database. Everything that reaches `main` is tested, then put online by
GitHub Actions. If a test fails or a secret is missing, the previous version stays online.

**Never paste a token, a password or a secret into an issue, a pull request or a conversation.** If it happens, replace it at
once where it was created.

## Where each value goes

Secrets go in **Settings > Secrets and variables > Actions** of the repository.

| Value | Where it lives |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | repository secret |
| `CLOUDFLARE_ACCOUNT_ID` | repository secret |
| `SESSION_SECRET` | repository secret, at least 32 characters |
| `LIVE_ENV` | repository secret, several lines: the values of the live site, below |
| Google, GitHub and X credentials | Supabase dashboard |

- `CLOUDFLARE_API_TOKEN` is created with [this prefilled form](https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_routes%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22zone%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=webuildopen%20deploy).
  It has three rights, **Workers Scripts: Edit**, **Workers Routes: Edit** and **Zone: Read**. Limit it to the zone of the site.
- `CLOUDFLARE_ACCOUNT_ID` follows `dash.cloudflare.com/` in the address bar of the dashboard.
- `SESSION_SECRET` is created with `openssl rand -hex 32`. Changing it only makes people reload the forms they have open.
- `LIVE_ENV` holds the lines below. The deployment writes them to `live.env`, which Git ignores and `cloudflare.config.ts`
  reads. Write the values without quotes. The deployment stops when `DOMAIN`, `SUPABASE_URL` or
  `SUPABASE_PUBLISHABLE_KEY` is missing. Without `SIGN_IN_WITH_X=true`, the X button disappears.

  ```text
  DOMAIN=example.org
  SUPABASE_URL=https://….supabase.co
  SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
  SIGN_IN_WITH_X=true
  POSTHOG_HOST=https://us.i.posthog.com
  POSTHOG_TOKEN=phc_…
  ```

Do not run `npm run deploy` from a computer signed in to the Cloudflare account of the live site: without `live.env`, the demo
would replace it.

The **secret** key of Supabase (`sb_secret_…`) is of no use here. Do not add it anywhere.

After a secret is added or replaced, **Actions > Re-run all jobs** on the latest deployment.

## Signing in

In Supabase, **Authentication > URL Configuration**, **Site URL** is the address of the site and **Redirect URLs** contains that
address followed by `/auth/callback`. To try real accounts on your computer, add `http://localhost:5173/auth/callback`, copy
`.env.example` to `.env`, set `DEMO_MODE` to `false` and fill in the other values. Without `.env`, the site goes back to the demo.

Methods are set in **Authentication > Sign In / Providers**, and the button appears on the site as soon as the method is active.
**Allow manual linking** lets people link GitHub, X, Google and LinkedIn to an existing profile. With every provider, the return address is the same:

```text
https://<project>.supabase.co/auth/v1/callback
```

- **GitHub**: an [OAuth App](https://github.com/settings/developers), with the address of the site as **Homepage URL**.
- **Google**: a **Web application** client in the [Google Cloud console](https://console.cloud.google.com/auth/clients), with the
  address of the site in **Authorized JavaScript origins**. The application must be **In production**, otherwise only test
  accounts can come in. The name people see comes from **Branding**.
- **X**: a **Web App** in the [X portal](https://developer.x.com/en/portal/dashboard), with **Request email from users** and the
  addresses of the terms and privacy pages. In Supabase, it is **X / Twitter (OAuth 2.0)**, and the older entry stays closed.
  Supabase does not announce this method to the site: `SIGN_IN_WITH_X` shows or hides the button.
  If Auth logs report “Error getting user email from external provider”, X did not supply a confirmed email.
  Check the email on the selected X account and the app permission above. Supabase requests `users.email` itself.
  In Supabase, **Authentication → Providers → X → Allow users without an email** controls sign-in for these accounts.
  The setting does not verify an email or a professional affiliation. Never infer an address from a handle.
  Test switching between two X accounts with the same callback and a fresh authorization after signing out.
- **Email**: keep it closed until a sending service is set in **SMTP Settings**, since the one of Supabase only writes to the team
  of the project. When you open it, also raise **Rate Limits**, since every request comes from the addresses of Cloudflare, and
  keep `{{ .ConfirmationURL }}` in the templates.

## Changing the database

`supabase/migrations` is the reference. An installed migration is never edited: add a new file, which loses no data, and test it
with `npm test`. The version of the site already online must keep working with it, since the database normally changes first.

Supabase can install the new files by itself when they reach `main`: **Project Settings > Integrations > GitHub**, with this
repository, `.` as the working directory, `main` as the production branch and **Deploy to production** on. Nobody then installs a
migration by hand. The deployment does not wait for Supabase: check there that the migration succeeded. When new code cannot work
without it, merge the migration first, in its own pull request. Without that connection, install the file in Supabase before merging and give it the date Supabase shows.
Either way, the list in Supabase and the list of files must be the same.

After a change of the access rules, run `supabase/checks/two-accounts.sql` in the **SQL Editor**. It tries what two accounts may
or may not do, then undoes everything. **Every line must say `ok`.**

## Looking after the content

- **Make someone a moderator.** Two people can have the same name: first check in **Table Editor > profiles** that only one line
  has it.

  ```sql
  insert into public.moderators (profile_id)
  select id from public.profiles where display_name = 'the name shown';
  ```

- **Read the reports**: **Table Editor > reports**. To hide a message or a page, change its `status` to `hidden`.
- **Delete an account on request**: people can do it in **My account**. For a request by email, remove their photos in
  **Storage > avatars** and the files of their prompts in **Storage > prompt-files** before their account in **Authentication > Users**.
- **Change the terms or the privacy page**, as soon as the site stores something else or changes a service:
  `app/content/legal.fr.json` and `legal.en.json`. The date is in `app/routes/legal.tsx` and the contact address in
  `app/lib/i18n/paths.ts`.

## How a few parts work

- **Private messages.** `direct_messages` keeps the text and its translations. The access rules let only the two people read
  them, and only the author change them. Deleting either account erases their conversation. Each new message adds a line to
  `unread_messages`, visible to its recipient alone, which goes away once the message is read or deleted. The Durable Object
  `MailSignal` passes a signal by WebSocket to each account concerned and stores no message. The browser then reads the data
  with the current session. If the connection drops, it looks for news every five seconds while the page is visible.
- **Views and reactions.** `page_counts` holds the public totals of published pages, for both languages together. A page counts
  one view for an IP address during 60 seconds. The Worker sends `visit_page` an HMAC fingerprint specific to the page, never the
  IP address. `private.recent_visits` is closed to everyone, and expired fingerprints are deleted as new visits come in. A line
  of `reactions` can only be read by its author, and goes away with the account.
- **GitHub repositories.** The `refresh-github` task of Supabase (**Integrations > Cron**) runs every hour and asks GitHub once a
  day for each repository, without a key. "Last commit" is the date of the last push, on any branch. A failed answer keeps the
  previous figures. When the GitHub API is down, the form reads the public "About" section of the repository instead.
- **Prompts, files and ratings.** Their tables are in the `private` schema, which the API cannot read: functions check each reader.
  The Worker streams each file to the private bucket `prompt-files`, after the database accepted its size. All files together stay
  under 800 MB. The `retire-prompts` task of Supabase deletes prompts after a year without activity. Their files can no longer be
  read, and are erased when a superadmin opens "News" or the waiting list. `private.pro_accounts` is empty: nobody has Pro.
- **Audience.** The Worker filters events at `/actions/audience` before it calls PostHog. No screen recording, no PostHog profile,
  no typed text and no private address. Messages, news and the account are left out. The choice lasts 180 days, and refusing
  removes the identifiers. Both `POSTHOG_HOST` and `POSTHOG_TOKEN` are needed, or nothing is measured. The demo is never measured. A visit ends after 30 minutes without activity, or after 24 hours. After a deployment that touches
  it, refuse then accept in a fresh browser and look for the visit in PostHog: an HTTP answer alone does not prove it arrived.
- **Speed.** The site runs in the Cloudflare data centre closest to the database: it is `placement`, in `cloudflare.config.ts`. A
  page asks the database several questions, and the trip to the visitor happens only once. If the database moves, change this too.
- **IndexNow.** Its [key](https://www.indexnow.org/documentation) is public. It is in `workers/index-now.ts` and in the file of the
  same name at the root of `public`. A failure only shows in the logs of the Worker.

## Limits of the free plans

- **Supabase** can pause a project that has had almost no visits for seven days. The site stops working until the project is woken
  up. An email comes about a week before.
- **Images.** One image for each page, shared by both languages, and 5 MB at most on upload. Cloudflare converts it to a WebP of
  less than 300 KB, in several attempts if needed. Its longest side is 1,600 pixels at most, or 320 for a portrait. Supabase only
  keeps the current image, limited to 512 KiB, in `private.item_images`. Deleting the page removes it.
- **Cloudflare Images** also adapts images to share previews, up to a number of photos each month. Beyond that, sending a photo
  is refused and the rest works.
- **Workers AI** translates for free up to a daily limit. The database stops before it, and texts wait in their original language.

## Tags

The bilingual catalogue of tags is `app/content/tags.json`. Each topic has its Wikidata item, its two names, the words that suggest it (`terms`), the
ones that only find it in a search (`also`) and the narrower subjects it covers. To retire a topic, move its item to the
`covers` of another one and its name to `terms`: the pages that carry it and its address follow.
Project authors may also add a keyword of up to 20 characters. Its identifier starts with `k:`, followed by its
normalized spelling. Run `20270102190002_project_keywords.sql` before publishing the updated forms. Project
counts include each tagged work once. Ranking uses words from published titles and descriptions in all available
languages. Draft text stays in the browser until submission.

## Expert opinions and the account directory

Apply the migrations ending in `build_experts.sql`, `project_holds.sql`, `expert_invitations.sql`, `conditional_experts.sql`, `expert_badges.sql` and `evidence_and_surveys.sql` before deploying the Worker.
They add the private questionnaire and opinion tables, the account directory, ownership confirmation,
invitations and support for longer translations. No service key is required.
Check both invited and open submissions with separate accounts before enabling them on a live site.

A work address must be on a non-personal domain. The site checks confirmed Supabase email,
verified Google, GitHub or LinkedIn identity email, and any current secondary address proof. For email links, enable the Email provider,
set up SMTP as described above and test the callback. Leave email confirmation enabled. A social handle must come from
a linked Auth identity. A site handle resolves to a profile page. Any one match is enough, even after a later sign-in.
Saving the questionnaire queues a private message for each new invitation. The site delivers it once per build and
account, immediately when possible or on the next inbox check. The editor can also copy the message to share it
outside the site. Invitations do not send external email.

In **Manage** on a group build, owners and maintainers set the questions and review submissions. News alerts managers to new opinions. An organisation
always requires a separate affiliation check. An invited personal response is published on submission, even on an open call. Statistics only
count published opinions. The team can preview them before publication. The questionnaire defaults to one open question.
Keep question wording consistent when collecting results. Removing a question hides its answers. Changing choices or rows
starts a new breakdown for that question.

Eligibility starts empty. Managers choose which standard proofs to display and may add their own with icons.
A work-only rule requires the organisation and a verified work address. The manager still checks affiliation.
For optional email codes set the Vault secrets `brevo_api_key` and `brevo_from` (verified sender) and enable
pg_net. Without them the code button stays hidden. Codes expire in ten minutes after at most five tries.
A verified secondary address is valid for 30 days. It never changes sign-in or invitation delivery.

For LinkedIn, enable Sign In with LinkedIn using OpenID Connect in the LinkedIn app, register the
Supabase Auth callback, then enter the client ID and secret in Supabase Auth under LinkedIn (OIDC).
Allow manual identity linking in Auth. While `linkedin_oidc` is unavailable the site shows Coming soon
and disables LinkedIn rules. Test both a new login and linking from another provider. Only a linked
identity can supply a LinkedIn name. Managers see it in review. It does not confirm employment.

Requests have a separate survey at `/:slug/survey`. Request and parent build managers can edit the
form, close submissions and publish results independently. Each signed-in account can answer once.
Public results require a question to be public both when answered and when read. Managers can export
all answers including earlier questions. Neither CSV contains account identifiers. Both use the same
projections as their respective tables and neutralise spreadsheet formulas.

A condition can only refer to an earlier question. All or any of up to six conditions can make a question
visible. Individual choices can also depend on an earlier answer. Leave enough unconditional choices
to meet the minimum. The browser hides inactive questions and choices, the server discards stale values and the database checks each
branch again. For single or multiple choice, the editor can enable **Other**. A person can supply one choice,
or up to five for multiple choice. In statistics these count once per respondent under **Other**.

Workers AI translates criteria, custom proofs, hints, labels, rows and options on save. It translates written answers at submission
so that reviewers also see them in their language. Sources, scores and option keys remain unchanged. The site
also translates missing fields of older questionnaires and opinions when a reader needs them. Without AI it
keeps the original. The demo uses a small dictionary. Previewing a form in either language never sends invitations.

**My account → Super admin** reads the directory through a role-checked function using an active session.
The existing superadmin role is sufficient. The directory links to profiles and the existing private inbox.
For verified profiles with a published opinion, it also offers **Add a field**. Supply both languages or let
the site translate the second label. If no translation is available, the original is used. Removing a field
leaves the E badge in place while there is a published opinion on a public group build. Losing account
verification or withdrawing the final opinion hides the E and all fields. The W still follows Auth.
The footer links to `/group-builds/experts`, which only lists active group builds accepting public answers.

## Agent drafts

A superadmin reviews a private inbox under **News → Agent drafts**. Verify the confirmed address and linked provider
identity in Supabase Auth. Grant access once by the immutable user ID in the SQL Editor.

```sql
insert into public.superadmins (profile_id) values ('<verified user UUID>');
```

A superadmin has the rights of the team on every page. Their name is not added to the page.
The list is shared across superadmins. The agent drafts remain private to their recipient.

Removing the role or account deletes its inbox and revokes
its submission key. Revoking just the key keeps pending drafts. An agent key only allows submissions. The site shows
it once and stores its SHA-256 digest. Keep it in a secret manager and send it only to this site's HTTPS endpoint.

Agents send a JSON body (up to 32 KiB of text plus an optional image, with Content-Length) to `POST /api/drafts` with
`Authorization: Bearer <submission key>` and `Content-Type: application/json`. A 201 response gives the draft ID.
An invalid key returns 401, invalid fields 400 and a full inbox 429.

```json
{"kind":"project","ownerNetwork":"github","ownerHandle":"example-team","lang":"en","title":"Project name","summary":"What others can build with it.","url":"https://example.org/","spaces":["Maps"]}
```

Only submit work whose owner you can verify from a primary source. Set `ownerNetwork` to `github` or `x`
and `ownerHandle` to the lowercase username without @. Skip the submission if either is unknown.
Approval credits the account publicly and keeps the reviewer as a hidden maintainer. Access for the owner
requires a verified account and acceptance of the invitation. Include the source in private notes when available.

Use `project`, `resource` or `request`. The last two require `type` set to `code`, `data`, `api` or `model`.
A resource is code, data, an API or a model on its own: the site shows it among the projects. It needs an address. Omit address and licence on requests. Optional fields include `license`, `body`,
`already` and `todo` (projects and requests only). The usual page limits apply.
Projects and resources also accept up to three topics in `tags`, by their item in `app/content/tags.json`, for example `["Q4006"]`.
Omit tags on requests.

For projects and resources, inspect original screenshots or visualizations from the creator. Pick one that shows
the work clearly at a glance, with little text and permission for reuse. Skip logos, ads, synthetic images,
blurry pictures and screenshots full of text. When in doubt, leave the image out.
Run `sh scripts/draft-image.sh path/to/screenshot.png` with ImageMagick 7 to strip metadata and compress
the image. Inspect the result. Send it as `"image":{"source":"https://example.org/demo.png","webp":"<base64>"}`.
The WebP must be under 300,000 bytes. The entire JSON request must fit in 432,768 bytes.

Trusted editorial jobs using the database connection can insert normalized rows into `agent_drafts` directly.
Use separate columns `image_webp` (base64) and `image_source` (HTTPS), or omit both. Never embed them in `content`.
The recipient can remove the preview before approval. A refusal requires a reason and deletes the draft and its
image together. Read the recipient’s `agent_draft_refusals` before each search to avoid repeating declined suggestions.
Only the recipient sees the latest 20 decisions on the site. Revoking the role also clears this history.
Keep sources and editorial context in `review_note`, separate from the page. Putting a project on hold creates a limited preview at `/pending/<id>`.
The reviewer can copy its address or associate it with an open request. On the request it appears grey and does
not count as a solution. A match with the assigned confirmed email or linked GitHub or X handle allows the
person to confirm ownership. That action publishes the project and links it as a solution in one transaction.
Reassigning or releasing the hold invalidates the preview. Held drafts count towards the inbox limit.

All agents share a limit of 50 pending drafts per recipient. Before each search, count that recipient's
rows in `public.agent_drafts`, including older drafts. Skip research if the count is unavailable or at
least 50. Check again on the next scheduled run and fill only available slots. The database checks
the limit again at insertion, including direct submissions. Stop on HTTP 429.
