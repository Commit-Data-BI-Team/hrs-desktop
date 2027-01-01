# Botti · HRS Desktop 1.0.37

**Botti** is the tab where you ask about your work. It is one conversation: one
field, and below it what came of your question. It has no tabs, no filters and
no prepared questions.

## Before you ask

The tab opens with the field and one or two sentences about the month in the
header: how many hours are reported, how that stands against the target, and the
strongest thing besides. Nothing else is shown before you ask. The app makes the
sentence by itself, and nothing is sent to an AI service for it.

## Asking

Ask in your own words, in Hebrew or English:

- `Where did my time go in November?`
- `Acme and Contoso by month since September, and what changed`
- `Sort my December into building, meetings and support`
- `How did the payments screen come about?`
- `What do I still owe people?`
- `Which meetings are not reported?`
- `What stands out?`
- `תכין לי עמוד אחד לפגישה עם Acme מחר`

The connected AI engine decides at that moment whether a picture helps and which
one: a number, a pie, columns, a line, a timeline, a table, a letter, several of
them on one page, or only a sentence. It can also sort your tasks into groups
of its own when your question needs that. **Numbers** above a chart shows the
same as a table.

It works in steps, and each step is written below the field while it goes on.
The square in the field cancels it. When the engine has to know something, it
asks, with a few answers to choose from. You can also write your own. Below an
answer there can be other directions for the same question. A sentence such as
`Acme 3 hours today` is a report, and one press takes it to **Smart Log**.

What you see can be used. A number opens the reports behind it. A report, and a
day that misses hours, open their day in **Log**. A line of **What stands out**
shows what is behind it. **Log** beside a day begins a report in **Smart Log**.

The next question is about the page in front. Earlier questions stand at the end
of the screen, and × closes an answer. The conversation is gone when the app
closes.

A question is always answered from the data of that moment. When you report or
change something afterwards, a line above the answer says so, and **Ask again**
asks the same question with the data of now.

## Excel

Ask for a file and you get one:

- `Export December to Excel`
- `An Excel of Northwind this month`
- `תייצא את זה לאקסל`

The last one is about the answer in front. When the data has changed since then,
**Ask again** asks the question of that answer once more. A month or a customer is one row for
each report, with its date, weekday, times, hours, customer, project, task and
comment, and with the person where it is about your team. Sums, a comparison, a
team or your own groups come as the table that they are, and several tables are
several sheets. Dates, times, hours and percents are real values, so Excel sorts
and adds them up. Every sheet has a filter and its totals. Hours in a table of
sums are decimal numbers.

The file is in your **Downloads** folder with the answer, under a name that is
free there. **Open** and **Show in folder** stand beside it. When it could not be
saved, **Save** asks where to. macOS may ask once whether the app may use the
folder.

The times of each report are read day by day when the file is made, so a whole
year takes longer. When a day does not load, its times stay empty, and the hours
are right all the same. Whatever is missing, such as a month that did not load,
is said below the file and also inside it, below the totals.

A file is called like what you asked for: `December 2026`, `13–17 Dec 2026`,
`Acme December 2026`. When an engine makes a file that you did not ask for, it is
not saved by itself: the card offers **Save**.

The engine only says which tables go into the file. The app writes it from your
data, with all rows, also those that the engine did not see.

## Who computes

The engine never computes hours. It asks the app for tables, the app makes them
from your reports, and the engine puts the page together. Every number in a
chart or a list is read from such a table. A sentence with a number that no
table has goes back to the engine once, and when it still has one, that sentence
is left out. A rate or a goal that stands nowhere has to come from you: the app
does not compute with a number that nobody named, so the engine asks for it.

For one question the engine can look five times, at up to five tables each time,
and a page has up to six parts. One step may take two minutes.

## Matters

A matter is one piece of work across days, whatever task it was reported on. The
app finds it in the comments of your reports: what began it, each step with its
day and hours, where it paused and what came out of it. A connected engine reads
the comments by itself when a question is about matters, and puts together what
the app alone would not see. It gets the comments with their day, customer,
project and task, without hours.

A matter can belong to more than one customer or project. It names all of them,
the one with the most hours first.

A comment such as `שוטף` belongs to no matter. Its hours are told apart.

## Tasks from your mail

Ask what you still have to do, and Botti finds it in your mail. Before the first
time it says what is read and who gets it, and nothing happens until you press
**Read my mail**. **Go on without mail** answers from the rest.

- It reads your mail of the last two weeks, in whatever folder it lies, and every
  thread that has a new message in it as a whole. Junk, drafts and deleted mails
  give no tasks.
- The app itself counts who wrote when and whether you answered. The engine says
  what has to be done, in one sentence. A task has the person, the day and the
  words of the mail that ask for it.
- Later only what is new is read, when you open Botti or ask about your mail.
  When Botti reads by itself, it never asks for anything: it uses the sign-in that
  is open. When Microsoft wants a new one, you hear of it with your next question
  about the mail.
- New mail goes only to the AI service for which you pressed. After you connect
  another one, Botti asks once more and says where the mail goes from now on. What
  was found so far goes there with your next question about it, and with any
  question in a conversation that already has it.
- A task opens with the words of the mail and its thread in short. **Done** ticks it
  off, **Not a task** hides it, **Open in Outlook** shows its mail, and **Log
  hours** begins a report in **Smart Log**.

The sign-in is the one of your calendar, with the same Duo choices: push, phone
call or passcode. The first time, Microsoft can ask for the permission to read
your mail. You accept it yourself on the page of Microsoft. The app never presses
anything there. When your organization lets only an administrator accept it, the
app says so.

The app keeps the tasks, the subjects, the names and the quoted words, encrypted
by the system of this computer, and never the text of a mail. They go when you
remove the saved sign-in of HRS, when another person signs in, and when the
calendar gets another user. When the system does not open the list, for example
because access to the Keychain was denied, Botti says so and keeps it. It does
not read again by itself beside a list that it cannot open.

A small plan of an AI service takes only so many words a minute. Then the mail is
read in parts, and the line below says that it takes longer.

## What goes to an AI service

A question sends your words, the names of your customers and projects, and the
tables it needs. For matters the comments go there, and for your mail its
threads. Without a question only one thing is sent: once you have pressed
**Read my mail**, new mail goes to the AI service when you open Botti. The model
on this computer is too small for this and is not asked.

## Without an engine

The page before a question is the same. Questions about hours by customer,
project, task, day, week or month, comparisons, missing days, meetings and caps
are answered by the rules of the app, with a picture where one helps, and as an
Excel file when you ask for one. A customer or a task that is closed by now can
be named, too. For everything else the app says **Not understood without AI**.
