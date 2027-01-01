# How HRS Desktop looks

HRS Desktop sits in the menu bar and is opened many times a day for a few seconds. It should feel like a good
native utility: calm ground, few boxes, one accent, numbers in line, plain words. Every screen follows this page.

## Ground and groups
- One level of surface. A group is `.tu-card`; inside it there are rows, hairlines (`--tu-line`) and space.
  Never a card inside a card, never a filled box around something that is already in a group.
- No gradients, glows, blur, coloured side stripes, coloured top edges or drop shadows. Only things that float
  (menus, the day card, dialogs) have a shadow.
- A card needs a reason: several rows that belong together. One line of text needs no card.

## Edges and room
- Two left edges on a screen: the edge of the group, and the edge of its text. What belongs to an opened row is
  indented once. The text of a link or a text button starts exactly on the text edge.
- Room comes from the tokens: `--tu-gap-line` between lines, `--tu-gap-field` between fields, `--tu-gap-block` between
  blocks. Whatever opens has room between its lines. Rows of one list have one rhythm.

## Letters
- 12px text, 11px for what is secondary, 12.5px/600 for the title of a group, 22px/600 for the one big number.
  Weights 400 and 600 only (500 for the numbers in the calendar). Sentence case. No capitals as decoration, no letter
  spacing, no italics, no monospace except for something that is copied.
- Names of customers, projects, tasks and people are in `<bdi>`, because they are often Hebrew.

## Colour says one thing each
- Accent: you can press it, or it is chosen. Not for headings, plain values or decoration.
- Red: something is wrong or missing, or a press here removes something. A row at rest is never red just because it has
  a "Disconnect" in it.
- Amber: look at this. Green: saved, or within the limit.
- A state is a word in quiet text. It gets a dot only when it needs attention.

## Things to press
- `.tu-go`: the one main action of a screen or form. `.tu-btn`: a quiet button beside it. `.tu-link`: an action as text.
  `.tu-icon`: a button that is only an icon. There is no other kind of button.
- `.is-bad` marks the press that really removes something: the button that confirms. "Disconnect", "Delete" or "Clear" in a
  row at rest is a quiet link (`.tu-muted` text), so that a list is not full of red.
- `.tu-seg`: two to four choices on one track. `.tu-switch`: on or off, the whole row is the target.
- `.tu-field`: the name inside the field, above its value. All forms look like this. Fields stand in a group, never loose on
  the ground of the window.
- A row that opens is `.tu-open` with `.tu-chevron.is-end` at its end, and what it opens is `.tu-inside`, in place, inside the
  same group. Lists are `.tu-item` rows with hairlines. At least 24px high, better 32px and more.
- One focus ring: 2px accent. Never two rings around one field.
- Icons only where they carry meaning (the tabs, close, pin). No icon in front of a title, no sparkles, no avatars.

## Charts
- A chart has one job: the parts of a whole, who leads, what changed, a rhythm in the days, when things ran, where something
  goes. It is there only when it says that better than a sentence, and its title or the number above it says what it is about.
- A pie or a ring is for two to six parts of one total, small ones together are "Other". Hours over time are columns, hours
  beside each other are bars to the right, days are squares. No second axis, no gradient, no legend for one thing alone.
- `--bo-1` to `--bo-5` are the colours of customers wherever customers are shown. The five biggest have one, everybody else
  and the own company is grey (`--bo-rest`). A customer keeps its colour whatever is shown: it follows the customer, never the
  rank. Anything else that needs colours, such as kinds of work, takes the same five in the order of size. The five were computed
  so that any two can be told apart, also without red or green. A sixth would undo that.
- Text beside a mark is in the ink of the text, the mark carries the colour. One amount in several steps is one colour in
  several strengths (the squares), more and less are to the right and to the left of one line.
- Columns are at most 24px wide, with a gap of 2px between their parts. At most three lines behind them, at whole hours.
- Every mark answers to the mouse, to a finger and to the keyboard with the same words, and every number is also there as text
  without pointing at anything. A month that did not load is a gap with a word, never a zero.

## Botti
- It is one conversation: one field, and below it what came of the question. No tabs, no filters, no spans to choose, no prepared
  questions. Whoever wants something says it, and the engine decides whether a picture helps and which one.
- Before a question there is the field and a sentence or two about the month, and nothing below them. No card, list or chart comes
  by itself, and nothing is offered. The app makes the sentence, and nothing is sent to an engine for it.
- Botti does by itself what it needs: it looks, reads the comments and what is new in the mail, and says in one line what it does.
- Something to choose from appears only inside the conversation, and only when it is needed: the engine cannot tell what is meant,
  another direction fits this answer, or the app has to know something first, such as whether it may read the mail.

## A page of Botti
- Nobody drew these pages: an AI engine puts each one together for one question (`src/botti/page.ts` is its language). So every
  part has to look good beside every other one and with any data.
- It is a screen for reading, with more room than the others: 16px inside a card, 14px between cards. The answer is 15px, a title
  13px/600, one number alone 26px/600 and several beside each other 20px/600. Everything else stays 12px and 11px.
- The engine never writes a number of its own. Every number stands in a table that the app computed, and a press on it shows the
  reports that it is made of. An unknown number in a sentence of the engine is never shown.
- A page follows the direction of its answer as a whole. In Hebrew its titles, lists, tables, bars and the tasks of the mail
  begin at the right, an English name in them too. Time always runs from left to right, and so do numbers, ranges and matters.
- A cap that is nearly used up is red. A goal that is nearly reached is not.

## Words
- Say what happens, in words a colleague knows. No names from the code or the database when a normal word exists.
- Say it once. No sentence that repeats what is already visible.
- "Orchid Bank · Ledger review" or "Orchid Bank / Payments", never "->". "…" only when a press asks for more.
- Times 09:00–12:30 with an en dash. Lengths as h:mm without a leading zero (9:30, 111:20), never "9.5h" or "09:30" for a
  length. Dates "Wed 23 Dec", with the year only when it is another year. A range is "13–31 Dec".

## Empty, waiting, wrong
- One line where the content will be, and one action if there is one. No picture, no centred heading.
- A message that must be seen is `.tu-note` (with `.is-warn` or `.is-bad`): what happened, then the action as a link.
- Waiting says what it waits for. Nothing waits for ever: when it failed, the line says so and offers "Try again".
- A message from a service is translated into what happened and what to do; the raw text is not shown.

## Movement
- What opens fades in, nothing slides under the pointer. See `motion.css`; everything stops with Reduce Motion.

## Themes
- Dark, OLED, Black&White and H4C37 differ only in the colours of the tokens. Whatever is built from `.tu-*` works in
  all of them; do not write a rule for one theme. (Black&White has its own five greys for the charts, as tokens too.)
