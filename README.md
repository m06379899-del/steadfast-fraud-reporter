# SteadFast Fraud Reporter — Chrome Extension

Fraud reports for the SteadFast Courier merchant panel
(`https://steadfast.com.bd/user/frauds/create`) — two ways:

- **📄 File batch (main):** upload an Excel, CSV, TXT — **any text
  file** — of fraud customers and the extension files all the reports
  one by one, automatically, **in the background**: press Start, then
  close the popup and go do other things — switching windows/tabs
  does not stop the batch.
- **✍️ Ekta report:** file a single report by hand.

Both modes have a **preset "Ki korse" selector** with ready-made
details texts (8 to start with) — pick one instead of typing the
story every time. The texts are **editable**: add, edit or delete
them in the popup's 📝 section (see "Preset Ki korse texts" below).

## How to install (load unpacked)

1. Open Chrome and go to `chrome://extensions`
2. Turn ON **Developer mode** (top-right corner)
3. Click **Load unpacked**
4. Select this folder: `steadfast-fraud-extension`
5. The 🚩 **SteadFast Fraud Reporter** icon appears in the toolbar
   (pin it from the puzzle-piece menu so it is always visible)

## Before you start

Make sure you are **logged in to SteadFast** in this same Chrome
(visit steadfast.com.bd and sign in as usual). The extension uses your
browser session — it never sees or stores your password.

## File batch mode (Excel / CSV / TXT — any text file)

1. Click the extension icon → **📄 File batch** tab.
2. New to this? Press **⬇️ Template download (CSV)** and fill that file in.
   Columns (header row):
   - **Phone** — customer phone (017..., 88017..., +88017... all work;
     even 17... without the leading 0 — Excel often eats it — works)
   - **Name** — customer name (required — a row without a name is skipped
     and marked ❌ "Name nai"; the extension never invents a name)
   - **Ki korse** — what the customer did, in your own words (Roman
     Bangla, English, or **Bangla script** — all supported). This goes
     into the report's details box, AND the reasons are auto-picked from
     this text (see below).
   - **Karon** — optional. If you write reasons here, they win over the
     auto-pick.

   **Headerless files work too:** if your sheet has no header row, just
   keep the columns in the order **Phone, Name, Ki korse** (and Karon
   as a 4th column if you use it) — the extension recognises the first
   row as data when its first cell looks like a phone number, and reads
   every row. No need to add headers or split anything yourself.

   **Any text file works** — `.txt`, `.csv`, `.tsv`, `.log`, even a
   file with no extension. The extension reads the file by its
   content, not its name (a renamed `.xlsx` still opens as Excel).
   In a text file, one customer per line; columns may be separated by
   **comma, tab, pipe `|` or semicolon `;`** — or just **spaces**:
   `01700000001 Jowel Ahmed call dhore na` (phone, then the name —
   one or two words — then what they did). Empty lines are skipped.

   **Name-first lines work too — "Naam age, phone pore":**
   `Rahim Uddin - 01700000000` or `রহিম উদ্দিন 01700000000` (name in
   Latin or Bengali script, 1–4 words, phone last, with or without a
   dash). These lines usually have no details column — the preset
   selector below fills the details (tick "Sob row te jor kore ei
   lekha use koro" to use it for every row). Formats may be **mixed**
   in one file (some lines phone-first, some name-first), and a line
   with no phone in it is marked ❌ "Phone pai nai" and skipped
   without stopping the rest. If the **same phone number appears
   twice** in one file, only the first report is sent; later ones
   are marked ❌ "Duplicate — bad dewa hoyeche".
3. Select your file (Excel, CSV, TXT — jekono text file). The rows
   appear in a list — rows with problems show ❌ and will be skipped.
   Under the file picker there is a **preset selector** ("Ki korse —
   details na thakle ei lekha use hobe"): any row whose Ki korse cell
   is **empty** gets the selected preset text (reasons auto-picked
   from it). Tick **"Sob row te jor kore ei lekha use koro"** to force
   the preset onto **every** row, replacing their own details. Your
   preset choice is remembered next time you open the popup.
4. Press **▶️ Start — Sob Report Pathao**. Reports go one by one with a
   4-second gap, **running in the background** (a ~100-row file takes
   about 7 minutes). You can close the popup, switch windows/tabs, or
   use other apps — the batch keeps going. Reopen the popup any time
   to see live progress (x/y, per-row ✅/❌/⏭). **⏹️ STOP** halts
   after the current row. While a batch is running, starting another
   one is blocked until it finishes or you STOP it. If Chrome kills
   the background worker mid-batch (or the browser restarts), the
   batch resumes by itself from the next pending row.
5. The batch **pauses** by itself if: your SteadFast login expires
   (log in again, then press **▶️ Resume** in the popup), 3 reports
   fail in a row (press Resume to continue), or the auto-submit can't
   find the form — then the popup shows the paused reason plus a
   **⚠️ Form page kholo (auto-fill)** button for that row; submit it
   there, then press Resume for the remaining rows. A paused batch
   never restarts on its own; **Batch batil koro** abandons it so a
   new file can be run.
6. At the end you get a summary; failed rows can be downloaded as a
   `.csv` log (**⬇️ Fail howa gula**) with the reason each one failed.

### Submitted memory (no number is reported twice)

Every successfully submitted phone number is remembered (in the
extension's local storage, last 5000 numbers). If a later file
contains a number that was **already reported**, that row is marked
⏭ *"Agei report kora hoyeche — bad dewa holo"* in the preview and
skipped automatically — so re-running the same file, or overlapping
files, never double-reports anyone. This also covers the rows a
previous batch already finished if you re-upload after a pause.
**🧹 Memory clear koro** (bottom of the batch tab, asks for
confirmation) wipes the memory if you ever need to report those
numbers again.

### How reasons are auto-picked

From the **Karon** column if given — you can write the exact SteadFast
option, or short keywords like: `call dhore na`, `block`, `cancel`,
`fake`, `charge dey nai`, `kharap bebohar`, `thikana vul`, `ferot`,
`dam kom`, `nite chay nai`. **Bangla-script keywords work too**, e.g.
`কল ধরে না`, `ফোন বন্ধ`, `ব্লক`, `বাতিল`, `কেন্সেল`, `ভুয়া`,
`বাটপার`, `প্রতারক`, `ডেলিভারি চার্জ দিবে না`, `চার্জও দেয়নি`,
`খারাপ ব্যবহার`, `ঠিকানা ভুল`, `রিটার্ন`, `ফেরত`, `নেয় নাই`,
`রিসিভ করে নাই`.

Otherwise the extension scans your **Ki korse** text with the same
keywords and ticks the matching reasons, in the order they appear in
your text. Example:

> "call dhore na, confirm kore pore cancel kore dise, delivery charge o
> dite chay nai" → **Not answering calls**, **Cancelled after
> confirming**, **Refused to give the delivery charge**

**Auto-pick always ends with exactly 3 reasons.** If fewer than 3
match, the rest are filled in with these defaults, in this order
(skipping any already picked): **Other** → **Refused to take, no
reason given** → **Not answering calls**. So if nothing matches
anywhere, the report goes with those 3 defaults — and your Ki korse
text carries the story.

## Single mode (✍️ Ekta report)

Type phone + name. For the details, pick one of the **preset
"Ki korse" texts** from the selector (preset 1 is selected by
default and its full text shows in the details box, so you see
exactly what will be sent), or choose **✍️ Nijer lekha (custom)**
and type your own — editing a preset's text switches the selector
to custom automatically. Tick 1–3 reasons (your own ticks are used
as-is), or tick nothing — then 3 reasons are auto-picked: matched
from the details text first, padded with the defaults above.
Optional Parcel ID, press **Report Koro**. The popup shows the
result; the last result is also kept and shown next time you open
the popup.

## Preset Ki korse texts

Eight ready-made details texts (your own wording):

1. বিনীত অনুরোধ — রিটার্ন/চার্জ
2. ঘুরায় ব্লক করে দেয়
3. SCAM ALERT (3 SIM)
4. ফোন বন্ধ, রিসিভ করে না
5. লোকেশনে নিয়ে ফোন ধরে না
6. প্রতারক থেকে সাবধান (কেন্সেল)
7. রিসিভ করে না, চার্জও দেয় না
8. অগ্রিম চার্জ ছাড়া দিবেন না

**These texts are editable inside the extension.** Open
**📝 Ki korse lekha edit/add koro** at the bottom of the popup:

- **✏️ Edit** any text (label + full wording), **🗑️ Delete** one,
  or **➕ Notun lekha add koro** to add your own (label up to 60
  characters, text up to 2000).
- Changes save automatically in the browser and appear in both
  dropdowns (single + batch) right away; your selected preset is
  remembered. If you delete the selected one, the first remaining
  text is selected instead.
- **↩️ Original 8 ta ferot ano (Reset)** brings back the original
  eight, replacing your edits/additions.

Whichever preset is used — original, edited or your own new one —
the reasons are auto-picked from its text and always end up as
exactly 3 (padding defaults fill any gaps) — e.g. preset 1 gives
**Used the product, then returned it** +
**Refused to give the delivery charge** + **Other**.

If the direct submit cannot find the form on the site, the extension
opens the real report page and auto-fills it there (watch for the banner
at the top of the page) — it submits by itself only when phone, name and
a reason were filled for sure; otherwise check the fields and press
**Submit report** yourself.

## Important — please read

- **After updating the extension files, reload it once** at
  `chrome://extensions` (the ↻ icon on its card) so Chrome picks up
  the new version (v1.4.0).

- **The first REAL report you send is the true end-to-end test.** The
  extension discovers the form's address, field names and security token
  from the live page every time, and it passed fixture tests with a
  sample form — but only a real submission proves SteadFast accepts it.
  Reports on SteadFast are **permanent**, so do the first real test with
  a customer you genuinely need to report.
- If a report fails, the popup shows a short piece of the site's response
  — send that text to Muse and it can be diagnosed.
- "Age SteadFast e login koro" means your browser session is logged out;
  log in on steadfast.com.bd and try again.

## Files

- `manifest.json` — extension definition (Manifest V3)
- `background.js` — MV3 service worker: owns the batch loop so it
  survives the popup closing / window switching; resumes an
  interrupted batch on startup
- `runner.js` — batch state machine + submitted-phone memory core
  (state in `chrome.storage.local`, rewritten after every row),
  shared by the worker, the popup preview and the tests
- `popup.html` / `popup.js` — the popup UI (batch + single); batch
  progress is rendered from storage, so reopening shows live state
- `engine.js` — discovers the live form (action, fields, CSRF token),
  builds the submission, checks the result
- `batch.js` — file parsing (Excel via SheetJS; CSV/TXT/any text file
  sniffed by content and parsed line by line), phone normalisation,
  reason keyword matching (Karon column + Ki korse auto-pick),
  preset fill/force for batch rows
- `presets.js` — the 8 original preset "Ki korse" texts (verbatim,
  the seed/reset values) + pure edit/add/delete/reset helpers; the
  live list is stored in `chrome.storage.local` and edited from the
  popup's 📝 manager
- `xlsx.full.min.js` — SheetJS library, bundled locally (no internet
  code is ever loaded)
- `content.js` — fallback auto-fill on the real page
- `template.csv` — the fill-in template (same file the popup downloads)
- `tests/` — offline fixture tests (no real reports are ever sent)
