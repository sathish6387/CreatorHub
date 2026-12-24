# CreatorHub

CreatorHub uses React, Express, Node.js and the MongoDB Node driver. The local setup was tested with Node 24 and MongoDB running on port 27017.

## Run locally

From the repository root in PowerShell, install dependencies, build the client and start Express.

```powershell
npm ci --prefix client
npm ci --prefix server
npm run build --prefix client
npm start --prefix server
```

Open [CreatorHub](http://127.0.0.1:4000). For frontend development keep Express running and run `npm run dev --prefix client` in a second terminal. [Vite](http://127.0.0.1:5173) proxies API calls to port 4000.

Create an account with a name, email and a password of 8–256 characters. If you have earlier browser drafts, register on the same browser, host and port used to write them. Select the import checkbox to copy them into your account. The browser copies remain on the device, even after sign-out.

## Web Series

Select **Web Series** when creating a project to open an empty episode folder. Owners can add numbered episodes, rename or renumber them, duplicate scripts, change the order with the arrows and delete episodes. Reordering preserves the assigned numbers. Each row shows word and scene counts. Use the circle to mark an episode complete or reopen it.

Open an episode to write, then use the episode selector to switch. The editor saves pending changes before switching. Each episode has separate scenes and remembers its active scene. An existing Web Series screenplay appears as **Episode 1 · Original script** and keeps its scene IDs when first saved. Other project types retain a single script.

Use the download icon for one episode or **All episodes PDF** for the whole series in folder order. Every episode has a separate cover and restarts page numbering. Cover settings and watermarks are shared across the project.

ADs can edit existing episodes and compare drafts. Open **Script updates** on an episode row or select an episode on the updates page. Draft numbers and changes are tracked separately for each episode. Only the owner can restore a draft. Restoring replaces the chosen episode’s screenplay and scene plans, preserves earlier drafts, and leaves the episode list and all other scripts unchanged. Team access, pre-production and budget belong to the series. Existing workspace size limits and the 500-script-page PDF limit apply to the combined series.

## Writing and planning

Select a project in Script Editor. Enter a heading and write in the first action block. Enter after a character or parenthetical creates dialogue. Shift+Enter keeps the line in the current block. Tab accepts the first matching character name. Use Ctrl or Cmd with S to save, Z to undo, Shift+Z to redo and 1–5 to add action, character, dialogue, parenthetical or transition. Escape exits focus mode.

Drag scenes or use their up and down buttons to reorder them. Both the editor and Scenes page use the same scene numbers, headings and order. In Scenes, edit a scene to assign production locations, additional characters, progress, notes and up to six reference images. Character cues also populate the cast automatically. Earlier separate plans are merged by scene ID when the project is opened and the unified draft is saved on the next edit.

Script Updates shows the latest 60 activity entries and a separate full draft history. Choose two drafts to compare them, or read and restore the first selection. Restoring includes the scene plans and creates a new draft. Previous excerpt-only history cannot reconstruct full versions. MongoDB stores each changed save in the drafts collection, including reference images. Allow storage for growing revision history and include both users and drafts in backups.

PDF export needs Microsoft Edge installed on the API host. Set PDF_BROWSER=chrome to use installed Chrome instead. Print can also save a PDF through the browser. Output uses US Letter, 12-point monospaced text and 54 lines per page. PDF download supports up to 500 pages. Runtime assumes approximately one minute per page. The export includes only screenplay text and scene numbers.

## Pre-production

Choose Pre-production and select a project. Character cues, scene assignments and location headings populate the directory automatically. Each unassigned character gets a casting slot. The crew list includes open positions based on scene needs. To supply actual names, add action lines such as `Cast: Priya as Mira`, `Director: Alex` or `Crew: Camera - Operator - Jay`. You can edit profiles and add contacts manually. Edited profiles and scheduled people are retained when the script changes.

PDF exports bundle Noto fonts for Tamil, Telugu, Kannada, Malayalam, Devanagari, Bengali, Gujarati, Gurmukhi, Odia, Sinhala, Thai, Hebrew, Arabic, Latin, Greek and Cyrillic. Fontsource distributes these fonts under the licenses in server/fonts.

Use Cast to assign actors to one or more character profiles. Crew records include department, role and contact details. Each profile accepts one optional photo. Photos count toward the workspace storage limit. Removing a character removes its cast assignments and keeps the actor records. Pre-production edits leave the screenplay unchanged. Restoring a screenplay draft keeps the current directory. Deleting a project removes its directory.

## Shooting and progress

Use **AI draw** on a saved shot, or **Draw empty frames** to process up to ten empty shots in the current scene filter. Select a drawing style and optional visual direction, then choose Generate. Review the results before saving. Replacing a drawing requires explicit confirmation. Use the pencil icon to draw over a saved result. Manual drawing and upload work independently of AI access.

The backend sends the selected shot description, camera details, scene heading and optional direction to FLUX.2 Klein 4B through Vercel AI Gateway. Only owners and project editors can request drawings. Generation uses gateway credit and may require billing verification. Each UTC day allows ten attempts per owner across projects and fifteen across the site, including failed requests. The deployment uses Vercel OIDC. For local development set AI_GATEWAY_API_KEY in the server environment only. Keep provider credentials out of source control. The automated tests use simulated images.

In Storyboard, choose All scenes or a single scene and select **Plan shots from script**. Review the camera suggestions, deselect any shots you do not need and add the rest. The planner uses local rules for scene headings, action and dialogue. It does not send the script to an AI service. Existing shots and artwork are preserved. Changed script text can produce new suggestions, so review the selection after revisions.

Open Pre-production and choose Storyboard. Draw a frame or upload a sketch for each shot. Frames follow the scene order in the script. Use the arrows to reorder shots within each scene and Review sequence to step through them. Edit a frame to move it to another scene, including when its original scene was removed. The Shot list tracks completion for the same shots.

Schedule supports one shoot per local calendar date. Pick a date and select one or more scenes and the people needed that day. A wrap time earlier than the general call means the shoot ends the next day.

Progress shows the next scheduled shoot, completed shots and scene statuses. Marking shots complete is independent of the scene status. Changing a scene status updates the scene plan and records a screenplay revision.

## Budget and daily production reports

Owners can open **Production budget** from a project overview or **Budget** in Pre-production. Enter amounts for any of the nine categories. The total updates automatically and includes the optional unallocated reserve. Blank fields count as zero. New budgets default to INR. Select the project currency before adding expenses. Existing amounts are never converted, and currency changes are disabled while expenses exist.

Click a category under **Budget → Categories** to mark its expenses **Settled** or **Unpaid**. The category control applies to every expense in that category, including filtered-out entries. You can also change individual payments in the expanded category. For a category with no expenses, **Record settlement** opens a prefilled expense for review before saving. These controls record status only. Both statuses count toward total costs.

You can link expenses to a scheduled shoot day and record costs above the budget or category allocation. The overview flags overruns. Category and shoot-day summaries always use the whole ledger. Search and filters narrow the expense list and its CSV export. Removing a shoot day preserves its expenses for reassignment. Deleting the project removes the budget.

Owners and editors can use **Progress → Daily reports** or edit a scheduled shoot day to enter actual start, wrap and production notes. The duration comparison treats earlier wrap times as the following day. Shared users have no access to the owner's budget.

## Team and feedback

Open **Team & feedback** on a project, or choose the people icon in the header and select a project you own. Enter the registered account email, choose a role and click **Invite**. Email ownership is not verified, so confirm the recipient's account before granting access to confidential material.

Recipients can accept or decline in **Team** or directly on the dashboard. The bell counts pending invitations. New invitations open a panel beneath the greeting. Hiding the panel keeps invitations pending. The dashboard checks on entry, on returning to the tab and every 15 seconds while visible. Notifications stay inside CreatorHub.

- Owners manage invitations, change roles, remove members, delete projects and moderate feedback.
- Owners and Assistant Directors (ADs) can edit scripts. Only owners can restore drafts. Editors and ADs can manage production plans and contacts.
- When the owner changes a script, each accepted AD receives a dashboard alert. AD edits notify the owner and all other accepted ADs on that project. The bell groups unread saves by writer and project. **View changes** opens the corresponding draft in Script Updates. **Mark as read** clears only your alert. ADs can also open Script Updates from the shared project to read and compare drafts. Only owners can restore drafts.
- Reviewers and Artists can read the current screenplay and add feedback. They cannot open drafts, scene planning notes or the production directory.

Use the scene selector in Feedback to post a scene note or choose the whole project. Members can delete their own notes. Owners and editors can resolve or reopen notes. Refresh lists for updates. Each project supports up to 200 notes. An owner can have up to 500 pending and accepted memberships across projects.

Shared projects open separately from your personal workspace. Changes are saved to the owner's workspace. Reload to see other people's latest saves. This version uses optimistic concurrency across the owner's workspace. If another save wins, copy unsaved work before reloading and reapply the changes. Revocation blocks subsequent requests. It cannot erase content already viewed or downloaded.

For a local trial use two separate browser profiles connected to the same CreatorHub instance. The default loopback configuration only serves the local computer.

## Storage and sessions

The default URI is `mongodb://127.0.0.1:27017/creatorhub`. To change it, copy `server/.env.example` to `server/.env` and set MONGODB_URI with the database name. If changing PORT, update the client proxy too.

Each user document holds a salted scrypt password hash, project library, stars, screenplay data, up to 60 recent changes per screenplay and scene plans. New accounts start empty unless you import earlier work. Older demo projects with saved scripts or scene plans remain accessible. Confirming deletion removes the project and its associated data from your account. Sessions use a random HTTP-only cookie and a hashed MongoDB session record with a seven-day expiry. Sign-out revokes the session.

Writes check both the session owner and workspace version. If a second tab changes the workspace, copy unsaved text before refreshing. The API limits requests to 10 MB and workspace data to 12 million BSON bytes. The activity feed is a summary, not a full backup.

The local server listens on loopback. Before public deployment configure HTTPS, NODE_ENV=production for secure cookies, restricted database credentials, backups and suitable proxy and rate-limit settings.

## Deployment

See [the release guide](DEPLOYMENT.md) for the production image, HTTPS proxy, portable Node archive, health checks, backup and rollback. Run `npm run release --prefix server` to run the full checks and create a timestamped archive and SHA-256 checksum in `release/`.

## Tests

Run `npm test --prefix server` for unit and API tests. To run lint, build the client and run all tests including the headless browser workflow and PDF checks, install Microsoft Edge and run this command from the project root.

```powershell
npm run test:all --prefix server
```

Tests create randomly named databases on local MongoDB and drop only those test databases on cleanup.
