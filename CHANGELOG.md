# HRS Desktop Changelog

## 1.0.37

- **Botti** is a new tab where you ask about your work in your own words. With an AI engine from **Settings, AI** the engine decides how the answer looks: a sentence, a pie, columns, a timeline or a table. It can also follow a piece of work through the comments of your reports, from how it began to what came out of it. The app computes every number, and a press on it shows the reports behind it. When something is not clear, Botti asks you.
- Ask Botti for an Excel file, such as `Export December to Excel` or `תייצא את זה לאקסל`, and it is in your Downloads folder: every report in a row of its own, or the tables of the answer, with real dates and hours, filters and totals. It works without an AI engine, too.
- Ask Botti what you still have to do, and it finds it in your mail. It reads the last two weeks with their whole threads, sees whether you answered, and says in one sentence what is open, for whom and until when. Nothing is read before you press **Read my mail**. The mail is sent to the AI engine that you connected, and from then on new mail follows when you open Botti.
- **Add a task…** makes all the shared tasks of a project from its documents, such as a statement of work. Press **From documents**, choose the files, and check the tasks with their hours and descriptions before you add them. Word, Excel, PowerPoint, mail (.eml) and text are read, and with ChatGPT, Claude, Gemini, OpenAI or Azure also PDF and pictures. This needs an engine in **Settings, AI** other than the one on this computer, and the documents are sent to it.
- Claude connects with a sign-in in the browser as well: **Settings, AI, Claude, Sign in with the browser**, on the Mac and on Windows. It is for a Claude Console account and paid per use. It is not part of a Claude plan. An API key works as before.
- The tabs are **Log**, **Botti** and **Settings**, and **Team** for managers. My month and Sprint are hidden. What is missing, your projects, goals and caps are on **Log**. **Rename customer** is in **My projects**: the calendar, the reports of a day and Botti show the new name, and HRS keeps its own. Team data is now called **Supabase**. When it is not clear whether HRS and Supabase belong to the same person, the app asks.
- Settings no longer lists days that wait. What HRS did not confirm, or what Jira or Supabase did not get yet, is checked or sent again by itself, without a second report in HRS. When Jira refuses a change, or already has hours that may be the same, nothing is added and **Log** says so until you have seen it. A report that goes to another customer is added to its new Jira item first, and only then taken out of the old one.
- Also new: an evening that you name for several reports in **Smart Log** stays for each of them. A report that ends at midnight can be changed. **Manual report** offers the work of the month before as well. The Slack message about new shared tasks names each one with its Jira item and hours. The calendar sync signs in faster. Hebrew letters in the H4C37 theme can be read.

## 1.0.36

- Hours that you do not name never go past 18:00, also on a day that is already full. They overlap the reports that are there, of the same customer or of another one, as little as possible. Hours that you name stay as you wrote them.
- A report that you make longer, for example with "add an hour", ends by 18:00 and begins earlier.
- A report that HRS already has on that day comes unticked, marked **already in HRS**. Tick it to add it all the same.

## 1.0.35

- A report on a shared task counts in that task, in its cap and in its Jira item, also on days before you created the task. HRS gets the original task, as always. Reports that 1.0.34 saved on such days join the task by themselves, without a second report in HRS. For older ones, or when a day is still missing, press **Copy…** in **Settings, Team data** and choose the month.
- Hours that you do not name in **Smart Log** are on a quarter of an hour between 09:00 and 18:00. **Fill** goes on after the last report of the day.
- When a cap has less left than your reports need, you see it before you log them. **Change cap** stands beside it and in **My projects**, for the person who set the cap and for managers.
- Hours are no longer refused while the cap still has room for them. A save that did not go through held its hours for up to 15 more minutes, and a report that moved into a shared task counted twice in the cap of its project.

## 1.0.34

Everything since 1.0.22. The versions between them were only tried out.

### Your hours

- Reporting, changing and deleting hours simply go through, and the day shows it at once. When HRS gives no answer, the app looks up by itself what was saved. When HRS refuses, you see what it answered.
- One **Edit** button changes the customer, the task, the times and the comment of a report. A linked Jira worklog moves along.
- **Log** has everything for a day on one screen: unreported meetings and missing hours on top, then your projects, the calendar, **Smart Log** and **Manual report**. **Fill** prepares the missing hours of the whole month in one list.
- What you were writing is still there after another tab, a hidden window or a new sign-in.

### Smart Log and AI

- **Smart Log** reads your hours from a sentence, in Hebrew or English: "אתמול אורכיד 9-12 פגישה", "Sun-Thu Acme 9-17 except Tuesday", "אורכיד חצי יום גלים חצי יום". You see the reports first, and nothing is saved before **Log work**. This works without any AI.
- **Settings, AI** connects it to Claude, ChatGPT, Gemini, Grok, Mistral, DeepSeek, Groq, OpenRouter or your organization's Azure OpenAI. ChatGPT works with your own plan, without a key. The others take an API key, which stays sealed on this computer. A small model can also run on the computer itself.
- With an AI you write in your own words and change the reports in a conversation.
- Ask about your hours in the same line: "כמה שעות עבדתי על אורכיד החודש?", "which days are missing?", "how much is left of the cap?". The numbers come from the app, not from the AI.
- Nothing is sent to an AI until you connect one. Then each message also carries your tasks, your hours of the chosen month and the one before it with the comments of the last days, and the titles of meetings that are not reported. A question also sends what the app looks up for it, for a manager also the hours of colleagues.

### Screens

- **My month** replaces Reports: your hours next to last month, six months back, projects, shared projects and export.
- **Team** replaces Employees for managers: days without a report, hours by person or project, caps that run out first, and export.
- **Settings** is one page. Everything that needs you stands on top.
- The Excel file has real dates, times and hours, so you can sort and add them up.

### Jira, Slack and team data

- A worklog or a copy to the team data that did not arrive waits in **Settings** and can be sent again. A Slack message can be sent again on **Log** until you close the app.
- **Sprint** reads its work items from the addresses that Jira keeps after 30 January 2027. Older versions show an empty board from that day.
- When Jira or the team server does not answer, you stay connected.

### After this update

- You sign in to HRS once more. Your settings and saved passwords stay.
- On a Mac, macOS 13 or later is needed.

## 1.0.33

### AI

- **Settings, AI** connects Smart Log to Claude, ChatGPT, Gemini, Grok, Mistral, DeepSeek, Groq, OpenRouter or your organization's Azure OpenAI. One of them is in use at a time, and another one is one press away. ChatGPT works with your own plan, without a key. The others take an API key, which is kept sealed on this computer and only after the service has accepted it.
- With one of them you write a report in your own words, change it in a conversation, and see it before anything is saved. What the AI added by itself is marked.
- Ask about your hours in the same line: "כמה שעות עבדתי על אורכיד החודש?", "which days are missing?", "how much is left of the cap?". The numbers come from the app, and the table they were taken from stands below the answer.
- Everyday questions are answered without any AI, too. What the app does not understand it says, and it never guesses.
- Nothing is sent to an AI until you connect one. Then each message also carries your tasks, your hours of the chosen month and the one before it with the comments of the last days, and the titles of meetings that are not reported. A question also sends what the app looks up for it, for a manager also the hours of colleagues.

### Smart Log

- Parts of a day: "אורכיד חצי יום גלים חצי יום", "חצי חצי", "שליש אורכיד והשאר גלים", "half a day each". The parts are taken from the hours that HRS expects on that day, and stand one behind the other.

### My month

- The months are read in the background after the start and are there when you open the screen. They are read again when something changed.

### Everywhere

- Sentences that explained what everybody sees are gone.

## 1.0.32

- HRS Desktop runs on a current version of Electron, the program behind its windows. The old one had got no security fixes since October 2024.
- After this update you sign in to HRS once more. Your drafts, settings and saved passwords stay.
- On a Mac, macOS 13 or later is needed. An older Mac keeps the version it has.

## 1.0.31

### Smart Log

- A pasted month is read to its last line. The field takes 6,000 characters and a comment 2,000. A longer text is no longer cut off without a word: the app says that it is too long.
- What you type belongs to the day on which you type it, also when yesterday's text was still in the field. When you preview yesterday's text unchanged, the app asks which of the two days you mean.
- Days can be written the short way: "6.12, 10.12, 13.12", "6.12 7.12 8.12", "1-3 לחודש", "ב-28 וב-30", "עד סוף החודש". In the first days of a month, "ב-31" means the month that just ended.
- Days that you leave out ("ללא ה-15.12", "בלי שישי שבת") are left out. Such a sentence used to be refused, or it reported exactly the day you did not want.
- Every customer of a sentence keeps the days that stand beside it: "13.12 גלים 9-17, 14.12 Acme 13-17" makes one report on each of the two days. "8 שעות ביום" and "8 hours a day" are the hours of every day that you name.
- "מאז 14.12", "from Dec 20" or "until today" beside the customer or the hours mean every workday of that time. Where such words can also belong to the comment, the app asks and gives you a button for each meaning.
- A date that no report has taken is never dropped without a word, and a sentence that can be read in two ways is not prepared: the app says how to write each of them.
- A weekday with two customers in one sentence gives both reports on that day. When a list of weekdays would fall into two weeks, the app asks which week you mean. Beside a week that you name, a weekday is a day of that week: "last week Acme 9-17 except Tuesday, Orchid 9-17 on Tuesday". For "the rest of the week" the app asks you to write the days.
- A day of vacation or sickness inside a week of work takes the place of the work on that day. Before, both could be logged.
- "המשך מאתמול", a length or a weekday inside a comment stays in the comment. It no longer adds reports for other days and no longer blocks this one.
- "Move an hour from Acme to Orchid" moves one hour. "One hour more" makes a report one hour longer and never sets it to one hour.
- "Remove everything except Acme" keeps Acme, and "add an hour to all except Tuesday" leaves Tuesday as it is. Before, they did the opposite.
- "Remove Acme 9-12" removes the report with these hours. When only a part of a report is meant, the app asks for the hours that stay.
- A change such as "9-12, 13-15" makes two reports, "add an hour to Acme, an hour to Orchid" adds both, and "add to the comment of Acme: with Dana" changes only the comment of Acme. When a change could mean one of several reports, the app asks which one.
- "Add on 23.12 Orchid 13-15" adds the report on 23 December. It used to land on the day of the draft, with the date in its comment.
- With the local AI model, words such as "no lunch on Sunday" or "the meeting was in room 5" no longer remove a report or move its end.
- "Yesterday" that you type before midnight and log after it is asked about.
- Two customers with similar names, such as Orchid Labs and Orchid Bank, are not mixed up.
- "3-4 hours" and "10-15 דקות" are no longer taken for times of the day. The app asks for one length, and "9-11 hours" still means from 9 to 11. The words "כל יום חול" or "on workdays" beside a range of days no longer stay in the comment.
- A numbered list gets one report for every line. A list of more than eight reports keeps them all with the local AI, too.
- A sentence that says everything is never refused or replaced because of the local AI. On a slow computer the AI goes on loading while you work without it.
- Smart Log works while the list of public holidays cannot be read, and it no longer stays on "Waiting for HRS…" until a restart.
- **×** clears the text, and **Undo** brings it back.

### Saving and changing reports

- What you were writing when HRS ended your sign-in is still there after you sign in again. Somebody else who signs in never sees it.
- A day that HRS did not confirm can be checked on the day itself and in **Settings**. You see what HRS has now, and after your OK the day can be changed again. Such a day waits for this through a new sign-in and a restart, too. After the check Smart Log, a list that had stopped and the manual report know whether the report was saved, and offer it again only when it was not. **Log** no longer asks for a check that was done.
- Saving several days goes on when the team data was away for a moment. Before, it stopped in the middle.
- A list stops at a day that was reported elsewhere while it was being saved, adds nothing on top of it, and shows for every day whether it was saved.
- When HRS answers a save with a web page, the app looks at the day before it says whether the report was saved.
- When HRS refuses a report although you are signed in, the app asks you to try again instead of to sign in.
- **Edit** on a day that you changed on the HRS website shows the day as it is now. The next press opens it.
- A day that is open at midnight stays usable, also at the end of a month, and the calendar goes on when you close it.
- In the **Edit** form, a sentence about a break or another date no longer shortens the report or overwrites its comment. "Keep only 2 hours" and "the hours were 9-11" change the hours and leave the comment alone.
- A day that holds the same report twice, or two reports at the same time, can be corrected in the app. So can a day with a very long comment from the HRS website, and a day with a report until midnight.
- A deletion that HRS did not answer no longer blocks the other reports of that day.
- **Manual report** asks for the task instead of using one that its field does not show, and never puts another task in the place of the one you chose. A recent report leads to its shared task.
- The day shows from when to when each report was, and the question before a deletion says which report it is.
- What you typed in the **Edit** form is not lost by a click beside it.
- What happened to your report comes into view after **Log work**, also in a low window. It used to stand below the edge.
- A new task in HRS appears while the app runs. Reports on closed tasks keep their customer.

### Jira, Slack and meetings

- **Sprint** reads its work items from the addresses that Jira keeps after 30 January 2027. Older versions of the app show an empty board from that day.
- When Jira does not answer, nobody is disconnected any more. The app says that Jira is away and asks again by itself.
- When Jira no longer accepts your token, **Settings** says so at once and asks for a new one. No report is changed or deleted before you connect again, and Jira can be disconnected there, too.
- Reports whose worklog was changed or deleted in Jira can be edited and deleted. If it was changed, the app asks first and leaves Jira as it is.
- A worklog that did not reach Jira waits in **Settings**, also that of a meeting. **Send again** first looks whether it is already there, and **Leave Jira as it is** ends the waiting. It waits through every sign-in, and only the person who logged it sees it.
- A work item that you choose in **Manual report** stays chosen. While the list still loads, **Log work** waits for it instead of logging to the epic without a word.
- **Update Jira and Slack** sends files to Slack. When one of the two services fails, the next try does not post the comment in Jira a second time, and when it is not known whether a message arrived, the app asks before it sends it again. An update that you began stays with its customer and its work item, and the app asks before it is discarded for another customer. More than ten files are refused in words, and a file that was moved before sending is named.
- A reply, a chosen channel and a chosen Jira status belong to the customer and the work item that you see, also while the lists still load. If an update fails after you closed it, **Log** says so, brings the note into view and opens it again as it was.
- When you keep an update that you began for one customer and go on with a report for another, it still goes to the work item of the first one.
- The automatic Slack message arrives for a report with a long comment, too, with the comment shortened.
- Names with underscores or square brackets, links and text between asterisks arrive in Jira as you typed them. A comment of two lines keeps its words apart in the worklog.
- Lists from Jira show when there are more than 200 lines, and typing searches in all of them. A new issue is there without a restart. A list that did not load says so, with **Try again**.
- Without a chosen work item, a worklog goes to the epic that the form names. **Log to Jira** says why it is off when the customer has no epic.
- When Jira refuses something, the app shows Jira's own reason, for example "Comment is required."
- **Add task** makes no second work item when the answer to the first try was lost.
- A message to Slack that did not arrive can still be sent again after you signed in to HRS again, and afterwards nothing says any more that Slack failed.
- After a journey to another time zone, changing or deleting a report still finds its worklog in Jira.
- A cancelled or declined meeting is not offered for reporting. A meeting that you reported in other words or on another task counts as reported, and it is offered again when its report is deleted. Both also work for what you did on the HRS website.
- A meeting that goes past midnight is named with what to do, instead of "All reported".
- Two meetings with the same name stay two when you change the list of a **Smart Log** in words.
- After **Cancel** the next meeting sync works. The sync waits 75 seconds for your approval in Duo and says when it did not come.
- In **Sprint**, the button says when your confirmation is the last one and moves the work item to Done. If Jira does not move it, you see Jira's reason and a button **Move to Done**.
- **Start work** and the last confirmation move a work item to In Progress or Done, and no longer to a step such as Blocked or In Review.

### Team and shared tasks

- A shared task that was deleted no longer comes back when a colleague opens the app. Deleting one asks first, and its reports keep their name.
- A second computer knows which shared task each of your reports belongs to. A report keeps its shared task also when the team data was away for a moment and an earlier copy of the day is sent again.
- Days before a shared task was made can be logged again. They count in the task of HRS, and the app says so.
- Managers can rename shared tasks and change project hours that somebody else set.
- Days that you reported while the team data was not connected are sent after your next sign-in.
- When the team server does not answer, you stay connected. Hours are saved in HRS and copied later by themselves; only a report on a task with a cap has to wait.
- **Sign out** of the team data signs out this computer only.

### Numbers and export

- The Excel file has real dates, times and hours, so you can sort, group and add them up.
- A month before this one is read again each time you open it, so what you reported on the HRS website is there. Such a day used to look empty and could be filled a second time.
- What you changed on another computer is no longer undone by the automatic copy to the team data, and reports whose start and end HRS does not give are copied, too.
- Equal reports on one day are counted in the right project everywhere.
- The preview of a single report says how many hours its day will have, also in another month.
- The export says when some of your own reports have no start and end, and when the month could not be read. It used to say "No reports" then.
- A customer that HRS spells in two ways stands once in the export, with all of its hours.
- **Team** calls no day missing while it is not known who had a day off, and says "not synced" only when the list was really read.
- **My month** no longer looks for missing hours in the morning when only today is open. In a month that is over, a goal is "short of the goal" instead of "left".

### Signing in, starting and Settings

- An error page of HRS is no longer taken for the end of your sign-in. A report that HRS kept counts as saved and also reaches Jira and the team data.
- A refused password or a closed HRS window is told at once. The app used to wait up to two minutes for your phone.
- Two people can use one computer. Whoever saves another HRS user signs in again, so the hours go to the right person, and does not see the meetings, the Jira and the Sprint of the one before. They come back when that person signs in again.
- No sign-in request is sent to your phone while the window is closed, the computer is locked or nobody has touched it for ten minutes.
- The app notices within seconds when HRS ends your sign-in, and a new saved password keeps **Sign in automatically** on.
- **Sign in to HRS** always does something: it signs in, or brings the open HRS window to the front.
- The reminder about missing hours comes once, not on holidays, and a press on it opens **Log**.
- "Update available" appears only when there is a newer version.
- A settings file that a crash damaged no longer keeps the app from starting. The app says what starts empty and keeps the old file.
- **Unhide all** in **Settings** brings back every project that you hid.

## 1.0.30

### Settings

- **Settings** is one page. The first card lists your connections: HRS, Team data, Calendar, Jira and Slack. Each line says who is connected and opens in its place.
- The second card holds the rest: the theme, chosen from small pictures, the reminder, the local AI, hidden projects and updates.
- What did not reach Jira or the team data waits at the top, with the reason and **Send again**.
- A wrong password, a missing connection or the wrong kind of token is explained in plain words, right where it happened. The e-mail that confirms a new account can be sent again.

### Look

- Every screen is drawn new with the same cards, fields, buttons and distances. There is more room between lines, and what you need rarely is closed until you open it.
- One colour marks what you can click. Red, yellow and green stand only for trouble, a warning and success.
- **Sprint** opens a work item in its place in the list and loads its details at once.
- **Black&White** is now really black and white.

### Fixed

- After a slow start the app could save empty settings over yours. It now saves nothing before it has read them.
- When something fails after HRS saved your hours, the message says that they are saved and not to log them again. It used to look like a failed save.
- When a report was not saved, the message says that first, and then why.
- **Update Jira and Slack** could send a Jira update to the work item of the customer chosen before, when the new customer has none.
- In **Update Jira and Slack**, a service that is off or not connected is left out instead of failing. Text you wrote yourself is still there when you close it and open it again.
- A double click on **Edit reports** opens the reports. The second click used to close them again.
- A click on the name that is already chosen in a list no longer empties the field.
- **Escape** in an open list closes the list. It used to close the whole window with the text you had written.
- When saving your HRS sign-in fails, Settings says so.
- Messages say what happened and what to do next. Codes, addresses and raw answers of the servers are gone.

## 1.0.29

### Fewer screens

- **Log** has everything for reporting a day: unreported meetings and missing hours on top, then My projects, the calendar, Smart Log and Manual report. While you write, the lists fold and the calendar shows one week, so the whole form is visible.
- **My month** replaces Reports and My insights: your hours next to the same days of last month, the last six months, projects, commitments, suggestions, shared projects and export, each one click away.
- **Team** replaces Employees for managers: who has days without a report, hours by person or by project, the caps that run out first with **What if**, and the export of exactly what the filter shows.
- The month in the header moves the screen you look at. The day you are reporting stays where it was.

### Reporting

- One **Edit** button changes the customer and task, the times and the comment of a report. Type what should change, in Hebrew or English, or use the fields. A linked Jira worklog moves along.
- **Fill** prepares the missing hours of the month in one list. The unreported meetings open as a list, too. Nothing is saved before **Log work**.
- Before you save, Smart Log shows how many hours the day will have.
- Smart Log reads hours and days the way people write them: "8.30-17.00", "9-5", "2-4 אחה״צ", "ביום שלישי", "Sun–Thu", "13 ו-17 לחודש", "השבוע 8 שעות ביום". When a week is not over yet it asks which one you mean.
- It also reads "מ-9 ל-12", "14:30 שעה", "3 וחצי שעות", "started at 8, finished at 5", and several days or customers in one sentence. Words, numbers and hours that belong to your comment stay in it. A day that is misspelled is asked about; the selected day is never used in its place.
- Days you leave out of a range ("חוץ מ-3/12 ומיום שלישי 9-17") keep the hours you typed. They used to become 09:00–18:00.
- Short changes, such as "add 30 minutes", "not yesterday", "it was at 14:00", "move Acme to Orchid" or "add to the note: with Ron", are read at once and also without the local AI. The Edit form understands the same words, and the words of a command never end up in your comment.
- **Log work** is grey until everything is filled in, and the line below it says what is missing.

### Fixed

- Saving several reports goes on when you open another tab or hide the window. Before, it stopped in the middle.
- The text and the draft in Smart Log stay after another tab, a click outside or a click on another day.
- A full customer name no longer offers other customers that share one of its words.
- The cap of a project shows the same number on every screen: all hours of everybody so far.
- When HRS ends your sign-in during the day, the app signs in again instead of showing a technical error.
- Opening **Update Jira & Slack** no longer replaces the whole window with a loading screen until Jira answers.
- After an update macOS asks for your Keychain password. Jira now connects as soon as you have typed it; when that took longer than 12 seconds, it used to stay disconnected until the app was restarted.
- When HRS does not send your task list, the Log screen says so and offers **Try again**. Smart Log used to stay disabled without a word.
- One person who cannot be loaded no longer hides the whole team. Holidays no longer count as missing days, and the export follows the chosen people.
- "Add 30 minutes" makes a report longer instead of setting it to 30 minutes.
- A list that waited is compared with HRS once more before it is sent. Days that changed meanwhile are unticked, and only one save runs at a time.
- When HRS does not confirm a report, the message says so, tells you not to log it again and where to check it.
- When only the Jira worklog of a new report fails, it waits under **Retry Jira only** in Settings → Access.
- An hour inside a comment ("הערה: שיחה ב-14:00") no longer blocks the report, and "I did not work yesterday" no longer becomes a draft.
- The answers Smart Log suggests below a question about a draft work when you click them.
- A meeting belongs to the customer in its title, also when one of its people was mapped to another customer. Everyday words are no longer learned as customer names, and a wrong nickname can be corrected.
- After a night the app opens on the new day instead of the day before.
- My projects always adds up to the month's total and names the hours reported for later days. The export does the same and keeps two people with one name apart.
- Another person who signs in to HRS on this computer no longer sees the connected team account.
- A pinned window no longer blinks when you click another app.

### Look

- More space between lines and fields in everything that opens, and one style in all themes.
- Small, quiet movements show what opened, moved or was saved. They are off when **Reduce motion** is on in the system.

## 1.0.28

- "Complete my missing days" / "תשלים לי ימים חסרים" drafts exactly the hours each finished day lacks, for the whole month on screen or the days you name. Days off, full days and today are left out.
- With "random hours", whole missing days get varied start times. They are suggestions: uncheck days you did not work and set the real hours before logging.
- Without a customer, Smart Log says how much is missing and asks who should get it.

## 1.0.27

- Smart Log reads a run of days: "from the 13th", "every 2 days", "יום כן יום לא", with or without an end date. Days off are skipped.
- "At random hours" places each report at a free time of its day. If no amount is typed, Smart Log asks how long to log on each day.
- Everything after "הערה:" or "note:" is kept as the comment, word for word, on every report.

## 1.0.26

- Smart Log opens the draft when the customer, day and hours are clear, even if the local model asks whether it is a new report.
- More ways to write a day are read: 3.12, 13.12.26, "ב13 לחודש" and a day typed after the hours. A day that does not exist is asked about instead of becoming today.
- "Change yesterday to 9-12" updates both the start and the end, also when the local model reads only one of them.

## 1.0.25

- Two reports of one task with the same length and note on one day, such as 09:00–11:00 and 14:00–16:00, are now verified in HRS. The day no longer stays locked after saving.
- Smart Log reads dates without a year, such as 20/12, 20.12, 20 בדצמבר and 24 לחודש. Around New Year it uses the nearest year. If a date is unclear, choose the day before logging.
- A range of reports continues when HRS saved a day but Supabase, Jira or Slack failed. The days that need attention are listed at the end. It still stops when HRS does not confirm a report.

## 1.0.24

### Reporting in the tray

- Smart Log sits below the calendar. Review the preview and click **Log work** in Smart Log to save it; **Manual report** stays closed and is only needed for the full form. Typing, Preview and Enter send nothing.
- Use Prev, Next, Today or the date field for past and future reports. Smart Log also understands relative dates in Hebrew and English. Reports are sent for the chosen date immediately, subject to HRS rules.
- Select a day and choose **Edit reports** → **Edit** or **Smart edit**. Review the start, end and comment, then save. Edits keep the original date and task and update the start of a linked Jira worklog when needed.

### Smart Log

- Smart Log recognizes “כל היום”, “יום מלא” and “all day” as 09:00–18:00. A stated date or time takes precedence.
- Smart Log keeps its English interface while the sentence and comment fields automatically support right-to-left Hebrew typing. The draft comment keeps the work description without the reported times and defaults to “שוטף” if none is given.

- Type one sentence in Hebrew or English to preview your work in the tray. Review or edit the details, then click **Log work** in Smart Log. One report is sent without a second prompt. Several reports are reviewed in a list, with suggested times marked, and need one confirmation. Parsing never submits hours.
- First launch explains the optional local Qwen3 4B model, shows separate download progress for Ollama and the model, and lets you defer or cancel. Manage it under Settings → Access. Model files are stored outside the app and reused on updates.
- Matching happens locally. A missing start time or uncertain task requires your input. Basic parsing also works without the model.

## 1.0.23

### Reporting and recovery

- Quick Log, meeting imports and report edits check the full HRS day, preserve existing time ranges and verify the result. If the day changed or a save could not be confirmed, review it before trying again.
- Duration edits recalculate the end time and reject overlaps. Capped projects and shared tasks check available hours before additions and increases. Uncapped projects still show usage.
- Edits update the original linked Jira worklog. Deletion checks the target, confirms HRS first, then removes the matching Jira worklog and reconciles Supabase. Settings → Access shows pending actions.
- Shared reports keep verified project assignments when task information is missing. Employee totals distinguish people with the same name. Expand a contributor in Cross projects for the hours by task.

### Meetings, notifications and tray

- Meeting imports can be cancelled during Duo. A logged meeting must match its actual time and subject. Switching Microsoft accounts clears cached meetings; credentials use protected storage when available.
- Shared meetings display their required Jira destination. Completed days remain identified if a later day fails. Jira and Slack send results are tracked separately so one failure need not repeat the other.
- The tray can recover once after a renderer crash and offer an unsent draft without submitting it. Optional reminders respect zero-hour days and non-working holidays.
- The sprint board refreshes issue details and loads further pages. Mac users can see published release notes and open the appropriate manual installer. Update checks preserve downloads and installations already ready.

## 1.0.22

### Meeting access and calendar import

- Editing the meetings password keeps the form open. Credentials are saved only on **Save credentials**; saving is no longer shown as a successful Microsoft sign-in. Leading and trailing password characters are preserved.
- A long subject, oversized attendee list or malformed event no longer prevents valid meetings from appearing. Calendar imports preserve Hebrew and convert UTC and supported Windows time-zone names to local time.
- Calendar paging now retries brief throttling or service unavailability, rejects invalid or repeated continuation pages, and reports an incomplete fetch instead of displaying it as an empty calendar. Microsoft sign-in and Duo are unchanged.

### Personal hours and shared totals

- Personal reports use the employee ID assigned to the signed-in Supabase profile. No separate HRS employee-ID lookup is required. A missing mapping keeps sync pending; after an administrator fills it, retry without reporting the hours again in HRS or Jira.
- Logging and editing sync the reporting day. Retries are scoped to the account and day; browsing a past month does not replay its reports. A whole-month reconciliation requires explicit confirmation.
- Personal sync preserves rows owned by other uploaders. A duration-only administrative import is replaced in place only when a single authoritative HRS report matches; ambiguous records are left for review.
- Single and bulk deletion remove the personal HRS report, its Supabase copy and any confirmed linked Jira worklog. A Jira refusal stops the HRS deletion; a pending Supabase repair can resume without deleting the Jira worklog or HRS day twice.

### Tray

- Opening the app or requesting a retired full-page view keeps HRS Desktop in the tray. The compact Jira Sprint Board stays available there.

## 1.0.21

### Project and shared-task hours

- Quick Log now shows cumulative hours and contributor breakdowns for projects and shared tasks before an hour cap is configured. Uncapped cards show **No cap set**; adding a cap enables the normal utilization percentage and progress bar.
- Deliberate version tags publish Windows in-app update files and manual macOS installers for both Intel and Apple Silicon Macs.

## 1.0.20

### Shared-task time logging

- Quick Log shared-task and overall-project gauges now retain cumulative hours and contributor totals when switching calendar months; lifetime budget checks use the same all-time totals.
- Fixed Quick Log blocking time entries for shared tasks that have their own Jira work item but no customer-to-Epic mapping. The selected task now keeps its linked Jira issue and allows logging when the HRS task, date, time, and comment are valid.
- Retries macOS installer packaging when GitHub's disk-image utility temporarily reports a busy image; signing and other build failures still stop the release.
- Deliberate version tags can publish verified manual-install packages without advertising an unsigned macOS automatic update; signed releases remain required for in-app updates.

## 1.0.19

### Jira sprint management

- Added a compact Jira Sprint Board directly inside the normal HRS tray window, with status tabs and Supabase contributor totals that do not open another window.
- Added an explicit **Expand** action that opens the existing full board inside the main HRS application window; the expanded view closes with its own top-right **X**.
- Replaced the project and board controls with one searchable selector that automatically combines active and past sprints across the configured Jira projects; future sprints stay hidden.
- Shows the selected sprint's Israel-local start and end dates in both compact and expanded views.
- Shows calendar days remaining until the sprint end and combined mission hours across all sprint tasks, including total Supabase hours used versus the combined task budgets.
- Added a searchable **Reporter** filter sourced from Supabase hours, with each employee's combined sprint hours in the selector and card filtering across every status column.
- Preloads the selected sprint, Jira missions, and Supabase employee totals while other tray tabs are open, caches the last complete view for instant rendering, and refreshes details quietly every minute without clearing the screen into loading states.
- Lets authenticated employees move Jira items from **To Do** to **In Progress** directly from the Sprint Board.
- Added per-reporter **Mark done** confirmations stored in Supabase, including the exact Israel-local confirmation date and time beside every reporting employee.
- Automatically transitions the Jira work item to **Done** only after every employee who reported hours on the shared task has confirmed completion; the consensus is revalidated in the main process before Jira is changed.
- Added expandable Jira task details with the complete description, downloadable attachments and image previews, and the latest Jira comments.

> **Administrator note:** Apply `supabase/migrations/005_sprint_task_completions.sql` before using collaborative sprint completion.
- Keeps active sprints editable and displays completed sprints in a clear read-only history view.
- Uses the authenticated Supabase profile role for access control: managers can drag, transition, and rank Jira cards, while employees receive the complete board as a read-only view.
- Enforces the manager requirement again in the main-process Jira mutation handlers so employee access cannot bypass the disabled UI controls.
- Added drag-and-drop columns for **Backlog**, **To Do**, **In Progress**, and **Done**, with changes saved immediately to Jira.
- Supports moving issues into or out of a sprint, transitioning their Jira status, and reordering cards using Jira rank.
- Resolves Jira cards to their Supabase shared tasks and shows every reporting employee with their individual Supabase hours, total used time, and remaining shared-task budget for the selected sprint dates.
- Added optimistic updates, automatic rollback on Jira errors, a one-click **Undo**, manual refresh, sprint goals, assignees, time progress, and HRS-linked issue badges.
- Keeps each column independently scrollable and adapts the board to smaller Windows and macOS displays without forcing the app fullscreen.

### Local recent-shortcut names

- Added a right-click **Change display name** action to regular HRS recent shortcuts, matching the existing shared-task rename workflow.
- Replaces the complete shortcut label—customer, arrow, and task—with one custom local name, rather than changing only the task portion.
- Limits the alias to that recent-shortcut view; task selectors, reports, HRS logging, Supabase synchronization, and source data keep the original customer, task name, and ID.
- Persists shortcut aliases locally by their stable route and provides a one-click **Restore original** action.

### Simpler Jira and Slack updates

- Rebuilt the customer-update sheet around the message composer and Send action, with compact **Writing tools**, **Delivery**, and **Conversation** disclosures instead of showing every control simultaneously.
- Keeps Jira routing, optional status changes, Slack channel selection, recent threads, attachments, formatting, RTL, and mentions available without overwhelming the default view.
- Moved Jira worklog controls directly below the Task selector and restored comfortable spacing throughout the remaining Quick Log form.
- Makes Jira logging mandatory and non-disableable for fictive/shared tasks, automatically locks the matching Jira work item, and leaves Jira logging off by default for regular HRS tasks.
- Reduced the mandatory fictive-task Jira UI to one read-only **Jira work item** field; the worklog explanation and Required badge stay hidden while enforcement continues internally.
- Removed the verbose Slack posting checklist, bot-scope tutorial, and manual private-channel-ID field; customer mappings now use only channels returned by the normal Slack picker.

### Compact tray header

- Removed the Clockify action from the Quick Log meeting bar and placed the clickable **Missing hours** and **Unreported days** indicators in its former space.
- Reduced the gap between the meeting/status bar and calendar and moved the month, navigation, and calendar content higher in the tray.
- Stacked **Close** above **Pin** on the right edge and reserved navigation space so the Settings icon never overlaps the pin control.
- Collapsed the Overall Project and Shared Task contributor breakdowns by default, keeping only each title, hours, percentage, and gauge visible until its chevron is expanded.
- Removed legacy negative margins that pulled gauges and the duration line into adjacent controls, restoring clear vertical spacing around Task, Jira, gauges, time fields, and comments.
- Fixed the Quick Log **Overall Project** gauge so it keeps the complete Supabase project total, including hours from other tasks in the same project, while the **Shared Task** gauge remains limited to the selected task.
- Made compact Sprint Board columns use a dedicated, visible vertical scroll area so expanded descriptions, attachments, and comments remain reachable without resizing the HRS tray.

### Update reliability

- Checks for updates automatically at every app launch and whenever the tray, Reports, Settings, or Meetings window is opened.
- Keeps the **Update Available** bubble visible without requiring users to press **Check now**, while deduplicating simultaneous background checks.
- Detects incompatible legacy macOS signatures, preserves the release changelog, and offers the correct full Mac installer for the required one-time replacement.
- Requires production macOS releases to use a consistent Developer ID certificate so a broken ad-hoc-signed automatic update cannot be published again.

### Microsoft Teams meeting synchronization

- Fixed meeting sync incorrectly showing Windows Python instructions on macOS.
- Fixed the Python compatibility probe so an installed macOS Python runtime is detected correctly.
- Added explicit macOS Python discovery for Apple, Homebrew, and python.org installations when the bundled runtime is unavailable.
- Made architecture-specific macOS packages embed the complete calendar runtime, matching the Windows installer behavior.
- Detects rejected Microsoft usernames or passwords immediately, shows the real recovery action instead of waiting for a token timeout, and reopens the meeting credentials for correction.
- Verifies DUO server delivery before displaying a push/call success state, detects expired or denied DUO prompts, and tells users to open Duo Mobile manually when phone notifications do not appear.
- Added a **Use Duo passcode** fallback so Microsoft meeting sync can finish headlessly even when Duo push notifications and phone calls are not delivered.
- Replaced the blind post-DUO sleep and 90-second fallback with a bounded redirect watcher that captures Microsoft’s token as soon as Graph Explorer makes its authenticated request.
- Switched meeting authentication to Graph Explorer's native MSAL/PKCE sign-in, handles the post-DUO “Stay signed in?” popup safely, and captures the usable bearer token from the first authenticated Graph request.
- Accepts large real-world attendee lists from company-wide meetings while retaining bounded per-field, per-list, meeting-count, and total-payload validation.
- Added compact yellow **Missing hours** and red **Unreported days** indicators above the tray calendar, with live counts that exclude weekends, future dates, HRS holidays, and Israeli `yomTov` holidays.
- Made each reporting indicator clickable: the chosen category stays bright while unrelated calendar days dim, and clicking it again restores the complete month.
- Replaced the large **Update Jira & Slack** launcher and gauge-level icons with one permanent message bubble beside Task, available for both regular HRS tasks and shared tasks.
- Shared-task selection now automatically enables Jira logging and selects that task's created Jira issue; switching shared tasks switches the work item as well.
- Changed the task-side Jira/Slack bubble to open a smooth in-tray slide-over sheet, preserving the tray's size and scroll position instead of expanding and repositioning the window.
- Suppressed native tray resize/reposition requests while the Jira/Slack sheet mounts, animates, and unmounts, preventing the tray from appearing to close and reopen.
- Expanded Jira from the hard-coded VDA project to **VDA + LSM**: epics, customer mappings, mission creation, worklogs, deletion reconciliation, budgets, and task updates now support either project.

## 1.0.18

### Shared project gauges

- Fixed the **Overall project** gauge so it includes every employee reporting to any shared task in the same customer/project, even when an older report contains mismatched project metadata.
- Reconciles shared-task contributors without double-counting employees already returned by project usage, and refreshes both project and shared-task totals when the Log panel refreshes.
- Keeps each **Shared task** gauge isolated to that task while deriving **Overall project** from the combined hours of every shared task in the project, so later refreshes cannot replace it with an incomplete total.
- Constrained Quick Log fields, gauges, totals, and employee chips to the available tray width on Windows and macOS without horizontal scrolling.
- Moved each gauge's update bubble to the top-right, reserved a dedicated area for the complete hours value, and allowed long project and task names to wrap without truncation.

### Shared task naming

- Added a right-click **Rename shared task** action to recent Quick Log shortcuts.
- Saves the new task name to Supabase and applies it consistently in Quick Log, task selectors, project and task gauges, Reports, and detailed XLSX exports.
- Refreshes historical report labels and connected teammates automatically, while preventing stale cached rows from restoring the previous name.

### Detailed report exports

- Added an **Export XLSX** action directly to the Reports tab for the displayed month.
- Added whole-month and single-customer export scopes with a workbook summary and detailed hour rows.
- Included employee, customer, project, task, start/end times, duration, decimal hours, comments, reporting location, and data source in every available detailed row.
- Shows the actual day-by-day report entries beneath the summary instead of providing aggregate totals alone.
- Added Windows-safe and macOS-safe filenames, customer totals, employee totals, and spreadsheet filters.

## 1.0.17

### Jira and Slack workspace

- Added a compact **Update Jira & Slack** workspace directly inside Quick Log, with independent collapsible Jira and Slack sections.
- Added recent Jira comments and Slack messages with inline replies, refresh controls, correct service names and icons, and downloadable Jira attachments.
- Added Jira status changes, automatic Jira issue selection from the selected shared task with customer-parent fallback, Jira file or image uploads linked to comments, and retry-safe delivery that never reposts a successful destination.
- Added Jira and Slack `@` people search with profile details, shared favorites that appear first, and fast favorite toggles.
- Added message formatting controls, automatic and manual RTL/LTR support, inline images, adjacent image/file attachment actions, and reliable splitting of long Slack messages.

### Project and calendar usability

- Added project favorites that remain at the top of every project list on Windows and macOS.
- Added per-project hiding directly from the project picker and an **Unhide hidden projects** recovery screen in Settings.
- Kept favorite and visibility buttons inside the visible project dropdown without horizontal scrolling, and placed Project, Customer, and Task on separate rows for readability.
- Added Israeli holiday names to calendar cells, dimmed report colors for visible days from the previous month, and greyed visible days from the next month.
- Added a centered **Update Available** bubble above Settings whenever a new release is ready.

### Reporting and reliability

- Prevented historical work reports from counting toward a shared task or global project budget created later in the month, while securely returning complete coworker totals to every authenticated team member.
- Improved shared report identity handling so real employee names are displayed instead of automated-test labels.
- Hardened headless Chrome startup and Microsoft Graph token capture for Windows meeting synchronization without opening an unnecessary browser window.
- Removed the experimental missing-customer email request while a fast, administrator-free delivery method is evaluated.

> **Administrator note:** Apply `supabase/migrations/004_usage_date_boundaries.sql` to the connected Supabase project so task and global-project gauges respect their creation dates.

## 1.0.16

### Highlights

- Added reliable, fully headless Microsoft meeting sync on Windows and macOS, with a bundled Python runtime and pinned dependencies in the Windows full installer.
- Added separate shared gauges for overall project hours and selected fictive-task hours, including each employee's hours and percentage contribution.
- Combined coworkers in Cross projects whenever they report to the same customer and project, even when they use different tasks.
- Made personal HRS reports and team Supabase hours load automatically and stay visible through temporary sync or network failures.
- Refreshes project and task gauges after reporting, meeting logging, synchronization, editing, and deletion, while enforcing both caps independently.
- Preserves saved HRS credentials during temporary outages, provides a normal Login to HRS recovery action, and prevents competing sign-in attempts.
- Prevents every tray and application window from opening fullscreen or maximized and safely fits windows to the usable monitor area.
- Isolates automated test sessions from production Supabase and removes the synthetic Acme Labs, Northwind, and Globex report data.

> **Administrator note:** Apply `supabase/migrations/003_global_project_hours.sql` to the connected Supabase project before using global project budgets.

## 1.0.15

### Reliable Microsoft meeting sync

- Captures the complete Microsoft Graph access token from the authenticated calendar request instead of relying on the shortened token shown by Graph Explorer.
- Keeps Microsoft meeting sync fully headless on Windows and macOS without opening a visible Chrome window.
- Searches nested Microsoft/DUO authentication frames and shows the in-app choice between **Send DUO push** and **Make a call**.
- Improved meeting authentication errors so employees receive a short, actionable message instead of a Python traceback.
- Applied the same meeting authentication flow on Windows and macOS.

### Supabase email confirmation

- Added a safe local confirmation page for the `localhost:3000` link already used by the Supabase project.
- Keeps the app ready to receive the email redirect on both Windows and macOS while HRS Desktop is open.
- Added an explicit **Sign in** action after confirmation so a user is never trapped on the confirmation state.
- Applied the correct confirmation redirect to both new sign-ups and resent confirmation emails.

## 1.0.14

### Automatic shared project reporting

- Kept personal Hours, Logged days, and Missing KPIs sourced from Live HRS while loading team cross-project data automatically from Supabase.
- Removed the need for employees to choose an HRS/Supabase source in the tray Reports page.
- Combined coworkers when both reported to the same **customer and project**, even when they selected different tasks.
- Added the project name and each employee's task breakdown to Cross projects so combined totals remain easy to audit.
- Continued to hide the employee-count badge when only one employee is visible.

### Shared project gauges and caps

- Updated the Quick Log gauge to use the combined Supabase total for the selected customer and project across all visible contributors and tasks.
- Refreshes project usage after Supabase sync and whenever the Quick Log tray is reopened or refocused.
- Enforces and displays one combined project cap when multiple capped fictive tasks belong to the same customer and project.
- Keeps the existing local or shared-task calculation as a safe fallback when Supabase is unavailable.

## 1.0.13

### Sticky and responsive tray

- Added a persistent **Pin tray** toggle that keeps the tray open when notifications or other applications take focus on Windows and macOS.
- Added an explicit **Close tray** button while preserving tray-icon and main-window dismissal behavior.
- Added a matching **Keep tray open** option to the tray context menu.
- Protected pinned windows from delayed blur events that could otherwise close the tray unexpectedly.
- Made the tray grow and shrink automatically with the visible content on Windows and macOS.
- Removed unnecessary outer scrolling whenever the content fits within the current monitor's usable area.
- Kept a safe scrolling fallback for content that is taller than the available screen.

### Employee project view

- Hid the employee-count badge when the filtered project view contains only one employee.
- Kept cross-project results limited to projects with two or more visible reporting employees.

## 1.0.12

### Reliable first login and upgrades

- Fixed the first-login credentials flow on Windows and macOS so entering or saving a password no longer enables **Auto-login** by itself.
- Prevented failed automatic login attempts from repeatedly refreshing and resubmitting the HRS login page; the app now falls back to a visible manual login.
- Improved session detection after a successful HRS login so startup waits briefly for the authenticated cookie before continuing.
- Added a one-time upgrade migration that preserves the saved HRS username and password while resetting **Auto-login** to off for users upgrading from the affected version.

### Windows installer safety

- The standard **HRS Desktop Setup 1.0.12.exe** installer now upgrades the existing installation in place using the same application identity and previous install location.
- Existing application data and saved credentials are retained during an upgrade; the old application files are replaced by the new version.
- Removed the alternate installation-directory choice to avoid accidental side-by-side installations.

## 1.0.11

### Shared team tasks and gauges

- Added shared fictive tasks backed by Supabase, so a task created once is visible to every connected team member.
- Combined reported time from all contributors into the same shared progress and cap gauges.
- Preserved the original HRS task for reporting while keeping the shared task, Jira mapping, notes, milestones, and caps synchronized.
- Added automatic migration of existing local fictive tasks into the shared task list.

### Meetings and DUO sign-in

- Added **Send DUO push** and **Make a call** choices directly inside meeting sync when DUO verification is required.
- Added fictive and shared-task selection when logging meetings, including shared gauge updates and the task's Jira target.
- Routed logged meetings to the customer's mapped Slack channel with the meeting, employee, task, Jira, and progress details.
- Fixed packaged meeting sync on macOS Python 3.9 and LibreSSL environments, while retaining Windows Python launcher support.

### Reliable report deletion

- Made single and bulk report deletion reconcile HRS, Supabase, shared gauges, local task mappings, and linked Jira worklogs in a controlled order.
- Added exact Jira worklog recovery by date, time, duration, and comment when an older local link is missing.
- When Jira denies worklog deletion, HRS and Supabase deletion now continue and clearly report that the Jira worklog was kept.
- Added persistent Supabase reconciliation retries so temporary sync failures are retried after restart instead of leaving gauges stale.

### Integration and platform improvements

- Validated Slack channel mappings before saving them and added actionable errors when the bot is missing from a channel.
- Refreshed Jira work-item caches after worklog changes so displayed totals update promptly.
- Hardened Electron bundling for optional WebSocket native modules on both macOS and Windows.

> **Administrator note:** Apply `supabase/migrations/002_shared_fictive_tasks.sql` to the connected Supabase project before enabling shared fictive tasks.

## 1.0.10

- Fixed Windows GitHub Actions release installs by making the macOS-only `electron-liquid-glass` native package optional.
- Kept `liquid-glass-react` available for the renderer while preserving React 18 through npm peer-dependency compatibility settings.
- Kept the app runtime behavior unchanged from the Reports internal-project release.
- Updated release metadata to version `1.0.10` for macOS and Windows auto-update validation.

## 1.0.9

- Fixed GitHub Actions npm install failures by committing npm peer-dependency resolution for the existing React 18 and `liquid-glass-react` dependency combination.
- Kept the app runtime unchanged from the Reports internal-project release.
- Updated release metadata to version `1.0.9` for macOS and Windows auto-update validation.

## 1.0.8

- Moved Comm-IT Corp and Valinor report rows out of Individual projects into a separate Internal projects section.
- Added a Reports checkbox to show or hide Internal projects when internal customer rows exist.
- Kept Cross projects focused on external customer work by continuing to exclude Comm-IT Corp and Valinor from shared-project matching.
- Preserved the existing employee, customer, task, and hours breakdown inside the new Internal projects section.
- Updated release metadata to version `1.0.8` for macOS and Windows auto-update validation.

## 1.0.7

- Temporarily hid the Agenda page from the tray navigation on both macOS and Windows without deleting the Agenda code or backend IPC.
- Temporarily hid the OpenAI Agenda settings card while keeping saved configuration and Agenda implementation intact for later re-enable.
- Hardened packaged Python script resolution so Windows portable builds can run `agenda_fetch.py` and related scripts after self-extraction.
- Added a packaged-script fallback that copies Python scripts from the app bundle into a stable runtime scripts directory when direct script paths are unavailable.
- Improved Python discovery for Windows by supporting the Python launcher through `py -3`, while keeping macOS behavior unchanged.
- Preserved the shared virtual environment flow for meeting and agenda automation across macOS and Windows.
- Kept Microsoft Graph meeting sync and HRS reporting available while Agenda is hidden.
- Kept Supabase shared reports, Slack notifications, Jira mapping, fictive tasks, Quick Log, Reports, Employees, Settings, and update UI available.
- Updated release metadata to version `1.0.7` for macOS and Windows auto-update validation.
