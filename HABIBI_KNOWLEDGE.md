# Habibi Land knowledge

Signed-in chats use public Habibi Land and HabibiCraft references for questions that mention those projects. With Drive configured, an exact reference such as an aircraft registration can also trigger a lookup. Ask about an approved image by its Drive file name to include it in a visual question. The Pi supplies matching excerpts or one selected image, with source links, to the selected AI provider. This applies to saved and temporary chats. Open source links using your own Drive permissions.

## 1. Create the Google service account

1. In the Google Cloud project belonging to the Drive service account, enable the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), [Google Docs API](https://console.cloud.google.com/apis/library/docs.googleapis.com), [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) and [Google Slides API](https://console.cloud.google.com/apis/library/slides.googleapis.com). Existing installations can use the same key and Viewer access. The new APIs use the existing Drive read-only scope.
2. Open [IAM & Admin → Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts). Select **Create service account**, name it `habibi-intelligence-drive-reader`, and create it with the project roles and user access steps left blank. Keep domain-wide delegation disabled.
3. Open the new account and copy its email. Under **Keys → Add key → Create new key**, choose **JSON** and download it. Rename the file locally to `habibi-drive-reader.json`. Keep the JSON out of chat, Git and Cloudflare. [Google key creation instructions](https://docs.cloud.google.com/iam/docs/keys-create-delete)

## 2. Set the Google Drive permissions

In the [Habibi Land folder](https://drive.google.com/drive/folders/132iJd9hD_AsOIGcZHZsZcZdPydUoYYX3), find these three subfolders:

- **[🛂] Passport Authority**
- **[🎮] HabibiCraft**
- **[⚙️] Habibi Accounts Databases**

For each folder, note who needs continued access. Right-click → **Share → Share → Settings** and turn on **Limit access**. Return to the share dialog, keep legitimate collaborators' access, and leave the new service account out. Keep general access **Restricted** on those folders. If the option is unavailable, ask the folder owner or shared drive manager to apply it before sharing the parent. [Google Drive limited access instructions](https://support.google.com/drive/answer/14254362?hl=en)

After all three exclusions are set, share **Habibi Land** with the service account email as **Viewer**. Share the folder itself. The app uses the [Drive read-only scope](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) and checks the service account's effective permissions before reading documents. It skips the three excluded branches by Drive ID and title and skips all shortcuts. The dedicated account should only have access to the approved folder.

## 3. Install the key on the Pi

On the Mac, with the downloaded key at `~/Downloads/habibi-drive-reader.json`:

```sh
drive_stage=$(ssh pi 'mktemp -d') &&
scp "$HOME/Downloads/habibi-drive-reader.json" "pi:$drive_stage/reader.json" &&
ssh -t pi "sudo install -d -o root -g habibi-intelligence -m 0750 /etc/habibi-intelligence-drive && sudo install -o root -g habibi-intelligence -m 0640 '$drive_stage/reader.json' /etc/habibi-intelligence-drive/reader.json && rm -- '$drive_stage/reader.json' && rmdir -- '$drive_stage'"
```

Then open the existing Pi environment file:

```sh
ssh -t pi 'sudoedit /etc/habibi-intelligence/backend.env'
```

Add these two lines to the existing file:

```dotenv
HI_KNOWLEDGE_DRIVE_FOLDER=132iJd9hD_AsOIGcZHZsZcZdPydUoYYX3
HI_KNOWLEDGE_DRIVE_KEY_FILE=/etc/habibi-intelligence-drive/reader.json
```

Once the matching backend release has been installed, restart the service:

```sh
ssh -t pi 'sudo systemctl restart habibi-intelligence && sudo systemctl is-active habibi-intelligence'
```

## 4. Test the connection

1. Sign in and ask a specific question that contains “Habibi Land” and refers to a detail in an approved Google Doc. Verify that the answer cites that Drive file and the source supports the answer.
2. For an excluded folder, test with a topic unique to that folder. The reply should have no citation or detail from the excluded Drive branch. Public website facts about HabibiCraft can still appear.
3. If approved sources do not appear, check the Pi journal after asking the question:

```sh
ssh -t pi 'sudo journalctl -u habibi-intelligence --since "10 minutes ago" --no-pager'
```

The event `habibi_knowledge_drive_unavailable` means the Drive permission check or read failed and the app used the public references. Verify the Viewer share, all three limited-access settings, and that the test document is downloadable and supported.

## Source coverage

- **Google Docs:** body text, tables and footnotes across tabs and nested tabs.
- **Google Sheets:** displayed cell values and column headers across readable tabs, with tab-specific citations. Each tab is searched within its first 1,000 rows and 52 columns.
- **Google Slides:** slide text, tables, available descriptions and speaker notes, with slide-specific citations.
- **Images:** matching JPEG, PNG and WebP files up to 2 MiB. The Pi checks that the file is still in an approved branch before downloading it. It sends one selected image directly to the active model for visual analysis.
- Plain text and Markdown are also supported. PDFs, Office files, shortcuts and embedded media are outside this reader’s scope. If a Workspace API is unavailable, the Pi falls back to Drive’s supported text or first-tab CSV export.
- The reader walks up to 160 approved folders including the root, checks up to four Drive listing pages per folder, and considers up to 60 recently modified files per refresh. The Pi caches text and image metadata in memory for up to five minutes. It sends up to two relevant text excerpts and a matching image for visual questions. Put only content approved for all workspace members and their selected providers inside the permitted branches. Saved replies can retain previously quoted excerpts.
- Deploy the Cloudflare Worker before the updated Pi backend so the Gemma relay can accept visual requests.
- To disable Drive, remove both settings and restart the Pi service. Public references continue to work. No database migration or Cloudflare secret is required.
