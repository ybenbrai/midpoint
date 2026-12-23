# Midpoint

A two-player card game about landing exactly halfway. One codebase for web, iOS and Android.

## Run it

    npm install
    npm run dev            # http://localhost:5173

Without a connection, or without a server, players can still practise against the House for no coins.

## Online play

The Supabase project is set up and `.env.local` holds its public address and key. To use another project, copy
`.env.example` to `.env.local`, fill it in, and send everything to it:

    npx supabase login
    npx supabase link --project-ref YOUR_REF
    npx supabase db push --remote
    npx supabase config push               # sign-in settings from supabase/config.toml
    npx supabase functions deploy match --remote --use-api
    node tests/live.mjs                    # checks it with throwaway accounts

Reports about player names arrive in the `reports` table.

## Build the apps

    npm run ios            # needs Xcode
    npm run android        # needs Android Studio

Both build the web app, copy it into the native project and open the IDE. Before a store release, change the app id
`com.midpoint.cards` everywhere it appears (`grep -r com.midpoint.cards --exclude-dir=node_modules .`).

GitHub builds and tests the web, Android and iOS apps on every push. Each run has an Android test app to download
(Actions > a run > midpoint-android-test). [store/README.md](store/README.md) covers releasing to the stores.

## Tests

    npm run art            # re-render the table, stars and portraits from art/shaders.mjs (the coin images are supplied artwork)
    npm test               # rules, AI strength, and the match server on an embedded Postgres
    npm run build && npm run test:browser   # plays full matches in Chrome at four screen sizes

## Where things are

| Path | What it does |
| --- | --- |
| `supabase/functions/_shared/engine` | The rules. Used by both the app and the server |
| `supabase/functions/_shared/service.ts` | Rooms, ranked queue, moves, timeouts |
| `supabase/migrations` | Tables, row-level security, ELO |
| `supabase/functions/_shared/engine/ai.ts` | The three House difficulties |
| `art` | Original artwork as shaders, rendered to `public/art` |
| `src/game/fire.ts` | The live fire shader and its shared renderer |
| `src/game/decks.ts` | The card designs and avatars. `art/decks.py` cuts them from the supplied sheets |
| `src/game/tables.ts` | The table designs. `art/tables.py` prepares them from the supplied paintings |
| `src/game/numbers.ts` | The slot markers. `art/slots.py` cuts them from the supplied sheets |
| `art/score.ts` | The music, written as notes. `node art/music.mjs` records it into `public/music`, and `src/lib/music.ts` plays it |
| `src/game/flames.ts` | Flame colours. Add palette ids or colours to `PREMIUM` to lock them |
| `src/store` | Zustand stores: the table, and the player's profile |
| `src/game/stage.ts` | Works out which cards fly where, and when they land |
| `src/screens`, `src/ui` | Interface |

## How online matches stay fair

The server holds the deck and both hands and applies every move itself. Both hands are open,
but the deck order never leaves the server. Ranks go from Wood 3 to Nightmare 1, 30 rating points per step (`progress.ts` and the `rank_*` SQL functions). The rating changes only inside the database transaction that ends a ranked match. Coins, levels,
missions and match history are written the same way, including matches against the House.

## Admin panel

`/admin.html` on the website shows visits, time played, players, matches and reports, and is where events are made.
It is left out of the store apps. Log in with a normal account that is listed in the `admins` table. To add one, run this in
Supabase's SQL editor:

    insert into admins select id from auth.users where email = 'someone@example.com';

Every request goes through the `admin` Edge Function, which checks that table first.

## Rules the original spec left open

- A swap costs 1 point from your match score, and you need a point to spend. There is no limit per match.
- A card drawn by swapping can't be swapped again until your next turn.
- Swapped and discarded cards leave the game. The deck is not reshuffled.
- A match ends early only when the deck is empty and neither player can play. If just one is stuck, their turn is skipped.
- A Joker on the table can be taken with the matching card at any time, by either player.
- Sudden Death deals a new board and keeps the tied scores. The first midpoint wins.
- Hands are face up for both players.
- Bets use play money. The House costs 500, 2,000 or 5,000 by difficulty. Online, players meet in a venue with a fixed entry
  (`engine/venues.ts`), so both pay the same. The bet leaves the balance when the match starts and the winner gets it back doubled.
  Coins are kept by the server, can't be bought, and are topped up to 2,000 when a player can't afford any match.
- Leaving a match, or closing the game during one, loses it.
- Experience, daily rewards, missions, seasons and tournament prizes are all in `engine/progress.ts` and `engine/bracket.ts`. The database has its own copy of the level formula and the season rewards, in the economy migration, so change both.
- Looks open at the levels in `src/game/unlocks.ts`. This is checked in the app only, since looks don't affect play.
- Online turns last 60 seconds, after which the waiting player wins.

## Languages

English is written in the code, inside `t('...')`. The other languages are in `src/lang`, one file each, with the English text as the key. `tests/lang.test.ts` fails when a text is missing, and `tests/lang.mjs` checks every screen in every language. To add one, add a file there and a line in `LANGUAGES` in `src/lib/i18n.ts`. The admin page, the privacy page and the terms are in English only.
