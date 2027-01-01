# Smart Log · HRS Desktop 1.0.37

Smart Log turns a sentence into an editable preview in the tray and saves it
from there. Check the date, project, task, time range, comment and Jira
destination in the preview, then click **Log work** in Smart Log. There is no
**Fill form** step, and **Manual report** is neither opened nor filled in.
Typing, **Preview**, Enter and keyboard shortcuts never post hours, and the
local model has no tool or IPC action to post them. Only your click does.

Smart Log reads up to 6,000 characters at once, for example a month with one
report on each line. One line has room for 1,500 characters; the words after
`note:` may be longer. HRS takes comments of up to 2,000 characters. Nothing is
cut off without a word: a text that is too long stays as you typed it, and the
line below it says what to do. The local model is asked only about texts of up
to 600 characters. Longer ones are read by the rules of the app alone.

## Customer nicknames

Type the name you actually use for a customer, for example `לילך כל היום`.
Smart Log does not know it yet, so pick the customer once under **Customer and
task**. That choice is remembered automatically; there is no nickname field
or button.
From then on `לילך 09:00-12:00`, `בלילך כל היום` or another saved nickname
such as `גינון ונוף` goes to that customer, also after a restart. One
customer can have several nicknames. A nickname matches only as a full
phrase, is left out of the comment, and never picks a task by itself when the
customer has more than one.

Only a short customer name is learned: `לילך`, `גינון ונוף`, `Blue Horizon`,
or the part before the comma in `לילך, הכנת מסמך`. A labelled note such as
`comment: fixed login`, an email, a link, a time on its own, an everyday
status word such as `שוטף` or a longer work note is never turned into a
nickname, so picking a customer for such a row changes nothing later.

Nicknames stay on this computer only, separately for each signed-in profile.
They are not synced and change nothing in Jira, its display aliases or
existing reports. Learning a nickname never posts hours; only **Log work**
does.

## Which customer a sentence means

- A customer typed by its whole name, by a saved nickname, or without its legal
  ending or common word (bank, services, group, municipality and similar, in
  Hebrew or English) wins over customers that only share a word with it.
  `בנק אלמוג 9-12` offers that bank alone, and `רותמית` does not offer
  `רותמית הנדסה`. A project or task of that customer typed whole wins over a
  partial one in the same way.
- A common word never competes with a customer that was named. On its own it
  offers everyone it fits: `בנק 9-12` shows every bank and picks none. If only
  one customer has the word, that customer is picked, unless the word stands
  beside a name Smart Log does not know (`בנק ירקרק`) or inside a longer work
  note. Then that customer comes first and every other task stays on offer.
- Two customers typed by name both stay, and you choose. When each has its own
  time, each gets its own report in the review list.
- Hebrew prefixes, `בע"מ`, gershayim, hyphens and a missing or extra space do
  not matter. Text after `הערה:` or `comment:` is the note: it never changes
  the customer, and names one only when nothing else was written.

## Logging from the preview

- One report: review or edit the preview and click **Log work**. It is sent
  once, immediately, with no second confirmation. **Log work** stays disabled
  while the task, date or time range is missing or invalid.
- Before saving, Smart Log checks the HRS session, the task or mission, the
  requested day read again from HRS, holidays, overlaps and project caps. Jira
  and Supabase are then updated as they are for **Manual report**. If a check
  fails, nothing is saved and Smart Log shows the reason.
- A draft or a list can be corrected in words, too: `עוד חצי שעה`,
  `it was at 14:00`, `לא אתמול, שלשום`, `move Acme to Orchid`, `skip Tuesday`,
  `another 2 hours for Acme` or `add to the note: with Dana`. `add to the note of
  Acme: with Dana` changes only the comment of Acme. A correction that is
  not clear gets a question, and the draft stays as it was.
- `move an hour from Acme to Orchid` moves that hour and keeps the total.
  A report that goes to another customer as a whole keeps its comment.
  `remove Acme 9-12` removes the report with these hours. A part of a report is
  not removed: say the hours that stay, or `30 minutes less`. Words for one of
  several reports, such as `the last Acme report`, get a question, and so does
  `after Tuesday`: name the days, as in `Tuesday to Thursday`. What is named
  behind `except` stays as it is: `remove everything except Acme`,
  `add an hour to all except Tuesday`. A day of the draft
  may be written with a dot: `ב-22.12 רק 4 שעות`, and so may a time:
  `Acme only until 12.30`.
- `only Acme` gives the day to Acme. `only Acme 9-17` asks whether the hours of
  another customer in that time go, `only Acme all day` takes them away.
- `also 14-16`, `on Sunday also 14-16` or `new report Acme 14-16` is one more
  report, and the hours that are there stay. `9-12, 13-15` makes two reports of
  one, `9-12, actually 9-13` is one. A day counts for what stands behind it:
  `Sunday Acme 9-11, Orchid 13-16` leaves the other days as they are.
  `add 18-19 to Acme, 19-20 to Orchid` adds both.
  `add 2 hours yesterday` beside a report of today is one more report too.
  `add on 23.12 Orchid 13-15` and `add … every day last week` add it on the days
  that are said; a day in the comment (`add … prep for tomorrow`) moves nothing.
- Several reports, a date range or a duration without times open a review
  list instead. Untick rows to leave them out and click a row to change its
  times, task or note. Times marked **Suggested** are placed at random in free
  time, on a quarter of an hour between 09:00 and 18:00, so review or adjust
  them. On a day without enough free time they overlap the reports that are
  there, as little as possible, and never go past 18:00. A time that you write
  stays. A report that you make longer (`add an hour`) ends by 18:00 and
  begins earlier, unless you name the hour or it was in the evening before. A
  holiday or a day that cannot be verified is excluded. Holidays come from HRS
  and from a public list. While the public list cannot be loaded, reports are
  saved all the same, only the holidays of HRS are left out, and a line above
  the days says so.
- A report on a shared task goes to its original task in HRS. In the app it
  counts in the shared task, in its cap and in its Jira item. This also holds for
  a day before you created the task: the first day of the task moves back. In a
  task that a colleague created only a manager can do that. For everybody else
  such a day counts for the HRS task alone, and the preview says so.
- When a cap has less left than the reports need, a line says so before you log
  them, for example `Acme / Portal has 3:00 left of its 20:00 cap and needs 4:00.`
  **Change cap** beside it changes the cap for everybody. The same button is in
  **My projects**, in the details of a project. The person who set the cap and
  managers have it.
- Different HRS tasks may overlap, and one task may have several separate blocks
  in a day, including back-to-back ones. When you write the times yourself, a
  row that overlaps a report of the same HRS task starts unticked and cannot be
  sent until its times or task change. A suggested time may overlap the same
  task when the day has no other place for it, also after you changed it, and
  the row says **overlaps the same task**. A row like a report that HRS already
  has on that day, with the same task, length and comment, starts unticked and
  says **already in HRS**. Tick it to add it all the same. `another 2 hours of
  Acme` starts ticked.
- Sending several rows asks for one confirmation showing the number of
  reports and the total hours. Rows are sent one at a time. Sending stops at
  the first problem and nothing is retried automatically. A day that was
  reported elsewhere meanwhile is such a problem: nothing is added on top of it.
  **Continue with N left** lists only the rows that surely did not reach HRS.
- A save goes on when you open another tab or hide the window. The result of
  every day is there when you come back. A day marked **check HRS** may be saved
  already and is never sent again by itself. The app looks the day up by itself,
  and meanwhile **Log** says **waiting for HRS** for it. After that Smart Log
  says whether HRS has the report, and offers it again only when HRS does not
  have it.
- What you typed stays, too: another tab, a hidden window, another day in the
  calendar or **Manual report** does not change it. Only the **×**, a finished
  save or another HRS account empties Smart Log. The **×** can be taken back:
  **Undo** brings the text and the draft back for a minute, until something new
  is typed. All of it is kept in memory only, so it is gone when the app quits.
- When HRS ended the sign-in, the same person finds everything again after
  signing in, also by hand, and an unfinished manual report is offered again.
  When somebody else signs in, or HRS does not say who it is, what was not
  logged is removed and a line on the Log screen says so.
- **Fill** and the unreported meetings on the Log screen open the same review
  list. Fill lists every past workday of the month that is below its HRS
  minimum, with exactly the missing hours, by 18:00; today, holidays and
  future days are never in it. The task is asked once for the whole list. Text
  that was not saved yet is replaced only after you confirm it. Typed as a
  sentence it takes its own days: `fill my missing hours with Acme until the
  15th` begins on the 1st of that month, and `except the 13th` leaves that day
  out.
- **Manual report** remains available for the full form and is independent of
  Smart Log.

## Dates and edits

- In the tray, choose a day in the calendar, then **Smart Log** or **Manual report**.
  The arrows beside the name of the month move through months in either
  direction. The report date field selects the same day in the calendar.
  **Today** returns to today.
- While a report is written the calendar shows only the week of its day, and
  **My projects**, **Meetings** and the missing days fold to make room.
  **Whole month** opens the calendar again.
- A sentence without a date means the day that is selected when you press
  **Preview**. After that the draft keeps its day; another click in the calendar
  is for the next sentence.
- After midnight the calendar goes on to the new day, and a sentence without a
  date means that day, unless you chose another one since midnight. A draft keeps
  the date it shows. Text of the day before that you preview unchanged is asked
  about once: `Is this for Sun 27 Dec or Mon 28 Dec?`. "Yesterday" in a question
  that is answered after midnight, or in a change of a draft that was typed before
  it, stays the day that it was. A manual report that is being written keeps its
  date until it is logged or cleared.
- A day that belongs to words of the work stays in the comment:
  `גלים 9–12 המשך מאתמול` and `Acme 9–12 notes from Dec 20` are one report each.
  Where it could also be the day of the report you are asked, with a button for
  each meaning: `גלים 9–12 אפיון ב-13`, `Acme 9–12 design since Dec 14`,
  `Acme 9–12 move the demo from Dec 3 to Dec 10`.
- A start beside the customer or the hours, a start with hours for each day, and a
  run that ends today are always the days of the report, every workday of them:
  `מאז 14.12 גלים 9–17`, `Acme from Dec 20 9–12`, `Acme 8 hours a day since Dec 14`,
  `Acme 9–12 design from Dec 20 until today`.
- Days in a row may have a dot or a slash and a comma or only a space between
  them: `6.12, 7.12 ו-8.12 גלים 9–17`, `6.12 7.12 8.12 גלים 9–17`. Every customer
  of the sentence gets all of its days: `6.12, 7.12 גלים 9–12, Acme 13–17` is four
  reports. Amounts, versions and tickets (`1.5, 2.5 שעות`, `python 3.11, 3.12`)
  are no days.
- Days that stand beside one customer are of that customer alone:
  `13.12 גלים 9–17, 14.12 Acme 13–17`,
  `Acme Dec 13–17 9:00–17:00, Orchid Labs Dec 20–24 13:00–17:00`. A date that no
  report has taken is never dropped: you are told how to write it.
- `8 hours a day` and `8 שעות ביום` are the hours of each day that is named:
  `Acme 8 hours a day Dec 20 and 22`, `Acme 8 hours a day on Monday and Wednesday`,
  `גלים 8 שעות ביום השבוע`. Without any day you are asked which days to repeat.
- `Acme 9–17 Dec 13–17` and `Acme 9–12 December report` can be read in two ways, as
  hours or as days, so nothing is prepared and the message says how to write each.
- A day without its month (`ב-28 וב-30`, `מה-20 עד ה-24`, `the 31st`) is of this
  month, or of the month before when it would be more than two weeks ahead. Only a
  leave is planned further. A day that the month does not have is asked for. The
  end of a range has the month of its start, or the next one: `מ-20.12 עד ה-24`,
  `מ-28.12 עד ה-2`.
- `עד סוף החודש`, `until the end of December` and `עד 31/12` end a run of days. The
  end of the month is that of the month the run begins in. Without a first day it
  begins on the selected day, and something that repeats (`כל יום עד סוף החודש`)
  never before today. Behind words of the work it stays in the comment:
  `גלים 9–12 תכנון עד סוף החודש` and `Acme 9–12 planning until Dec 31` are one
  report on the selected day, unless days are left out of it. A month or a week can
  end earlier: `גלים החודש עד ה-15 9–17`, `Acme this week until the 30th 9–17`.
- Days can be left out of a range, by date, by name or a week at a time, in any form and
  more than once:
  `גלים מ-13.12 עד 24.12 9–17 ללא ה-15.12`, `… לא עבדתי ב-15.12`,
  `… בלי יום שלישי`, `… חוץ מהתאריכים 15/12, 17/12`,
  `Acme from Dec 13 to Dec 24 9–17 except Tuesday`, `… except from the 15th to the 17th`,
  `Acme this month 9–17 except last week`. Friday, Saturday and holidays are never in a list, so `בלי שישי שבת` changes nothing.
  A day that the sentence leaves out is never prepared, unless a customer names that
  very day; if no other day is named, or `except two weeks` does not say which days, you
  are told to name the days. Every customer keeps days of its own:
  `Acme from Dec 13 to Dec 24 9–12 except Dec 15, גלים 13–17 on Dec 31`.
- A pasted list may be numbered: in `1. 20.12 גלים 9–17` and `2) 21.12 Acme 9–17`,
  one line each, the numbers of the lines are no part of the reports.
- Numbers with a month are days, also when they look like hours: `1-3 לחודש 9–17`,
  `1-5.12 9–17`, `Dec 1-3 9–17`, and with more days `1-3 ו-6 לחודש 9–17`. A run
  with a dot needs the hours beside it, because `9-17.10` can also be a time.
- A weekday is the day of every customer behind it: `ביום חמישי גלים 9–12, Acme 13–17`
  is two reports on that Thursday. `ביום ראשון גלים 9–12, ביום שני Acme 13–17` gives
  each one its own.
- A weekday without its week is the last such day. When several of them would then
  lie in two weeks and out of their order (on a Tuesday `ראשון, שלישי וחמישי`), also
  one to a line, you are asked which week you mean. A week in front of a list or
  above it counts for all of its days: `שבוע שעבר: ראשון גלים 9–12, שני Acme 13–17`.
  So does a whole week beside another customer: in
  `Acme 9–17 last week except Tuesday, גלים 9–17 on Tuesday` both mean last week.
  `the rest of the week` names no days, so you are asked to write them.
- A whole day of vacation or sickness takes the place of the work on that day:
  `שבוע שעבר גלים 9–17, ביום שלישי חופש` leaves Tuesday out of the work. With hours of
  its own, or on a line of its own, both stay in the list.
- A length, a day or a week of something in the comment stays there:
  `גלים 9–12 פגישה של שעה עם דנה`, `גלים 9–12 הכנה לפגישה ביום רביעי`,
  `Acme 9–12 summary of last week`, `Acme 9–12 slides for Dec 30` (when that day is
  still ahead), `גלים 9–12 פגישה ב-10 עם דנה`. When it could also be the time or the day of
  the report (`גלים 9–12 אפיון 4 שעות`, `Acme 9–12 design on Sunday`), nothing is
  prepared and the message says how to go on. Words after `הערה:` or `note:` are
  always the comment.
- A break is not taken off the hours, so `9–17 with a 30 min break` is not prepared.
  Write `9–12, 12:30–17`, or the break after `note:` to log all of it.
- `3–4 hours`, `10–15 דקות` or `שעתיים-שלוש` is not one length. Write one of them,
  or the times. `9–11 hours` and `10–12 שעות` are the times, `8–10 hours` is asked about.
  The same holds for a change of the draft and in the Edit form.
- When the local AI finds one more report without hours beside typed ones, the day
  is not filled with it. `Acme 9–12 call with Orchid` is the comment, and
  `Acme 9–12, Orchid` asks for the hours of Orchid.
- Try `מחר נויה כל היום`, `שלשום נויה 9–11 בדיקות` or
  `Next Monday Acme 09:00–12:00, prepared slides`. Relative dates refer to
  today, not the selected month.
- **Log work** is an immediate submission, not a scheduled job, also for a
  future date. HRS must return the requested day and permit writing to it. A
  missing day is not an empty day: Smart Log reports that HRS could not
  confirm the day and saves nothing. Check the day in HRS before trying again.
- To change an existing report, type the request in **Smart Log** and press
  **Preview** or Enter once, for example `שנה את הדיווח אתמול ל-10:00 עד 11:00`
  or `Change yesterday to 10:00-11:00`. Smart Log decides whether the sentence
  adds work or changes a report; there is no separate edit mode. With local AI
  on, the sentence is read once on this device. With AI off, basic parsing is
  used. An unclear sentence gets a question instead of a guess.
- An edit request reads the day again from HRS. One matching personal report
  opens with the new values filled in. If several match, press **Edit** on the
  right row and it is filled in the same way. With no match, an unknown customer
  or project, or a day or session that cannot be verified, nothing is changed
  and no report is created.
- **Edit reports** below the calendar lists the reports of the day. Each has
  one **Edit** button, for the customer and task, start, end and comment. The
  line **What should change?** takes free text, such as `להאריך בשעה`, `until noon` or
  `move to Acme 10:00-12:00`, and only fills the fields below it. A line says what
  will change. Press **Save** once; nothing is saved before that.
  `replace design with review` changes these words of the comment, and other text
  is the new comment. `delete` or `undo` changes nothing: the buttons do that. A break is not
  taken off by itself: say `30 minutes less`. To move work to another day, log it
  there and delete this report.
- A time-only change preserves the original comment. A comment-only change
  keeps the verified times. When the task changes, a linked Jira worklog moves
  to the issue of the new task, or is removed if that task has none; the form
  says so before you save. No path moves an existing report between dates or
  employees. Existing overlap, project-cap and sync checks apply.

## With a connected engine

Connect Claude, ChatGPT, Gemini or another engine in **Settings**, row **AI**.
Its name then stands beside the title of Smart Log, and it reads everything you
write there: reports, changes of the draft, changes of reports in HRS, and
questions. The preview, the checks and **Log work** stay as described above, and
the engine has no way to write to HRS. Without an engine the rules above read
every sentence, and **Connect AI** opens that row.

- The app checks every value that comes back: day, times, task, meeting, and
  whether the comment is made of your words. What does not fit goes back to the
  engine once. When that does not help, or the engine is not reached, the rules
  above read the sentence, and a line says so: `Read without AI: Claude is busy`.
  A question is not read as a report then. It stays in the field to be asked again.
- What the engine added by itself is on its row until you settle it: `Check task`,
  `Check hours, comment`. A customer without a clear task is a choice, and
  nothing is logged while one is open.
- The conversation goes on until the **×**: `גם בשלישי`, `log the rest on Acme`,
  `no, only half`, `and in November?`. The field below a draft changes it or asks
  about it. When nothing is ticked, a change is for all rows.
- `delete the test of Monday` or `Acme on Sunday until 14:00` opens that day with
  the values filled in, or asks before it deletes, as **Edit reports** does.
  Several days wait under **Next** and are opened one after the other.
- A report that belongs to another day is logged there first. Its old one is
  offered for deletion only when HRS has the new one. A row that you leave out,
  or take back with **Undo last change**, changes nothing in HRS.
- What is sent with a sentence: the conversation, the draft, your customers,
  projects and tasks with their nicknames, the reports of the selected month and
  of the month before it, and the titles of meetings that are not reported.
  Comments and exact times are sent only for today, the seven days before it and
  the selected day. A question also sends the tables that the app looks up for it.
  E-mail addresses and the numbers of HRS stay here.
- The computer keeps the keys and the sign-in with ChatGPT, on the Mac in the
  Keychain. macOS can ask for it after an update. **Deny** ends nothing:
  the row says `Gemini is locked on this computer`, and the next sentence makes
  macOS ask again.
- **Disconnect** also ends a sign-in at its service. When the service is not
  reached, or the computer does not give the sign-in to HRS, it is only deleted
  here. The row then says `Disconnected here, but ChatGPT was not reached.`

### Claude: the browser or a key

Claude takes an API key, or a sign-in with the browser on the computer. Both are
for a **Claude Console** account and are paid per use. Neither is part of a
Claude plan such as Pro or Max: Anthropic does not let other apps use those.

- **Sign in with the browser** runs `ant` 2.24.0, Anthropic's own program for
  this (Apache-2.0, about 12 MB). The first press fetches it from Anthropic's
  releases on GitHub. Its size and SHA-256 are fixed in `electron/ai/ant.ts`, and
  the Mac also checks who signed it.
- The browser opens, and there you choose the organization and the workspace.
  When it does not come back by itself, **Enter a code** has a page that shows one.
  A code from the page of an earlier attempt is refused at once, and HRS still
  waits for the browser.
- When the program cannot be unpacked, started or write its sign-in, the row says
  that the sign-in did not work on this computer. An API key works there too.
- The program and the sign-in are in `claude/` under Electron's user data
  folder. The sign-in is a file of that program that only your user can read. It
  is not in the keychain, unlike the keys. HRS asks the program for a token, holds
  it for a minute at most, and never writes it down or gives it to the page.
- **Disconnect** ends the sign-in at Anthropic and deletes it here. Connecting
  with a key does the same, and a sign-in deletes the key.

### Gemini: a key

Gemini takes an API key. Google lets no other app use a Gemini plan
([plans in other apps](https://aistudio.google.com/docs/google-ai-plan-in-other-apps)).

- **Get a key** opens [Google AI Studio](https://aistudio.google.com/apikey). The key
  belongs to a Google Cloud project, and the owner of that project pays. With a
  work account that can be your company, so use your own Google account.
- There is a free key. Google uses what is sent with it to improve its products.
  With billing it does not ([terms](https://aistudio.google.com/docs/terms)).
- `The Gemini API is turned off in the Google project` and `The Google project has
  no billing` are about the project of the key. A new key of the same project does
  not help.

## First launch and updates

The first launch offers **Download** or **Later**. The tray displays
the size of the download for this platform, progress per
stage, verification, cancellation and retry. Later it is in **Settings**, row
**AI**, as **On this computer**. Basic parsing works while offline, during
download or when local AI is off. Turning off stops the managed runtime; it does
not delete the downloaded model. A completed installation is reused on updates.

- Ollama 0.40.22: about 194 MB for macOS arm64/x64 and 1.77 GB for Windows x64
  (compressed). Allow extra space while unpacking.
- Qwen3 4B: about 2.50 GB. Model files and the private engine live in
  `smart-log/` under Electron's user data folder, outside the application.
- The managed model directory is independent of a personal Ollama setup.
  The app does not install a login item, change PATH or stop a different server.
- Downloads require network access to official GitHub release and Ollama
  registry hosts. HRS starts its own local-only server on demand and checks
  its version, cloud-disabled flag and local model digest. A future update to
  the upstream tag can require a reviewed model digest change.
- A sentence waits up to 45 seconds for the model and is then read by the basic
  rules. The model keeps loading in the background, so on a slow computer the
  next **Preview** finds it ready. It is stopped about two and a half minutes
  after its last use.
- Smart Log sends the entered sentence, not the user's catalog or reporting
  history, to the local model. Normal HRS and integration traffic is separate.

## Examples

- `נויה כל היום` or `NOYA all day` fills 09:00–18:00 on the selected date.
  `אתמול נויה כל היום עד 14:00` fills 09:00–14:00 yesterday. When no work
  description is given, the proposed comment is `שוטף`. Edit it before logging if needed.
- `נויה 9–18 תיקנתי 3 דוחות BI` puts only `תיקנתי 3 דוחות BI` in the note.

Smart Log stays in English, left to right. Only the sentence, draft comment and
HRS comment fields switch to right-to-left when you type Hebrew. Clearing the
field or entering English restores left-to-right typing. Dates and times remain
left to right.

- `אתמול עבדתי באופק מתשע עד אחת עשרה על Discovery, הכנתי מצגת`
- `Yesterday 14:00–16:00 Acme DEV-42, reviewed model design`
- `אופק עד 11 הכנת מצגת` leaves Start empty.

One date with one time range gives a single preview. Date ranges, several
lines and durations without times give the review list described above. If the
date is omitted, check the selected calendar date in Preview. An explicit issue
key must match a mapped shared task; use **Manual report** for other Jira work
items. Ambiguous matches
require an explicit choice. Local AI hints cannot create an account, task or
issue key. A model error falls back to basic parsing. When every customer of a
sentence has days and hours of its own, these count and not what the model makes
of them. A report with its customer
and hours, and a list in which every line has them, is taken as basic parsing reads
it, also when the model asks, fails or leaves a line out. Check every draft.

## Release checks

Run the runtime tests (`node --test tests/*.test.mjs`), typecheck, build, then
run Playwright with isolated profiles. Check first-launch setup on a new profile, retry after a lost
connection, reuse after restart, local AI off and on, cancellation, an ambiguous
customer, incomplete times and the explicit-submit boundary: Enter and shortcuts
never post, **Log work** in the preview saves one report without opening
**Manual report**, a day HRS cannot confirm saves nothing, and several rows
still ask for confirmation. Use synthetic sentences. Verify Windows packaging
and a real Windows download before rollout.
