# Features

Everything the webmail does, in more words than the [README](../README.md) has
room for. It is the UwUMail app's interface, served by
[UwUMail Server](https://github.com/MinifyX/UwUMail-Server) under `/mail`, and
talks to it over JMAP.

## Signing in and the account

- **One login.** Whoever is signed in to the server's portal is signed in here.
  Two-factor, passkeys, session list and lockouts all keep working, because it
  is the same session.
- **One account, and what is shared with it.** The account on this server,
  nothing else. No adding accounts, no passwords kept in a browser. Folders and
  calendars other people on the server share show up under their name, as far
  as they allow; your own can be shared from their menu. Shared mailboxes you
  are a member of show up next to your own.
- **Switched off by the admin.** An admin can turn the webmail off for the whole
  server or for single accounts.

## Reading

- **Like the app.** Conversations, folder tree, search, attachments, spam and
  blocking, keyboard shortcuts, dark mode, German, English, French, Dutch,
  Japanese and Simplified Chinese, playful or plain — the same Nyu, the same
  colours, or the name, logo and colour the server's admin chose.
- **The UwUSuite 1.9 look.** An icon rail on the left switches between mail,
  calendar and contacts; the bar on top holds the search over all mailboxes
  and the compose button. The list is grouped by day with an All / Unread
  switch, the reader answers with labelled buttons. On a phone there is a tab
  bar, a large title with search and compose, and the folders get a tab of
  their own. Text sizes, radii and colours come from the suite's tokens.
- **Search and palette.** <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>K</kbd> (or
  <kbd>/</kbd>) goes to the search from anywhere,
  <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> opens the command
  palette, also over an open dialog.
- **Verification codes.** With a server that offers the JMAP extension
  `urn:uwumail:jmap:verification`, valid sign-in codes and links show in a
  quiet bar above the list, as a chip on their row and as a hint in the reader,
  with a countdown. A code copies with one click and leaves the clipboard again
  after a minute. Codes from signed headers (Verification-Info, DKIM checked)
  are marked as such; codes read from the text are marked as unconfirmed and
  never filled in by themselves. "Open" exists only for signed sign-in links,
  only over https on the code's own site, and goes through the usual link
  question. Without the extension the bar stays hidden.
- **Nyu animations.** Nyu reacts to what happens: peeks at an opened mail, waves
  a sent one goodbye, closes the box on archiving, thinks while the AI works,
  and puts on a party hat when the sender has their birthday today. Short,
  never in the way, and set
  to _on_, _reduced_ or _off_ under _Settings → Appearance_ (reduced follows
  the system's reduced motion). See [nyu-animations.md](nyu-animations.md).
- **Fonts.** The webmail is set in UwU Sans, UwUMail's own font (Atkinson
  Hyperlegible Next with Nyu, a heart and arrows added; `:3` and `<3` stay as
  you typed them). _Settings → Appearance → Font_ switches to Rubik, DM Sans or
  the system font, in this browser only. Mails get the same font: one without a
  font of its own no longer ends up in Times, serif fonts are replaced unless
  _Settings → Reading → Sender fonts_ says to keep them, and a missing Calibri
  or Aptos falls back to yours. The mail frame may load exactly that font's
  files and nothing else from the server.
- **Mail HTML is never trusted.** The server hands out a cleaned version, and the
  webmail shows it in a sandboxed frame that blocks scripts and remote content
  until you ask for them.
- **Remote pictures without the wait.** Once they may load, the text shows at
  once and every remote picture waits in its own place with a shimmer, sized by
  the server before it arrives, so nothing jumps; a thin bar counts them in.
  Pictures from dead hosts never hold the mail up: they end as a quiet box,
  tracking pixels as nothing. The server fetches them, never the browser.
- **Mail from Microsoft 365.** Links wrapped in Microsoft Safe Links show and
  open their real address, and every link check looks at that one (the stored
  mail stays as it came). Outlook's packed winmail.dat is unpacked by the
  server into ordinary attachments and invitations; an older server shows it
  as one file with a note to update. A Teams meeting link gets a join button.
- **Unsubscribing in one click.** Where the sender offers it (RFC 8058), the
  server does the one-click unsubscribe itself — through the same guards as
  remote pictures, only for links the sender's DKIM signature covers. Mail
  without it goes the old way: a mail to the list, whose address you see first,
  or the sender's own page.

## Organising

The same as in the UwUMail app, and synced with it through the server, so a
choice made on one device holds on all of them.

- **Mailboxes in your order.** Drag a mailbox in the sidebar, or move it up and
  down under _Settings → Reading → Mailboxes_. Shared mailboxes take part.
- **All mailboxes, your way.** Leave your own mailbox out of the unified views
  and their counts, or take more of its folders into the unified inbox from the
  folder menu.
- **Favourite and hidden folders.** Favourites show on top of the sidebar;
  hidden folders disappear until _Show hidden folders_ brings them back,
  dimmed.
- **Mark all as read.** For a folder, a mailbox or a unified view: from its
  menu, the command palette or <kbd>Shift</kbd>+<kbd>I</kbd>, with undo.
- **Snooze.** <kbd>B</kbd>, the reader or a swipe moves a conversation to the
  _Snoozed_ folder until the chosen time; while the webmail or the app is open,
  it comes back to where it was. Your own mail only, not shared mailboxes.
- **Search operators.** `from:`, `to:`, `subject:`, `"exact words"`,
  `has:attachment`, `is:unread`, `is:flagged`, `after:` and `before:` become a
  real server-side search; the ? next to the search field lists them.
- **In UwUDocs ablegen.** With a server that offers `urn:uwumail:jmap:uwudocs`,
  _Settings → UwUDocs_ pairs the account with UwUDocs by the code UwUDocs shows
  under _Mit UwUMail verbinden_ (plus an optional other address, e.g. an
  internal one). After that the message menu files the whole mail (as .eml)
  and the attachment viewer the open attachment; a switch files recognised
  receipts by themselves. The server sends the files sealed; UwUMail can only
  add to UwUDocs, never read from it. Your own mail only, not shared folders.

## Writing

- **Held back by the server.** "Undo send" and "send later" are the server's: a
  mail waits there, not in the tab, and can be taken back until it goes.
- **Signatures per domain.** Pick a domain and write one signature for all
  your addresses there, or one for every domain; a single address can still
  have its own. Placeholders (`{name}`, `{adresse}`, `{domain}`) are filled by
  the server for each address. An admin's company template is offered to people
  without a signature of their own, and where the admin made a company footer
  mandatory the composer says the server will add it. On servers without
  signatures per domain, signatures live on the sending addresses as before.
- Recipients are suggested from the address books and the mail history.
- **Only within the server.** Where an admin limited an account to addresses
  on its own server (UwUMail 0.27, `uwuInternalOnly` in the submission
  capability), the composer says so under the recipients. Recipients on other
  domains are marked as not deliverable, with the reason as tooltip and for
  screen readers; suggestions on the server come first, the others are marked.
  Sending, sending later and Ctrl/⌘+Enter stop and name those recipients
  instead of letting them bounce. A change of the limit arrives with the
  session. In the demo, `?internal-only` plays such an account.
- **Templates.** Text you write often, with `{firstName}`, `{name}`, `{date}`
  and `{myName}` filled in when it is inserted — from the composer's template
  button or by typing `/` at the start of a line. _Save as template_ keeps the
  current mail; _Settings → Templates_ manages them. Their HTML is cleaned like
  a signature's.
- **Attachment reminder.** A mail that mentions an attachment but has none asks
  before it goes. Quoted text and signatures don't count; it can be switched
  off under _Settings → Writing_.
- **Masked addresses.** Where the server makes them, the settings list the
  account's masked addresses — random ones for single websites, the same the
  portal and password managers make — to copy, describe, switch off, delete and
  bring back, and make new ones on the domains the admin allows.

## Calendar, contacts and birthdays

- **Calendar and contacts.** When the server keeps them for the account, the
  calendar and the address books sit next to the mail, the same ones a phone
  syncs over CalDAV and CardDAV.
- **Birthdays.** Birthdays and wedding anniversaries of the contacts, with or
  without the year, fill a calendar of their own with the age ("turns 30"); a
  click opens the contact, and each contact can ring on the day, a day or a week
  before. Birthdays kept as events in other calendars can be moved into the
  contacts in one go, with a choice for every unclear one, and the old events
  are deleted afterwards.
- **Pictures.** Contacts get a picture — chosen, dropped, pasted, taken with the
  phone's camera or the company's logo — cropped right in the browser into a
  small square that lives in the card. The own profile picture is set in the
  settings, for nobody, the people on the server, or everyone (Libravatar). Next
  to mail, a contact's photo or a person's own picture comes first, then a
  company's logo; the server fetches them, never the browser. Without any, the
  sender gets a blob ([blobatar](https://blobatar.dev), MIT) drawn in the
  browser from the address, the same one as in the UwUMail app.
- **People (PRM).** Favourite contacts open with three tabs. Overview holds
  the people and pets around them, how you met, work, food, how to reach them
  and pinned notes; History is one timeline of mails, activities and life
  events; Plan holds reminders, tasks, gift ideas and debts with their sums.
  "Stay in touch" sets a rhythm and lists who is due; private tags, nicknames,
  pronouns and the department are kept in the card, the tags only for your own
  account. A relationship to another contact shows on both cards. Activities
  and reminders can go into a calendar of their own choice, where they show
  read-only and open the contact.

## News

- **Feeds.** When the admin has News on, RSS, Atom and JSON feeds get their own
  area beside the mail. The server fetches them, once per feed for everyone; the
  webmail only shows them. Add a feed by its address, a web page or just a site's
  name; when a page names several feeds, the webmail asks which one. Sources can
  sit in folders (OPML folders come along), notify, and fetch each article's page
  for the whole text.
- **Reading.** All, Unread, Starred, collections and each source in the sidebar;
  the list loads page by page and searches the full text. Articles open in a
  frame that runs nothing and loads pictures only through the server's picture
  proxy; links open in a new tab without a referrer. Keys as in the mail: j/k,
  m (read), s (star), o (open in the browser), / (search). "Mark all as read"
  has an undo.
- **Collections.** Saved views over sources and words (one of, all of, none of;
  in titles or titles and text). The editor shows which of the newest articles
  the rules would take while typing.
- **Newsletters.** "Add as News source" in a mail's "…" makes its list, sender or
  domain a source: new mail from it goes to the Newsletter folder and shows in
  News, opened as the mail itself with its picture protection and unsubscribe.
  Read in News is read in the mail.
- **Settings.** How long articles are kept (starred ones always stay), and the
  sources as OPML in and out.

## Appointments in mail

"Prime Day deals vom 6. – 9. Okt", "am Freitag, 17.10. um 19:30 Uhr", "tomorrow
at 3pm": dates in a mail, German or English, are underlined, and a bar above the
mail offers them for the calendar, whose editor opens filled in — title, times,
place, and a note quoting the mail with a link back to it. Pictures count too,
once the server has read their text.

This is done by rules in the browser, not by an AI. The server's AI assistant
reads a mail for dates only when you ask:

- **Find appointment** in the reader's AI menu reads the mail right away, whatever
  the automatic setting says, and puts what it found into the same bar;
- **Check with AI** in the date bar refines what the rules found;
- or, switched on under _Settings → AI assistant_, every mail you open.

Details in [dates.md](dates.md).

## Labels

- **Base labels.** Every account has eight fixed labels: Invoice, Shipping,
  Appointment, Newsletter, Account & security, Personal, Work & business and
  Promotions (named in your language). Each has a sharp definition that doesn't
  overlap with the others, shown under _Settings → Labels_ and read-only there;
  the name and colour can be changed. A label you had before with the same
  meaning (e.g. "Rechnungen") became the base label instead of a second one.
  Base labels don't count toward the 30 own labels, and a deleted one can be
  restored with its definition.
- **Switched one by one.** Every label, base or own, has its own switch _Put on
  by itself_. Off, it only goes on when you put it on by hand: no condition,
  detector, learned sender, similar mail, classifier or model sets it.
- **Own labels** sit below the base labels. While you name or describe one, the
  webmail asks the server whether it overlaps a label you have (the same name,
  the meaning of a base label like "Handyrechnungen" and Invoice, or largely
  the same words) and warns you; saving still works.
- **One label, rather none than a wrong one.** Mail gets at most a main label
  and an optional second one, and none when nothing is sure enough. The log
  under _Settings → Labels_ says what set each one, including "like your mails
  with this label".
- **Learns from you.** Putting a label on or taking it off by hand (the chips,
  the label menu, _Label again_) is a keyword change on the server
  (`Email/set`), which the server learns from.
- **Not for AI.** Where the server lets AI assistants in over MCP, there is
  one more base label, _Not for AI_ (`$notforai`): a mail with it, and its
  whole conversation, is hidden from every assistant. It is offered wherever
  labels are set (label menu, quick picker, mail rules), also without the AI
  assistant set up, goes on by hand only, and can't be renamed or deleted.

## AI assistant

Where the server's admin set up a model (or lets people bring their own), the
composer writes from a short instruction or rewrites the draft — more formal,
shorter, proofread, translated — the reader summarizes a mail or the whole
conversation and gives a second opinion on spam next to the server's own
findings, dates are found on a click, and, once switched on, the model helps
labelling incoming mail where the labels without AI aren't sure, each label
with its reason and one click to undo. Every AI
button tells on hover what it will take in tokens, what it costs and what is
left today. Setup, costs and privacy: [ai-assistant.md](ai-assistant.md).

## Approvals of AI assistants

Where the server lets AI assistants in over MCP (`urn:uwumail:jmap:mcp`), what
an assistant may only do with your yes waits for it: sending a mail, deleting
mail or emptying the trash, setting or switching off the vacation reply,
invitations, changes of events and answers to invitations, deleting notes on
contacts.

- **A bar over everything** says that something waits (who, or how many) and
  opens it. _AI approvals_ in the command palette opens the list any time.
- **Exactly what will happen.** For a mail: the sender, every recipient marked
  known or not known, the subject, the whole text and the attachments with
  their size; for deleting, the mails; for the vacation reply, its text and
  dates; for invitations, the event and who is invited; for a changed event,
  every change as "property: old → new" (a very long value is shortened, and it
  says so). Everything is shown as plain text, never as HTML. _Send_ (or
  _Approve_) and _Reject_ decide; afterwards it says what came of it: approved,
  rejected, expired, changed (the draft was edited after the question, so nothing
  happened) or failed, with the reason (for example: the assistant lost the
  permission for it).
- **Only Reject when it can't be shown.** A kind of approval this webmail
  doesn't know yet, or changes of an event that can't be read, show a warning
  and only _Reject_.
- **From a notification.** With notifications on, an approval comes as one
  (also during quiet hours: you just asked an assistant for something); a click
  opens it, as does the address `/mail/?approval=<id>`.
- **Drafts an assistant wrote** say so: _Written by Claude_. Editing one makes
  it yours.

## Phone and notifications

- **Fits a phone.** Below 700 px it turns into the app's phone layout, with
  swipes and a full-screen composer, and it can be put on the home screen.
- **Notifications with the tab closed.** Switched on in the settings, the browser
  announces new mail in the inbox, and in mailboxes shared with you, even when
  no webmail tab is open (Web Push through the server's JMAP push
  subscriptions). Only the news that something changed goes through the
  browser's push service, encrypted; sender and subject come from the server
  itself, and can be left out too.
- **Muted mailboxes and quiet hours.** Notifications can be switched off per
  mailbox and paused at set hours on set days, also across midnight. Both sync
  with the app.
