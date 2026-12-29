# Changelog

What's new in sortpile, newest version first.

## 0.1.0 (2026-12-30)

**Before you update:** if you sync with Dropbox, reload sortpile in each of your browsers. One that still runs the older version pauses its sync until you do.

### New features

- Filter your games by whether they are released, have a demo, are in Early Access, support or need VR, or are on sale. Each filter can show only those games or hide them. The Filter button is beside the search of a pile, of all your piles and of your board, and shows once there is something to filter by.
- See how long a game takes to complete, on your Steam and GOG cards. You can type in your own time when you edit the card.
- Find things in your piles as you type in a list's add box, and pick one to put it on the list.
- Choose which piles show on each board, with "Choose piles…" in the piles panel, so that a board for films needn't show your games.
- Lock a board so that nothing on it changes by accident, with the Lock button beside its name.
- Move cards with the arrow keys or WASD: click a card or something in a pile, then press left or right to send it to the next list. Help, in the main menu, has all the keys.
- On a touch screen, send a card to the next list with a flick: rest your finger on it, then flick left or right. It works from a pile too.
- Move a list with all its cards to another board, with "Move to another board…" in its menu.
- Undo and redo with the new buttons beside the main menu.

### Sources

- Goodreads: import your shelves from your library export, with your ratings. A newer export refreshes the piles you choose.
- Open Library: import the shelves of a public reading log, and refresh them whenever you like.
- IMDb: import your watchlist, lists and ratings from their CSV exports.
- Text files: import a file with one link or title on each line.
- Links to books on Open Library, and to many on Goodreads, now show the book's cover, author, year and rating.

### Improvements

- sortpile has a logo: a tomato-red one, in the browser's tab, the top bar and My pile.
- Changed: small marks on a card, in the colours of your piles, show which piles it comes from. Point at one to read their names. They replace the mark for something that is in more than one pile.
- Narrow lists and a narrow piles panel put the text of each card under its picture, so that more of it can be read.
- The date of a pile's last refresh turns orange after 10 days, and red after 30.
- The search of all piles shows every pile with a match, in the pile's own colour. Click a pile's name to collapse what was found there.
- On a touch screen, cards are picked up after a shorter press.
- A dot on the main menu tells you when there is a new version, and leads to what's new in it.
- The welcome page says how long you stay signed in, and that pictures come from other sites.

### Fixes

- A Steam wishlist couldn't be refreshed once its last game was gone. Its pile now becomes empty too.
- The warning on something in a pile that has no preview couldn't be read, because the ✕ covered it.

## 0.0.3 (2026-12-23)

- Use sortpile more easily on a phone. Pile rows and cards are taller, so they are easier to grab, and lists are narrower, so more of your board fits on the screen. The open pile shows all its items, and you scroll through the piles as one long page.
- Put your piles in the order you like: drag a pile up or down by its name. My pile can move too.
- Give a pile a colour, with "Colour…" in its three-dot menu. My pile now has this menu too.
- Clear a search with one click, on the ✕ that shows in every search box while it holds text.
- Changed: a pile's refresh button is now "Refresh" in its three-dot menu. Letterboxd piles have their own refresh choices there.
- If you sync with Dropbox, reload sortpile in each of your browsers. One that still runs the older version pauses its sync until you do.

## 0.0.2 (2026-12-22)

- Keep the same boards and piles in all your browsers, through your own Dropbox. Choose "Sync with Dropbox…" in the main menu of each browser. It is off until you do, and your boards never go to our server. If two browsers were changed separately, sortpile asks which copy to keep, and saves the other to your downloads as a backup.
- Search all your piles at once, with the new box at the top of the piles panel. It shows once you have more than one pile. The search box at the top of the page still searches the cards in your lists.
- Give a list a colour, with "Colour…" in its menu.
- See a colour on the card or list as you pick it, before you save. Double-click a colour to save and close.
- Turn a card you typed as text into a link: open the card and fill in its new "Target URL" field. The card keeps your text as its title.
- Find the project on GitHub, with the new links in About and on the welcome page.
- Fixed: About always showed version 0.0.0.

## 0.0.1 (2026-12-21)

The first version. sortpile gathers your games, films and links into piles, and lets you sort them into lists on your own boards.

**Fill your piles**

- Import your Steam and GOG libraries and wishlists from your public profiles.
- Import your Letterboxd watchlist, lists and diary from your Letterboxd export, with your ratings, likes and tags.
- Refresh a pile to pick up what changed since you imported it.
- Paste any link, or just type some text. Links get a title and a picture when the page offers them.

**Sort them into lists**

- Create as many boards as you like, and drag things from your piles onto their lists.
- Put lists side by side or stack them, collapse the ones you aren't using, and resize the columns.
- Give cards a colour, a note or a title of your own, and check them off when you've bought, watched or played them.
- See when you have the same game or film in more than one pile.
- Undo and redo, keyboard shortcuts, and light and dark themes.

**Prices**

- See prices for Steam, GOG, Humble and Fanatical games in your country, with their discounts, or type in your own.
- Each list adds up the prices of its cards.

**Your data**

- Your boards stay in your browser. Download a backup to keep them safe or move them to another browser.
- Sign in through Steam to use the app. There is no account to create.
