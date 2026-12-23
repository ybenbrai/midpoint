# Putting Midpoint in the stores

Everything the store forms ask for. Screenshots and the Play Store banner are in `images`
(`npm run build && node art/store.mjs` retakes them). The app icon is `public/icons/512.png`.

## Before you submit

- [ ] Put the website online, so the privacy, terms and account deletion pages have a public address.
- [ ] Connect an email service in Supabase (Authentication > Emails > SMTP). The built-in one only writes to your own team, so "Forgot your password?" won't reach players without it.
- [ ] Turn email confirmation on: `enable_confirmations = true` in `supabase/config.toml`, then `npx supabase config push`.
- [ ] Add the website address to `site_url` and `additional_redirect_urls` in the same file.
- [ ] Turn on CAPTCHA in Supabase (Authentication > Attack Protection), because anyone can create guest accounts. This needs a small change in the app too.
- [ ] Give a contact email in both stores. They show it publicly.
- [ ] Check that you may use every picture commercially, and that no character resembles one from a film, game or brand. Look closely at the Neon deck's Jack.
- [ ] Check that the name "Midpoint" is free in both stores and as a trademark.
- [ ] Have someone who knows the law in your country read the privacy policy and terms.
- [ ] Retake the screenshots in `images` (they are from before the game was sideways only).
- [ ] Play a full match on a real iPhone and a real Android phone.

## Listing

**Name:** Midpoint: Card Duel
**Subtitle (App Store, 30):** Land halfway. Score seven.
**Short description (Play, 80):** A quick tactical card duel. Land exactly halfway between two cards to score 7.
**Keywords (App Store, 100):** cards,duel,strategy,tactics,pvp,ranked,joker,quick,offline,multiplayer,table,brain,1v1
**Category:** Games > Card

**Description:**

> Thirteen slots. Four cards. One perfect spot.
>
> In Midpoint, every card has one place on the table. Play it on its own for 2 points, between two cards for 4, or exactly halfway between them for 7. Both hands are face up, so there are no excuses: see what your opponent wants, and take it first.
>
> - Easy to learn, with matches that take a few minutes
> - Steal your opponent's Joker before they can use it
> - Three levels of opponent, and no connection needed to play them
> - Challenge a friend with a 4-digit code
> - Ranked matches and a leaderboard
> - 12 card decks, 8 tables and flames in every colour
> - No ads and nothing to buy
>
> Coins in Midpoint are play money. They can't be bought or cashed out.

## Addresses

Replace `SITE` with your website.

| Field | Address |
| --- | --- |
| Privacy policy | `SITE/privacy.html` |
| Terms | `SITE/terms.html` |
| Account deletion (Play) | `SITE/delete-account.html` |
| Support | `https://github.com/ybenbrai/midpoint/issues` |

## Age rating

Answer **yes** to simulated gambling, because players bet play money. Choosing the frequent option on Apple's form leads to an adult rating, and some countries restrict such games. Everything else is no: no violence, no purchases, no chat, no location, no web browsing. Users can see each other's names, so answer yes to user interaction on Google's form.

If a form asks about AI-generated content, answer yes: some of the art was made with AI.

## Privacy forms

The same answers work for Apple's privacy labels and Google's data safety form. Nothing is used for tracking or advertising, nothing is sold, data is encrypted on the way, and users can delete it.

| Data | Collected | Why | Linked to the user |
| --- | --- | --- | --- |
| Email address | Only with an account | Logging in | Yes |
| Name (display name) | Online play | Shown to opponents | Yes |
| User ID | Online play | Running matches | Yes |
| Gameplay (results, rating, coins, friends) | Online play | Rating, progress and friends | Yes |
| Product interaction (visits, time played) | When online | Analytics, our own only | Yes, once the player has an account or guest account |
| Other diagnostic data (device type, language, version) | When online | Analytics, our own only | Same |

**For Apple's reviewer:** the game can be played without an account. Create a test account and give its email and password in the review notes.

## Building for release

**Android.** Create a key once and keep a copy somewhere safe:

    keytool -genkey -v -keystore android/release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias midpoint

Create `android/keystore.properties` (never committed):

    storeFile=release.jks
    storePassword=...
    keyAlias=midpoint
    keyPassword=...

Then `npm run sync && cd android && ./gradlew bundleRelease` makes `android/app/build/outputs/bundle/release/app-release.aab` for the Play Console.

**iOS.** On a Mac with Xcode: `npm run ios`, choose your team under Signing, then Product > Archive.

For each new release, raise `versionCode` and `versionName` in `android/app/build.gradle`, `CURRENT_PROJECT_VERSION` and `MARKETING_VERSION` in Xcode, and `version` in `package.json`.

If you switch on Google login, Apple requires an equivalent private option such as Sign in with Apple as well. The buttons appear by themselves once a provider is enabled in Supabase.
