# Changelog

All notable changes to MyFinances are documented here.  
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).  
Detailed specs and implementation notes live in [`docs/superpowers/`](docs/superpowers/).

## [8.51.1](https://github.com/jasonkryst/MyFinances/compare/v8.51.0...v8.51.1) (2026-12-30)


### Bug Fixes

* **deps:** bump minimatch from 11.0.10 to 11.0.31 in /server ([7af9a90](https://github.com/jasonkryst/MyFinances/commit/7af9a900e0cd949c086d796109604f57114cc7fe))
* **deps:** bump minimatch from 11.0.10 to 11.0.31 in /server ([1ed41b4](https://github.com/jasonkryst/MyFinances/commit/1ed41b4b21c22905d40d0fb374583ae30e3f863b))

## [8.51.0](https://github.com/jasonkryst/MyFinances/compare/v8.50.0...v8.51.0) (2026-12-29)


### Features

* show your main figures in Home Assistant, Homepage or Glance ([5149cfe](https://github.com/jasonkryst/MyFinances/commit/5149cfec2811a2c0bc20d7d87e642dc5b7d15e29))
* show your main figures in Home Assistant, Homepage or Glance ([86df147](https://github.com/jasonkryst/MyFinances/commit/86df1474991589981683539ca5f0d9947f811507)), refs [#942](https://github.com/jasonkryst/MyFinances/issues/942)


### Bug Fixes

* **deps:** bump nodemailer from 10.6.7 to 10.6.11 in /server in the server-deps group ([13979ba](https://github.com/jasonkryst/MyFinances/commit/13979ba7b2a6bfa63a88870c7f985106bd2392e7))

## [8.50.0](https://github.com/jasonkryst/MyFinances/compare/v8.49.0...v8.50.0) (2026-12-28)


### Features

* chart each retirement account's balance, net change and growth ([671c1fd](https://github.com/jasonkryst/MyFinances/commit/671c1fdded07c337ef10438abfe8c15f858b2503))
* chart each retirement account's balance, net change and growth ([9f0fcaf](https://github.com/jasonkryst/MyFinances/commit/9f0fcaf283b3cecbfd24cfa41ad4cf28bf1b8f4e))


### Bug Fixes

* give the missing-contribution note every plural form in each language ([83b773a](https://github.com/jasonkryst/MyFinances/commit/83b773adae359ede69fd0f799a74416b78538a8e))

## [8.49.0](https://github.com/jasonkryst/MyFinances/compare/v8.48.0...v8.49.0) (2026-12-28)


### Features

* compare a debt's planned payment with the minimum in Payoff Analysis ([60f1c62](https://github.com/jasonkryst/MyFinances/commit/60f1c629e8b8bd1e989cb20333b4a0c1f35cb336))
* compare a debt's planned payment with the minimum in Payoff Analysis ([5b6a003](https://github.com/jasonkryst/MyFinances/commit/5b6a0032b4dc429156d042d1def1758f44f65c3c))

## [8.48.0](https://github.com/jasonkryst/MyFinances/compare/v8.47.2...v8.48.0) (2026-12-25)


### Features

* plan Retirement by age (a birth month on a person) ([fb008f1](https://github.com/jasonkryst/MyFinances/commit/fb008f19d793603481a7281f53d344f2c26a5e1c))

## [8.47.2](https://github.com/jasonkryst/MyFinances/compare/v8.47.1...v8.47.2) (2026-12-25)


### Bug Fixes

* a HEIC photo's metadata stored inside idat is cleared only within it ([2586860](https://github.com/jasonkryst/MyFinances/commit/2586860ef2451725810839d679e8b9979ecb0aa1))

## [8.47.1](https://github.com/jasonkryst/MyFinances/compare/v8.47.0...v8.47.1) (2026-12-25)


### Performance Improvements

* the first page loads 730 KB of JavaScript, not 950 ([56ea05d](https://github.com/jasonkryst/MyFinances/commit/56ea05d9c3a4a4a5351a8e967931c2a87555c774))
* warm the confirm dialogs at boot so they open within the click ([76a8d92](https://github.com/jasonkryst/MyFinances/commit/76a8d9269ee5c8d8ae8838b9a9ea13526d37e876))

## [8.47.0](https://github.com/jasonkryst/MyFinances/compare/v8.46.1...v8.47.0) (2026-12-25)


### Features

* attach receipts, statements and photos to records ([#934](https://github.com/jasonkryst/MyFinances/issues/934)) ([9b78d80](https://github.com/jasonkryst/MyFinances/commit/9b78d80fdf83b0c8d0a31cc4f03ac7d38fc80d19))
* attach receipts, statements and photos to transactions, debts, accounts and reconciliations ([49d5d4d](https://github.com/jasonkryst/MyFinances/commit/49d5d4d0f28e6c87bb0aad23172b09fbf1b859ea))
* **ops:** attachments volume, backups and restore ([#934](https://github.com/jasonkryst/MyFinances/issues/934)) ([48ee79c](https://github.com/jasonkryst/MyFinances/commit/48ee79cf20dde652f6436312958b0c5596fd813e))
* **server:** attachments API, zip backup and cleanup job ([#934](https://github.com/jasonkryst/MyFinances/issues/934)) ([989b464](https://github.com/jasonkryst/MyFinances/commit/989b464b308797f9f48bada84bb9e8e40d2316fe))
* **server:** type uploads by magic bytes and strip photo location ([#934](https://github.com/jasonkryst/MyFinances/issues/934)) ([789708d](https://github.com/jasonkryst/MyFinances/commit/789708d7bd883b82c8bf4495e013268271301039))


### Bug Fixes

* a pending download revoke no longer holds the unit tests open; drill frees the attachments volume ([f79751f](https://github.com/jasonkryst/MyFinances/commit/f79751fc5197d0d7fcfd50e5d0227520e2532761))
* attachments keep through Undo, lose all photo location, and import safely ([480cab3](https://github.com/jasonkryst/MyFinances/commit/480cab3c96121c2b5db6d90c8d97eba5ac252c24))
* the attached-files export option is a switch like the other Settings toggles ([616798f](https://github.com/jasonkryst/MyFinances/commit/616798fb828e60df53339053eebb25c570461d83))

## [8.46.1](https://github.com/jasonkryst/MyFinances/compare/v8.46.0...v8.46.1) (2026-12-24)


### Bug Fixes

* a reopened dialog still focuses its first field ([dc30556](https://github.com/jasonkryst/MyFinances/commit/dc305564ae75288c6c782d3b3f3150a589096f49))
* dialogs no longer move focus away from a field you are typing in ([7d9e355](https://github.com/jasonkryst/MyFinances/commit/7d9e3554b4eda91cf05f4ec61d32a74d54effae3))
* dialogs no longer move focus away from a field you are typing in ([8792f44](https://github.com/jasonkryst/MyFinances/commit/8792f44bb8fa6054181d9a6eed6169966e28e04f))

## [8.46.0](https://github.com/jasonkryst/MyFinances/compare/v8.45.0...v8.46.0) (2026-12-24)


### Features

* retirement income streams (Social Security, pensions, annuities) ([#929](https://github.com/jasonkryst/MyFinances/issues/929)) ([4ccfd65](https://github.com/jasonkryst/MyFinances/commit/4ccfd651e3e1712e5d563406f3be5509400d3d27))
* retirement income streams on the Retirement page ([#929](https://github.com/jasonkryst/MyFinances/issues/929)) ([cd6f027](https://github.com/jasonkryst/MyFinances/commit/cd6f027e55556d1ee84a13b92699871aa63fa223))


### Bug Fixes

* a dialog's first-field focus no longer pulls focus from a field in use ([cc1b560](https://github.com/jasonkryst/MyFinances/commit/cc1b560144f782908d7528ada126ada71470dcfc))
* retirement income review fixes ([#929](https://github.com/jasonkryst/MyFinances/issues/929)) ([d1d9174](https://github.com/jasonkryst/MyFinances/commit/d1d91748a4ca79a0bea4a7d2c7783d392d9a5947))

## [8.45.0](https://github.com/jasonkryst/MyFinances/compare/v8.44.0...v8.45.0) (2026-12-24)


### Features

* show retirement and net worth projections in today's money, with an inflation rate you can set ([ae1313a](https://github.com/jasonkryst/MyFinances/commit/ae1313af5e6a6d75f5ae1e98df515c149d7b6317))

## [8.44.0](https://github.com/jasonkryst/MyFinances/compare/v8.43.0...v8.44.0) (2026-12-24)


### Features

* tags on transactions, recurring items and debts, with Spending by tag and rename in Settings ([ee169be](https://github.com/jasonkryst/MyFinances/commit/ee169be6438199b53dac2e8ff80d493da26d1cc2))

## [8.43.0](https://github.com/jasonkryst/MyFinances/compare/v8.42.1...v8.43.0) (2026-12-24)


### Features

* save scenarios on Payment Plan and reopen them against current data ([#957](https://github.com/jasonkryst/MyFinances/issues/957)) ([fb1c6cf](https://github.com/jasonkryst/MyFinances/commit/fb1c6cf4e65fbed797277331c545a4f928f1cd50))

## [8.42.1](https://github.com/jasonkryst/MyFinances/compare/v8.42.0...v8.42.1) (2026-12-24)


### Bug Fixes

* buttons no longer bob up and down under a resting pointer ([2b7dd9b](https://github.com/jasonkryst/MyFinances/commit/2b7dd9b4a7e762c99d529086f459454b4e748898))
* buttons no longer bob up and down under a resting pointer ([d6afda3](https://github.com/jasonkryst/MyFinances/commit/d6afda35fb7fd12b909946cafcd62387418fc5e2))

## [8.42.0](https://github.com/jasonkryst/MyFinances/compare/v8.41.0...v8.42.0) (2026-12-24)


### Features

* Scenarios on the Payment Plan page ([#930](https://github.com/jasonkryst/MyFinances/issues/930)) ([c8f9d9f](https://github.com/jasonkryst/MyFinances/commit/c8f9d9ff3826315de653a6b1ac1c371be5e00c4b))


### Performance Improvements

* load the strings only lazy pages use after the first paint ([#962](https://github.com/jasonkryst/MyFinances/issues/962)) ([f0e4556](https://github.com/jasonkryst/MyFinances/commit/f0e45563fd9ace6774507c324ea66eff652cd340))
* load the strings only lazy pages use after the first paint ([#962](https://github.com/jasonkryst/MyFinances/issues/962)) ([ea554b4](https://github.com/jasonkryst/MyFinances/commit/ea554b47a750d9d9ba781f9e20206996f2d99527))

## [8.41.0](https://github.com/jasonkryst/MyFinances/compare/v8.40.0...v8.41.0) (2026-12-23)


### Features

* a monthly review notification and email ([#938](https://github.com/jasonkryst/MyFinances/issues/938)) ([bb7bb87](https://github.com/jasonkryst/MyFinances/commit/bb7bb872b236bcf60f9246f3469e27580dbc4278))

## [8.40.0](https://github.com/jasonkryst/MyFinances/compare/v8.39.0...v8.40.0) (2026-12-23)


### Features

* Monthly review on the Reports page ([#938](https://github.com/jasonkryst/MyFinances/issues/938)) ([720b4a8](https://github.com/jasonkryst/MyFinances/commit/720b4a8ea6179cb7a62ac53c043a25ba723ae95a))

## [8.39.0](https://github.com/jasonkryst/MyFinances/compare/v8.38.0...v8.39.0) (2026-12-23)


### Features

* spending rule (needs, wants, savings & debt) on Category budgets ([#940](https://github.com/jasonkryst/MyFinances/issues/940)) ([eb2e940](https://github.com/jasonkryst/MyFinances/commit/eb2e9408ad2c34864be4bb1b050b83b65acc1839))
* spending rule card, category groups and Health insight ([#940](https://github.com/jasonkryst/MyFinances/issues/940)) ([eee2881](https://github.com/jasonkryst/MyFinances/commit/eee2881617016bfe8689d27cce0750e7345d0af2))


### Bug Fixes

* keep the first page within its module budget ([#940](https://github.com/jasonkryst/MyFinances/issues/940)) ([1cdf2e4](https://github.com/jasonkryst/MyFinances/commit/1cdf2e465a4834a5e49e6cf333927b0a3ac42b6f))

## [8.38.0](https://github.com/jasonkryst/MyFinances/compare/v8.37.0...v8.38.0) (2026-12-23)


### Features

* undo or correct a property sale, plus property fixes ([#946](https://github.com/jasonkryst/MyFinances/issues/946)-[#949](https://github.com/jasonkryst/MyFinances/issues/949)) ([49f7a73](https://github.com/jasonkryst/MyFinances/commit/49f7a7375e2690956f8edb6855b7fd3b43eae264))

## [8.37.0](https://github.com/jasonkryst/MyFinances/compare/v8.36.0...v8.37.0) (2026-12-23)


### Features

* a Property section on Accounts for homes and vehicles ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([e86f3e6](https://github.com/jasonkryst/MyFinances/commit/e86f3e6b94cb30c4c07f64efbd6fc6207505ba19))
* assets in backups, merges and the data reset ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([43d595d](https://github.com/jasonkryst/MyFinances/commit/43d595d4d0150aafab4c45342d13ab221764f1d3))
* assets resource and snapshot property column ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([827a31f](https://github.com/jasonkryst/MyFinances/commit/827a31f9bb8407c51b171ed7e85f35a4c5ad44b9))
* Health shows property and flags a home loan above 80% ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([fef6e37](https://github.com/jasonkryst/MyFinances/commit/fef6e371a8133eb6b7c7a542a1886e477d14e0b8))
* homes and vehicles count in net worth ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([dac2f0d](https://github.com/jasonkryst/MyFinances/commit/dac2f0d36531867cb8a437e5d40a95a707581147))
* homes, vehicles and other property in net worth ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([9189a26](https://github.com/jasonkryst/MyFinances/commit/9189a2677a9a8ee54d064c2bc79307a9e650d11e))
* net worth history and projection include property ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([9ea979c](https://github.com/jasonkryst/MyFinances/commit/9ea979c528104a722efe647c835e28c66ea7d5e3))


### Bug Fixes

* a home alone gets its monthly net worth snapshot ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([9283fff](https://github.com/jasonkryst/MyFinances/commit/9283fffde82b58d7fdd992191fe54bd49fb9591f))
* name the Property section only once its heading renders ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([adcb3a9](https://github.com/jasonkryst/MyFinances/commit/adcb3a991f9ea84aceff06ac5d3af23f7f9a2847))
* property review fixes for loans, snapshots and tests ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([43f0435](https://github.com/jasonkryst/MyFinances/commit/43f0435e28f15a145eabe1cba98f3b2d73435b48))
* translate the equity line in Spanish and Polish ([#936](https://github.com/jasonkryst/MyFinances/issues/936)) ([db83371](https://github.com/jasonkryst/MyFinances/commit/db833710b8daeb76f758fb7ff39b8e2729769d8a))

## [8.36.0](https://github.com/jasonkryst/MyFinances/compare/v8.35.5...v8.36.0) (2026-12-23)


### Features

* Health points out subscriptions not reviewed in a year ([fc52b49](https://github.com/jasonkryst/MyFinances/commit/fc52b4986acad64c8a23968510b39ea84da318aa))
* reminders before subscription renewals, trial ends and cancel-by dates ([345fba8](https://github.com/jasonkryst/MyFinances/commit/345fba89e345d6c430f31c015505f4f6bfa8bfa8))
* review, trial and cancel actions for subscriptions ([5e29a60](https://github.com/jasonkryst/MyFinances/commit/5e29a60eddc64856d617f7f61831120d8b7c3cd1))
* store subscription review fields on recurring templates ([ed793f0](https://github.com/jasonkryst/MyFinances/commit/ed793f01eed68a305084b1c78e37ccf0374d120b))
* subscription review calculations ([677cca9](https://github.com/jasonkryst/MyFinances/commit/677cca918d4e5d1c473f29726109b16a54312829))
* subscription review on the Recurring page ([bf8cd29](https://github.com/jasonkryst/MyFinances/commit/bf8cd29be873672047bfb807d021633631d4be9f))
* Subscriptions tab on the Recurring page ([8443f21](https://github.com/jasonkryst/MyFinances/commit/8443f219cf0347f207b69563fc5b197e541c7ecd))


### Bug Fixes

* subscription review polish from the branch review ([43d58d1](https://github.com/jasonkryst/MyFinances/commit/43d58d168f2f9d53faffb60b56c4d83dab17421b))

## [8.35.5](https://github.com/jasonkryst/MyFinances/compare/v8.35.4...v8.35.5) (2026-12-22)


### Bug Fixes

* email to your mail server must be encrypted (STARTTLS is now required) ([08afc49](https://github.com/jasonkryst/MyFinances/commit/08afc496753aa9161522d862b2c06cc90ba228b0))

## [8.35.4](https://github.com/jasonkryst/MyFinances/compare/v8.35.3...v8.35.4) (2026-12-22)


### Bug Fixes

* a browser you've signed in on before can't be locked out by someone guessing your password ([819ad40](https://github.com/jasonkryst/MyFinances/commit/819ad40be49fb56238ddf1a59887ca8130ca34de))
* sign-in no longer reveals which emails have an account, plus small hardening ([f450c23](https://github.com/jasonkryst/MyFinances/commit/f450c2396476f927d2d795caf0eb83ca63b5d2b5))
* the content security policy trusts only the Chart.js file, not all of jsDelivr ([5790320](https://github.com/jasonkryst/MyFinances/commit/57903202eb30727042f50321ea7fdaa2759d4f03))

## [8.35.3](https://github.com/jasonkryst/MyFinances/compare/v8.35.2...v8.35.3) (2026-12-22)


### Bug Fixes

* calendar feed links are stored hashed and shown only when created ([c5ca947](https://github.com/jasonkryst/MyFinances/commit/c5ca947827e52668bf89b0468fd91ee410852d7c))
* calendar feed links are stored hashed and shown only when created ([72d0762](https://github.com/jasonkryst/MyFinances/commit/72d0762af7a76eeb7dd63bd1c8080c33978a7ea1)), refs [#913](https://github.com/jasonkryst/MyFinances/issues/913)
* the server no longer uses the database superuser ([ec06f88](https://github.com/jasonkryst/MyFinances/commit/ec06f88dea9134dfcc076976dd0405b072c3edb0))
* the server no longer uses the database superuser ([dd44af3](https://github.com/jasonkryst/MyFinances/commit/dd44af33d89df5f61add3693b890a402c7451ab6)), refs [#911](https://github.com/jasonkryst/MyFinances/issues/911)

## [8.35.2](https://github.com/jasonkryst/MyFinances/compare/v8.35.1...v8.35.2) (2026-12-22)


### Bug Fixes

* sign-in cookies are Secure behind an HTTPS proxy, and reset links never use the request's host ([#917](https://github.com/jasonkryst/MyFinances/issues/917)) ([8a8c3e3](https://github.com/jasonkryst/MyFinances/commit/8a8c3e33b6f358e3579a34f4e4bafb1768fecdcb))

## [8.35.1](https://github.com/jasonkryst/MyFinances/compare/v8.35.0...v8.35.1) (2026-12-22)


### Bug Fixes

* API documentation lists query parameters and typed ids ([#909](https://github.com/jasonkryst/MyFinances/issues/909)) ([12319ac](https://github.com/jasonkryst/MyFinances/commit/12319ac8dea29bd097983a6e652d6ba8b7440732))

## [8.35.0](https://github.com/jasonkryst/MyFinances/compare/v8.34.1...v8.35.0) (2026-12-22)


### Features

* API documentation at /api/openapi.json for read-only token scripts ([#907](https://github.com/jasonkryst/MyFinances/issues/907)) ([831367f](https://github.com/jasonkryst/MyFinances/commit/831367ff0ee845f0e1a246655bac6d7b216a1d44))

## [8.34.1](https://github.com/jasonkryst/MyFinances/compare/v8.34.0...v8.34.1) (2026-12-21)


### Bug Fixes

* **deps-dev:** bump @babel/core ([c3ffb36](https://github.com/jasonkryst/MyFinances/commit/c3ffb3673d1da4a9e45e1f80a939a6ce86b6e40d))
* **deps-dev:** bump @babel/core from 8.1.7 to 8.1.8 in the dev-tooling group ([c022f67](https://github.com/jasonkryst/MyFinances/commit/c022f670b9e5e0bf553827809766c4b031446963))
* **deps:** bump the github-actions group with 5 updates ([#903](https://github.com/jasonkryst/MyFinances/issues/903)) ([4be70bb](https://github.com/jasonkryst/MyFinances/commit/4be70bb578d25eaa83c16f7cafaf2e4f8ba47779))

## [8.34.0](https://github.com/jasonkryst/MyFinances/compare/v8.33.0...v8.34.0) (2026-12-17)


### Features

* commit to a payoff plan and see it in future months ([c82c352](https://github.com/jasonkryst/MyFinances/commit/c82c3529878cd0ed4fa3672ef2583696ad3c7791))
* commit to a payoff plan from the Plan page ([#853](https://github.com/jasonkryst/MyFinances/issues/853)) ([1b63b8d](https://github.com/jasonkryst/MyFinances/commit/1b63b8d2204b4eae2a4a8f8cb4f305c4a80db8df))
* show the committed plan's payment on calendar debt events ([#865](https://github.com/jasonkryst/MyFinances/issues/865)) ([98265cf](https://github.com/jasonkryst/MyFinances/commit/98265cfbfcfcc13a6a0fa23a71993ba68dc598aa))
* show the committed plan's payments in future months ([#853](https://github.com/jasonkryst/MyFinances/issues/853)) ([e475cf2](https://github.com/jasonkryst/MyFinances/commit/e475cf2f05c9a4562a5113b0c1a734d1df4a8236))
* store the payoff plan you commit to ([#853](https://github.com/jasonkryst/MyFinances/issues/853)) ([9694fa9](https://github.com/jasonkryst/MyFinances/commit/9694fa98aaf99b5f0cdfb6aef772a76ae303ab4f))


### Bug Fixes

* keep a lump sum in the month you entered it for ([#853](https://github.com/jasonkryst/MyFinances/issues/853)) ([712bf17](https://github.com/jasonkryst/MyFinances/commit/712bf17acdd73bee1fdc6dd65e32558a1537d23b))
* keep earlier months when debts or the committed plan change ([#853](https://github.com/jasonkryst/MyFinances/issues/853)) ([9c32257](https://github.com/jasonkryst/MyFinances/commit/9c322574a9d693193fab32d60e14b8dfad3f51be))

## [8.33.0](https://github.com/jasonkryst/MyFinances/compare/v8.32.1...v8.33.0) (2026-12-17)


### Features

* back up the database before every update, and name each backup after its version ([#897](https://github.com/jasonkryst/MyFinances/issues/897)) ([e3bdc4f](https://github.com/jasonkryst/MyFinances/commit/e3bdc4f4ecc840419d984c596c7652eda7252a3e))
* back up the database before every update, and name each backup after its version ([#897](https://github.com/jasonkryst/MyFinances/issues/897)) ([7111e7a](https://github.com/jasonkryst/MyFinances/commit/7111e7a75ce5335c9983674581a531a099767466))

## [8.32.1](https://github.com/jasonkryst/MyFinances/compare/v8.32.0...v8.32.1) (2026-12-17)


### Bug Fixes

* keep debt card styles and the first page steady after the stylesheet split ([#881](https://github.com/jasonkryst/MyFinances/issues/881)) ([5a46ce5](https://github.com/jasonkryst/MyFinances/commit/5a46ce57d66d78c0cf5e085188a3beda3142aa01))


### Performance Improvements

* the first page no longer waits for every page's styles ([#881](https://github.com/jasonkryst/MyFinances/issues/881)) ([8be2ced](https://github.com/jasonkryst/MyFinances/commit/8be2ceda193438e482242352dd01e3db99e881fd))
* the first page no longer waits for every page's styles ([#881](https://github.com/jasonkryst/MyFinances/issues/881)) ([711e314](https://github.com/jasonkryst/MyFinances/commit/711e314b050e7e30ea88fcae85d4ec6245f35540))

## [8.32.0](https://github.com/jasonkryst/MyFinances/compare/v8.31.3...v8.32.0) (2026-12-16)


### Features

* keep every card statement, with a history and average ([#880](https://github.com/jasonkryst/MyFinances/issues/880)) ([b82d83c](https://github.com/jasonkryst/MyFinances/commit/b82d83c3cec562abadb787261024eb486a2636f7))

## [8.31.3](https://github.com/jasonkryst/MyFinances/compare/v8.31.2...v8.31.3) (2026-12-16)


### Bug Fixes

* **deps:** bump the server-deps group in /server with 2 updates ([55a7435](https://github.com/jasonkryst/MyFinances/commit/55a7435cf995d5b1075da46f54e76606ea1d8d66))
* **deps:** bump the server-deps group in /server with 2 updates ([c51aafe](https://github.com/jasonkryst/MyFinances/commit/c51aafebfa616f914413379f6e6fa6309b153436))


### Performance Improvements

* load the chart library only when a chart is drawn ([#881](https://github.com/jasonkryst/MyFinances/issues/881)) ([97250bb](https://github.com/jasonkryst/MyFinances/commit/97250bb1ecc11ab185ad4c8752d6a51f5c99a5f0))
* the first page loads faster on slow connections ([#881](https://github.com/jasonkryst/MyFinances/issues/881)) ([7ef75f3](https://github.com/jasonkryst/MyFinances/commit/7ef75f3241d5a6971583764849af616a038c73b8))

## [8.31.2](https://github.com/jasonkryst/MyFinances/compare/v8.31.1...v8.31.2) (2026-12-16)


### Bug Fixes

* month-end debts are due on the last day of short months ([1d0b289](https://github.com/jasonkryst/MyFinances/commit/1d0b289875339d2135839404afc86eaf267d9e73))
* month-end debts are due on the last day of short months ([#876](https://github.com/jasonkryst/MyFinances/issues/876)) ([ab10da3](https://github.com/jasonkryst/MyFinances/commit/ab10da3e0c3e71494ea0dce570b220fabcaff963))

## [8.31.1](https://github.com/jasonkryst/MyFinances/compare/v8.31.0...v8.31.1) (2026-12-16)


### Bug Fixes

* payoff plan, debt card and statement hint details ([c385af0](https://github.com/jasonkryst/MyFinances/commit/c385af0af27fd18c575709734bcdd50b2ad106e7))

## [8.31.0](https://github.com/jasonkryst/MyFinances/compare/v8.30.0...v8.31.0) (2026-12-16)


### Features

* enter a card's statement balance and see the real payment ([37e83d1](https://github.com/jasonkryst/MyFinances/commit/37e83d1c6f778549e070ddad980ccd5aaf7a8a1d))


### Bug Fixes

* a corrected closing day leaves an entered statement where it is ([f795df2](https://github.com/jasonkryst/MyFinances/commit/f795df2f1e8204d7801708dbbb0cba294dc40e7a))

## [8.30.0](https://github.com/jasonkryst/MyFinances/compare/v8.29.0...v8.30.0) (2026-12-16)


### Features

* see when a card's statement closes and what to pay before it ([441d664](https://github.com/jasonkryst/MyFinances/commit/441d6642727d899afe6d32badd05d01a644c142a))

## [8.29.0](https://github.com/jasonkryst/MyFinances/compare/v8.28.1...v8.29.0) (2026-12-15)


### Features

* calendar events show the planned payment ([45f10c7](https://github.com/jasonkryst/MyFinances/commit/45f10c7dc1868146da019a0e23569d8b275d3dfb))
* cash flow and the payoff plan use planned payments ([77d90a6](https://github.com/jasonkryst/MyFinances/commit/77d90a6eb5ec3225dce0f489877efec406e2fd09))
* choose how each debt is paid on the debt form and card ([e7b3c38](https://github.com/jasonkryst/MyFinances/commit/e7b3c38eacd20f8b8d28996161cbe4486f860363))
* choose how each debt is paid, so projections match what you really pay ([03e1807](https://github.com/jasonkryst/MyFinances/commit/03e1807197e828c01c9f9206f3c6d8f3f290b861))
* project the payment each debt will really get ([3745714](https://github.com/jasonkryst/MyFinances/commit/374571498ac5ba9504846fb5a92b2ce226a44da6))
* record how each debt is paid ([4c1c57c](https://github.com/jasonkryst/MyFinances/commit/4c1c57c3dc9e4fc6da45ff75d96a99e457ed46dc))


### Bug Fixes

* payment totals for paid-off, archived and statement-paid debts ([074f51b](https://github.com/jasonkryst/MyFinances/commit/074f51b19ee68b570d56ce7df62638b1b9871339))

## [8.28.1](https://github.com/jasonkryst/MyFinances/compare/v8.28.0...v8.28.1) (2026-12-15)


### Bug Fixes

* calendar "Balance today" no longer includes the payment due today ([9583499](https://github.com/jasonkryst/MyFinances/commit/958349970708d686165ac44735a63f9a9b64087e))
* calendar "Balance today" no longer includes the payment due today ([#870](https://github.com/jasonkryst/MyFinances/issues/870)) ([f67e6ab](https://github.com/jasonkryst/MyFinances/commit/f67e6abeb76fcfee97efebe649c0162335caf1f4))

## [8.28.0](https://github.com/jasonkryst/MyFinances/compare/v8.27.0...v8.28.0) (2026-12-15)


### Features

* bill, recurring, income and expense details for calendar events ([#864](https://github.com/jasonkryst/MyFinances/issues/864)) ([775780c](https://github.com/jasonkryst/MyFinances/commit/775780cf52f3fe098b2574fd5ef22fbd04f3e793))
* calendar events show balances, rates, payoff, owners and notes ([8752231](https://github.com/jasonkryst/MyFinances/commit/875223106542693201c8186b03ae877ec2bba1b9))
* calendar feed builds detailed descriptions when asked ([#864](https://github.com/jasonkryst/MyFinances/issues/864)) ([4d08956](https://github.com/jasonkryst/MyFinances/commit/4d089565a3d395f7281ef18d50cd1b114be7a00b))
* debt details for calendar events ([#864](https://github.com/jasonkryst/MyFinances/issues/864)) ([4a07ffe](https://github.com/jasonkryst/MyFinances/commit/4a07ffeefc5f530c5ab64f631bb907478fdf6cd1))
* detailed calendar descriptions setting, on by default ([#864](https://github.com/jasonkryst/MyFinances/issues/864)) ([2953ea0](https://github.com/jasonkryst/MyFinances/commit/2953ea019d36373f472a5644a9c8e44fc07e7d5a))
* payoff schedule reports the balance after each payment ([#864](https://github.com/jasonkryst/MyFinances/issues/864)) ([d364458](https://github.com/jasonkryst/MyFinances/commit/d364458af0da23f06cf80aace6e0dfe169f41002))
* webcal feed reads the same state as the app ([#864](https://github.com/jasonkryst/MyFinances/issues/864)) ([6af4880](https://github.com/jasonkryst/MyFinances/commit/6af4880588b670b0f6d5e61938002f360aac253c))


### Bug Fixes

* calendar balances match the Ledger; no payoff date for a loan that outlives its income ([#864](https://github.com/jasonkryst/MyFinances/issues/864)) ([186f58e](https://github.com/jasonkryst/MyFinances/commit/186f58ed4edd21829c304be0ce3981ba3e9cf869))

## [8.27.0] — 2026-12-13

### Changed
- **Future months stop a debt's payment when the balance would reach $0 (#854).** Reports (calendar and Cash Flow), Forecast, the Ledger's future months and the `.ics` calendar feed used to show a debt's full minimum payment every month forever. They now share one minimum-payment schedule (`buildMinimumPayoffSchedule`, `src/debtPayoffSchedule.js`): starting from the balance and the date it is true as of, each due date adds daily-compounded interest (the promotional rate while one runs, deferred interest added back when a deferred promo ends) and takes off the minimum payment. The payoff month shows the remainder, and later months show nothing. Example: $300 owed at 0% with a $75 minimum is four payments of $75, then none. A minimum that never covers the interest keeps showing every month. 401(k) loans keep their own payroll schedule (#851). Months up to the balance's date are unchanged. Using the Strategy plan's extra payments for future months is #853.
- **Every debt's balance is dated.** `balanceAsOf` (the column from migration `1755600000064`) is now set for every debt type when it is added, when *Update Balance* is used and when an edit changes the balance. A debt saved before this release counts down from its *Last updated* date.

### Added
- **Debt cards show "Est. payoff (minimums)"**: the date minimum payments alone clear the balance, from the same schedule, or *Not paid off at minimums*.

## [8.26.0] — 2026-12-13

### Fixed
- **A 401(k) loan's balance stayed at the amount entered when it was added (#851).** The balance was set once, from the schedule, when the loan was created; after that only Update Balance or an edit changed it. As paydays passed, the card kept the full balance, 0% payoff progress and the creation date as *Last updated*, and the payoff plan, the Debts total and DTI worked from that stale figure. A new daily server job, `retirement-loan-sync`, takes each payday's deduction off every owed, unarchived loan, dates the new balance to that payday and records a balance-history entry. When the final deduction reaches 0 it records the payoff date.
- **Extra payments shorten a 401(k) loan instead of being undone.** A loan now remembers the date its balance is accurate as of (`balanceAsOf`, migration `1755600000064`). The add form, Update Balance and an edit that changes the balance set it, and so does the daily job. Every later payday deducts the same per-paycheck installment from that balance, so an extra payment ends the loan sooner: the card's *Last payment* and *Paychecks left*, the Ledger, Forecast and calendar deductions, and the payoff all move earlier, and the last deduction is whatever is left. A loan entered before this release follows its original schedule until the first sync dates it. The job never raises a balance. The change goes through the same checks as an edit in the app and shows in *Change history*. If you edit the loan at the same moment, your edit wins and the job tries again the next day. `JOBS_ENABLED=false` turns it off with the other jobs.

### Changed
- **The 401(k) loan card's Payoff Date tile shows the last scheduled payday** instead of "Run a plan to see". Once a plan has run, the plan's payoff date shows under it, so an early payoff appears beside the schedule. A loan whose income ends before the schedule does keeps the plan tile.
- **Server:** the generic CRUD router's PATCH logic is now a shared `patchRecord()` (beside `insertRecord`), used by the route and the new job.

## [8.25.1] — 2026-12-13

### Fixed
- **The backup container restarted forever and never turned healthy in a Portainer Repository stack.** The `backup` service bind-mounted its three scripts from `./server/scripts`. Portainer resolves that path inside its own copy of the repository, which the Docker host does not have, so Docker mounted empty directories in their place. `sh` on a directory exits 0 without a message, so the container restarted with nothing in its log, and no scheduled backup ran. The scripts are now copied into a `myfinances-backup` image (`server/backup.Dockerfile`, `postgres:16-alpine` plus the scripts) that compose builds like the server image. A new guard fails if `docker-compose.yml`, the managed override or the mailpit override bind-mounts anything from the checkout, and checks the backup image's base matches the database's. CI and `tools/ci-local` build and ship the new image.
- **The backup image runs as root, now deliberately.** busybox `crond` runs no job as any other user. Trivy's non-root check (DS-0002) is suppressed for `server/backup.Dockerfile` only, with the reason, in `.trivyignore.yaml`; `trivy.yaml`'s `ignorefile` setting was nested where Trivy never read it and is now top-level. The image also carries the compose health check.
- **A server test failed on every run from 2026-12-11.** The `/api/backups/status` route test dated its dump from a fixed date while the route reads the real clock; the dump turned stale 26 hours later. It now dates the dump from the real clock.

## [8.25.0] — 2026-12-10

### Added
- **See your server backups in the app, and get told when they stop (#582).** *Settings > Backup & Restore* has a new **Server backups** section: **OK**, **Stale**, **Missing** or **Not configured**, with the newest backup's time, its age, its size, how many are kept and the age limit. The server mounts the backup volume read-only and reads only file times and sizes, never a dump's contents (`GET /api/backups/status`), using the same rules and the same `BACKUP_MAX_AGE_HOURS` as the backup container's healthcheck, so the app and `docker compose ps` agree.
- **"Backups have stopped" alert.** The hourly notifications job raises it (in-app and/or email, by your notification channel) when the newest backup is older than the limit, once per stale stretch; a fresh backup resolves it. A new install gets the "No server backup was found" alert only after the server has been up longer than the limit, so the first backup has time to run. On by default; turn it off in *Settings > Notifications*. It has its own **Backups stopped** filter on the Notifications page, and clicking it opens *Settings > Backup & Restore*. With the managed-database override the bundled backup service does not run, so the app says *Not configured* and raises nothing.
- **DEPLOYMENT.md: copy backups off the host and test a restore.** rclone and restic recipes for copying the nightly dumps from the backup volume, and how to test a restore (the drill CI runs, or by hand on a spare stack). This closes #582.

## [8.24.1] — 2026-12-10

### Fixed
- **A restore is now all or nothing.** `restore.sh` and `restore.ps1` check the dump before touching anything (a missing, empty or unreadable file is refused and the database is not touched), then restore it as one transaction (`--single-transaction --exit-on-error`). Before, `pg_restore` carried on after an error, so a cut-off or broken dump could drop tables and reload only some of them. Now any error rolls everything back and the script says the database is unchanged. The scripts stop the server for the restore and start it again afterwards, whatever the outcome, so you no longer restart it yourself; `--yes` / `-Yes` skips the prompt.
- **A failing backup no longer looks healthy.** The `backup` container's healthcheck only checked that `crond` was running, which a backup failing every night passed. It is now healthy only when the newest finished backup exists, is not empty, is younger than `BACKUP_MAX_AGE_HOURS` (default 26) and `pg_restore` can read it (`server/scripts/backup-healthcheck.sh`). The container also takes a backup when it starts (`BACKUP_ON_START`, default `true`, after the server's migrations), so a fresh install is healthy without waiting for 2 am. A schedule less often than daily needs a higher `BACKUP_MAX_AGE_HOURS` (weekly: 170 or more).
- **`./restore.sh` and `./backup.sh` run as documented on Linux and macOS.** They were never marked executable in the repository, so the documented `./restore.sh` failed with `Permission denied` (running them through `bash` worked). The restore drill found it.

### Added
- **Restore drill in CI** (`test-backup-restore`, `tools/backup-drill.sh`): seeds data through the API, dumps it with the backup service's own script, wipes the database, restores it with `restore.sh`, compares the row count of every table, starts the server on the restored copy and signs in. A cut-off dump and a dump that fails part-way must leave every table unchanged. It also checks the healthcheck against an old, a cut-off and an in-progress backup. `tools/ci-local.sh` runs it too, on the job's own stack.

## [8.24.0] — 2026-12-09

### Added
- **Optional two-factor sign-in (#682).** Settings > Security has a new **Two-factor sign-in** card. Turn it on with your password, scan the QR code (or type the key) into any authenticator app, and enter the 6-digit code it shows. You then get ten **recovery codes**, shown once, to copy or download. From then on, signing in asks for a code after the password; the sign-in screen has a **Use a recovery code instead** switch for a lost phone, and wrong codes count down (five spend the sign-in and send you back to the password). You can turn it off, or make new recovery codes (which cancel the old ones), with your password and a code or a recovery code.
- **What it protects against.** A stolen or reused password is no longer enough. A code works once, even within its own 30 seconds; the secret is stored encrypted under a server key (a copy of the database alone does not reveal it); turning it on signs out every other device; resetting the password does not bypass it; and you get an email when it is turned on or off, new codes are made, or a recovery code is used (if mail is configured).
- **Server setting `TOTP_ENCRYPTION_KEY`.** A secret of 32 or more characters. `setup.sh` and `setup.ps1` generate it for new installs; on an existing install add it to `.env` or your stack variables and restart (see DEPLOYMENT.md). Without it the card explains how to enable the feature and nothing else changes. **Back the key up with the database.** If it is lost, use a recovery code, or run `docker compose run --rm server node scripts/reset-totp.js` on the server to turn two-factor sign-in off for an account.

### Known limits
- Authenticator apps only (no SMS, email codes or passkeys yet), and no "remember this device": every sign-in asks for a code. API tokens are unaffected (they are read-only and created by a signed-in user).

## [8.23.0] — 2026-12-09

### Added
- **Decide what happens to a bank row the app could not match for you (#269).** In the Import bank CSV preview, a row that could fit more than one scheduled item, or that fits one side of a transfer, now has a choice list instead of only Skip / Add as new: **Match Rent (due Nov 15)** posts that scheduled item at the bank's date (marked as matched to the bank), **Dismiss for good** remembers the row so no later import offers it again, and Skip leaves it for next time. Dismissed rows show as "Dismissed earlier" when the same statement comes round again. A transfer is never linked from one side (that would unbalance the pair), and a row can only be matched to one of the items it could actually fit; the server rechecks every choice.

### Known limits
- CSV only: OFX/QFX statements are a separate follow-up. Restoring a backup forgets which bank rows were imported or dismissed, because those fingerprints stay on the server.

## [8.22.1] — 2026-12-09

### Fixed
- **Start-up migrations now use TLS exactly when the database connection does (#96).** For any database host other than the bundled `postgres` container and the loopback addresses, the server's pool already required TLS with a verified certificate, but the migration runner that runs at start-up connected from the bare URL, so it was unencrypted unless the URL itself said `sslmode=require`. On a provider that insists on TLS the server failed to start; on one that allows plain connections the migrations (credentials included) went unencrypted. Both now share one connection config (`server/src/dbConfig.js`). The bundled Docker stack is unaffected.

### Added
- **Running on a managed PostgreSQL (#96).** `docker-compose.managed.yml` plus a new DEPLOYMENT.md section ("Managed PostgreSQL") describe using Neon, Supabase, Amazon RDS, DigitalOcean or Azure instead of the bundled database: the direct (not pooled) connection string, automatic TLS with certificate checking, trusting a provider's own CA with `NODE_EXTRA_CA_CERTS`, that backups become the provider's job, and what to avoid (`sslmode=no-verify` or `disable`). Checked end to end against a PostgreSQL 16 server that requires TLS with a private CA, with and without the CA trusted; not yet against a provider account.

## [8.22.0] — 2026-12-09

### Added
- **Import a bank statement (#269, #814).** The Ledger toolbar has an **Import bank CSV** button. Choose the account, drop in the CSV your bank exports, tell the app which columns are the date, description and amount (or separate debit and credit columns; day-first or month-first dates are never guessed when both fit), and check the preview. Rows that match exactly one scheduled bill, income or other item (same account, same amount to the cent, within three days) **post that item** at the bank's date, marked as matched to the bank; everything else is added as a new transaction named after the account. Rows that could match more than one item, or one side of a transfer, are held for you (skip them, or add them as new). Nothing is written until you press **Import**, a row you untick is left out, and importing the same statement again skips every row it already brought in and says how many. The mapping is saved on the account, so the next import from that bank is one click.
- **Privacy.** The file is read in your browser and never uploaded. The server receives only each row's date and amount and a one-way hash of its description, and stores only a keyed fingerprint of each row, so no merchant names or statement data are kept. Un-posting a bank-matched row asks you to remove the match first.
- **Server setting `BANK_IMPORT_KEY`.** The fingerprints are keyed with this secret (32 characters or more). `setup.sh` and `setup.ps1` generate it for new installs; on an existing install add it to `.env` or your stack variables and restart (see DEPLOYMENT.md). Without it the import button explains how to turn it on and nothing else changes. **Back the key up with the database:** if it changes, importing a statement again brings in rows it already imported.

### Known limits
- CSV only for now (OFX/QFX is a later issue). A statement can span at most 24 months and 5,000 rows. Restoring a backup forgets which bank rows were imported, because the fingerprints stay on the server. Rows held for review can be skipped or added as new but not yet linked by hand to a scheduled item; that is the next stage of #269.

## [8.21.0] — 2026-12-09

### Added
- **Restore from the change history (#685).** Settings > Change history now has a **Restore previous values** button on each *Changed* row and a **Re-create** button on each *Deleted* row, for accounts, people, debts, incomes, bonuses, recurring items, bills, expenses, transfers, one-off transactions, emergency funds and sinking funds. A restore writes the old values of just the fields that edit changed back through the normal save (so a conflict with another device goes through the usual prompt) and is itself recorded as a new *Changed* row. If the record was edited again after that change, you are asked to confirm before the later edit is overwritten; a record that was deleted since, or already has the old values, offers no button. Re-create adds the deleted record again from the stored row and moves its Ledger amount overrides, Cleared marks and posted rows to the new record; if a record with the same name exists you are asked first, and a delete row only offers one re-create per visit.

### Known limits
- A re-created debt does not get its balance history back (the change log keeps the debt, not its history rows), and an account delete is not offered a re-create because deleting an account also changes the records linked to it. Posted rows, snapshots, plan history and settings have no restore button.

## [8.20.0] — 2026-12-09

### Added
- **Opt-in auto-post of a closed month (#690, stage 4 of 5, #813).** A new setting, *Auto-post closed months* (Settings > Advanced, **off by default**), lets a server job (`posted-auto-post`) post the items of the latest closed month that were never marked Cleared, at their scheduled date and amount, flagged `autoPosted`. A month counts as closed once it ended more than 14 days ago (the late-item slip lookback), so a bill due on the 31st and paid on the 2nd is not frozen first. The job runs once per closed month, so switching the setting on never rewrites older months and a row you remove is not recreated. Transfers post both legs or neither; manual transactions, interest, zero amounts and anything already cleared or posted are never touched; a user with *Count overdue items from today* on is never posted for. In the Ledger an auto-posted row shows an *Auto-posted* note and a *Confirm* button (one PATCH, undone if the save fails); un-ticking the row deletes it like any other posted row. The Ledger's Confirm and Mark both buttons are 44px targets on phones.

### Known limits
- Turning the setting on mid-period waits for the next closed month; it never back-fills. Matching an auto-posted row to a bank import is stage 5 (#814).

## [8.19.4] — 2026-12-09

### Fixed
- **Desktop layout on wide windows.** On a large monitor the Income and People pages show three or four cards across, and each card was too narrow for its details *and* its buttons side by side. The People KPI strip (annual income, total debt, monthly net, credit utilization, account balances) printed its figures over each other, and Income cards squeezed their text into a sliver beside Edit / Archive / Delete. The buttons now drop below the details when a card is narrow, and the KPI tiles wrap onto a second row instead of overlapping. In Settings the left menu is a little wider and its labels keep whole words ("Appearance" no longer splits into "Appeara / nce", and "English · USD" wraps at its spaces). Phone layouts are unchanged.

## [8.19.3] — 2026-12-09

### Added
- **"Mark both" on a one-off transfer (#816).** A transfer shows as two Ledger rows, one per account. Each one now has a *Mark both* button that clears the pair in one click; each leg is still its own posted row (the two share one transfer group) and each can still be un-ticked on its own. Each leg gets the posted date a single tick would give it, the button disappears once both legs are Cleared, and the result is announced to screen readers. This finishes #816 (the paid-from-posted-rows half shipped in 8.19.1). Recurring transfers are unchanged: their legs are generated by the recurring item.

## [8.19.2] — 2026-12-09

### Changed
- **The older Cleared entries that a posted row already covers are removed (#690, stage 3b of 5, #812).** A database migration deletes a Cleared entry only when a posted transaction of the same user has exactly the same key; the posted row already holds when it was cleared and the day it posted, so nothing the app shows changes. Cleared entries with no posted row (a manual transaction, interest, a bill that was deleted or moved before it was converted) are left exactly as they were, and so is every other user's data. The monthly `posted-backfill` job now removes the entries it just converted in the same step, and cleans up one left beside an existing row. Rolling the migration back rebuilds an entry, with its cleared time and posted day, for every posted row that has a source, so a rollback loses nothing (it may add entries for rows that never had one, which the app ignores when a row exists).

### Known limits
- "Mark both" for transfer legs (#816) is still to come.

## [8.19.1] — 2026-12-09

### Changed
- **Posted rows are now the only place a new Cleared mark is stored (#690, stage 3a of 5, #812).** Ticking a Ledger row Cleared saves a posted transaction and no longer also writes the older Cleared entry; the tick still shows at once and is undone if the save fails. An occurrence that cannot be posted (a manual transaction, interest, a row with no matching occurrence) keeps the older entry, so no mark is ever lost. Existing Cleared entries keep working and are removed later by a migration, never silently. Undoing the delete of a debt, income, bonus or recurring item now also points that item's posted rows at the restored item, so they are not left under the old id. Rolling back to 8.19.0 is safe: it already reads a posted row as Cleared.

### Fixed
- **A recurring item's month stays *Paid* after you edit its day or amount (#816).** *Paid* on the Recurring page now counts the month's posted rows, so a later change to the item no longer orphans the paid mark of a month that was already posted. The calendar feeds read the same derived paid months and are unchanged.
- A Cleared entry in a backup whose date is not a real date (for example `bill|3|5|not-a-date`) stopped the whole posted-row conversion; it is now skipped and the rest convert.

### Known limits
- "Mark both" for transfer legs (#816) is still to come. The migration that deletes the older Cleared entries a posted row already covers (#812, 8.19.2) ships separately.

## [8.19.0] — 2026-12-08

### Added
- **Past Ledger entries no longer change when you edit a bill, income or recurring item (#690, stage 2 of 5, #811).** Marking a Ledger row Cleared now also stores a *posted transaction* for that occurrence: the amount (including an override), the name and category as they were, the day it posted and, for a transfer, which account was on the other side. The Ledger shows that row instead of regenerating the occurrence, so editing a template's amount, due day, weekend rule or account, renaming it, or deleting it changes only what comes next. A day change that would have produced a second row for a month you already posted is matched to the posted one instead. Un-clearing deletes the row and the projected occurrence returns; changing an overridden amount or a posted date on a cleared row updates the row too. Existing Cleared history is converted by a new server job (`posted-backfill`, runs at the first start after the update and re-checks monthly, creating nothing when nothing is missing) and after every import of an older backup; a Cleared entry that matches no occurrence any more (its bill was deleted or its day changed earlier) is reported in the job log and left exactly as it was. A before/after test over a seeded dataset (recurring items, transfers, a 401(k) loan, a bonus, overrides, effective-dated amounts, slip on and off) confirms every account balance, Ledger row and Cash Flow total is identical after the conversion.

### Changed
- A posted row sits at local noon, like a recurring occurrence, so its date cannot fall on the previous day east of UTC.
- A cleared row's "original amount" is now the posted amount: an amount you overrode before clearing no longer shows an *edited* marker once cleared (the amount itself is unchanged).

### Known limits
- *Paid* on the Recurring page is still derived from the Cleared map, so changing a recurring item's day still orphans the paid mark of a month already cleared (the Ledger itself is unaffected). Deriving it from posted rows is tracked in #816 with the "Mark both" transfer action.

## [8.18.2] — 2026-12-07

### Added
- **Foundation for posted Ledger transactions (#690, stage 1 of 5, #810).** A new `posted_transactions` table, `/api/posted-transactions` route and the matching sanitizer, validity rule, audit-log entry, deletion order, backup export and import support. It stores what actually happened for a Ledger occurrence (actual amount, posted date, a name and category snapshot, a transfer group), so a later release can keep past months from changing when a bill's day, amount or weekend rule is edited. **Nothing in the app reads or writes these rows yet, so no balance, report or screen changes.** Backups now carry a `postedTransactions` list (an older backup without it imports as before); an imported row follows its bill, debt or income to the new id, a row whose source is not in the file keeps its history with no link, and re-importing a file skips occurrences that are already posted. A second row for the same occurrence is refused (400) instead of failing with a server error.

## [8.18.1] — 2026-12-06

### Changed
- **Liabilities > Debts: the Add New Debt form is now at the top on desktop**, full width above the debt list, like Accounts and Recurring. It was a narrow sticky column beside the list. It is still a collapsible card, and phones were already stacked this way.

## [8.18.0] — 2026-12-06

### Changed
- **Surplus Analysis now continues from the Ledger, so the two no longer drift apart.** It used the account's stored balance as "current balance" and looked only forward from today, which ignored everything already posted since the stored balance was set, used the planned instead of the overridden amounts, and ignored reconciliation snaps. The card's **Current balance** is now the Ledger's balance at the end of yesterday and its upcoming items carry the Ledger's real amounts (each is the change in the Ledger's running balance), so the chart, the figures and the lowest-balance line match what the Ledger shows. Expect the card's Current balance to change from the stored number to the Ledger's. Pure `surplusWindowFromLedger` in `ledgerStateCore.js`; the card text says it starts from the Ledger.

### Added
- **Documentation of how Surplus Analysis works**: a "Surplus Analysis" section in the in-app guide (`guide.html`) and a full write-up in `docs/architecture/features.md` (inputs, where the numbers come from, the formulas, limits and the invariant that keeps it in step with the Ledger).

## [8.17.1] — 2026-12-06

### Fixed
- **"Debt paid off!" and "Goal complete" dialogs.** Both were built with class names that have no CSS (`modal`, `modal-card`, `modal-title`, `modal-message`), so on a phone they showed as bare text at the bottom of the page. They now use the app's modal classes: a fixed overlay with a centred, styled card, the page behind made inert, and Escape / Keep Active to close.
- **Reconciliation history on phones.** The history table reused the Ledger's phone layout (a grid keyed on the Ledger's own column names), which crushed its cells to a letter per line. Each entry is now a card of labelled lines (Date, Account, Event, Previous → Statement) with full-size Export CSV / Print / Delete buttons.

## [8.17.0] — 2026-12-06

### Added
- **Archive and Restore for incomes.** Each active income card has an **Archive** button for a job change, an ended contract or any pay that has stopped. It opens an inline form asking for the **last paycheck** (defaulting to the most recent payday on or before today) and sets the income's end date to it: past paychecks stay in the Ledger and every report, future ones stop, and the card moves behind **Show ended**. An ended income has a one-click **Restore** that clears the end date. Both offer the usual **Undo**. No new field or migration: this is the existing `endDate` (#679) with a clearer way in, and a background refresh waits while the form is open. The default date comes from `lastPayDateOnOrBefore` (`src/incomeArchive.js`), which uses the one payday generator.

## [8.16.1] — 2026-12-03

### Fixed
- **Hidden Ledger columns stayed visible in the rows.** Hiding the Amount, Balance or Cleared column hid only the header: those row cells carried two `class` attributes, so the browser kept the first and dropped the hidden class. The hidden class now joins the cell's one `class` attribute, so the whole column disappears. (The phone card layout's "Cleared checkbox and Edit date" rule, which keys on the same class, now also behaves when Cleared is hidden.)

## [8.16.0] — 2026-12-03

### Added
- **Lowest projected balance under the Surplus Analysis chart.** A line under the chart always names the lowest projected balance and its date ("Lowest projected balance: $1,000.00 (Dec 20, 2026)", or "(today)" when the current balance is the low) and says which kind of low it is: *Stays above your minimum reserve*, *⚠ Below your minimum reserve of $X* (orange) or *⛔ Overdrawn: below zero* (red), using the same rule as the Ledger's balance colours (`ledgerBalanceState`). The low point on the chart is enlarged and coloured to match.

### Changed
- **The old "Balance dips to … below your minimum reserve" warning box is gone**: the new line covers it, and covers the cases it missed (it only appeared when there was a surplus).
- **The chart's first point is dated today**, not the date of the first projected transaction, so a low that is just the current balance is reported for today.

## [8.15.0] — 2026-12-03

### Added
- **Pay history chart on income cards.** An income that has had at least one amount change (a raise or cut that has already taken effect) gets a **Pay history** disclosure under its change list. Opening it draws a stepped line of the pay over time, from the starting amount through each change to today (or to the end date of an ended income), with a summary such as "From $2,000.00 to $2,400.00 (+$400.00, +20%) since Jan 2, 2025" and the standard screen-reader data table. Scheduled future changes are not charted. The chart is drawn only when the disclosure opens and is destroyed when the Income list re-renders. Pure builder `buildPayHistory` in `src/payHistory.js`; chart in `src/payHistoryChart.js` (loaded with the Income page, not at first paint).

## [8.14.0] — 2026-12-03

### Added
- **Debt link in the Reports calendar.** The debt line in a day's popup has a ↗ button that closes the popup, opens the Debts page and highlights that debt's card, the same jump the Ledger's ↗ button makes. Both now share one helper (`src/recordNavigation.js`, `navigateToRecordCard`).

## [8.13.0] — 2026-12-03

### Added
- **Every other year as a recurring frequency.** The Recurring form's Frequency list gains **Every other year** (stored as `biennial`). A template recurs in its start date's month in the start year and every second year after it (never before the start year), honouring its end date, paused and skipped months and the day-of-month clamp. Migration `1755600000057` widens the `recurring_templates` frequency CHECK; rolling it back turns any `biennial` template into `yearly` first, so those recur every year again. The Year Review counts such a template as half a year's worth of occurrences. Labels in English, Spanish and Polish.

## [8.12.0] — 2026-12-03

### Added
- **Balance history for more accounts.** Checking, Cash, Investment and Other accounts are now history-tracked like Savings (Retirement stays out: its balance is projected). A dated entry is recorded on each balance edit and each saved reconciliation, existing accounts are seeded with a first entry on load, and the account card gets a History button. The Net Worth trend's estimated months use these entries instead of holding the balances flat.
- **Reconciliation feeds the history in visible-only mode.** With *Reconciliation adjusts the balance* off, a saved reconciliation leaves the account balance alone but records the statement balance, dated the statement end date, in the account's history. (With it on, the entry was already recorded.)

### Changed
- **The History window shows Min. payment only where one applies.** For accounts without a minimum payment (everything except Credit Card and Loan) the chart line, table column and change figure are gone; debts, credit cards and loans are unchanged.

## [8.11.2] — 2026-12-03

### Fixed
- **Ledger cards on phones.** On a Cleared row the **Edit date** button was wider than its column and covered the date and the "posted … (due …)" note. The checkbox and button now sit on a line of their own under the row.
- **Spending ranking on phones.** The "vs <month>" badge crushed the category name so it overlapped the amount. The badge now wraps onto a second line under the name and amount.
- **Runaway change percentages.** A category that grew from a few cents showed a six-digit percentage ("840100%"); it now shows ">999%".

## [8.11.1] — 2026-12-02

### Added
- **Ledger balance colours.** A row's running balance turns orange when it is below the account's low balance threshold and red when it is below zero (red wins). An account with no threshold is never orange, and credit card and loan accounts (whose balances are normally negative) are never coloured. Each state also shows a visible "Low" or "Overdrawn" marker, so colour is not the only signal; on phones the marker keeps its emoji and hides the word so the card fits. Display only: no new setting or migration.

## [8.11.0] — 2026-12-01

### Added
- **Posted date for a cleared Ledger row.** Ticking **Cleared** on a single row opens a small "Posted on" prompt (default: the due date, or today for a row that has slipped). The Cleared entry stores an optional `postedDate` (migration `1755600000056`, a nullable `posted_date date` column on `ledger_cleared_transactions`; rolling it back discards the posted dates). The row then moves to its posted date in the Ledger running balance, the Forecast and the overdrawn alerts. The Ledger key stays `type|id|accountId|<scheduled date>`, so amount overrides and the Recurring paid sync are untouched. A Cleared row's date can be edited later, and a note such as "posted Jan 3 (due Jan 1)" shows only when the two dates differ. Bulk clear and clear-all skip the prompt (a slipped row gets today).- **Posted on date in Recurring Mark as paid.** Each occurrence has its own "Posted on" date. Editing an occurrence without naming a date keeps the stored one; clearing the field removes it. A manual-transaction re-key keeps the posted date while it is still within 14 days of the due date.
- **Count overdue Ledger items from today (Settings > Advanced, off by default).** With the `ledgerSlipLateItems` setting on, an uncleared row whose scheduled date is in the past (within 14 days) counts from today and shows an "overdue, due <date>" badge. It never applies to interest, reconciliation or rollover rows, and it applies to income, bills, transfer legs and 401(k) loan rows. It is derived on every render and never saved.

### Changed
- **Month membership stays by due date.** Monthly interest, the Reports calendar and the cash-flow daily chart keep using the due month; the Ledger running balance, the Forecast and the overdrawn alerts follow the effective (posted or slipped) date. Bill-due notifications and the calendar feed (`.ics`) keep the scheduled date.
- **Reconciliation statement ranges.** The generation window widens by one month each side, rows are filtered by their effective local day (this also fixes a one-day shift east of UTC) and de-duplicated by `transactionId`.
- **First-paint budget raised to 1000 KB** for the new Ledger modules.

## [8.10.4] — 2026-12-01

### Fixed
- **Warm loads revalidate nothing that is precached; now guarded by a test (#756, PERF-01).** The audit read `nginx.conf`'s `no-cache` and the network-first worker and concluded every load sent about 127 conditional requests, but since #524 the service worker serves every precached module, stylesheet and icon cache-first from the versioned cache. Only the document, `/api/` and `/auth/` go to the network. `tests/features/test_pwa.py::test_warm_reload_serves_every_precached_module_from_the_service_worker` counts the requests that reach the network on a warm reload (it fails if the cache-first rule is turned off). Brotli is not available in the stock `nginx:alpine` image (it needs a custom build) and is not planned.

## [8.10.3] — 2026-12-01

### Fixed
- **The server now shuts down gracefully (#752, OTH-01).** Node ran as PID 1 with no signal handlers, so `docker stop` waited its 10 s grace period and then killed the server, cutting in-flight requests (a long `POST /api/import` among them) and never closing the database pool. `server/src/shutdown.js` handles `SIGTERM` and `SIGINT` once: it stops the job scheduler, stops accepting connections and lets in-flight requests finish, ends the pool and exits 0. A 25 s hard timer exits 1 if that takes longer, and the server service's `stop_grace_period` is 30 s so the server leaves before Docker's kill. Restarts are no longer 10 s slower.
- **The hourly job prunes `password_reset_tokens` and `known_devices` (#753, DB-01).** Reset tokens that expired more than a day ago are deleted, and so are known devices not seen for 180 days (an account whose every device aged out remembers its next sign-in silently, as a first device, with no email).

## [8.10.2] — 2026-11-30

### Added
- **Run CI locally (#767).** `tools/ci-local.sh` (`tools/ci-local.ps1` on Windows) runs the jobs of `.github/workflows/ci.yml` in containers, each on its own isolated stack (own compose project, network and volume, no published ports), so it never touches the stack you develop against and removes everything it created on exit. It reads the workflow itself, so there is no second list of shards to keep in step (guard tests fail when CI changes in a way the runner cannot follow). Options: `--list`, `--quick`, `--job NAME`, `--jobs N`, `--keep`, `--logs`, `--dry-run`. Lighthouse is part of the default run; it runs alone and last and retries once on a borderline performance score. See `docs/architecture/testing.md`.

### Changed
- `tests/integration/test_smoke.py` reads `TEST_BASE_URL` and `tests/postgres/test_postgres_notifications.py` reads `MAILPIT_URL` instead of hardcoding `localhost` (defaults unchanged), so the tests can run against a stack that publishes no host port.

## [8.10.1] — 2026-11-30

### Fixed
- **Plan calendar and 401(k) loans.** The Strategy calendar now shows a 401(k) loan's deductions on each payday of its income, with the loan's name and a "401(k) loan" label, the same dates and amounts as the Ledger, instead of one payment on day 1 of the month. Other debts are unchanged.
- **Server guard on retyping a 401(k) with a loan.** The server now refuses (400, with a plain message) a change of an account's type or retirement subtype away from 401(k) while a 401(k) loan borrows from it, so a second open tab cannot orphan the loan.
- **Payoff date from the top edit form.** Zeroing a 401(k) loan's balance in the top edit form now records its payoff date (and raising the balance clears it), the same as Update Balance and the inline Save.

## [8.10.0] — 2026-11-30

### Added
- **401(k) loans (#769).** A new **401(k) loan** debt type for a loan from your own 401(k), repaid by payroll deduction. The Add Debt form takes the 401(k) account, the income it is deducted from, the number of paychecks and an optional payment override, and shows the calculated payment (level amortization over weekly, biweekly, semimonthly or monthly pay), the first and last payment dates and the total interest as you type. The debt card shows the per-paycheck payment, paychecks left, last payment and the linked 401(k) and income, with a Fix button for a missing or ended income. After saving, an optional prompt offers to raise the income by the deduction (grossed up for withholding) so take-home pay stays right.
- **Per-payday deductions.** Each payday of the loan's income posts one deduction in the Ledger, the calendar feed (.ics), the forecast and the Reports cash flow; a three-payday month shows three. Net worth is unchanged by the loan: it is left out of total debt, and the deductions are added back to assets.
- **Ranking setting.** Settings > Advanced > **401(k) loan ranking** chooses how the Avalanche strategy ranks a loan: by its **effective cost** (the 401(k)'s expected return, the default) or by its stated rate. The Plan summary labels the basis and the Plan total shows **Includes 401(k) loan: $X**.
- **Home Purchase and Health.** The loan's monthly equivalent counts in the debt-to-income ratio (Health, People and Home Purchase), in the monthly minimums and in the debt-free date.

### Changed
- **Import order.** A backup now creates incomes before debts so a loan's income link can be remapped; a loan whose account or income cannot be resolved imports as a plain credit card with a warning instead of failing.
- **Deleting an account that a 401(k) loan uses is blocked** (the server answers 409 with a plain message, and the Accounts page explains it before asking). Retyping such a 401(k) or giving it an owner that does not match the loan's income is refused, and an allowed owner change is carried to the loan.
- **Deleting a person** now checks that no 401(k) loan would become invalid before changing anything, and saves non-loan debts and accounts, then incomes, then loans last (so a loan is checked against the saved account and income); an archived loan counts too.
- **A 401(k) loan entered after its start date starts from the schedule.** The new debt's balance is what the schedule still leaves today (the paychecks already made are taken off), so the plan's payoff date, the debt-free date and the card's last payment agree; the amount borrowed stays the principal. An optional **Current balance** field overrides it; leave it empty to use the calculated balance.
- **A loan you paid off early (balance 0) stops counting.** Its installment leaves the monthly minimums, the debt-to-income ratios, the cash flow and the plan, and it never warns; only its later deductions stop, so past months in the Ledger, Reports and balances (and Cleared marks) stay as they were. The payoff day is stored on the loan (`paid_off_on`), so renaming, editing, archiving or unarchiving a paid-off loan never restores deductions; a paid-off loan from an older backup with no stored day keeps its whole schedule.
- **Health net worth matches Reports.** The live net worth and the debt-to-asset ratio add the loan's deductions back like the Reports snapshot does, so a loan changes neither.
- **Deleting an income a loan is repaid from can be undone with the loan relinked**, and changing the person of an income a loan uses is blocked (the server refuses it too).
- **The inline loan editor's inputs are labelled** for screen readers, and the payment hint is linked to its field.
- **First-paint budget raised from 800 to 850 KB** (`tests/unit/firstPaintModules.test.js`); the loan maths lives in modules the Health page already loads.

### Notes
- **Redeploy:** restart the server so migration `1755600000055` runs. It adds five nullable columns (`retirement_account_id`, `income_id`, `loan_payments`, `paycheck_payment`, `paid_off_on`) to `debts` and changes no existing data. Rolling it back discards loan terms and leaves each loan as a plain credit card.
- `sw.js` `PRECACHE_URLS` gains `retirementLoan.js`, `loanEngineInput.js` and `retirementLoanForm.js`.

## [8.9.2] — 2026-11-29

### Added
- **Account names in the People page's Accounts (N) drop-down are links.** Each name opens the Accounts page and scrolls to that account's card, like the income and liability links below it (account cards now carry an `account-card-<id>` anchor). If the Accounts page is not showing that account (hidden archived accounts, or the type filter, search or sort leaves it out), the link just opens the Accounts page. (#773)

### Fixed
- **People page drop-downs on phones.** The Accounts (N) summary had lost its open/close marker and ran into the linked income and debts summary; each drop-down now shows its own marker and has a 44px tap target. (#773)

## [8.9.1] — 2026-11-29

### Added
- **The People page shows balances by account type.** Each person's single Account Balances tile is now joined by one tile per account type they own a share of (Checking, Savings, Cash, Investment, Retirement, Credit Card, Loan, Other), and the per-type tiles add up to the Account Balances total. The Unassigned card has the same breakdown. A collapsed **Accounts (N)** drop-down below the tiles lists each account with its type, the person's share and their share of the balance (archived accounts are labelled; they were already included in the totals). (#771)

## [8.9.0] — 2026-11-29

### Added
- **Accounts can have owners.** The Add Account form and the inline editor have an Owner(s) control (any account type except Retirement) with the same equal-or-percentage split as shared debts. A Retirement account has exactly one owner. An account with no owner stays valid and shows a prompt on Retirement cards asking you to choose one.
- **A 401(k) can be linked to its income.** In the editor of a 401(k) account, an **Employer plan income** select lists the owner's incomes (all incomes while the account has no owner) and stores the link on the income (`incomes.retirementAccountId`), so one income feeds at most one 401(k). If you change the owner so the linked income no longer matches, the editor says so, and saving unlinks it. The server refuses a link to a non-401(k) account or to one owned by someone else.
- **The People page attributes account balances.** Each person who owns an account gets an Account Balances tile (their share, using the same balance as the Accounts page and Net Worth), and an **Unassigned** card holds accounts with no owner so the figures still add up to the total.
- Tests: `tests/features/test_account_ownership.py`, `tests/features/test_people_accounts.py`, `tests/unit/accountOwnership.test.js`, `server/test/accountOwners.test.js`, new owner cases in the import and sanitizer suites.

### Changed
- **Deleting a person now offers replacement owners for accounts too**, and asks for confirmation before changing anything. Debts and accounts are updated first and incomes after, and a 401(k) link that the change would invalidate is cleared. A failed update reloads from the server and stops.
- **Importing a backup creates people first, then accounts, then incomes** (it used to create accounts before people), so account owners and 401(k) links remap on restore and merge. An old backup without owners imports unchanged; an income whose 401(k) link cannot be resolved is imported unlinked with a warning rather than rejected.
- `createCrudResource` accepts an optional `validateRecord` hook, called after the foreign-key checks on create, bulk import and PATCH (used by incomes for the 401(k) link).

### Fixed
- The People page's Account Balances and Unassigned tiles no longer overflow the card at 320px with large text: at 480px and narrower the label and value wrap and the tile wraps.

### Deploy
- Redeploy with `docker compose up -d`: the server runs migration `1755600000054` (adds `accounts.person_ids`, `accounts.ownership_split` and `incomes.retirement_account_id`, with indexes) on startup. Existing accounts and incomes are untouched (no owner, no link). Rolling the migration back discards the owners and links.

## [8.8.10] — 2026-11-29

### Security
- **Sign-in is throttled per account, and the authenticated API has a per-user budget (#759, audit SEC-03).** Until now brute-force limits were in memory and per address: a restart cleared them and an account guessed from many addresses had no limit. Now the 5th failed sign-in in a row on one email makes that account refuse sign-in (even with the right password) for 1, 2, 4, 8 and then at most 15 minutes, answered `429` with `Retry-After` (the sign-in screen already shows the minutes). The count is in Postgres (new `login_throttle` table, migration 053), so a restart does not clear it. An unknown email is counted the same way, so the answer never reveals which accounts exist, and the table stores only a hash of the address. There is no hard lockout, so nobody can keep the owner out for more than 15 minutes at a time. A successful sign-in, a password reset (email link or `scripts/reset-password.js`) or a quiet hour clears it, and the hourly prune job removes idle rows. The per-address limiter stays.
- **`/api` allows 600 requests a minute per user** (`API_RATE_LIMIT_PER_MINUTE`, shared by a user's sessions and read-only API tokens), so a runaway script or a leaked token cannot saturate the database connection pool. Normal use is far below it. Past it the server answers `429` with `Retry-After`. Unauthenticated requests never spend anyone's budget.

### Changed
- `scripts/reset-password.js` also lifts an account's sign-in throttle. The lockout troubleshooting in DEPLOYMENT.md and `server/README.md` now explains the two limits (a restart clears only the per-address one).
- CI's start-stack sets `API_RATE_LIMIT_PER_MINUTE=1000000` (a Playwright shard is one user making thousands of requests); a local test stack should do the same (`docs/architecture/testing.md`). Redeploy runs migration 053 on startup; no data change.

### Added
- Server tests: `loginThrottle.test.js` (delay schedule, per-account and across-address behaviour, restart survival, escalation and cap, unknown addresses, reset, pruning, migration) and `apiRateLimit.test.js` (budget, per user, token sharing, unauthenticated requests, outside `/api`, setting parsing); a reset-script case in `loginRecovery.test.js`; a guard that CI's stack raises the limit.

## [8.8.9] — 2026-11-29

### Security
- **The Content Security Policy trusts no Google origin unless analytics is on (#758, audit SEC-02).** `index.html` and every nginx CSP header used to allow `googletagmanager.com` and `google-analytics.com` unconditionally, though Google Analytics is off by default. The shipped meta tag and `nginx.conf` now name neither host. When `GA_MEASUREMENT_ID` is set to a valid id, the container's startup script (`docker-entrypoint.d/40-ga-env-config.sh`) writes `/tmp/csp-ga.conf`, nginx adds the two hosts to the header's `script-src` and `connect-src`, and `/index.html` rewrites its meta tag to match (`sub_filter`). An invalid id adds nothing. Without GA there is no change to behaviour; with GA the policy is the same as before. Non-Docker hosting that hand-writes `env-config.js` must now add the two hosts to its own CSP (DEPLOYMENT.md says how).

### Added
- `tests/security/test_csp_ga_hosts.py` (static wiring, simulated GA-on and GA-off policies for the header and the meta tag, live stack), new CSP-include cases in `tests/features/test_env_config_script.py`, and `tools/check-csp-ga.sh`, which runs the real image with GA off, on and invalid (CI's `docker-build` job).

### Changed
- The CSP allow-list test no longer permits the Google origins in `index.html`.

## [8.8.8] — 2026-11-29

### Security
- **The `server` and `postgres` containers are hardened like nginx (#757, audit SEC-01).** Both now run with `no-new-privileges` and `cap_drop: ALL`. Postgres gets back only the five capabilities its entrypoint needs to prepare the data directory and drop to the `postgres` user (`CHOWN`, `SETUID`, `SETGID`, `FOWNER`, `DAC_OVERRIDE`). The `server` keeps none, runs with a read-only root filesystem, and gets a `/tmp` tmpfs. A code-execution bug in the API now has no capabilities and nowhere to write. Verified on a fresh volume (migrations, health, a backup dump and a Postgres restart). Redeploy with `docker compose up -d` to recreate the containers; no data change.

### Added
- `tests/security/test_compose_hardening.py` pins the hardening (and that Postgres stays writable and no service gains a dangerous capability).

## [8.8.7] — 2026-11-29

### Fixed
- **Archived and paused cards are readable (#754).** Archived accounts and sinking funds and paused or archived recurring items no longer dim the whole card with `opacity`, which pushed their text below the 4.5:1 contrast minimum. They keep a dashed border, a muted heading and a text badge instead; sinking funds gain an "Archived" badge (English, Spanish, Polish). Hovering a Restore or Resume button keeps its label readable. Thanks to @dansonofbass for the fix.

### Changed
- Test strength: the contrast helper now composites opaque badge backgrounds and every ancestor's `opacity`, so a dimmed card can no longer hide behind an opaque badge, and a regression test covers each inactive card state in both themes and at phone width.

## [8.8.6] — 2026-11-26

### Fixed
- **Change history reads as sentences, not keys (#749).** A Cleared mark or amount override now shows the bill, date and account (for example "Maurices · Nov 22, 2026 · Checking") instead of `debt|15|7|2026-11-22`; settings show a readable label instead of `ledgerHiddenColumns`; net worth snapshots show their date. The name comes from the loaded record, then from the name stored in the audit row, so a deleted record still reads well. Bookkeeping fields (`updatedAt`, `rowVersion`) and the derived `paidMonths` cache no longer appear in a change, field names are shown as words, and a changed list says "added …" / "removed …" instead of printing both whole lists.

## [8.8.5] — 2026-11-26

### Fixed
- **Opening one header popover closes the other (#747).** The notifications panel and the account menu could both be open at once (each trigger stops the click, so the other never saw an outside click). Opening either now closes the other, and Back or Escape then closes whichever is open, returning focus to its button.
- **Settings addresses keep other query parameters (#747).** Opening, moving inside or closing Settings, and the router's own address clean-ups (a legacy `?page=` link, an unknown path), now rewrite only `?settings` / `?page`; other parameters stay (a password-reset `?reset_token` is deliberately never carried into a Settings address). A repeated `?settings=a&settings=b` is cleaned up to one.
- **A page that fails to render no longer leaves the router out of step (#747).** When the render during Back, Forward or boot throws, the address is still canonicalised, a pending Settings page is flushed and the last address is recorded (the error still propagates).
- **An Escape handler that navigates can no longer break Back (#747).** If a dialog's own Escape handling switches page, the router keeps that navigation instead of running a `history.go` undo against an entry the navigation truncated.

### Changed
- Test strength: opening the popover from the keyboard now proves focus returns to its button after Back; the near-tautological `initRouter` Jest test is gone.

## [8.8.4] — 2026-11-26

### Fixed
- **Back and Forward over a dialog no longer leave or drop history entries (#734).** Every history entry now carries an index, so Back or Forward landing over an open dialog or inline edit is undone with a single `history.go` instead of pushing the address again; the entries ahead of you survive and a multi-step Back (Android's long-press Back menu) returns to where you started.
- **Back closes the account menu and the notifications panel.** Both count as overlays: Escape closes them too and returns focus to the button that opened them.
- **The More sheet yields to a dialog above it.** One Escape (or Back) closes the dialog, then the next closes the sheet.
- **Settings reached by Forward closes cleanly, and closing it after a refresh never reloads the app.** Closing steps back only when the entry before Settings belongs to the current page load; otherwise it replaces the address in place.
- **A page that fails to render still updates the address**, so the address always matches the page you switched to.
- **On wide screens the Settings address names the page shown** (a bare or unknown `?settings`, or resizing between narrow and wide, rewrites it).
- **In the high-contrast theme the active phone tab has its own indicator** (a yellow bar), so it no longer relies on colour alone.

### Removed
- The old hamburger menu code (`#navToggle`) and two dead edit handlers.

## [8.8.3] — 2026-11-26

### Fixed
- **The Retirement page no longer scrolls sideways on phones (#732).** A visually hidden label inside a scrolling table had no positioned ancestor, so it sat at the table's far right edge and widened the whole page by 18 px at 360 px. Table wrappers now contain it (this fixes the same leak in every table).
- **Income, People and Spending fit at 320 px and at large text sizes.** Edit and Delete buttons wrap beneath the details instead of spilling out of the card, the Income Trend controls and Spending pie shrink to the page, and the debts layout, calendar and ranked list no longer grow past it at 150–200% text (Android's largest font setting).
- **Checkboxes are 24 px** (inside their 44 px tap areas), so they also pass a strict size check.

## [8.8.2] — 2026-11-26

### Fixed
- **Charts on Reports and Retirement stay inside their card (#738).** At phone width a chart card was 338 px wide in a 310 px panel, so its right edge was cut off; a chart with no data yet also kept the browser's default 300 px canvas. Both now fit.
- **Dialog close buttons are easy to hit (#739).** The × in dialogs was 12–14 px wide; the tappable area is now 44 × 44 px on phones and touch screens (the glyph looks the same).
- **Health links and the budget gear are 44 px tall (#740)**, up from 16 px for the "Manage debts →" style links and 23 px wide for the gear.
- **Checkboxes have real tap targets (#741).** The Income YoY toggle, the debt row selector and the Retirement catch-up toggle were 13–16 px; each now has a 44 px tap area around a 22 px box.
- **The Keyboard Shortcuts dialog no longer opens scrolled to the bottom on phones.** Focus went to its Done button, which scrolled the dialog and carried the close button out of view; focus now lands without scrolling.
- **The header title no longer runs under the toolbar (#742).** On phones the header is a two-column grid: the toolbar takes what it needs (buttons 36 px wide at 480 px and narrower, still 44 px tall; the Saving dot is smaller) and the title takes the rest, reading in full at 390 px and above; below 380 px the logo mark steps aside so the name still fits.

### Changed
- **The page now extends under the system bars (#743).** `viewport-fit=cover` lets the tab bar reach the bottom edge instead of floating above the gesture area, with padding for the home indicator and gesture bar. Where the browser draws under the status bar the blue header runs under it, the full-screen Settings panel clears both bars, and a landscape phone's notch gets side padding; the footer also has a little more room above the tab bar. Browsers that report no insets look the same as before.

## [8.8.1] — 2026-11-26

### Fixed
- **The account menu and the notifications panel open over the Reports tabs, not under them.** On phones the Reports tab strip drew across the menu, cutting through Settings and Sign Out. The header toolbar now stacks above that strip (it still sits below the phone tab bar and every dialog).

## [8.8.0] — 2026-11-26

### Added
- **A bottom tab bar on phones (#731).** At 768 px and narrower the hamburger menu is replaced by a bar with Health, Ledger, Plan, Reports and More. The current page is marked (`aria-current="page"`), and More is current on any page that lives in its sheet. The bar hides while a field that brings up the on-screen keyboard has focus, so it never rides above the keyboard (a menu or date picker leaves it in place); page content and the fixed bottom UI (undo toast, banners) clear it, including the device safe area. Desktop navigation is unchanged.
- **A More sheet.** More opens a sheet with the remaining pages in the same Overview, Manage and Analyze groups as the desktop menu (Accounts, Income, People; Liabilities, Recurring, Savings; Reconcile, Retirement). It is built from the desktop nav markup, so the two never drift apart, makes the page behind it inert, traps focus, and closes on Escape, a tap outside, Back, growing the window past the phone width, or the sign-in screen appearing.

### Changed
- **Back closes what is open first (#734).** With a dialog open, Back closes it instead of leaving the page, and the address stays as it was. A Shortcuts or What's New dialog opened over Settings closes alone, leaving Settings; a second Back closes Settings. With an inline edit open (account, income, bonus, expense, person, recurring, debt), Back cancels it exactly as its Cancel button does. The sign-in and server-unreachable screens are never closed by Back. Overlays add no history entries.

### Fixed
- **The command palette closes Settings before switching pages**, so choosing a page while Settings is open no longer leaves Settings on top or a stale Settings address.

## [8.7.0] — 2026-11-25

### Added
- **Every page has its own address, so Back, Forward, refresh and bookmarks work (#730).** Health is `/`, Plan is `/plan`, and the rest are `/accounts`, `/liabilities`, `/income`, `/savings`, `/reports`, `/ledger`, `/recurring`, `/reconcile`, `/retirement`, `/people` and `/notifications`. Liabilities, Savings and Reports add their sub-tab (`/liabilities/expenses`, `/savings/home`, `/reports/networth`). Clicking a page or sub-tab adds a history entry (clicking the one you are already on adds none); Back and Forward move between them, a refresh stays on the page, and a deep link opens straight to it, including after signing in. The route table is the pure `src/router.js`, which `ui.js` calls from `switchPage` and the sub-tab functions.
- **Settings has an address too.** Opening Settings adds `?settings=<page>` (for example `/ledger?settings=notifications`); moving between Settings pages replaces it, and closing Settings steps back over the entry that opening added. A refreshed or bookmarked `?settings=` address opens Settings and closing it never leaves the app. Back closes Settings.
- **Offline deep links.** The service worker answers an offline navigation to any page address with the cached app shell, so `/reports/spending` opens offline as `/` does.

### Changed
- **`index.html` has `<base href="/">`** so relative asset paths keep working under `/liabilities/expenses`. A delegated handler in `src/ui.js` keeps in-page `#id` anchors (skip links and similar) on the current path.
- **Old `/?page=<name>` links still work.** They are rewritten in place to the new address; the PWA manifest shortcuts use the path addresses. The Ledger search term and filters never go into the address.

## [8.6.0] — 2026-11-24

### Changed
- **The app uses more of a large monitor (#363).** The page card was capped at 1200px wide; it is now 80% of the window on large screens (`max-width: clamp(1200px, 80vw, 2200px)`): a 1920px window gets 1536px, 2560px gets 2048px, and ultra-wide monitors stop at 2200px so rows stay readable. Laptops (windows under about 1500px) and phones look exactly as before.
- **Dialogs that hold lists or long text are wider on a desktop.** Add Transaction (with split rows), the Spending and account breakdown drill-downs, the calendar day list, Keyboard Shortcuts and What's New go from 460px to 680px; Balance History from 720px to 960px; Settings from 900px to 1080px. Confirmations, alerts and short forms keep their narrow column, and every dialog still fits a phone.

## [8.5.1] — 2026-11-24

### Changed
- **The landing page paints with 46 modules instead of 102 (#713).** Health, the page every session opens on, needs about 40 of the app's modules. The page renderers, forms, modals, live refresh and the notifications bell now sit behind one dynamic import (`src/appFeatures.js`) that boot starts right after Health paints, so they no longer queue ahead of it. A click in the short window before that import lands waits for it and then runs. Behaviour is otherwise unchanged; `computeRecurringCashFlowForMonth` moved to `src/recurringCashFlow.js` so Health no longer imports the Recurring page.

## [8.5.0] — 2026-11-24

### Added
- **Category budgets can roll over from month to month (#687).** Each category budget (fixed or derived) has an optional rollover on Liabilities → Expenses → Category Budgets: **Roll over both ways** adds what you did not spend to next month and subtracts what you overspent, **Roll over overspending only** carries only the overspend (unspent money does not build up). Turning it on starts it this month (the start month is editable); the carry begins at zero in the start month and looks back at most 120 months. The row shows "Carried: X · Available: Y" for the current month, and Reports → Variance → Budget vs. Actual shows the carried amount under rollover rows and compares actual with budget plus carried (difference, % used and the over flag use the available amount). With rollover off, nothing changes. The carry rule is the pure `src/budgetRollover.js` (shared with the server's sanitizer); `app.budgetCategories` entries gain optional `rollover` and `rolloverStart` (stored in the existing plan-settings JSON, no migration). A backup with an invalid rollover mode or start month imports the budget without the rollover and reports a warning.

## [8.4.1] — 2026-11-24

### Fixed
- **The Calendar Feed dialog is translated (#720).** Its title, description, "Download .ics file", the live-subscription section, the Generate / Copy / Regenerate buttons (and their "Generating…", "Copied!" and "Regenerating…" states), the URL warning and the Close button's accessible name were English in Spanish and Polish. They now come from `calendarFeed.*` locale keys, and the render guard scans `#calendarFeedModal` (`calendar-feed-modal`, also with a subscription link shown).

## [8.4.0] — 2026-11-24

### Changed
- **Importing a backup is one request, and all-or-nothing (#529).** Replace and merge used to send one request per record from the browser (the audit's 432 KB sample took 1,881 requests and 6.7 s) and undid a failure by wiping and re-posting a client-side copy, a rollback that could itself fail half-way. The browser now sends the whole backup to the new `POST /api/import`, and the server imports it in a single database transaction: a record the server rejects answers 400 with the collection and index, and nothing changes (the change log gets no rows from a failed import either). The algorithm moved, unchanged in behaviour, to the pure `src/importCore.js`, shared by the server and the Jest tests; the per-record routes are untouched and now share their insert, upsert, delete-all and plan-settings code with the import. Two imports for one account run one after the other.
- **Self-hosters with their own reverse proxy:** `POST /api/import` accepts bodies up to 25 MB (the rest of the API stays at 1 MB). The bundled nginx has a matching `location = /api/import` with a 120 s read timeout; a proxy in front of it needs the same limit (see DEPLOYMENT.md).

## [8.3.0] — 2026-11-24

### Added
- **Split a manual transaction across several categories (#688).** A store receipt (groceries, household, a gift) or a deposit made of parts can now be one Ledger transaction with several categories. In the Add/Edit Transaction dialog, choose "Split across categories", add a category, amount and optional memo for each part, and the "Remaining to allocate" line must reach zero before you can save. The Ledger still shows one row (one Cleared checkbox, one balance effect) with a "Split (n)" badge listing the categories; filtering or searching the Ledger by a category finds the transaction when any split has it. Spending, Budget vs. Actual, the Cash Flow and Money Flow category breakdowns and Year in review attribute each part to its own category, for outflows and inflows alike.
- Ledger CSV export keeps one row per transaction; a split transaction's Category cell lists its categories joined with "; ".

### Server
- New optional `splits` field (`[{ category, amount, memo? }]`, `jsonb`, migration `1755600000052`) on `manual_transactions`. Split amounts carry the same sign as the transaction amount, there are 2 to 20 of them, and they must add up to the amount exactly (compared in whole cents). This lives in `isValidManualTransaction` (`sanitizers.js`), so both the route (400) and import (record rejected) enforce it. The new pure `src/manualSplits.js` (`expandManualSplits`) is the one way to read a manual transaction's categories; `sanitizeManualSplits` is Stryker-scoped.

## [8.2.1] — 2026-11-24

### Changed
- **One calendar builder for the download and the subscription feed (#526).** The `.ics` text helpers, event selection and titles lived in two copies (`src/calendarFeed.js` and `server/src/calendarGenerator.js`). They are now one pure module, `src/calendarCore.js`, so the downloaded file and the webcal feed are built by the same code and a server test checks they are byte-identical. Two small differences between the copies were settled: the webcal feed now also hides archived recurring templates (as the download already did), and a debt's typed next-payment date is now used by the feed (as the download intended) and written as a valid `YYYYMMDD` date in the matching month.

### Fixed
- **The account menu works from the keyboard (#494).** Enter, Space or the Down arrow on the Account button opens the menu onto its first item (Up arrow: the last). Arrow keys move between items and wrap, Home and End jump, Escape closes it and returns focus to the button, and Tab closes it.

## [8.2.0] — 2026-11-24

### Changed
- **In-progress reconciliations follow you to other devices (#587).** A saved, unfinished reconciliation (#343) used to live only in the browser that started it. It's now stored on the server (`plan_settings.recon_drafts`, migration `1755600000051`), so you can start reviewing a statement on one device and resume it on another. Discarding or completing it clears it everywhere. Drafts are not part of the JSON backup: a replace import or Clear All Data empties them, and a merge import keeps them.
- **The Ledger's hidden columns follow you too (#587).** The column choice is now the `ledgerHiddenColumns` setting (at least one column stays visible), also included in the Settings-only export. It was previously kept per browser.
- **One-time move of the old browser copies.** The first time the Reconcile dialog or the Ledger needs them, the old `debtTrackerReconInProgress` and `ledgerHiddenColumns` browser keys are moved to the server and removed. A value the server already has wins. Nothing writes either key again, and the browser-storage allowlist now permits only reading and removing them.

### Fixed
- Saving, discarding and completing a draft in quick succession could leave an older draft on the server, because the PATCHes were unordered. Draft saves now run one after another, and each sends the current map.

### Server
- `PATCH /api/plan-settings` accepts `reconDrafts`, sanitized by the new `sanitizeReconDrafts`/`sanitizeReconDraft` (`sanitizers.js`, Stryker-scoped). Keys must be positive integer account ids; values are objects. The caps are 50 accounts, 2000 cleared keys per draft and 200 characters per key. Non-object input clears the map. These PATCHes write no change-log row.
- The settings route accepts `ledgerHiddenColumns` only when it is `''` or a duplicate-free subset of the Ledger's six columns that leaves at least one visible (`isValidLedgerHiddenColumns`, `settingsSchema.js`).

## [8.1.0] — 2026-11-24

### Added
- **Command palette record search (#686).** While typing, the palette lists the accounts, debts, incomes, recurring templates, emergency and sinking funds, and people whose names match, after the matching commands. Each type gets a heading, and each record shows its type and the amount its card shows. Matching ignores case and accents and ranks name prefixes first; at most five per type. Archived records and ended incomes are not listed (they sit behind a "show" toggle). Enter opens the record's page and sub-tab, opens the list page that holds it (#330 pagination), clears Debt or Recurring filters that would hide it, scrolls its card into view, highlights it for two seconds and focuses its Edit button. Nothing new is stored.
- The pure `src/paletteSearch.js` (`foldForSearch`, `matchRank`, `matchRecords`; Stryker-scoped) and `pageContaining` in `src/pagination.js`.

### Changed
- **The command palette is translated (part of #505).** Commands, hints, the placeholder, the footer and the dialog, input and list labels use `t()`/`data-i18n` in en/es/pl, and commands are rebuilt each time the palette opens so they follow the locale. Command matching ignores accents too. The render guard scans the palette (`command-palette`, `command-palette-empty-result`).

## [8.0.1] — 2026-11-24

### Fixed
- **Account menu in Spanish and Polish (#498).** Its items (What's New, Calendar Feed, Backup & Restore, Settings, Keyboard Shortcuts, Sign Out), the menu button's label and the Reports Calendar toolbar shortcut were English in every locale. The i18n render guard now scans the whole header toolbar with the menu open (`header-account-menu`); the signed-in email is marked `translate="no"`.
- **Tab title and Health sparkline (#517).** `document.title` follows the locale. The Health surplus sparkline's screen-reader table headers and its canvas label are translated. In Spanish and Polish, the Help button's tooltip says the guide is English-only; the guide itself stays English.
- **Spanish wording (#514).** Sinking funds are "fondos de previsión" everywhere (the legacy-data import and skipped-import messages said "fondos de ahorro programado"), and the legacy-data download button says "copia de seguridad JSON".

### Documentation
- **Encryption at rest (#583).** `server/README.md` explains why the app doesn't encrypt columns and recommends encrypted volumes for the database and backups, plus encrypting backups before they leave the host.
- **Database time zone (#472).** DEPLOYMENT.md asks for a UTC database and explains when migration `1755600000031`'s `debts.updated_at` cast is exact. A new server test (`migration031Timezone.test.js`) checks the cast in five time zones, shows the one-day shift when the zone changed in between, and checks that the bundled Postgres runs in UTC.

## [8.0.0] — 2026-11-24

### BREAKING
- **Credentials are environment variables, not Docker secret files.** The database password is `POSTGRES_PASSWORD` and the SMTP password is `SMTP_PASSWORD`, set in the root `.env`, as Portainer stack variables or in the shell. `secrets/postgres_password.txt` and `secrets/smtp_password.txt` are no longer read, and compose defines no secrets. Compose refuses to start without `POSTGRES_PASSWORD`, with a message naming it.

### Upgrade
Do this before pulling 8.0.0 and restarting. DEPLOYMENT.md, "Upgrading to 8.0.0", has the same steps.
1. **Set `POSTGRES_PASSWORD` to the current database password**, the contents of `secrets/postgres_password.txt`. Postgres stores the password in its data volume when the volume is created, so a different value locks the server out. From the deployment directory: `printf "POSTGRES_PASSWORD='%s'\n" "$(tr -d '\r\n' < secrets/postgres_password.txt)" >> .env && chmod 600 .env`. On Portainer, add it as a stack variable and remove `POSTGRES_SECRET_FILE`. To change the password instead, run `ALTER ROLE` first (DEPLOYMENT.md, "Changing the database password").
2. **If you send email, set `SMTP_PASSWORD`** with the other `SMTP_*` values. Rotating it is a good idea. Without email, skip this step.
3. **Remove the old secret files** once the stack runs on 8.0.0:
   - Linux or macOS: `rm -f secrets/postgres_password.txt secrets/smtp_password.txt`
   - Windows PowerShell: `Remove-Item secrets\postgres_password.txt, secrets\smtp_password.txt -ErrorAction SilentlyContinue`
   - Portainer: delete both from the host secrets folder you created during setup (for example `/opt/myfinances/secrets/`).
4. **Remove `POSTGRES_SECRET_FILE` and `SMTP_SECRET_FILE`** from `.env` or the stack variables if you set them; nothing reads them now.
5. Run `docker compose up -d`, or redeploy the stack.

In `.env`, single-quote a value with `$`, `#` or spaces; a value containing a single quote has to be a stack or shell variable. `.env` now holds credentials: keep it private and in your host backups. Don't re-run `setup.sh`/`setup.ps1` on an existing deployment: they reopen registration and try to create a user.

### Changed
- `server/docker-entrypoint.sh` builds `DATABASE_URL` from `POSTGRES_PASSWORD`, percent-encoded so `@`, `:`, `/` and spaces are safe and with a trailing CR/LF dropped. An explicit `DATABASE_URL` still wins, and without either the server exits with an error naming `POSTGRES_PASSWORD`. It no longer reads `/run/secrets/*`, and warns when a mail-server user is set without `SMTP_PASSWORD`.
- The backup service passes `POSTGRES_PASSWORD` to `pg_dump`; busybox `crond` hands the container's environment to each scheduled run. The documented restore command uses it too.
- `setup.sh`/`setup.ps1` generate `POSTGRES_PASSWORD` into `.env` and write `SMTP_PASSWORD='...'` there (`setup.sh` restricts `.env` to its owner). Declining email writes an empty `SMTP_HOST=`, so later runs don't ask again. Their closing message no longer mentions the storage selector removed in 7.0.0.
- `secrets/postgres_password.txt.example` and `secrets/smtp_password.txt.example` are removed. `.gitignore` still excludes `secrets/*.txt`, so a leftover file can't be committed.
- CI writes `POSTGRES_PASSWORD` to `.env` instead of creating secret files.

### Tests
- `tests/features/test_credentials_env.py` (shard K, 21 cases):
  - compose requires `POSTGRES_PASSWORD` for postgres, server and backup, passes `SMTP_PASSWORD` to the server, and defines no secrets
  - the entrypoint builds an encoded `DATABASE_URL` (plain, special characters, trailing CRLF), keeps an explicit `DATABASE_URL`, fails clearly without a password, never reads `/run/secrets`, and warns only for an SMTP user without a password
  - a negative case proves the checks catch the 7.x wiring
- `test_backup_service.py`: the backup script reads `POSTGRES_PASSWORD` (CR/LF stripped), never the secret file.
- Checked by hand on a fresh isolated stack, with a password containing `@ : / $ #` and a space: Postgres initialized, the server connected and migrated, and a one-off backup wrote a valid dump (62 TOC entries).

## [7.32.1] — 2026-11-23

### Changed
- **Spanish and Polish load on demand (#703).** Only the English dictionary is bundled and preloaded. A stored `es`/`pl` preference loads its dictionary before the app starts, so the first render is translated. The other dictionaries load in idle time after the landing page renders (`preloadAllLocales`). Switching language before then still switches at once (number and date formatting follow immediately): the text shows in English until the dictionary loads, then the page re-renders. A failed load leaves English. An English boot saves 77 KB gzipped; Lighthouse LCP improved about 0.5 s locally.
- **What gates the app's Lighthouse score.** About 100 module requests (742 KB gzipped) load before the first Health paint, queued over HTTP/1.1's 6 connections on simulated slow 4G. Starting the data requests early, removing Chart.js and preloading every module were measured and did not help (preloading hurt). The performance floor stays 0.7; reducing the modules on the first-paint path is #713.

### Tests
- `test_performance.py`: `es.js`/`pl.js` are not modulepreloaded, an English boot fetches neither before the idle preload, a Spanish boot renders translated, and switching to Polish before the preload still applies.

## [7.32.0] — 2026-11-23

### Added
- **Sinking fund behind alert (#701).** A new notification type, `sinkingBehind`, on by default, with a *Sinking fund behind* switch in Settings → Notifications (`notifySinkingBehind`).
  - **Rule.** `getSinkingAlertState(fund, today)` in `src/sinkingFundSchedule.js` (pure, Stryker-scoped) decides it for a target-date fund (#680) that isn't archived or funded:
    - **behind** fires when the live amount needed per month is at least 10% above the planned pace, the `monthlyAllocation` saved with the goal (`SINKING_BEHIND_ALERT_RATIO` = 1.1, inclusive). Smaller slips, and funds with no planned pace, never alert.
    - **pastDue** fires when the target date has passed with money still to save.
  - **Episodes.** One open alert per fund, target date and kind (`sinkingBehind|<id>|<date>|<kind>`). A repeat check adds nothing, and going from behind to past due is a new alert. The alert resolves when the fund catches up, is funded, archived or deleted, when its date changes, or when the setting is turned off.
  - **Everywhere else.** In-app and email (per event and digest). The bell and the Notifications page have a 🎯 icon, a *Sinking fund behind* type filter (category `sinking`) and a link to Savings. Strings are in en/es/pl.

### Tests
- Jest: the alert rule (both kinds, the inclusive boundary and just under it, no planned pace, funded/archived/undated/fixed funds), notification events and episodes, filter categories and the settings schema. Server: `notificationsJob.test.js` covers one alert per episode, every resolution path, behind → past due, the setting off and email text. Playwright: `test_notifications_sinking.py`.

## [7.31.1] — 2026-11-23

### Fixed
- **A live refresh no longer overwrites an edit started while it was loading (#710).** A scheduled refresh (another tab saved, or you returned to the tab) checked for an open inline edit, dialog or text-field focus only before its data load. If you opened an editor and typed while the load was in flight, the refresh then applied the server data and re-rendered the page, putting the old value back into the editor, so Save wrote nothing. `refreshFromServer` now re-checks after the load when it was scheduled (`respectBlock`); the refresh is deferred (`data-last-refresh="deferred"`) and retried once the edit ends. The deleted-elsewhere notice's Reload button still refreshes immediately.

### Tests
- `test_live_refresh.py::test_edit_opened_during_a_refresh_load_keeps_typed_value` delays `GET /api/accounts`, starts a refresh, opens the account editor and types, then asserts the refresh defers and the typed value survives. It fails without the fix. `test_emergency_balance_history.py` waits for the editor to hold the typed balance before Save. That test failed once in CI (#710), likely through this race; the original test could not be made to fail locally in 28 runs.

## [7.31.0] — 2026-11-23

### Added
- **List pagination on Liabilities and Recurring (#330).** The debt list and the recurring template list show 25 items per page, with Previous/Next controls and a "Showing a–b of n" status in a polite live region. The controls appear only past 25 items.
  - **One rule.** The pure, Stryker-scoped `paginateList(items, page, pageSize)` in `src/pagination.js` clamps the page (below 1, past the end, NaN or fractional) and returns the slice plus the numbers the pager needs. `src/paginationUi.js` renders the pager (reusing the Ledger's pagination styles) and keeps focus on the pressed button, or the other one when it becomes disabled.
  - **Filters and sorting** run over the whole list; only the shown slice changes. Changing a filter, sort or grouping (and the Recurring Overdue toggle) returns to page 1, as does navigating to the page. A live refresh or in-place re-render keeps the page and clamps it when the list shrank.
  - **Grouped debts** page through the flat sorted-and-grouped order: a group that spans a page boundary shows its heading, with the whole group's count and totals, on both pages.
  - **Session-only.** `app._debtListPage` and `app._recurringListPage` are never saved and are not in `VIEW_STATE_FIELDS`.

### Tests
- Jest: `pagination.test.js` (first, middle and last pages, exactly 25 vs 26, empty and non-array input, out-of-range, NaN, string and fractional pages, invalid page size, no input mutation). Playwright: `test_list_pagination.py` (shard `test-features-k`) for both lists, covering the pages and status, no controls at 25 and at 0, Previous/Next disabled at the ends, filter and sort across pages with a reset, back to page 1 on navigation, refresh and delete clamping, a grouped heading repeated across pages, and accessible names and focus. The render guards gain `liabilities-debts-paged` and `recurring-paged`.

## [7.30.0] — 2026-11-23

### Added
- **Sinking fund target date (#680).** A goal created with the *Target date* method now stores `targetDate` (`sinking_funds.target_date`, migration `1755600000050`; kept only for that method) instead of using it once. The monthly amount it needs is computed when shown: what is still missing divided by the months left (`src/sinkingFundSchedule.js`, pure and Stryker-scoped). Months are counted from today's month to the target month, a target this month needs everything now, and a past date needs nothing scheduled.
  - **Card.** Shows the deadline, the amount needed per month and a status badge: On track, Behind, Ahead (the live need compared with the amount saved with the goal), Past due (date passed, not funded) or Funded.
  - **Everywhere.** The Ledger auto-contribute projection (browser and server), and the savings rate use the live amount, and the projection stops after the target month. `monthlyAllocation` is still stored (the amount at save).

### Fixed
- Editing a sinking fund now updates it. Before, Edit filled the add form and saving created a second fund.
- **Monthly incomes no longer have paydays before their first pay date (#705).** `getIncomePaydaysInMonth` and `getNextIncomePayDates` ignored `firstPayDate` for monthly incomes (and unknown frequencies, which fall back to monthly). An income starting in June showed paydays in earlier months in the Ledger, balances, Forecast, Health, Reports and both calendar feeds. Weekly, biweekly and twice-monthly incomes already respected it.
  - Health's net cash-flow trend arrow, like the DTI and savings-rate arrows, is now hidden when last month had no income or recurring inflow, rather than comparing against a $0 month. The bug hid this case: a new job showed a phantom payday last month too.

### Tests
- Jest: `sinkingFundSchedule.test.js` (dates, month ends, leap day, past and current-month targets, funded, status boundaries), sanitizer cases, and `incomeFirstPayDate.test.js` (before, on and after the first payday for every frequency, counts, monthly income, next pay dates). Server: `sinkingFundTargetDate.test.js` (round trip, invalid date, method change, migration 050). Playwright: `test_sinking_fund_target_date.py` (shard `test-features-d`).

## [7.29.0] — 2026-11-23

### Added
- **Read-only personal API tokens (#581).** Settings → Security has an *API tokens* card. Give a token a name and create it; the token (`mft_` plus 43 characters) is shown once, with a Copy button. The list then shows each token's name, prefix, creation time and last use, with *Revoke*.
  - **Use.** Send `Authorization: Bearer <token>` on `GET`/`HEAD` requests under `/api` (`requireSessionOrApiToken`, `server/src/auth/apiTokens.js`). A token reads only its owner's data. Any other method is `403 TOKEN_READ_ONLY`. `/api/sessions`, `/api/api-tokens` and `/api/calendar` are `403 TOKEN_FORBIDDEN`, so a token can't see or create credentials. A token never authenticates `/auth` or `/health`. A browser session cookie wins when both are sent, and an unknown or revoked token is `401 INVALID_TOKEN`.
  - **API.** `GET`/`POST /api/api-tokens` and `DELETE /api/api-tokens/:id` require a browser session. A name is required (at most 60 characters). The limit is 25 tokens per user, checked inside the insert. The id is an opaque `public_id`.
  - **Storage.** Only the token's SHA-256 is stored, plus its first 12 characters for display. `last_used_at` is written at most once a minute. Changing or resetting the password deletes every token, as it already cleared the calendar feed token. Migration `1755600000049` creates `api_tokens` (scope `read`, enforced by a CHECK); its `down()` drops the table.

### Tests and CI
- Server: `apiTokens.test.js` covers bearer parsing and the denied-path matcher (case, double and trailing slashes), creation (shown once, hash only), name validation, the 25-token limit and CSRF. Reads with GET and HEAD work. Every write method and credential route is refused and changes nothing. A token never authenticates `/auth` or `/health`. Unknown, malformed and revoked tokens are rejected, and owner isolation holds. Also covered: session precedence, the last-used throttle, revocation on password change, and the migration (idempotent, rollback, scope CHECK). Playwright: `test_api_tokens.py` (shard `test-features-f`) covers the empty state, a blank name, and create, use from a cookie-less client, show-once and revoke.

## [7.28.0] — 2026-11-23

### Added
- **Active sessions (#683).** Settings → Security has an *Active sessions* card that lists every browser signed in to the account. Each entry shows the browser and system, when it was last active, when it signed in, and its network. The current one is marked *This device* and listed first. *Sign out* ends one session, and *Sign out all other sessions* ends every session except this one. A signed-out browser gets a 401 on its next request and shows the login gate. Before this, signing out other devices required a password change.
  - **API.** `GET /api/sessions` returns `id` (an opaque `public_id`, never the token or its hash), `createdAt`, `lastSeenAt`, `browser`, `os`, `ip` and `current`. `DELETE /api/sessions/:id` and `DELETE /api/sessions?others=1` are also available. Every query is scoped to the signed-in user, so another user's session id is a 404. Revoking the current session also clears its cookies.
  - **Privacy.** Only the network is stored, truncated to IPv4 /24 or IPv6 /48 (`truncateIp`). The User-Agent is capped at 512 characters and summarized as a browser/OS pair on output (`server/src/auth/sessionInfo.js`).
  - **Last active.** `requireSession` writes `last_seen_at` at most once every 5 minutes (`LAST_SEEN_THROTTLE_MS`).
  - **New sign-in email.** A sign-in from a browser/OS pair the account hasn't used before sends an email (template `newSignInEmail`). The first device ever is remembered without an email. The email goes out in the background and never delays or fails the sign-in. It is on by default: the new `notifyNewSignIn` setting turns it off from a switch on Settings → Notifications, and `notifyChannel: inApp` means no email. Pairs are remembered in `known_devices`.
  - **Storage.** Migration `1755600000048` adds `public_id`, `last_seen_at`, `user_agent` and `ip_prefix` to `sessions`, and creates `known_devices`. Its `down()` drops them but keeps the sessions, so nobody is signed out.

### Fixed
- **Plan History order after an import (#312).** Imported plans are created several at a time, so their ids could come out of order. Plan History and *Compare two plans* then put an older plan after a newer one, and the default comparison could pick the wrong "previous" plan. Both now order entries by when the plan was saved, then by id (pure `sortPlanEntries` in `src/planHistoryCompare.js`, with Jest cases).

### Tests and CI
- Server: `sessions.test.js` covers User-Agent and IP helpers, listing (current first, no token or hash exposed, expired sessions hidden), cross-user isolation (list, single revoke and `?others=1`), revoking one, others or the current session, bad requests and CSRF, the last-seen throttle, the new-device email (first device, known device, setting off, in-app channel, failing or unconfigured SMTP, per-user devices), and migration idempotency and rollback. Jest: `newSignIn` in `getNotificationPrefs`. Playwright: `test_active_sessions.py` (shard `test-features-f`) uses second browser contexts to cover the list, Sign out with the other browser landing on the login gate, Sign out all, a session already gone, and the notification switch.

## [7.27.1] — 2026-11-23

### Security
- **Debt owners must be your own people (#557).** `POST`/`PATCH /api/debts` now answers 400 when `personIds` holds an id that isn't one of your persons (another user's, or one that doesn't exist), the same ownership rule `incomes.personId` already had. `createCrudResource` takes a new `foreignKeyArrays` option for array-valued references. Because an array column has no database foreign key, a debt that still lists a deleted person can be edited as long as the PATCH doesn't send `personIds`; sending the stale list is refused. The app already removes a deleted person from every debt, and imports remap or drop unresolved person ids, so normal use never hits the new 400.

### Tests and CI
- Server: `forgotPassword.test.js` covers `POST /auth/forgot-password` (an unknown address answers exactly like a known one and writes nothing; blank or non-string input; only the token's SHA-256 is stored, with a one-hour expiry; a failed or unconfigured email is logged and tolerated). `/api/persons` joined the shared CRUD round-trip and cross-user isolation loop in `crudResources.test.js`, which also gained IDOR tests for `incomes.personId` and `debts.personIds` and a legacy deleted-person case. The ownership-split test now uses real persons instead of made-up ids.

## [7.27.0] — 2026-11-23

### Added
- **Plan History per-debt comparison (#312).** Each *Calculate Payment Plan* run now records, per interest-bearing debt, its payoff month and total interest on the Plan History entry (`debts`, built by `buildPlanDebtSnapshot` in the pure `src/planHistoryCompare.js`).
  - Plan History has a *Compare two plans* section once there are two entries: two selects (default: the previous and the latest plan) and a responsive table with each debt's payoff month and interest in plan A and plan B, plus the change. Arrows show the direction and colour shows better (sooner, less interest) or worse; a total-interest row closes the table.
  - Debts match by id, then by name; a debt in only one plan says "Not in this plan", one never paid off says "Not paid off". Picking the same plan twice asks for two different ones, and an entry saved before this release says it has no per-debt data.
  - Storage: `sanitizePlanHistoryDebts` (at most 200 entries, payoff date normalized to the month start); migration `1755600000047` adds `plan_history.debts jsonb`; the route serializes it as a JSON column. Import (replace and merge) rewrites each stored `debtId` through the debt id map, and an unresolved id becomes null so the entry still matches by name.

### Tests and CI
- Jest: `planHistoryCompare.test.js` (snapshot, month arithmetic, matching, totals, tone, import remap) and `sanitizePlanHistoryDebts` cases. `planHistoryCompare.js` and `sanitizePlanHistoryDebts` joined the Stryker scope. Server: `planHistoryDebts.test.js` (round-trip, old shape, malformed data, migration). Playwright: `test_plan_history_compare.py` (shard `test-features-d`); the i18n render guard covers the comparison, its reversed, same-plan and no-data states.

## [7.26.0] — 2026-11-23

### Added
- **Promotional APR (#681).** Debts take an optional `promoRate` and inclusive `promoEndDate`, plus `deferredInterest` and `deferredInterestAccrued`.
  - **Payoff engine.** `DebtCalculator` accrues at the promo rate through the end date and at `interestRate` after it; the month containing the end date is split by day (`monthlyInterest`, `promoDaysInMonth`). Avalanche ranks debts by the rate in effect each month (`rateForMonth`), so a 0% card moves up the month its promo ends.
  - **Deferred interest.** During the promo, interest at the regular rate accrues in the background on the simulated balance, starting from the optional "already accrued" amount from the statement. If a balance remains in the month the promo ends, all of it is added to the balance and to total interest (`deferredInterestCharged` on that month's payment entry); paid off in time, nothing is charged.
  - **Debt card.** "0% until Jun 2027 (then 24.99%)", a deferred-interest badge, and "Pay $X/mo to clear it before the promo ends". The interest tile, the monthly interest estimate, the minimum-payment trap, sorting by rate, and Health's interest burden and highest-APR advice use the rate in effect today (pure `src/promoApr.js`).
  - **Forms.** A *Promotional APR* group on the add form and four fields in the inline editor; a rate without an end date (or the reverse) is rejected. Editing a promo marks the saved plan stale.
  - **Refinancing what-if (#320).** Optional intro rate and end date on the new terms.
  - **Notification (#211).** `promoEnding` fires once per promo within 60 days of its end (email and in-app), with its own setting (`notifyPromoEnding`, on by default) and a *Promo rate ending* Type filter; it opens Liabilities.
  - **Storage.** `sanitizeDebt` keeps a promo only with both a rate (0-100) and an end date on a credit-card/loan debt. Migration `1755600000046` adds `promo_rate`, `promo_end_date`, `deferred_interest` and `deferred_interest_accrued`; the debts route lists them. Calendar feeds are unchanged.

### Tests and CI
- Jest: `debtCalculatorPromo.test.js` (boundary month, avalanche reordering, deferred charge-back and paid-in-time, ignored inputs), `promoApr.test.js`, promo cases in `notificationsCore.test.js` and `sanitizers.test.js`. The new calculator helpers and `promoApr.js` joined the Stryker scope. Server: `debtPromo.test.js` (round-trip, partial promo cleared, PATCH, migration, job alert and dedupe, setting off, ICS unchanged). Playwright: `test_debt_promo_apr.py` (shard `test-features-f`); the i18n render guard seeds promo debts, promo alerts and the refinancing intro rate.

## [7.25.0] — 2026-11-23

### Added
- **Income end date (#679).** An income source can have an optional, inclusive `endDate` (on or after its first pay date), so a job, contract or rental that stops keeps its history instead of being deleted.
  - `getIncomePaydaysInMonth`/`countIncomePaydaysInMonth` and `getNextIncomePayDates` (`utils.js`) give no payday after it, so the Ledger, account balances, Forecast, Health, Reports, the Net Worth projection and both calendar feeds stop there. Paydays on or before it are unchanged, so their Ledger override and Cleared keys still apply.
  - The Income page has an *End date* field on the add and edit forms. A card shows "Ends <date>" before the date and "Ended <date>" after it. Ended incomes hide behind a *Show ended* toggle, saved as the `showEndedIncomes` setting.
  - This month's totals, the Income summary's source count and annual figure, and the per-person income on Health and People leave out ended incomes (`isIncomeEnded`).
  - `sanitizeIncome` drops an end date before the first pay date. Postgres: migration `1755600000045` adds the nullable `incomes.end_date`; the incomes route lists it in `columns`.

### Tests and CI
- Jest: `incomeEndDate.test.js` (payday helpers for every frequency, with and without an end date, `getIncomeEndDate`/`isIncomeEnded`, the sanitizer). The payday helpers joined the Stryker scope. Server: `incomeEndDate.test.js` (round-trip, PATCH against the stored first pay date, migration, webcal feed). Playwright: `test_income_end_date.py` (shard `test-features-d`).

## [7.24.0] — 2026-11-22

### Added
- **Year in review (#689).** A new Reports tab sums up a calendar year in short sentences. The current year shows as "so far" and is compared with the same months last year. *What happened* comes first:
  - net worth change
  - debt paid down and debts paid off
  - estimated interest
  - price changes and raises
  - payments that differed from the plan
  - savings goals reached
  - statements reconciled

  *From your plan* follows, tagged "planned":
  - what subscriptions cost
  - the biggest category and the biggest category increase
  - the best and toughest months
  - the share of income going to debt
  - income

  Comparisons with last year only appear when the app has data from that far back, and estimates are labelled. The tab has its own year stepper (the month controls hide there) and prints with the other reports. Nothing new is stored.
- One rule per insight in the pure, Stryker-scoped `src/yearReviewCore.js`. The lazy `src/reportsYearReview.js` prepares the data and renders it.

### Tests and CI
- Jest: `yearReviewCore.test.js` (every rule, its thresholds, the data floor, the period helpers and the ordering). Playwright: `test_year_in_review.py`. The i18n render guard scans the tab with seeded and empty data.

## [7.23.0] — 2026-11-22

### Added
- **Amount changes apply from a date (#678).** Changing the amount of an income or a recurring item in its editor now asks *Applies from*, which defaults to the next occurrence. Earlier months keep the old amount in the Ledger, account balances, Reports, Forecast, budgets and both calendar feeds, and a future date schedules the change ahead. *All occurrences (correct a mistake)* replaces the amount everywhere, as an edit did before, and removes any scheduled changes. Cards show the current amount and "was $X until <date>", with a list of changes where a scheduled one can be deleted.
- Stored as `amountChanges` (a list of `{ from, amount }`) on incomes and recurring templates, migration `1755600000044`. The one rule for the amount on a date is `getAmountOn` in the pure `src/amountSchedule.js`; withholding applies to the dated gross amount, and Mark as paid compares against the amount in effect on that occurrence. A recurring transfer can't be scheduled to $0.

### Tests and CI
- Jest: the helper (`amountSchedule.test.js`), projections and paid sync (`amountScheduleProjection.test.js`), the downloadable calendar (`amountScheduleCalendar.test.js`) and a guard that fails on a direct `.amount` read of an income or template (`amountReadGuard.test.js`). Server: `amountChanges.test.js` (round-trip, transfer rule, migration, webcal feed). Playwright: `test_effective_dated_amounts.py` (shard B).
- `createCrudResource` takes `jsonColumns`, since node-pg sends a JS array as a Postgres array literal, which a jsonb column rejects.

## [7.22.2] — 2026-11-22

### Fixed
- **Every response body is read or discarded (#461).** Sign-in (failed and successful), first-run setup, forgot/reset password, sign-out, the calendar feed token, the notification list, the change history, the password-policy check, the boot probe's error paths and import rollback deletes left some bodies unread; with the API's `no-store` responses that keeps a connection pending. `discardBody()` moved to `utils.js` (still re-exported from `storage.js`) and covers each path.
- **One person-remap implementation on import (#471).** `postgresImport.js`'s `remapFk` now calls the pure `remapDebtPersonRefs`/`remapIncomePersonRef` instead of a second copy of the same rules; a debt's ownership split is renormalized when an imported person can't be matched.
- **The boot timeout timer no longer holds Node open (#560).** `_timeoutSignal` unrefs its timer where the runtime supports it, which ends Jest's "worker process has failed to exit gracefully" warning. The browser is unaffected.

### Tests and CI
- `tests/features/test_response_bodies.py`: a fetch tracker installed before boot fails on any unread body across boot, the calendar dialog, a wrong-password sign-in, sign-out and sign-in, and sign-in must reach `networkidle`; a negative control proves the tracker reports an unread body.
- The shard-coverage guard ignores YAML comments (#556), with a negative test; the UI shard header comment is corrected.
- Test dependencies are pinned (#559) with a Dependabot `pip` entry; a guard checks the pins and that the Playwright cache key hashes the file.
- `test-unit` fails when Jest force-exits a worker (#560).

## [7.22.1] — 2026-11-22

### Fixed (payoff plan)
- **Extra payments no longer charge interest twice (#672).** When the monthly payment was more than the minimums, the extra amount went to a debt's minimum-payment entry but interest was computed a second time on the reduced balance. About one month of interest per month disappeared from every extra payment, so plans showed more total interest and later payoff dates than the real schedule. The extra pass now collects only the interest the minimum left unpaid, and a merged entry's principal plus interest equals its payment. Plans with extra payments now pay off sooner and show less interest.
- **A plan that ends in exactly 50 years is accepted (#671).** A plan finishing in month 600 threw "Payment plan exceeds 50 years"; only a plan still unpaid after month 600 does now.
- **A lump-sum payoff is marked paid off (#673).** When a per-month stimulus cleared a debt that already had a payment that month, the entry showed a $0 balance but was not marked paid off.

### Tests
- `tests/unit/debtCalculatorFixes.test.js`, with negative cases.

## [7.22.0] — 2026-11-22

### Added
- **Change log (#580).** Every create, update and delete made through the API now writes one row to the new `audit_log` table (migration `1755600000043`: user, table, row id, op, `before`/`after` jsonb in the API's field names, timestamp). The generic routers (`crudRouter.js`, `keyedRouter.js`) and the plan-settings PATCH add the audit insert as a data-modifying CTE of the same SQL statement (`server/src/audit.js`), so a change and its audit row commit or fail together. An update that changes nothing writes no row, and plan-settings PATCHes that only touch Ledger/Forecast filters are not logged. Foreign-key cascades and background jobs are not logged.
- **Retention.** The hourly `prune-sessions` job deletes audit rows older than 90 days (`AUDIT_LOG_RETENTION_DAYS`).
- **Settings → Change history.** A new Settings page (lazy `src/changeHistory.js`, pure `src/changeHistoryCore.js`) lists the entries newest first with a record-type filter and "Load older changes" paging, showing each changed field's old and new value. API: `GET /api/audit-log?limit&before&table` and `DELETE /api/audit-log`.
- **Clear All Data erases the history** (`pgDeleteAuditLog`, after the wipe). A replace import keeps it.

### Tests
- `server/test/auditLog.test.js` (writes per op, no-op and rejected writes, bulk and cascaded deletes, keyed upserts, plan settings, paging, per-user isolation, CSRF, pruning), `tests/unit/changeHistoryCore.test.js`, `tests/features/test_change_history.py`.

## [7.21.0] — 2026-11-22

### Fixed (accessibility)
- **Full-screen screens keep focus inside them (#464).** While the sign-in screen, the "Can't reach your server" screen or the old-browser-data prompt is up, everything else on the page is `inert`, so Tab and Shift+Tab can't reach the app behind it and screen readers don't expose it. The new leaf module `src/overlayFocus.js` (`makeBackgroundInert`) removes only the `inert` attributes it set, so a sign-in screen opened over the data prompt unwinds correctly. The Settings Tab trap now ignores Tab while Settings sits under a sign-in screen.
- **Focus returns after signing in again (#491).** When a save hits an expired session, `requestLogin` remembers the control you were on and puts focus back after sign-in. If the control is still locked while its save is retried, focus waits for it to unlock (up to 10 s), and only if focus hasn't moved elsewhere.
- **Save-error banner (#492, #493, #503).** Dismissing it moves focus to `<main>` instead of leaving it on a hidden button (`hideBanner()` in `ui.js`, also used by the "changed elsewhere" banner). Its close button is at least 24×24 px (44×44 on touch screens). A failure while the banner is already showing is announced again. While the old-browser-data prompt shows its own import error, the banner stays hidden, so there's one alert, not two.
- **Errors are linked to their fields (#499).** Sign-in, forgot-password, reset-password, first-run setup and Settings → Security mark the field at fault with `aria-invalid` and add the error to its `aria-describedby` (the strength meter's links stay). Editing the field clears both. Helpers: `markFieldInvalid`/`clearFieldInvalid` (`utils.js`) and `newPasswordErrorKind` (`passwordUi.js`).
- **Consistent live regions (#502).** Five error messages no longer combine `role="alert"` with `aria-live="polite"`.
- **Dialogs read their explanation (#660).** Eleven dialogs, including delete, archive, account and person replacement, mark-all-cleared, the alert dialog and the setup wizard, now point `aria-describedby` at their message. A new guard in `tests/ui/test_accessibility.py` fails when an `aria-describedby`/`aria-labelledby` id doesn't exist or a dialog's `.modal-description` isn't referenced.
- **Spoken names start with the visible label (#496).** Accounts' "See breakdown", "View in Ledger" and linked-item buttons, "Accelerate this debt", the Recurring Overdue filter and Reports calendar days now have accessible names that begin with their visible text (WCAG 2.5.3), in English, Spanish and Polish.

### Tests
- New `tests/ui/test_a11y_gates_focus.py` and `tests/ui/test_label_in_name.py`, each with negative cases.

## [7.20.1] — 2026-11-20

### Fixed
- **Settings back link showed garbage characters on phones.** The "‹ Settings" glyph in `styles.css` had been written as raw bytes (0x83 and a NUL) instead of the CSS escapes `\2039\00a0`, so phones rendered it as broken symbols and git treated `styles.css` as binary. `tests/ui/test_css_integrity.py` now fails on any control byte in a stylesheet.

## [7.20.0] — 2026-11-20

### Changed
- **Settings redesign.** Settings is now a grouped list like a phone's settings app: Appearance, Language & Region, Notifications, Backup & Restore, Advanced, Security and About, plus a Danger zone row for Clear All Data. Each row shows its current value. On a wide screen the list and the page sit side by side; on a phone a row opens its page and Back (or Escape) returns to the list. The new `src/settingsNav.js` owns the navigation, and `app.openSettings({ page })` deep-links to a page.
- **Backup & Restore is a Settings page.** The separate Backup & Restore dialog is gone. Export Backup, Export Charts as PNG, Import (Replace or Merge, with the result and warnings list) and the settings-only export and import now live on one page. The account menu and the command palette open it directly.
- **Settings save as you change them.** There is no Done button any more: every switch, selector and field saves when it changes, and closing Settings keeps everything. An invalid Days ahead shows its error and writes nothing until it is valid. Quick repeated changes to one setting now reach the server in order, so the last value wins.
- **About.** A new About page shows the version and opens What's New and Keyboard shortcuts.

### Fixed
- **Settings focus trap (#495).** Tab and Shift+Tab now stay inside the open Settings dialog.

## [7.19.0] — 2026-11-20

### Added
- **Reconciliation report export (#318).** Saving a reconciliation now shows a small, non-blocking result panel with **Export CSV** and **Print**, and every entry in the Reconcile page history has the same two actions. The CSV (`reconciliation-<account>-<date>.csv`) lists the account, statement period, previous and statement balances, difference and note, then the Cleared transactions inside the statement period (date, name, amount, cleared-at), then the account's whole reconciliation history. Free text is guarded against spreadsheet formulas. Print renders a clean report through a hidden print area. The pure builders are in `src/reconciliationExport.js` (Jest-tested).
- **Emergency fund balance history (#307).** The Emergency Fund tab has a line chart of the linked account's month-end balance for the last 12 months, drawn from the account's balance history, with a screen-reader data table. With no linked account, or fewer than two months of history, a message shows instead. The month series is the pure `src/balanceSeries.js`.

### Changed
- **Savings accounts now keep balance history.** Like Credit Card and Loan accounts, a Savings account records an entry when you add it, edit its balance, or reconcile it in adjust mode, and gets a History button on its card. Existing Savings accounts get a first entry on the next load. Savings entries are assets: the estimated Net Worth trend counts them as positive balances (an account adopted later is held flat at its first entry for earlier estimated months), never as liabilities. The Minimum payment field stays Credit Card and Loan only.

## [7.18.6] — 2026-11-20

### Changed
- **Ledger filters are saved on the server (#571).** Account, date range, sort, Status, category and page size were kept in two places, and this browser's copy overrode the server's, so a second browser or device showed different filters. The server copy (`plan_settings.ledger_settings`, now with `categoryFilter` and `pageSize`) is the only one. A filters copy left in this browser by an earlier version is applied once, sent to the server and removed; nothing writes it again. Clear Filters resets the category and page size on the server too, and import/export carry both. Accounts' and Spending's "View in Ledger" now show every Status.
- **Health and Reports say which income they show (#572).** Health's Cash Flow card is labelled "Income (planned)" (salary and bonuses after withholding plus recurring inflows) with a one-line note; Reports' Summary and Income vs Expenses label their income "incl. interest & one-off" with a help line explaining that actual Ledger income also holds interest, one-off transactions and Ledger overrides, so it can differ from Health. No amounts changed. New strings in English, Spanish and Polish.

## [7.18.5] — 2026-11-20

### Fixed
- **Session-expiry re-probe cap resets (#462).** The cap of 2 consecutive expired-session re-probes during boot was never reset, so after a "Try again" a later genuine 401 in the same boot landed on the "Can't reach your server" gate instead of sign-in. It now resets after a successful load and after the gate's Retry.
- **"Try again" probes once (#468).** The unreachable gate's Retry resolves with its probe result and boot reuses it, instead of probing a second time (an extra `/api/plan-settings`, and an extra `/auth/setup-status` when signed out).
- **Declining the legacy import opens the setup wizard in the same load (#466).** On an empty server, skipping (or dismissing) the legacy browser-data prompt used to suppress the wizard while silently marking What's New seen, so the wizard appeared on the next load. It now opens right after the prompt closes. Accepting the import is unchanged (the data is non-empty, so no wizard).

### Tests
- Regression test for #534: seeding balance history for many debts and accounts keeps at most 6 `/api/balance-history` POSTs in flight and saves every entry (the fix itself shipped in 7.3.0). New `tests/features/test_boot_gates.py` covers #462, #468 and #466.

## [7.18.4] — 2026-11-19

### Changed
- **Backups follow `TZ`.** The `backup` service now receives `TZ` (default UTC), the same variable that sets the server jobs' time zone, so `BACKUP_SCHEDULE` and dump file names use local time: with `TZ=America/Chicago`, `0 2 * * *` runs at 2 am Central instead of 8 pm. The startup log line shows the zone and current time (`docker logs myfinances-backup`). Documented in `.env.example`, `server/README.md` and `DEPLOYMENT.md`; checked on a live stack (a Chicago-time schedule fired on the Chicago minute).

## [7.18.3] — 2026-11-19

### Fixed
- **The `backup` container crash-looped and never ran a scheduled backup (#656).** Since #159 (6.x), `docker logs myfinances-backup` repeated the cron line and `sh: syntax error: unexpected "&&"`. **After upgrading, run `docker compose up -d` and take one backup straight away** (`docker compose run --rm backup sh /usr/local/bin/docker-backup.sh`): there are no earlier scheduled dumps.
  - **Entrypoint.** The folded YAML block kept its line breaks (continuation lines were indented further than the first), so `sh -c` got a line starting with `&&`; it also ran `chmod` on a read-only mount. It is now `server/scripts/backup-entrypoint.sh`, run as a list entrypoint: cron in the foreground with no arguments, or the given command (`docker compose run --rm backup ...`). Each run is logged to `docker logs`, and the service has a healthcheck.
  - **No fake backups.** `docker-backup.sh` dumps to a `.partial` file and renames it only when `pg_dump` succeeds; a failed run used to leave a 0-byte `.dump`.
  - **CRLF secrets.** The password is read with CR/LF stripped, so a `postgres_password.txt` saved on Windows authenticates.
  - **Docs.** `server/README.md`'s manual backup, list and restore commands didn't work (the argument was ignored; `docker run` couldn't reach `postgres`); all are rewritten and were run against a live stack. `DEPLOYMENT.md` no longer says nothing runs backups automatically.
  - **Guards.** CI's test-integration job runs `tools/check-backup-service.sh` (container up without restarts, `crond` running, a manual backup writes a dump `pg_restore` can read); `tests/features/test_backup_service.py` (shard K) rejects block-scalar entrypoints/commands and `chmod` on read-only mounts in every compose file.

## [7.18.2] — 2026-11-19

### Fixed
- **Chart axes and the Health housing-cost unit follow the selected currency (issue #509, PR #655, thanks @SAY-5).** The Plan balance and progress charts, both break-even charts and the Spending bar chart printed a literal `$` with browser-locale grouping, and the Health housing-cost input had a fixed `$` unit, so PLN, EUR and other users still saw dollars there. They now use the selected currency and locale; Spending keeps its short labels through `formatCurrencyCompact` ("$12K", "12 tys. zł").
  - **Cleaner axes everywhere.** Every chart's money axis now uses `formatCurrencyAxis`, which drops the `.00` on whole-number ticks ("$20,000", "20 000 zł") and keeps two decimals on fractional ticks so a small range never shows two identical labels.
  - **Unit position.** The Health unit sits where the locale writes the symbol (`getCurrencyAffix`): "$ [amount]" in English, "[amount] zł" in Polish.

## [7.18.1] — 2026-11-18

### Fixed
- **Backup import remaps account-id settings (#651).** A full JSON backup (replace or merge) now carries `surplusAccountId` and `notifyFilterAccount` over to the account's new id, so they no longer point at nothing or at a different account. An unresolved `notifyFilterAccount` or `surplusAccountId` (its account isn't in the file) is dropped, so a merge keeps the existing value and a replace falls back to the default (All accounts / none); both are listed in the import warnings. Plain remaps are silent.

## [7.18.0] — 2026-11-18

### Added
- **The bell follows the Notifications page's saved filters (#649).** Type, Status and Account are saved as three per-user settings (`notifyFilterType`, `notifyFilterStatus`, `notifyFilterAccount`; not part of the settings export), so they survive reloads and other devices. The bell list and its unread badge use them (default Unread), and show a "Filtered: ..." line with a Clear button when they differ from the defaults. The From/To dates stay page-only.
  - **Server.** `GET /api/notifications` and `POST /api/notifications/read-all` accept optional `type`, `status` and `account` filters, so the badge count and Mark all read match the filtered view.
  - **Live refresh** refetches the bell, so a filter changed on another device or tab applies.
  - **Empty states** use `notify.emptyUnread` and `notify.emptyFiltered`.

### Fixed
- **Caps Lock (#646).** The Notifications page shortcuts (j, k, x, e) work with Caps Lock on.
- **Cleanups (#647).** Notifications page review follow-ups: tidied the filter and day-group code paths and tests.
- **Label (#648).** The Notifications page day-group heading "Earlier this week" now reads "Last 7 days", since it covers alerts 2 to 6 days old.

## [7.17.0] — 2026-11-17

### Added
- **Notifications page (#643).** The bell panel now has a *View all* link to a full page (also in the command palette) that lists every alert, not just the newest.
  - **Filter.** Type (Bill due, Low balance, Overdrawn, Projected low), Status (Unread by default, Read, Active, Resolved, All), Account and a From/To date range; alerts are grouped by day.
  - **Triage.** Each row toggles Mark read / Mark unread, bulk actions mark the filtered set read, and a toast offers Undo. Rows link to the Ledger (View reuses the Ledger's restore-once filter behaviour) or Accounts.
  - **Keyboard.** `j`/`k` move, `x` selects, `e` marks read, Enter opens (listed in the shortcuts panel).
  - **Server.** `GET /api/notifications` takes `?limit` (1-500, default 50) and returns `total`; new `POST /api/notifications/read` and `/unread` take `{ ids }`. No migration.
  - **Code.** Pure, Stryker-scoped `src/notificationsFilter.js`; lazy `src/notificationsPage.js`; shared load and mark state in `src/notificationsCenter.js`; strings in en/es/pl.

## [7.16.0] — 2026-11-16

### Changed
- **Balance alerts no longer fire at exactly $0.** Many accounts sit at $0 on purpose, so the `zeroBalance` alert now means *overdrawn* (balance below $0), and `projectedLow` without an alert amount fires only for a projected balance below $0. An account at $0 with an alert amount set still gets the low-balance alert, since the user asked for it. Wording in the bell, the email and Settings → Notifications now says "overdrawn" (en/es/pl). The type name `zeroBalance` and the `notifyZeroBalance` setting are unchanged, so stored alerts and preferences carry over.

### Added
- **"Don't notify" per account.** A checkbox on the Add Account form and the account editor (`muteBalanceAlerts`, default off). A muted account raises no low, overdrawn or projected alert; bill reminders for debts and recurring items paid from it are unaffected. The card shows a 🔕 *Alerts off* badge.
  - **Existing alerts.** The next check resolves the account's open balance alerts and cancels their unsent emails (`email_status` back to `none`); saving the editor with the box newly ticked runs that check right away. Past alerts stay in the list.
  - **Server:** migration `1755600000042` adds `accounts.mute_balance_alerts boolean NOT NULL DEFAULT false`; rolling it back drops the column and every account's choice. The accounts route stores it, and the sanitizer only accepts a real `true`.

## [7.15.1] — 2026-11-16

### Fixed
- **Sign-in is no longer case-sensitive.**
  - **The problem.** The account email was compared exactly, so `Jason@…` typed on a phone (keyboards capitalize the first letter) or an address saved with a stray space failed with "Invalid email or password". Five such tries locked sign-in for 15 minutes.
  - **The fix.** Emails are now trimmed and lowercased when an account is created (`create-user.js`, setup) and when signing in or requesting a reset link (`server/src/auth/email.js`). Lookups compare `lower(btrim(email))`, so an existing account matches either way, and migration `1755600000041` normalizes stored addresses; its `down()` is a no-op.
  - **Sign-in screen.** The email fields no longer autocapitalize or autocorrect, and the email is sent trimmed.
- **"Too many attempts" now says how long to wait.** "Try again in 12 minutes." It uses the server's `Retry-After` header on sign-in, setup, forgot-password and reset-password.

### Added
- **`scripts/reset-password.js`.** It sets a new password from the server host without SMTP (`docker compose run --rm server node scripts/reset-password.js`). It applies the sign-up password policy and signs out every session.
- **`TRUST_PROXY_HOPS`** (default 1).
  - **Why.** Behind another reverse proxy (Traefik, Nginx Proxy Manager, Caddy, a tunnel), set it to 2. Otherwise the server sees that proxy's address for every visitor, so all devices share one login limit, and the session cookie's `Secure` flag reads the wrong hop.
  - **Bad values.** An invalid value logs a warning and falls back to 1.
- **The server logs when the login limit trips.** The log line names the address and says how to clear the limit (restart the server).

## [7.15.0] — 2026-11-15

### Added
- **Undo for deletes and archives** (issue #577).
  - **What shows the notice.** Deleting a debt, income, bonus or recurring item shows an Undo notice for 10 seconds, and so does archiving or unarchiving a debt, recurring item, account or sinking fund.
  - **Undo of a delete.** The record is re-created (it gets a new server id) at its old place in the list. Its Ledger amount overrides and Cleared flags are moved from the old id to the new one; the pure `src/undoCore.js` (`planLedgerRekey`) is Stryker-scoped. For a debt, the balance history the server deleted with it is re-created too.
  - **Undo of an (un)archive.** It flips the archive state back.
  - **Notice behavior.** The notice is in a polite live region. When the deleted item's button disappears with it, focus moves to Undo. The countdown pauses while the pointer or focus is inside the notice. Ctrl/Cmd+Z runs Undo while the notice shows (listed in Keyboard Shortcuts), but not while typing in a field.
  - **Not covered.** Account deletes, which also unlink or reassign their linked records, are not undoable yet.

### Changed
- **Savings Contribute uses an in-app dialog** (issue #546) instead of the browser's native `prompt()`, so it follows dark mode, translations and screen readers. An invalid amount shows an inline error and keeps the dialog open; the shared rule is the pure `parseContributionAmount` (`src/utils.js`: above 0, at most 1e9, rounded to cents). Emergency-fund and sinking-fund contributions are now tested end to end.

## [7.14.1] — 2026-11-15

### Fixed
- **Client body errors return 4xx** (issue #531). A malformed JSON body now gets `400 BAD_REQUEST` and an oversize body (over 1 MB) `413 PAYLOAD_TOO_LARGE`, instead of `500 INTERNAL_ERROR`, and neither logs a stack trace. 5xx behavior is unchanged.

## [7.14.0] — 2026-11-15

### Added
- **Notifications** (issue #211). A new hourly `notifications` background job checks every user and raises five kinds of alert:
  - **Bill due soon** and **bill due today**: a debt minimum payment, recurring subscription or legacy bill that is not Cleared in the Ledger and is due within the next *N* days (Settings → Notifications → Days ahead, 0-30, default 3) or today.
  - **Low balance**: an account's balance today is at or below its new per-account **Low-balance alert at** amount (Accounts add and edit forms; shown as a badge on the card).
  - **At or below zero**: any checking, savings, cash, investment or other account.
  - **Projected to run low** (a recommended extra): the account is fine today but its projected balance reaches the alert amount (or $0 without one) within the same *N* days.
  - Credit Card, Loan, Retirement and archived accounts are never alerted on.
- **How alerts are computed and stored.**
  - The rules are the pure, Stryker-scoped `src/notificationsCore.js`, built on the shared projection core, so the server's numbers equal the app's.
  - Alerts are stored in a new `notifications` table with a unique dedupe key per user, so a repeated or retried check never repeats an alert.
  - A balance alert stays open while the balance is low and is resolved on the first check where it isn't, so the next dip alerts again.
- **In-app list and email.**
  - The toolbar bell shows the unread count and the list, with Mark all read. Text is translated in the browser; emails are English.
  - Settings → Notifications has a switch per alert type, days ahead, **Send alerts by** (email and in-app, the default; email only; in-app only), **Emails** (one per alert, the default, or one summary per check), a note when SMTP is not configured, and **Check now** (`POST /api/notifications/check`, which runs the check for you immediately, even with `JOBS_ENABLED=false`).
  - A failed email is retried on later checks, up to 3 attempts within 48 hours.
- **New API:** `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`, `DELETE /api/notifications` (Clear All Data) and `POST /api/notifications/check`.
- **Housekeeping:** the prune job deletes notifications older than 90 days, except balance alerts that are still open.

### Changed
- **Server:** migration `1755600000040` adds `accounts.low_balance_threshold` and the `notifications` table. Rolling it back discards both, including every account's alert amount and the alert history.

## [7.13.0] — 2026-11-15

### Added
- **Server-side background jobs** (issue #579). The server now runs an in-process scheduler (`server/src/jobs/`): one tick about 30 seconds after startup, then hourly. Each job claims its period in a new `job_runs` table (unique on job name + period key), so it runs once per period even across restarts or two server processes. A failed run is logged and recorded with its error, never crashes the server, and is retried on the next tick, up to 5 attempts per period; a run left "running" by a dead process for over an hour can be taken over. The scheduler is on by default; set `JOBS_ENABLED=false` to turn it off. Period keys use the server's local time (`TZ`, UTC in the Docker image). New jobs go in the `JOBS` registry (`server/src/jobs/index.js`), the extension point for notification triggers (#211).
- **Monthly net-worth snapshot on the server.** For every user, the server stores the month's snapshot even if the app is never opened. It skips a month that already has a snapshot (the same rule as the app's own capture, now the shared `hasSnapshotInMonth`), never overwrites a row for the same date, writes through `sanitizeNetWorthSnapshot`, and awards no milestones (the app's automatic capture doesn't either). The per-user "Auto-capture monthly net worth snapshot" setting still controls only the app's own capture on load. A user with no accounts and no debts gets no snapshot (a $0 row would hide the Net Worth report's live point for the month). CI test stacks run with `JOBS_ENABLED=false` (`start-stack`, guarded by `test_ci_fail_fast.py`).
- **Expired sessions are pruned hourly** (issue #536), along with `job_runs` history older than 90 days.

### Changed
- **One shared projection core for the browser and the server.** The pure parts of the Ledger projection moved into DOM-free modules that the server imports by relative path: `src/recurringOccurrences.js` (recurring occurrences and pause state), `src/ledgerStateCore.js` (override and Cleared lookups), `src/projectionCore.js` (`buildProjectedAccountTransactions`, `getLedgerTransactionsForMonth`, `computeAccountBalance`) and `src/netWorthCore.js` (snapshot metrics). The old modules re-export them, so the app behaves exactly as before. The server snapshot is therefore computed by the same code as the app's, over the same data shape (each route's own `listForUser`).
- **The webcal feed uses the shared occurrence and payday functions** instead of its own copies (part of #526). The ICS text helpers are still duplicated.
- **Server:** migration `1755600000039` creates `job_runs`; rolling it back drops the run history only.

## [7.12.0] — 2026-11-15

### Added
- **The Net Worth report is no longer empty before the first snapshot** (issues #574, #585). With accounts or debts but no snapshots, Reports > Net Worth shows a live current point (computed like a snapshot, never saved by rendering) and the forward projection from it. Months without a snapshot are estimated from the balance history (debt and Credit Card / Loan balances; other asset balances are held at today's level, since history never records them), drawn as a dashed line with diamond points, tagged "estimated" in the legend and history table, and marked in the screen-reader table by a new Estimated column. A real snapshot always wins over an estimate for the same month, and months before the first history entry are not estimated. The derivation is the pure `buildNetWorthTrend`/`estimateNetWorthByMonth` in `src/netWorthEstimate.js` (Stryker-scoped). Users with no data still see the empty state.
- **New users get the monthly net-worth snapshot turned on** (issue #574). First run stores `autoNwSnapshot` as true. Existing users who never set it keep the old default (off), and a stored choice is never overwritten. The automatic capture now also skips an empty dataset, so a $0 snapshot cannot hide the live point.

## [7.11.3] — 2026-11-15

### Changed
- **Boot renders only the landing page** (issue #525). After the data loads, `init()` yields a frame, computes shared state, yields again and then renders Health, instead of rendering the hidden Liabilities list, Plan history and Plan results in the same task. The saved plan is still calculated at boot (Health and the debt cards read its summary), but the Plan results and the Liabilities list render on first visit through `switchPage`. Mutations still call the full `updateUI()`.

### Performance
- **Cached `Intl` formatters** (issue #525). `formatCurrency`, `formatShortDate`, `formatLongDate`, `formatMonthLong` and `formatReportRangeLabel` (`src/utils.js`) built a new `Intl.NumberFormat`/`DateTimeFormat` on every call; they now keep one per locale (and currency or option set), like `formatMonthYear` since #518. Output is unchanged and a locale or currency switch still takes effect. Measured at 4x CPU throttling on a seeded dataset (3 accounts, 20 debts, 26 recurring items, a saved plan; 5 reloads each), total long-task time during boot went from about 7.1 s on 7.11.1 to about 1.4 s with the landing-page change alone and about 0.76 s with both (longest single task about 6.9 s to about 0.54 s). That dataset is heavier than the issue's audit dataset, whose boot was 1.1 to 1.8 s before.

## [7.11.2] — 2026-11-15

### Changed
- **Chart.js no longer blocks parsing** (issue #523). Its `<script>` in `index.html` is now `defer`red; it still runs before the module `app.js` (deferred scripts and modules run in document order, ahead of `DOMContentLoaded`), so `Chart` exists when startup applies the reduced-motion defaults. The jsdelivr origin, SRI hash and CSP are unchanged.
- **Service worker serves precached static assets cache-first** (issue #524). Subresources in `PRECACHE_URLS` come from the versioned cache, so a warm reload no longer sends about 66 conditional requests; `CACHE_NAME` changes every release, so the update banner flow is unchanged. The document (`/`, `/index.html`, every navigation), anything not precached, and the CDN runtime cache behave as before; `/api/`, `/auth/` and `/calendar.ics` stay network-only. The precache now bypasses the HTTP cache (`cache: 'reload'`). With the dev bind-mount override, bump `CACHE_NAME` or unregister the worker to see an edited asset.
- **Boot fetches `/api/plan-settings` once** (issue #533). `probeServer()` returns the parsed body and `loadFromPostgres(app, { planSettings })` reuses it; after the login gate, `refreshFromServer` and a re-probe it still fetches.

### Fixed
- Health's surplus projection dates now follow the app language (issue #512, PR #626, thanks @SAY-5).

### Performance
- **Index on `incomes.person_id`** (issue #535). Migration `1755600000038` adds `idx_incomes_person_id` (idempotent), so deleting a person no longer scans `incomes`. Rollback drops only the index.

## [7.11.1] — 2026-11-12

### Changed
- **Confirm before a weekend-rule change moves paid or adjusted Ledger entries** (issue #624). In the inline edit of a recurring template or a debt, changing "If due on a weekend" now counts the item's Cleared and amount-override Ledger entries whose date the new rule would move, and asks first ("Change rule" / Cancel, Escape cancels) when there are any. Cancel aborts the whole save and restores the select; with nothing affected it saves without asking. The add forms never prompt. The count is the pure `countEntriesMovedByWeekendRule` in `src/weekendRule.js`. Strings are `weekend.confirmMove*` in en/es/pl.

## [7.11.0] — 2026-11-12

### Added
- **Recurring annual bonuses** (issue #290). A bonus can now repeat every year (`recurringAnnually`) with an optional inclusive end date (`recurUntil`). It occurs on its date's month and day in that year and every later year; a Feb 29 date falls on Feb 28 in non-leap years. One shared rule, `getBonusDatesInMonth()` in `src/utils.js`, now decides when a bonus lands, and the monthly income total, the Ledger (each year's occurrence has its own override and Cleared key), the Plan calendar, Health, Forecast, account projections and the reports all use it. `getNextBonusDate()` gives the next occurrence for the Income page, which shows an "Every year" badge, an "until" date and the next date, with the checkbox and Until date in both the add form and the inline editor. Existing bonuses stay one-time. Server: migration `1755600000037` adds `bonuses.recurring_annually` (default false) and `bonuses.recur_until`; rolling it back drops the recurrence settings.

## [7.10.0] — 2026-11-12

### Added
- **Ledger free-text search** (issue #586). A Search box in the Ledger filter bar keeps rows whose name, category (stored or translated label) or memo contains the term, case-insensitively. Memo comes from the source record (one-off transfers and manual transactions). It counts as an active filter in the mobile disclosure, resets the page to 1, and Clear Filters empties it. The term lives in memory only and is never written to browser storage. The predicate is the pure `matchesLedgerSearch` in `src/ledgerSearch.js`.
- **"Saving… / All changes saved" indicator** (issue #576). A status chip in the header toolbar (a polite live region) follows `pendingWriteCount()` through a new `myfinances:writes-changed` event. A failed write ends as "Not saved", never "saved". Plan-settings saves (`saveToStorage`) are now counted as pending writes too. While a write is pending, closing the tab triggers the browser's `beforeunload` confirmation. The state machine is the pure `reduceSaveStatus` in `src/saveStatus.js`.

## [7.9.0] — 2026-11-12

### Added
- **Weekend due-date shift** (issue #165). Recurring templates and debts have a new "If due on a weekend" setting: Keep the date (the default, so nothing existing changes), Friday before, or Monday after. A due date that falls on a Saturday or Sunday moves accordingly, and an occurrence never leaves its month: Saturday the 1st with "Friday before" goes to Monday the 3rd, and Sunday the 31st with "Monday after" goes to Friday the 29th. The shifted date is used everywhere the due date is: the Ledger and everything built on it, Recurring paid tracking and overdue detection, the Plan calendar and payoff dates, the client `.ics` download and the webcal feed. One pure helper, `applyWeekendRule` in `src/weekendRule.js`, is shared by the browser and the server. Recurring and debt cards show the rule when one is set.
- **Known limit:** changing a template's rule moves its occurrence dates, so Ledger override and Cleared entries for the old dates become orphans and that month may drop out of paid until it is marked paid again (the same as editing the day).
- **Postgres:** migration `1755600000036_add-weekend-rule.js` adds `weekend_rule text NOT NULL DEFAULT 'none'` (with a CHECK constraint) to `recurring_templates` and `debts`. Rolling it back discards the saved rules.

## [7.6.5] — 2026-11-12

### Fixed
- **The Forecast total view no longer counts transfers between your own asset accounts** (issue #616). A one-off or recurring transfer from checking to savings added the same amount to both Income and Outflow in the total view, inflated the notable-month threshold and could be named as a month's top outflow driver. Transfer legs now carry `counterpartAccountId`, and the total view drops a leg when both sides are forecast asset accounts. Net and balance are unchanged. A transfer to a credit card or loan is still a real outflow, and the single-account view is unchanged.

### Tests
- **The `refreshPolicy` source-scan guard works on CRLF checkouts** (issue #617; the same fix was first proposed in PR #618, thanks @bfs2021). It ended `loadFromPostgres` at the first end-of-function match, which never matches CRLF text, so on Windows it ran on into `clearAllData` and failed. Line endings are normalized first, and the slicing is a function with LF, CRLF and missing-field cases.

## [7.6.4] — 2026-11-12

### CI
- **Split the slowest shard and rebalanced the rest** (issue #527). `test-features-c` took 15m12s (838 s of pytest), 406 s of it in `test_i18n_coverage.py`. The 170 render-guard tests moved out and are split by data state across two new shards: `test_i18n_render_guard.py` (seeded, plus the two control tests) in `test-features-l` and `test_i18n_render_guard_empty.py` in `test-features-m`, sharing `tests/features/i18n_render_support.py`; the key-parity tests stay. Retirement, health, settings and a few other files moved to the shortest shards, and `test_mobile_no_card_clipping.py` moved from `test-ui-b` to `test-ui-d`. Measured on this PR's CI runs: `test-features-c` went from 15m12s to about 5m30s, `l` and `m` run about 4m10s to 4m30s each, and the whole run now finishes in about 7 minutes instead of 15.
- **A hung test or broken boot now fails fast** (issue #551). `pytest-timeout` caps every test, fixtures included, at 120 s (`pytest.ini`). Every pytest job passes `--maxfail=15`, and the Playwright jobs' `timeout-minutes` dropped from 20 (30 for Postgres) to 15. `tests/features/test_ci_fail_fast.py` guards all of it, with negative controls and a real timeout and `--maxfail` run.
- **The stack start is more robust** (issue #469). `.github/actions/start-stack` waits up to 30 s for port 32900, retries the start once after `docker compose down -v`, and on any failure prints `docker compose ps -a` and the last 200 log lines of every service. The create-user step prints the server logs if it fails. The policy is documented in the action.

## [7.6.3] — 2026-11-12

### Fixed
- **The server now enforces the rules that only the import path checked** (issues #568, #569). `POST /api/transfers` accepted the same account on both sides, a zero, negative or missing amount; `POST /api/reconciliations` accepted a missing `statementBalance`; a `transfer` recurring template with no target account was stored and the Ledger then posted a one-legged outflow. All now answer `400`.
  - **One rule, two callers.** `isValidTransfer`, `isValidReconciliation` and `isValidRecurringTemplate` in `src/sanitizers.js` are used by both `sanitizeParsedState` (import) and the server routes, like `isValidManualTransaction`. A PATCH is validated on the merged record, so editing a record into an invalid state is a `400` too. For reconciliations and recurring templates a PATCH that touches none of the validity fields is let through, so a legacy invalid row stays pausable; a transfer is validated on every PATCH because its database constraint re-checks the whole row (a legacy invalid transfer can be fixed or deleted). $0 subscriptions and income stay allowed (the `zeroAmountPolicy` is a client-side preference).
  - **Recurring form.** Adding or editing a transfer template now asks for a target account different from the source before saving.
  - **Import.** An imported targetless transfer template is dropped with a warning, as an invalid transfer already was.
- **Unknown settings keys are rejected** (issue #569). `PUT /api/settings/<key>` stored any key with any value. The schema (key constants, per-key validators, the `bct:` pattern) moved into the pure `src/settingsSchema.js`, shared by the settings export and the server, which now answers `400` unless `isAllowedSetting(key, value)` accepts it. Beyond the export schema, `surplusAccountId` (a positive integer) is allowed because the Health page writes it. Settings imports drop refused entries with a warning instead of failing mid-import.

### Security
- Migration `1755600000034_add-transfer-checks.js` adds `transfers_amount_positive_distinct_accounts` (`amount > 0`, not `NaN`, `from_account_id <> to_account_id`) as `NOT VALID`: existing rows are neither scanned nor changed, only new writes are checked. The rule applies only while both accounts are set, so deleting an account (the foreign keys are `ON DELETE SET NULL`) always works, even when a legacy invalid transfer references it. `down()` drops the constraint and discards nothing.

## [7.6.2] — 2026-11-12

### Fixed
- **Merge import no longer duplicates records** (issues #567, #478). Merge mode used to dedupe only debts, income sources, bonuses, bills, recurring items and sinking funds, by name, so re-importing your own export doubled expenses, emergency funds, transfers, retirement snapshots and more. Every collection now dedupes by a natural key in the new pure `src/mergeDedupe.js`: name (accounts, people, debts, income, bonuses, bills, recurring items, sinking funds), name + date (expenses), account (emergency funds), from + to + amount + date (transfers), account + date (retirement snapshots), account + statement end date (reconciliations), creation time (plan history) and account + date + amount + name (manual transactions). Account references are remapped before comparing, so a re-import creates zero new records.
  - **Repeats inside one file** are collapsed too: a file listing the same debt twice now creates one debt. Ledger override and cleared keys for the repeat attach to the surviving record.
  - **Result message** lists the skipped count for every type ("Merge complete. Skipped duplicates: Debts: 1, Transfers: 1."), in English, Spanish and Polish.

## [7.6.1] — 2026-11-12

### Fixed
- **Recurring transfers no longer count as income or spending in Reports** (issue #566). A recurring template of type `transfer` posts a negative leg on the source account and a positive leg on the target, both `type: 'recurring'`, and the Reports aggregators read the positive leg as income and the negative one as spending (a $300 savings sweep inflated Reports income, appeared as a source in the Money Flow Sankey and as "Savings" spending). The legs now carry `isTransferLeg`, and the shared `isTransferLegTx(tx)` predicate (`utils.js`) makes Summary, Cash Flow, Money Flow, Variance, Spending, derived category budgets, the Money Flow Sankey and the Net Worth projection's income skip them. Account balances, Forecast and Ledger running balances are unchanged, and Reports income now matches Health's cash-flow income plus interest.

## [7.6.0] — 2026-11-11

### Added
- **Manual one-off transactions in the Ledger** (issue #584). An "Add Transaction" button on the Ledger toolbar opens a modal with account, Expense/Income, a positive amount, date, description, category (with the shared category suggestions) and an optional memo. The amount is stored signed (negative means money out).
  - **Everywhere at once.** `buildProjectedAccountTransactions()` emits each record as one `type: 'manual'` leg on its own date, keyed `manual|<id>|<accountId>|<date>`, so account balances, Forecast, Net Worth and every report include it. The reports classify a manual outflow like an expense (Spending under its category, Cash Flow, Variance, Summary, the Money Flow Sankey, the Calendar) and an inflow as income.
  - **Actuals, not budgets.** Derived category budgets (`computeDerivedBudgetByCategory`) skip manual transactions. Otherwise an unplanned purchase would raise its category's budget by exactly the overspend and hide it.
  - **Cleared by default, never overridden.** A new record is marked Cleared, since it already happened. Its Ledger row shows a "Manual" badge and inline Edit/Delete instead of the override button, so the record itself is the one place its amount lives. An edit that moves the date or account carries the Cleared flag over to the new key, and a delete removes it.
  - **Validation in one place.** `sanitizeManualTransaction()` and `isValidManualTransaction()` (`src/sanitizers.js`) require an account, a description, and a finite non-zero amount up to 1e9. Import uses them, and so does the server route: an invalid POST or PATCH is a 400, never stored. Errors in the modal show inline, and a failed save keeps it filled for a retry (#460).
  - **Storage.** Migration `1755600000033` adds `manual_transactions` (with `row_version`; `account_id` `ON DELETE SET NULL` like every other account FK) behind `/api/manual-transactions`. The collection rides JSON export/import (orphans dropped with a warning), replace/merge import with account and ledger-key remapping (`SOURCE_MAP_BY_TYPE` gains `manual`), rollbacks, Clear All Data and live refresh. `src/manualTransactions.js` is lazy-loaded and precached by the service worker.
  - **Strings** in en/es/pl. The i18n render guard covers the modal (add with a validation error, and edit).
  - **Tests:** `tests/unit/manualTransactions.test.js` (sanitizer and validator, import and orphan rules, Ledger generation, balances, Spending, derived budgets, Cash Flow and Summary classification); server route tests in `crudResources.test.js` (shared CRUD/IDOR cases, plus rejection of a zero, non-numeric, missing or oversized amount and a blank name, a PATCH to zero, and account deletion) and `fieldParity.test.js`; `tests/features/test_manual_transactions.py` (add expense and income, inline validation, failed save, edit with the Cleared key carried over, delete with cancel, reload, reports, a real JSON export → import round trip, Clear All, keyboard, account preselect).

## [7.5.4] — 2026-11-11

### Performance
- **Balances and the Forecast no longer rebuild every account's ledger per account** (issue #518). `computeAccountBalance()` asked for one account's month but built the projection for all of them, and Forecast, the Accounts balance sort, Health and Net Worth called it once per account (Forecast also once per month).
  - **Render-scoped cache.** The new leaf module `src/projectionCache.js` memoizes `buildProjectedAccountTransactions()` by window, but only inside a synchronous `withProjectionCache(app, fn)` scope. `renderPageData`, `updateUI`, the Reports tab dispatcher, Forecast, Accounts, Health and the Net Worth renders and snapshot open one. Outside a scope nothing is cached, so data changed between renders is never served stale.
  - **Invalidation.** Every write helper (`pgPost`, `pgCreate`, `pgPatch`, `pgDelete`, `pgPut`, which carry every add, edit, delete, override and Cleared change) drops the open scope's entries, for the rare render that changes data part-way through.
  - **Also:** the Accounts balance sort computes each balance once instead of twice per comparison; the Forecast total's intra-month low reads each month once for all accounts (regrouped in account order, so same-day ties walk as before); `formatMonthYear` reuses one `Intl.DateTimeFormat` per locale.
  - **Measured** in Chromium on the audit dataset (30 accounts, 200 recurring templates, 50 debts): Forecast total at 12 months takes 82 ms (the audit measured 991 ms) with 13 projection builds instead of one per account per month; all 30 account balances take 1.3 ms (was 18 ms); the Accounts balance sort builds once per render. Values are unchanged.
  - **Tests:** `tests/unit/projectionCache.test.js` (scope, nesting, invalidation, equality with uncached results, build counts, the old intra-month-low walk) and `tests/features/test_projection_cache.py` (build counts and timing of the real renders, sort order, override and new-record invalidation).

## [7.5.3] — 2026-11-11

### Security
- **Dev toolchain: minimatch pinned to `^11.0.8`** (Dependabot alert #33, GHSA-g3hv-75wg-m249). Jest, Stryker and `test-exclude` pulled minimatch 9.0.9 and 10.2.6, both open to a glob-pattern denial of service; an npm `overrides` entry in `package.json` now resolves every copy to 11.0.8. Dev-only: none of this ships to the browser or the server image. The low-severity deepmerge alert (#27, via `jest-config`) has no patched release and only ever merges our own Jest config.

## [7.5.2] — 2026-11-11

### Fixed
- **Clear All Data and replace-mode import no longer deadlock in Postgres** (issue #608). `pgDeleteAll` sent all ~20 collection DELETEs together, 6 in flight. `DELETE FROM accounts` runs its foreign keys' `SET NULL`/`CASCADE` on 13 child tables, so when a child table was being deleted at the same moment, Postgres aborted one request with `deadlock detected`. The result was a 500, a sync-error banner and part of the data left behind. It also caused intermittent test failures, since every test resets through it.
  - **Deletion now runs in child-first layers:** every collection nothing references, in parallel (along with plan settings and milestones), then debts and persons, then accounts. A parent is only deleted once nothing references it.
  - **The layers come from the new pure `src/resourceDeletion.js`** (`RESOURCE_TABLES`, `RESOURCE_PARENTS`, `deletionLayers`). Jest covers it with a Stryker score of 100%. `ALL_RESOURCE_PATHS` moved there from `postgresSync.js`.
  - **`server/test/resourceDeletion.test.js`:**
    - compares `RESOURCE_PARENTS` with the database's real foreign keys in both directions;
    - checks that every collection is mounted on a route for its declared table, and that no table-backed route is missing;
    - wipes seeded data in layers five times over.
  - **`tests/features/test_clear_all_order.py`** logs when each DELETE starts and ends during a real `pgDeleteAll`. It asserts that no parent starts before its children finish, that every collection is deleted once, and that the server ends up empty. On the old code it fails with 16 ordering violations.

## [7.5.1] — 2026-11-11

### Fixed
- **A new record is only shown once the server has saved it** (issues #460, #593). Every add (accounts, debts, income, bonuses, bills, expenses, people, recurring templates, emergency and sinking funds, transfers, reconciliations, retirement snapshots, plan history) now goes through `pgCreate` in `src/postgresSync.js`. It POSTs first and adds the record to `app.*` with the server's id.
  - **Failed saves leave nothing behind (#460).** A 5xx or network error used to keep the record on screen under a temporary `Date.now()` id; later edits to it went nowhere. Now the record is never added, the sync-error banner shows, and the form (or the transfer, snapshot or reconcile modal) stays filled for a retry. A failed reconciliation also leaves the account balance unchanged.
  - **No temporary ids in dropdowns (#593).** A just-created account is offered for linking only once it has its server id, so an income or recurring template linked to it is no longer rejected with `400 VALIDATION_FAILED`.
  - **Balance history** drops an entry the server didn't save, instead of keeping it under a local id that a later PATCH would 404 on.
- **Forms are locked while a save is pending** (issue #459). The new `withBusy` helper in `src/utils.js` marks the form or modal `aria-busy`, disables its buttons, selects and checkboxes, and makes its text fields read-only until the save settles. A second submit in the meantime is ignored, so a double click creates one record, and nothing typed during the wait is lost to the form reset.
- **Frontend container no longer reports unhealthy** (issue #530, PR #541, thanks @Aryanban). The healthcheck in `Dockerfile` and `docker-compose.yml` now targets `http://127.0.0.1:80/`. `localhost` resolved to `::1` first, and nginx listens only on IPv4. No IPv6 listener was added, because nginx fails to start on hosts with IPv6 turned off.
- **The legacy-import prompt lists its counts as a sentence** (issue #513, PR #561, thanks @venki4518). It uses `Intl.ListFormat` with the active locale: "1 debt and 1 account", "1 deuda y 1 cuenta". The Backup & Restore import summary keeps its comma join until its English strings are translated.

### Tests
- **Retrying a failed legacy-data transfer** (issue #467, PR #483, thanks @hrithiksaini99). The first transfer fails, the modal stays usable, and the retry imports everything and removes the legacy key. Persistence is checked after a reload.

### CI
- **Playwright jobs no longer depend on the Ubuntu package mirror** (PR #607). The new `.github/actions/install-playwright` installs Chromium, checks that it launches with the runner's own libraries, and runs apt (`playwright install-deps`, with a timeout and one retry) only if it doesn't. On 2026-11-11 a mirror outage failed all 19 Playwright jobs before a test ran.

## [7.5.0] — 2026-11-09

### Added
- **Refresh across tabs and on returning to a tab** (issue #575). The design is in `docs/superpowers/specs/2026-11-09-row-version-and-refresh-design.md`.
  - **Same-browser tabs.** Every successful write fires `myfinances:data-written`. The new `src/liveRefresh.js` relays it on a `BroadcastChannel`, and other tabs of the same browser refresh within about a second; the writing tab doesn't refresh itself.
  - **Returning to a tab.** A tab hidden for at least `REFRESH_ON_FOCUS_SECONDS` (default 60; 0 means every return) re-reads the server when it is shown again.
    - The value is configured through env: `docker-compose.yml`, then `docker-entrypoint.d/40-ga-env-config.sh`, then `window.__ENV__`.
    - The script accepts whole seconds only, strips leading zeros, and drops anything else with a warning. It also gained `ENV_CONFIG_OUT` for tests.
  - **How a refresh runs.** It loads into a scratch object and applies the result only if no write started meanwhile, then re-seeds the record shadows (#578), reconciles recurring paid state and re-renders the open page.
    - The user's Ledger filters and sort and Forecast range are kept.
    - It waits while a save is pending, an inline edit or dialog is open, or focus is in a text field.
    - The pure decisions are in `src/refreshPolicy.js` (Jest-tested, Stryker 100%).

### Fixed
- **Records deleted elsewhere no longer show "check your connection"** (issue #565). A PATCH or DELETE that finds the record gone (404) now shows `#recordGoneBanner`, "This item was changed or deleted in another tab or device", with a Reload action (`app.refreshFromServer()`). The stale copy stays on screen until Reload, or the next refresh, removes it, so nothing vanishes mid-edit.
  - A 404 when deleting a keyed Ledger override or cleared flag is already-absent and now stays silent; before, it showed the connection banner.
  - `pgDelete` now returns a promise.

## [7.4.0] — 2026-11-09

### Fixed
- **A stale tab or device no longer reverts edits made elsewhere** (issue #563). Every record edit used to PATCH the whole in-memory record, so a tab loaded earlier wrote back old values for fields it never touched. For example, tab A renamed a debt, stale tab B changed its balance, and the server ended up with the old name.

### Added
- **Optimistic concurrency with a row version** (issue #578).
  - **Server.** Migration `1755600000032` adds `row_version` to every CRUD table. `crudRouter` returns it as `rowVersion` and increments it on each PATCH.
    - A PATCH carrying a `rowVersion` is checked atomically in the UPDATE. A stale version gets `409 CONFLICT` with the current row and writes nothing.
    - A PATCH without one is still accepted unchecked, so a tab on the cached pre-upgrade app keeps working until it reloads.
    - A malformed version is rejected with 400.
  - **Client.** `postgresSync.js` keeps the last server-confirmed copy of each record and diffs every `pgPatch` body against it. It sends only the changed fields plus the version, and sends nothing when nothing changed. PATCHes to one record are queued, so rapid edits don't conflict with each other. No call site changed.
  - **Conflicts.** On a 409, changes the other side made to different fields are merged in and the edit is resent. When both sides changed the same field, the new `#syncConflictModal` asks: "Keep my changes" or "Use the other version". Escape keeps the other version.
  - **New module.** The pure diff and conflict helpers live in `src/recordVersions.js` (Jest-tested, in the Stryker scope at 100%).
- **Design spec:** `docs/superpowers/specs/2026-11-09-row-version-and-refresh-design.md`. It also covers the follow-up cross-tab refresh (#575, #565).

## [7.3.1] — 2026-11-09

### Fixed
- **Importing a backup no longer orphans Ledger overrides and Cleared flags** (issue #520). These are keyed `type|sourceId|accountId|date`. A replace or merge import, and the legacy browser-data transfer, gave every record a new server id but stored the keys unchanged, so overrides and Cleared state silently stopped applying and balances and forecasts went back to template amounts.
  - Both id segments of every key are now rewritten through the same id maps the records went through. Ledger `interest` rows map through the account ids, and `savings` rows are matched across emergency and sinking funds by the key's account. The logic lives in the new pure `src/ledgerKeyRemap.js` (Jest-tested, in the Stryker scope at 100%).
  - In a merge, a record that matches an existing one by name keeps the imported keys on that existing record.
  - Keys whose record or account isn't in the file, or that are malformed, are dropped instead of being stored as orphans. The import result lists one summary warning for each kind (Ledger Override, Ledger Cleared Flag).
  - Keys already orphaned by an earlier import can't be recovered automatically. Re-importing the original backup restores them.

## [7.3.0] — 2026-11-08

### Fixed
- **Large imports no longer fail with `ERR_INSUFFICIENT_RESOURCES`** (issue #519). Replace and merge imports, their rollbacks, the legacy browser-data transfer, `pgDeleteAll` and balance-history seeding sent one request per record with a bare `Promise.all`. A backup with 2,000 Ledger overrides and 1,000 cleared flags put about 3,000 requests in flight; Chromium aborted some, the import failed, and the rollback (same fan-out) could fail too, leaving the server partly wiped. Every fan-out now goes through a pool of 6 (`IMPORT_CONCURRENCY`).
  - New pure `src/concurrency.js`: `mapWithConcurrency` (order-preserving; after the first failure it starts nothing new, lets running requests settle, then throws, so nothing is still writing when the rollback starts) and `mapSettledWithConcurrency` (the merge rollback's deletes). Jest-tested and in the Stryker scope.
  - The CRUD collections are now posted one collection at a time, each through the pool, instead of all collections at once.
- **Ledger Clear filters resets the page size** (found via #544). It removed the stored filters, page size included, but left the in-memory page size, so the old size stayed until the next reload.

### Tests
- **Element-missing skips are now failures** (issue #544). Two Ledger Clear-filters tests looked for `#clearFiltersBtn` (the app's id is `#ledgerClearFiltersBtn`) and skipped on every run. They also needed an active filter, since the button only renders while one is set. `test_ledger_filter_persistence.py` now seeds real server data, waits on state instead of sleeping, and adds a negative test (no button without an active filter). The other 14 `if not el: pytest.skip(...)` guards (in `test_p1_batch2.py`, `test_validation_modals.py` and `test_spending_ui.py`) are asserts.
- New `tests/features/test_skip_guard.py` (shard K): a static scan fails on any `pytest.skip` guarded by a missing-element check (`if not el`, `is None`, `query_selector`, `locator`, `is_visible`, `.count()`). Date- and environment-dependent skips are unaffected. A genuine case can opt out with `# skip-ok: <reason>`.
- New `tests/features/test_import_concurrency.py`: a 2,000-override + 1,000-cleared replace import succeeds with at most 6 write requests in flight (recorded by wrapping `fetch`); merge is bounded; a failing import's rollback is bounded and restores the prior data; after a failure no further requests start; an empty import sends no record writes.
- New `tests/unit/concurrency.test.js`.
- **#543 verified:** community PR #562 (thanks @Aryanban) made `test_plan_history.py` wait for the history entry. Ten consecutive local runs pass, and recent `main` CI runs are green.

## [7.2.0] — 2026-11-08

### Accessibility
- **Dark-mode error text passes contrast** (issue #484). A new `--danger-text` token (`#dc2626` light, `#f87171` dark, `#ff6b6b` high contrast) is used for error text: `.login-gate-error` (sign-in and Settings → Security), `.pg-migration-error`, `.error-message`, `.recon-range-error` and `.recon-diff--neg`. Dark error text was `#dc2626` on `#1e293b` (3.0:1); it is now 5.3:1. `--danger-color` itself is unchanged, because it is also the background of white-text danger buttons. `styles-csp-classes.css` had its own hard-coded `.pg-migration-error` colour, which now uses the token too.
- **"Forgot password?" link and the sign-in focus ring in dark mode** (issues #485, #486). `.link-btn` is `#60a5fa` (5.75:1; `#93c5fd` on hover/focus), and a focused sign-in field gets a `#60a5fa` border and a 3px solid ring instead of a 2.8:1 border and an 18% halo.
- **Reports tab-group labels are no longer faded** (issue #487). Inactive labels were dimmed with `opacity: 0.55` (2.3:1 light, 3.0:1 dark). They are now an outlined muted-text label, and the active group's label is a filled pill (primary blue with white text; `#60a5fa` with dark text in dark mode).
- **Positive amounts in light mode** (issue #488). Green amount text moves from `#059669` (3.8:1 on white) to `#047857` (5.5:1): account balances, Money Flow differences, income cards, recurring inflows, Plan schedule principal/stimulus, and Home Purchase status. Bonus amounts move from `#d97706` (3.2:1) to `#b45309` (5.0:1). `.principal` gets a dark-mode colour, which it never had. Dark mode is otherwise unchanged.
- **Same problems elsewhere, fixed while here:** the "Mark complete"/"Paid off" buttons and the calendar income chip (white on `#059669`, 3.8:1) now use `#047857` (5.5:1); Ledger income amounts (`.text-income`) and the schedule's stimulus badge use `#047857` in light mode; and dark-mode Ledger expense amounts (`.text-expense`) move from `#ef4444` (4.0:1) to `#f87171` (5.3:1).
- **Plan net breakdown** (issue #489): `.strategy-net-breakdown` drops `opacity: 0.8` (4.3:1 → 6.8:1).
- **`<html lang>` follows the UI language** (issue #497, WCAG 3.1.1). `i18n.js` sets `document.documentElement.lang` when it loads (so the sign-in and unreachable screens are covered) and on every `setLocale()`.
- **Focus returns to Transfer after a failed legacy-data import** (issue #490). The button was disabled while loading, which dropped focus to `<body>`; now Enter retries straight away.

### Tests
- New `tests/ui/test_contrast_fixes.py` (shard `test-ui-a`) measures rendered contrast from computed styles, compositing translucent backgrounds and ancestor opacity (`tests/ui/contrast_utils.py`), in light and dark mode. Negative cases: light-mode error text and `--danger-color`/`.btn-delete` are unchanged, high contrast keeps its own red, positive and negative balances stay distinguishable.
- New `tests/features/test_html_lang.py`: lang after a Settings change and after reload (es, pl), back to English, an unknown locale and a tampered stored locale fall back to `en`, and the sign-in screen already has the right lang.
- `tests/postgres/test_legacy_local_data.py`: a failed import leaves focus on Transfer, and Enter retries successfully.
- `tests/ui/test_reports_nav.py`: the active group label is filled; inactive labels are no longer dimmed.

## [7.1.0] — 2026-11-08

### Fixed
- **A stale tab or device no longer overwrites plan settings** (issue #564). `saveToStorage(app, fields)` now PATCHes only the plan-settings fields it is given (`monthlyPayment`, `strategy`, `perMonthStimulus`, `ledgerSettings`, `forecastSettings`, `retirementTargetDate`, `homePurchasePlan`, `budgetCategories`). Before, every save sent the whole row, so a tab opened earlier reverted category budgets, the home purchase plan, the retirement target and the strategy set elsewhere. The server already accepted partial PATCHes.
  - The Plan form's payment and strategy are read from the page only when those fields are saved (Calculate, "Use this amount"), so an amount typed but never calculated is no longer saved as a side effect.
  - Called with no known field, `saveToStorage` sends nothing and logs a warning, so a forgotten argument can never fall back to writing the whole row.
  - The PATCH body is built by the new pure `src/planSettingsPatch.js` (Jest-tested, in the Stryker scope).
- **Schedule-table stimulus amounts are saved** (issue #595). Editing a month's stimulus called `saveToStorage()`, whose body never included `perMonthStimulus`, so the value was lost on reload.
- **Awarded net worth milestones are saved** (issue #596). Awarding one called `saveToStorage()`, which never sent milestones; it now POSTs `/api/plan-settings/milestones`.

### Performance
- **Record changes no longer PATCH `/api/plan-settings`** (issue #521). About 70 add/edit/delete/archive/Cleared paths called `saveToStorage()` after their own record request, doubling the requests of each edit. Those calls are removed; the records were always written by their own `pgPost`/`pgPatch`/`pgDelete`.
  - Ledger filter and sort changes, which only reached the server as a side effect of those calls, now save `ledgerSettings` explicitly. During a Spending cross-navigation the user's own filters are stored, as the device copy already did.

### Tests
- New `tests/features/test_plan_settings_partial_save.py`: two-tab staleness (budget vs. strategy, account add vs. retirement/home plan), no plan-settings PATCH from record mutations, single-field PATCH bodies, Ledger sort, stimulus and milestone persistence, and no request without a known field.
- New `tests/unit/planSettingsPatch.test.js`; `tests/unit/storage.test.js` covers the field-scoped save.
- Tests that called `app.saveToStorage()` after seeding records in memory dropped the call (it never saved records); tests that save plan settings now name the field.

## [7.0.1] — 2026-11-08

### Tests / CI
- **Tests no longer race async saves** (issue #592). Since 7.0.0, adding an account or debt waits for the server before it swaps in the real id, re-renders and closes the form. Tests that clicked Submit and moved on could pick the account's temporary id in an income dropdown (the server rejected the income with a 400), or click the Add Debt toggle while the form was still open and close it. Both failed CI intermittently.
  - New `tests/conftest.py` helpers: `submit_account_form` and `submit_debt_form` (plus `_async` twins) click Submit and wait for the save to finish; `open_debt_form` opens the Add Debt form only when it is closed. `create_account` and `create_debt` use them.
  - Every account and debt Submit click in `tests/` now waits, or is marked `# submit-no-wait: <reason>` where the save is meant not to finish (validation rejections, deliberately failed requests).
  - New `tests/features/test_async_submit_guard.py` (shard K) fails CI when a Submit click on either form is not followed by a wait.
  - The guard exposed a test that tested nothing: `test_xss_in_debt_name` left a credit card's required fields blank, so validation rejected it and no debt was created, and it read a class (`.debt-card-name`) that debt cards don't use. It now creates the debt and checks that the name renders as inert text with no injected `onload` element.
  - The negative fixed-amount debt test now checks `app.debts` and that the form stays open, instead of the page text straight after Submit.
- **Plan-history tests wait for the history entry** (issue #543, PR #562, community contribution). They read `app.planHistory` before the server POST had returned.

### Maintenance
- **Docker:** the root `.dockerignore` now excludes `node_modules/` at any depth and `server/test/`, and the server image sets ownership with `COPY --chown` instead of a separate `chown -R` layer (issue #532, PR #542, community contribution).
- **Unused code removed:** two unreferenced `toolbar.dataTransfer*` locale keys and several dead CSS rules (issue #537, PR #540, community contribution).

## [7.0.0] — 2026-11-03

### BREAKING
- **Browser-only storage is removed.** MyFinances now requires a running MyFinances server (the Docker stack: nginx + Node + PostgreSQL). Local Storage and Session Storage modes are gone, and so is `python -m http.server` support.

### Upgrade
1. Optionally export JSON from 6.x (Account menu → Backup & Restore → Export Backup).
2. Deploy the Docker stack (see `DEPLOYMENT.md`).
3. Sign in. The first sign-in needs an account: `setup.sh`/`setup.ps1` create one for you. For a manual deployment either start the server once with `ALLOW_SETUP=true` to get the setup screen (then unset it), or create the user with `docker compose run --rm server node scripts/create-user.js`.
4. Accept the one-time prompt that imports leftover browser data. If the server already has data, the prompt offers to download this browser's data as a JSON backup, or to remove it. Declining the import also downloads a JSON backup before the browser copy is removed.

Browser data is stored per origin, so the import prompt only appears when 7.0 is served from the same scheme, host and port as 6.x. If the address changes, export JSON from 6.x first (Account menu → Backup & Restore → Export Backup) and import it after signing in.

### Added
- **"Can't reach your MyFinances server" screen** with a "Try again" button. Boot gives up after 8 s on the probe and 20 s on the data load.
- **Persistent "Couldn't save your last change" banner** when a write to the server fails.
- **One-time cleanup prompt** for legacy browser data.
- **Concurrent sign-in prompts collapse into one.**
- **`docker-compose.dev.yml`**, which bind-mounts the frontend for development.

### Removed
- The Settings storage selector, the storage quota warning, and `python -m http.server` support.

### Fixed
- **Postgres mode silently dropped fields.** They are now persisted (migration `1755600000031`):
  - debt `notes` and `nextPaymentDue`
  - recurring template `archived`
  - sinking fund order, `archived` and `completedDate`
  - emergency fund `autoSyncBalance`
  - ledger override `memo`
  - income `updatedAt`
- Debt `updatedAt` is now stored as a date.
- Postgres merge import now reports skipped duplicates.
- Clear All Data now clears every collection in memory.
- An expired session during load leads to sign-in instead of the unreachable screen.
- A write rejected with 401 mid-session is retried once after sign-in instead of being lost.
- Declining the legacy browser-data import no longer deletes the only copy: a JSON backup is downloaded first.
- The manifest, meta description and guide no longer claim data stays in the browser.

### Security
- The service worker no longer caches `/api`, `/auth` or `/calendar.ics` responses. Financial data previously landed in Cache Storage.
- A static test now forbids financial data in browser storage.
- The server sends `Cache-Control: no-store` on every `/api` and `/auth` response, so a still-running 6.x service worker cannot cache financial data during the upgrade.
- `/auth/password-policy` has its own rate limit.

### Tests
- The whole Playwright suite now runs against a real Postgres stack.
- CI builds the images once per run and shares them across shards.
- `.gitattributes` forces LF line endings on `.sh` files.

## [6.67.0] — 2026-11-03

### Added
- **Password security** (issue #456), for the optional self-hosted PostgreSQL server. It follows NIST SP 800-63B rev 4 and applies wherever a password is set: first-run setup, the reset link, the new change-password form and `create-user.js`. Login is unchanged, so an existing shorter password still signs in.
  - **Rules:** 15–128 characters counted as Unicode code points; spaces and any character allowed; no composition rules. Rejected: repetitive or sequential passwords (`aaaa…`, `12345…`, `qwerty…`, a block typed twice), the bundled SecLists 10,000 most common passwords (MIT, see `docs/third-party-notices.md`), and passwords containing the app name or the email name. The shared rules are the new pure `src/passwordPolicy.js`, used by both the browser and the server.
  - **Optional breach check:** `SECURITY_CHECK_BREACHED_PASSWORDS=true` (the issue's `Security:CheckBreachedPasswords`, off by default) checks new passwords against Have I Been Pwned with a k-anonymity range query. Only a 5-character SHA-1 prefix leaves the server, with response padding requested. It fails open on a timeout or network error, so a server with no internet access never blocks a password change. `SECURITY_BREACH_CHECK_URL` can point at a self-hosted mirror.
  - **Localized rejections:** the server returns a `reason` code and the app shows its own English, Spanish or Polish explanation.
  - **Strength meter** on setup, reset and change-password (never on sign-in). The level is written out in a polite live region linked to the field ("Password strength: Fair") with a hint, so colour is never the only signal; the bar is decorative. It is advisory and never blocks a submit.
  - **Settings → Security** (new fifth tab): change your password while signed in, with current password, new password and confirmation. On success every other session is signed out, any outstanding reset link stops working, and the calendar feed link must be regenerated. In Local/Session Storage mode the tab explains that there is no account.
  - **New endpoints:** `POST /auth/change-password` (session + CSRF, rate-limited on failures) and anonymous `GET /auth/password-policy`.
- **Login gate translated** into Spanish and Polish (all labels, buttons and messages).

### Changed
- **Minimum new-password length is 15** (was 12), per NIST for a password used as the only factor.
- **A successful password reset now signs out every session** and spends any other outstanding reset link for the account.
- **Hardening:** the breach lookup refuses redirects and stops reading a response over 512 KB (both fail open); `POST /auth/register` answers 409 before any policy work once an account exists; `POST /auth/login` answers a non-string password with the generic 401 instead of a 500.
- **Reset checks the link before the password**, so an invalid or expired link always answers "invalid or expired", and an unauthenticated request never triggers a breach lookup. A rejected password leaves the link usable for another try.

### Tests
- `server/test/passwordSecurity.test.js` (33 tests): each rule and its boundaries (14/15, 128/129, code-point counting), the HIBP check against a local stub (hit, miss, zero-count padding, prefix-only request, HTTP error, timeout, unreachable, flag off), change-password (session, CSRF, wrong current, unchanged, policy, success with session revocation, rate limit), reset (policy with token retry, invalid token, sign-out), and login with an existing 12-character password, plus the hardening below.
- `tests/unit/passwordPolicy.test.js` (Jest; `src/passwordPolicy.js` added to the Stryker scope) and `tests/ui/test_password_security.py` (Security tab in both modes, meter accessibility, localized errors in English/Spanish/Polish, login gate setup/sign-in/reset). The i18n render guard now scans the Security tab and the login gate's setup and reset modes.

## [6.66.1] — 2026-11-02

### Fixed
- **Mutation testing was scoring the wrong code** (issue #452). `stryker.config.mjs` scoped Stryker with hand-written line ranges that had drifted as `utils.js`, `sanitizers.js` and `retirementCalculator.js` grew; most no longer pointed at the functions their comments named. The ranges are now generated at config-load time from function names (`MUTATE_SCOPE` in the new `tools/strykerScope.mjs`, parsed with Babel), so they can't drift.
  - **Scope** is now exactly the functions `tests/unit` imports from those files, which adds the ones tested since the ranges were written (`normalizeMultilineText`, `computeNetIncomeAmount`, `sanitizePerson`, the person-remap helpers and others). `sanitizeParsedState` is excluded with a recorded reason.
  - **Thresholds** are recalibrated from the first accurate run, a score of 64.56% (was 48.77% against the wrong code): high 69, low 64, break 54.

### Tests
- `tests/unit/strykerScope.test.js` runs on PRs and fails when a scoped name doesn't resolve to exactly one declaration, or when a unit test imports a function from a scoped file without it being mutated or explicitly excluded.

## [6.66.0] — 2026-11-02

### Added
- **Settings-only export/import** (issue #326). Settings → Data & Storage has a new Settings backup block with Export settings and Import settings buttons.
  - **What's in the file:** theme, language, currency, and every option setting in `src/settings.js` that is safe to move between datasets, including Health budget thresholds and the Ledger export column choice. The file looks like `{ "type": "settings", "app": "MyFinances", "version": "1.0", "preferences": {…}, "settings": {…} }`. Financial data is never in it.
  - **Left out on purpose:** the storage backend preference (importing it would switch the browser into Postgres mode and the login gate), the surplus account (an account id that would point at nothing in another dataset), and Ledger filters (can hold account ids).
  - **Validation:** `SETTINGS_EXPORT_SCHEMA` in `settings.js` checks every key against its real range or allowed values. Unknown, invalid or `__proto__`-style entries are skipped and listed in the result, and the valid ones still apply. A full data export is rejected with an error that points to Backup & Restore. So are files over 100 KB, malformed JSON, and any major version other than 1.
  - **Languages:** translated in English, Spanish and Polish.

### Fixed
- **Settings PUT URL is now encoded.** `setSetting()` built `/api/settings/<key>` without encoding, so on the Postgres backend a Health budget threshold for a category containing `/` or `?` went to the wrong URL. An imported settings file could also have used this to send the PUT to another endpoint. The key is now `encodeURIComponent`-encoded, as `postgresImport.js` already did.

### Tests
- `tests/unit/settingsExport.test.js` (schema coverage, build, parse, rejections), `tests/features/test_settings_backup.py` (export contents, import applies without touching data, partial import, error cases, labels, URL encoding), plus an XSS case in `tests/security/test_xss.py` and a rendered result state in the i18n render guard.

## [6.65.0] — 2026-11-02

### Added
- **Account notes** (issue #286). Each account can hold an optional free-text note: up to 500 characters, multi-line.
  - **Where to edit:** a Notes box on the Add Account form and on the inline edit form.
  - **On the card:** the card shows the first line, cut at about 80 characters. A longer or multi-line note opens with a native expandable section.
  - **Sanitizing:** notes use the new `normalizeMultilineText()` in `utils.js`, which strips the same characters as `normalizeText` but keeps line breaks.
  - **Storage:** notes survive JSON export/import (replace and merge) and are stored on the Postgres backend.
  - **Languages:** translated in English, Spanish and Polish.

### Fixed
- **Postgres dropped two Retirement settings** (issue #451). A retirement account's "catch-up eligible" flag and HSA coverage type had no database columns, so on the self-hosted backend they reset to their defaults on every reload. Migration `1755600000030` adds them, along with `notes`.

### Tests
- **Notes (`test_accounts.py`):**
  - preview vs. expandable note
  - edit and clear
  - export/import in replace and merge modes
  - the 500-character cap, in both the form and the sanitizer
  - non-string notes from an import
  - legacy accounts without notes
- **XSS (`test_xss.py`):** note text stays inert on the card, in the expanded note and in the edit form.
- **Server (`crudResources.test.js`):** an `/api/accounts` test covers the notes, catch-up and HSA round-trip, truncation, and the invalid-HSA fallback.
- **Unit (Jest):** tests for `normalizeMultilineText`.
- **i18n:** the i18n render guard seeds account notes and opens them.

## [6.64.1] — 2026-11-02

### Fixed
- **Income inline edit no longer changes the frequency** (issue #446). The edit form's Frequency dropdown only offered Every other week and Once per month. Saving a weekly or twice-monthly income, even without touching the field, rewrote it to bi-weekly and changed its paydays everywhere. The dropdown is now built from the same four frequencies as the card label, and an unexpected value keeps the stored frequency.
- **Estimated annual income counts every frequency correctly** (issue #446). Weekly and twice-monthly incomes were multiplied by 12. Annual totals now use 52, 26, 24 or 12 paydays per year, and an unknown value counts as monthly.

### Tests
- **Income frequency (`test_income.py`):** seven tests in 16 cases:
  - saving without changes keeps each frequency;
  - the dropdown offers all four;
  - changing to each frequency persists;
  - per-frequency and mixed annual totals;
  - an unknown stored frequency renders and counts as monthly;
  - a tampered dropdown value is never stored.

  Eight of these cases fail on 6.64.0.
- **Ledger flake (`test_ledger.py::test_ledger_cleared_unchecking_clears_state_and_timestamp`):** the test intermittently failed because it clicked the Cleared checkbox again before the Ledger re-rendered, then read storage before the async save finished. It now waits for each state change.

## [6.64.0] — 2026-11-02

### Added
- **The whole app is translated into Spanish and Polish** (issue #317, part 5 — completes the issue).
  - **Reports:** every sub-tab (Calendar with its day modal, Spending with its drill-down and year-over-year mode, Income vs Expenses, Money Flow and the Sankey, Variance with Budget vs. Actual, Net Worth with its projection, Forecast, Summary), plus chart labels, screen-reader tables and the Net Worth toasts.
  - **Ledger:** the table, filters, sort chips, toolbar, the cross-navigation breadcrumb, and the override, export and mark-all-cleared modals.
  - **Generated transaction names:** "Transfer to/from X", "Interest", "Emergency Fund Contribution", "Balance Reconciliation", "Balance Rollover", unnamed-item fallbacks and forecast month labels follow the active language. They flow through to Reports, Forecast and Reconcile. Stored category values stay English and are labelled at render time (`categoryLabel()` gains Interest, Salary, Bonus and other built-ins).
  - **People:** the list, inline edit and the person-replacement modal.
  - **Settings:** the last untranslated text — tab labels, currency names and help, toggle help lines, the danger zone, and the "Clear ALL app data?" confirmation.
  - **Dates:** Reports month labels are locale-aware via a new `formatMonthLong()` helper in `utils.js`.

### Changed
- **Settings language note:** it now reads "Choose the language used throughout the app." instead of warning that some pages may remain in English.
- **Budget vs. Actual hint:** it pointed to "Liabilities → Budget → Category Budgets", but the sub-tab is called Expenses. It is corrected in all three languages.
- **Calendar day modal title:** it reads "January 5, 2026" instead of "January 2026 5".
- **Forecast warnings:** the month is no longer bolded, so each warning translates as one sentence.
- **CSV export:** the header row deliberately stays English.

### Tests
- **Coverage guard:** `test_i18n_coverage.py` adds `REPORTS_STATE` and `LEDGER_STATE` seeds covering every transaction source (transfers, interest, fund contributions, reconciliations, balance history, recurring transfer legs, overrides and cleared rows). It also adds 25 page entries: each Reports sub-tab and modal, the Ledger and its modals, People, and the four Settings tabs.
- **Seed workaround removed:** the `BASE_SEEDED_STATE` workaround for English ledger names is gone. Retirement and Reconcile now scan the full seeds.
- **Language names:** English/Español/Polski are added to `NON_TRANSLATABLE`, because the language picker shows each language in its own name.

## [6.63.0] — 2026-11-02

### Added
- **The Plan page is fully translated into Spanish and Polish** (issue #317, part 4).
  - **Covered:** payment inputs and results, the summary and schedule tables, the amortization modal, Strategy Comparison, the What-If and Refinance simulators, the target-date panel, plan history, the stale-plan and income warnings, the Calendar sub-tab, the six Plan charts (labels, axes, tooltips, screen-reader tables) and the debt-payoff milestone toast.
  - **Stored values:** strategy names stay as stored and are translated at render time.
  - **Dates:** long dates and month names follow the active locale via new `formatLongDate()` / `formatPlanMonth()` helpers in `utils.js`. `DebtCalculator` is unchanged, because CSV export shares it.

### Changed
- **Language switch on Plan:** switching language re-renders the calculated plan, the open chart and the calendar in place (`renderPageData('strategy')` with `resetToDefaults: false`).
- **Sentence emphasis:** a few sentences lose their inline bold so each translates as one string. The affected sentences are "Expected income this month", "Your planned payment is X% of…", "Net after all obligations", the target-date "Payoff by…" / "Total interest" lines, and the Strategy Comparison banner.
- **Fixed:** "1 months" now reads "1 month" in the time-to-pay-off line.

### Tests
- **Coverage guard:** `test_i18n_coverage.py` adds a `PLAN_STATE` seed and 18 Plan page entries. They cover each view, the Refinance outcomes, every target-date variant, and the warnings.
- **Scanner:** the scan now strips whole es-ES long dates ("15 de enero de 2026"), but only around real month names.
- **Flaky test fixed:** `test_xss.py::test_xss_in_calendar_day_modal_event_name` queried the Reports calendar before its lazy module rendered (intermittent "Expected a day cell" failure). It now awaits `renderReportsPage()` and waits for the cell.
- **XSS guard:** `test_target_payoff_xss.py`'s static guard follows the new `formatLongDate` line, and also asserts that the whole translated sentence is escaped.

## [6.62.0] — 2026-11-02

### Added
- **Liabilities and Recurring are fully translated into Spanish and Polish** (issue #317, part 3).
  - **Debts:** cards, fact tiles, payoff analysis, filters, sort and group-by, the inline edit form, the Ownership split control, and the Update Balance and Accelerate modals. Debt types get display labels; stored values stay English.
  - **Budget / Expenses:** the expense list and inline edit, the month navigator and the Category Budgets panel. Built-in categories get display labels through the new `categoryLabel()` in `i18n.js`.
  - **Recurring:** template cards, filters, the overdue toggle, the inline edit form, and the Mark-as-paid and Pause modals. Types and frequencies get display labels.
  - **Shared modals:** the alert, delete, archive and paid-off confirmations, and the $0-amount policy prompt.
  - **Plurals:** a new `plural(baseKey, count, vars)` helper in `i18n.js` picks `.one`/`.other` keys with `Intl.PluralRules`.

### Changed
- **Sentence emphasis:** a few sentences lose their inline bold (debt paid-off, minimum-payment trap, recurring "This month", and the Pause and Mark-as-paid descriptions), so each one translates as a single string.
- **Day ordinals:** "1st/2nd/3rd" suffixes are English-only; other languages show the bare day number.
- **Ledger:** the filter button's "Filters" label is translated too, because it shares the helper.

### Tests
- **Coverage guard:** `test_i18n_coverage.py` adds a Liabilities/Recurring seed (people, varied debts, expenses, fixed and derived category budgets, every recurring type including paused, skipped, archived and overdue templates) and 17 page entries covering each sub-tab, inline edit form and modal.

## [6.61.0] — 2026-11-02

### Added
- **Accounts, Income and Savings are fully translated into Spanish and Polish** (issue #317, part 2).
  - **Accounts:** cards, filters, sort, the inline edit form, the net-worth widget, and the account breakdown, balance history and transfer modals. Account types and retirement subtypes get display labels; stored values stay English.
  - **Income:** income and bonus lists, edit forms, the Income Trend chart, and the Bonus Advisor. Frequencies and categories get display labels.
  - **Savings:** the Emergency Fund, Sinking Funds (including archived funds and the Goal Complete modal) and Home Purchase sub-tabs.
  - **Shared:** alerts, confirmations, chart labels and captions, and per-item aria-labels (new shared `entity.*` keys).
  - **Dates:** month labels use the active locale instead of a hardcoded `en-US` format.

### Changed
- **Income card frequency label:** weekly and twice-monthly incomes now read "Every week" and "Twice per month (15th & last day)" instead of the raw stored value.
- **People:** the person picker's "— No person —" option is translated.

### Tests
- **Wider coverage guard:** `test_i18n_coverage.py` adds 10 page entries (accounts, accounts edit and filter, income and income edit, each Savings sub-tab, archived sinking funds, the home-purchase variants) and a much larger seed. Retirement and Reconcile keep the original small seed, because Ledger-generated transaction names are translated in a later part.

## [6.60.0] — 2026-11-01

### Added
- **Retirement and Reconcile pages are fully translated into Spanish and Polish** (issue #317, part 1 of the full-coverage work).
  - **Retirement:** 54 Spanish/Polish entries were English placeholders, so the page stayed English in every locale. They are now real translations, as are the IRS-limit progress label and the Log Balance modal. The projection chart's month labels now use the active locale instead of a hardcoded `en-US` format.
  - **Reconcile:** the page, its history table, the Reconcile modal and the Save Progress modal, plus validation messages.
  - **Health/Settings:** 39 keys added since the pilot (Debt-to-Asset, FIRE, auto net-worth snapshot) had no Spanish/Polish entry and fell back to English. They are translated now.
  - **Shared pieces:** `common.*` keys for Save/Cancel/Close/Delete/Edit/Print, and `accountTypeLabel()` for account-type names (stored values stay English).

### Changed
- **Switching language re-renders the open page.** `setLocale()` used to re-render only Health; now it refreshes whichever page is open.

### Fixed
- **Recurring paid state after a start-date edit** (#434 follow-up). Reconcile decided a month was "legacy" from the cleared state of the *current* occurrences only. Moving a weekly template's start date so no new date matched a cleared one made a Ledger-owned month look legacy, and every moved occurrence was auto-cleared. It now checks for any cleared key for that template and month. This surfaced as `test_new_occurrence_in_paid_month_is_not_auto_paid` failing in CI on 2 November, because the test's dates only overlap on some days. A new date-independent test covers it.

### Tests
- **New `tests/features/test_i18n_coverage.py`:**
  - **Parity:** `es.js`/`pl.js` must have exactly `en.js`'s keys, with matching `{placeholders}` and no English stubs (outside a short allowlist).
  - **Render guard:** each translated page is loaded in a pseudo-locale (every string wrapped in `⟦…⟧`) with seeded and with empty data. Any unbracketed text, `aria-label`, `title` or `placeholder` fails the test.
  - **Negative control:** proves the scan catches an injected English string.

## [6.59.2] — 2026-11-01

### Security
- **Dependency alerts cleared** (issue #380, follow-up to 6.59.1).
  - **Server (runtime):** `node-pg-migrate@9.0.0`, the latest stable release, pins `glob ~13.0.0`, which is vulnerable (GHSA-3g3m-2fjr-6pw4) and pulls in vulnerable `minimatch@10` (GHSA-g3hv-75wg-m249). `server/package.json` now has a scoped `overrides` entry, `node-pg-migrate → glob ^14.0.3`, which brings in `minimatch@11.0.3`. `npm audit` for `server/` now reports 0 vulnerabilities. Verified by running all 29 migrations against Postgres 16.
  - **Dev tooling (root, never shipped):** a lockfile-only `npm audit fix` updates `@stryker-mutator/*` from 10.0.0 to 10.1.1 (which fixes the high `zod` GHSA) and `qs` from 6.15.1 to 6.17.1, plus in-range Babel patch releases.
  - **Still open:** `minimatch` and `deepmerge` inside Jest's own dependency tree. npm's only fix would downgrade Jest to 29 or Stryker to 3, so they are left as is. They are dev-only and only ever process repo-controlled paths and config.

## [6.59.1] — 2026-11-01

### Security
- **Pipeline security baseline** (issue #380, aligned with BookWheel #257).
  - **`ci-complete` job:** `ci.yml` gains one job that waits on every other CI job and fails if any failed or was cancelled. The `main` ruleset now requires this one check instead of listing every job by name. That list had drifted: `test-features-h/i/j/k`, `test-ui-c/d` and `test-server` ran but were never required, and `mutation-testing` was "required" but never runs on PRs.
  - **Drift guard:** `tests/features/test_ci_shard_coverage.py` now fails CI if a job is missing from `ci-complete`'s `needs`. It also fails if a `needs` entry names a job that doesn't exist, if `if: always()` is dropped, or if an exempt job starts running on PRs.
- **Fixed CodeQL alert #172** (`js/xss-through-dom`, high). When the target payoff date summary was unavailable, the Plan page's result fell back to the raw `#targetPayoffDate` input text inside `innerHTML`. It now formats the parsed date and escapes it. Guarded by `tests/security/test_target_payoff_xss.py`.
- **Documentation:** the branch-protection and merge rules are now in `SECURITY.md`, `AGENTS.md` and `CLAUDE.md`: never merge a red PR with the override, and never push to `main` directly.

## [6.59.0] — 2026-11-01

### Added
- **Coast FIRE date on the Retirement page** (issue #346). The projection panel now shows the earliest month you could stop contributing and let investment growth alone reach a target balance by your retirement date.
  - **Target:** a new "Target balance" input (generic setting `retirementCoastTarget`, so it reaches Postgres and export/import with no migration). When blank, it uses Health's FIRE number (annual bills + expenses × the FIRE multiplier from #361). It is never derived from the contribution-inclusive projection, which was why #346 was blocked.
  - **Results:** one aggregate result across all non-pension retirement accounts for each scenario (conservative / moderate / aggressive), each account at its own scenario rate. Possible results:
    - "You've reached Coast FIRE!"
    - a month and year, with the months remaining
    - "Contributions required through retirement"
    - the same, with the projected shortfall.
  - **Pensions:** pension accounts are excluded, with a note.
  - **Validation:** an invalid target (≤ 0 or above $1T) is rejected inline and not saved. Clearing the field goes back to the FIRE number.
  - **Implementation:** a new pure function, `computeCoastFire()` in `retirementCalculator.js`. It scans each month and checks "contribute until month t, then only compound"; at t = N the value equals the existing projection. It has Jest unit tests and is in Stryker's mutation scope. `computeFireNumber()` (`settings.js`) is now shared by Health's FIRE card and this feature.

### Fixed
- Stryker's `splitGrowthFromContribution` line range in `stryker.config.mjs` now matches the function's new position in `retirementCalculator.js`.

## [6.58.0] — 2026-11-01

### Added
- **"What affects your credit?" explainer on the Health Credit Utilization card** (issue #337). A collapsed `<details>` section at the foot of the card covers the five common credit factors: utilization, payment history, length of history, credit mix, and new credit.
  - **Statuses from in-app data:** utilization compares the aggregate % with the 30% guideline. Length of history shows the oldest `debtStartDate` among non-archived, interest-bearing debts. Credit mix counts cards with a limit (revolving) against other interest-bearing debts (installment). Payment history and new credit are education only, because the app has no bureau data.
  - **No score:** there is no score, gauge or meter, and the copy is hedged ("generally affects"). It links to AnnualCreditReport.com (`target="_blank" rel="noopener noreferrer"`).
  - **Translated** into en/es/pl as `health.credit*` keys.
  - **Card click:** the Health card click-to-navigate handler now ignores clicks inside a `<details>`, so opening the explainer no longer jumps to Liabilities.

### Changed
- **Recurring-template transfers show the ⇄ indicator in the Ledger** (issue #399), matching one-off transfers (#248). This is a rendering change only: the legs stay `type: 'recurring'` rows and keep their override, Cleared and ↗ go-to-Recurring controls, which #434's paid sync relies on. A `transfer` template with no target account produces a single plain outflow and gets no ⇄.

## [6.57.0] — 2026-11-01

### Changed
- **Recurring "Mark as paid" and the Ledger now stay in sync, per payment date** (issue #434). The amount the Mark-as-paid modal asked for used to be stored only on the template and shown on the card badge. It never reached the Ledger, and the Postgres backend never saved it.
  - **Recurring → Ledger:** marking an occurrence paid marks every Ledger leg of it Cleared (both legs for a transfer). An amount that differs from the template becomes that leg's Ledger amount override, signed for the leg. Entering the template amount removes any override. Unmark paid clears both.
  - **Ledger → Recurring:** checking or unchecking Cleared on a recurring Ledger row, singly or in bulk, updates the Recurring card. An override entered on the Ledger shows as the card's "actual" amount.
  - **Per date:** the modal lists one row per occurrence in the month, each with its own Paid checkbox and amount. A partly paid month shows "◐ Paid N of M".
  - **Validation:** a negative amount is rejected inline. A $0 amount goes through the existing $0 amount policy (#412).
  - **Legacy data:** months already in `paidMonths` are migrated on load (their Ledger rows become Cleared), and any `paidAmounts` value becomes a Ledger override. `paidAmounts` is then emptied.
  - **Implementation:** the Ledger maps are the single source of truth. `paidMonths` is now a cache derived from them, kept because the calendar feeds and the Overdue check read it. New module `src/recurringPaid.js`.

## [6.56.0] — 2026-10-28

### Changed
- **More consistent look across pages** (issue #429).
  - **Page titles:** every page uses one title style. The blue per-page overrides on Recurring, Savings and Ledger are gone. Savings and Recurring no longer sit inside an extra outer card, so their margins match the other pages.
  - **Header:** it is slimmer. On phones the logo and toolbar share one ~56px row; on desktop the header is ~130px tall. Nav items are larger (13px), with left-aligned group labels.
  - **Mobile menu:** the ☰ button is now a styled 44px button, and the account menu opens above it instead of being covered by it.
  - **Buttons:** the account card's Edit button uses the shared secondary style. A new `.btn-ghost` variant is available.
  - **Plan inputs:** on desktop they are capped at 480px wide.
  - **Dark mode:** muted text is raised to at least 4.5:1 contrast, and secondary buttons get a visible border.
  - **Clear All Data:** moved from the Plan page, where it sat beside "Calculate Payment Plan", to a Danger zone in Settings → Data & Storage. The confirm dialog now appears above Settings, and Settings closes once the data is cleared.
  - **Account menu:** for local-storage users it no longer shows an empty email row and divider.

### Tests
- New `tests/ui/test_design_consistency.py` (13 tests) checks the following:
  - every page title shares one size and colour;
  - Savings has no outer card;
  - the ☰ button is at least 44px and never covers the open account menu (verified with `elementFromPoint`);
  - Clear All Data is gone from Plan and present in Settings, where Cancel does nothing and confirming clears the data;
  - dark-mode muted text contrast is at least 4.5:1;
  - header height stays within bounds at phone and desktop widths;
  - the email row is hidden when there is no email.
- Updated the existing tests that clicked Clear All Data so they open Settings first.

## [6.55.0] — 2026-10-28

### Changed
- **Denser phone layouts** (issue #428). These changes apply at 768px and below; desktop is unchanged.
  - **Filters:** Ledger, Liabilities and Recurring filters collapse behind a "Filters (n active)" button. When opened, they lay out as a 2-column grid. Filter state and its persistence are unchanged.
  - **Add forms:** the Accounts and Income add forms start collapsed behind "+ Add account" / "+ Add income".
  - **Ledger rows:** each row is a 2-line card that keeps the amount and running balance on screen. The date no longer wraps, and the sort headers become a row of chips.
  - **Reconcile:** only the first account's form is expanded; the other accounts show a one-line summary.
  - **Reports tabs:** they sit in a single horizontally scrollable row.
  - **Tap targets:** buttons, selects, inputs and tabs are at least 40px tall. The "?" help badges get a 40px hit area without growing visually.
  - **Account cards:** actions use a tidy two-column grid.
- **Transfer button on Retirement accounts:** no longer offered, at any screen width.

### Tests
- New `tests/ui/test_mobile_density.py` (27 tests). Each item is checked at 390px and 1440px, including negative cases: desktop is unchanged, filter values survive collapsing, collapsed add forms still submit, and Transfer still shows on checking accounts.

## [6.54.0] — 2026-10-28

### Fixed
- **Health's debt-free date no longer shows a raw JavaScript date string** like "Fri Dec 28 2029 00:00:00 GMT-0600…". It is now formatted for your locale (issue #427).
- **Savings Rate is computed in one place,** a shared `computeSavingsRate()`, so Health and Savings always agree. Before, they showed 6.0% and 6.2% for the same data.
- **Health's mortgage Front-End/Back-End ratios no longer show "0.0% Healthy"** when no housing cost is set. They now say "Enter a housing cost".

### Changed
- **Net Worth labels say which figure is which.** The Accounts widget and the Reports stat are labelled with their snapshot date, and Health's figure is labelled "live". These figures differ by design.
- **Forecast's Current Balance now reads "(all asset accounts)",** and a note shows how much of it is in retirement accounts and so isn't spendable cash.
- **Per-person credit-utilization badges on Health now read like "58% utilized · DTI 10%"** instead of showing two unlabelled numbers.
- **Recurring's Overdue count is now a filter button** with text explaining what overdue means.

### Added
- **The What-If simulator states its result in words,** for example "Saves $235.48 interest · 2 months sooner", as you move the slider.

## [6.53.1] — 2026-10-28

### Fixed
- **Phone layout: content no longer clipped inside cards** (issue #426).
  - **Health cards, the Plan summary strip, and the Reports month nav and Print button** no longer cut off amounts, dates or badges at phone width.
    - Before, the cards' `overflow:hidden` hid content wider than the card, so nothing scrolled sideways either.
    - The Health grid now uses `minmax(0,1fr)` tracks, and its cards and rows can shrink and wrap.
  - **Plan Strategy Comparison:** the header has an explicit, readable text colour in light and dark mode, and the table scrolls horizontally on narrow screens.
  - **Retirement snapshot table:** the Delete button is a full 40px tap target and no longer gets cut off.
  - **Savings sub-tabs:** they share the row equally instead of truncating "Home Purchase".
  - **Settings tabs:** they form an equal-width 2×2 grid on phones.
  - **Net Worth stat cards:** they sit two per row on phones.

### Tests
- New `tests/ui/test_mobile_no_card_clipping.py`. At 390×844 with realistic seeded data, it visits every top-level page, each Savings sub-tab, the Plan results and each Reports sub-tab. On each, it asserts that no visible text inside a card-like container extends past the container's right edge (measured with Range rects), and that the page doesn't scroll horizontally. A negative control proves the checker flags clipped text.
  - Run against the previous CSS, it fails on Health, Savings and Plan.
- New `tests/ui/test_mobile_clipping_fixes.py` with focused checks for the comparison-header contrast, the Retirement Delete button, the Reports nav, the Savings and Settings tabs, and the stat-card grid.

## [6.53.0] — 2026-10-28

### Changed
- **Liabilities: redesigned debt cards.**
  - **Facts:** Balance, Min Payment, Interest, Due Date, Payoff Date and Priority now sit in an aligned grid of label-over-value tiles, with Balance and Min Payment emphasized. Before, they wrapped unevenly in "Label: value" rows.
  - **Actions:** Edit, Update Balance, History and Delete form a footer bar at the bottom of the card, with Delete set apart on the right. Before, the card was a horizontally centered row, so the buttons floated mid-card next to the payoff chart. All action buttons share one 40px+ height; Edit used to be smaller. On phones they form an even two-column grid.
  - **Progress bars:** payoff progress and credit utilization sit side by side on wide screens.
  - **Footer row:** category and last-updated move into a compact row.
  - **Notices:** the "Est. interest paid to date" and min-payment-trap notices span the full width after the tiles instead of splitting the grid.

### Fixed
- **Payoff progress could show a negative percentage** (e.g. "-21%") when a debt's balance had grown above its starting balance. It now reads 0% with a note: "Balance is up 21% from its starting $1,074.00".

### Tests
- New `tests/ui/test_debt_card_layout.py`. It checks at phone and desktop widths that:
  - actions sit below all card content;
  - the card doesn't scroll horizontally;
  - the facts are labeled tiles with an emphasized balance;
  - action buttons share one height of at least 40px;
  - payoff progress never goes negative, and the growth note appears only when the balance has grown.

## [6.52.2] — 2026-10-28

### Fixed
- **Self-hosted server failed to start after updating (502 on sign-in).**
  - **What happened:** migration `1755600000026` (debt ownership split, #272) merged after `1755600000027` (category budgets, #255). Any deployment that had already applied 027 then hit node-pg-migrate's order check ("Not run migration …026 is preceding already run migration …027"), so the server exited on every start and nginx returned 502 for `/api` and `/auth`.
  - **Fix:** the migration is renumbered to `1755600000029_add-ownership-split-to-debts` and now uses `ADD COLUMN IF NOT EXISTS` / `DROP COLUMN IF EXISTS`, so it's harmless where the old 026 already ran.
  - **What to do:** pull the update and restart, and the server applies 028 and 029 on startup. No manual database step is needed.

### Tests / CI
- **Guard against out-of-order migrations.** New `server/scripts/check-migration-order.sh` runs in the `test-server` job on every PR. It fails if a migration the PR adds is numbered at or below the newest migration on the base branch, which is exactly what caused the crash above.

## [6.52.1] — 2026-10-28

### Fixed
- **Import: incomes now keep their linked person** (issue #421). JSON import in replace or merge-by-name mode gives imported people new ids, and each income's `personId` is now remapped to the new id.
  - A person reference that doesn't resolve to anyone in the import is now cleared instead of left pointing at a nonexistent person. This applies to incomes, and also to debts' `personIds`/`ownershipSplit`, which previously kept stale ids.
  - The optional Postgres import path applies the same rule.

### Changed
- **Login screen redesign.**
  - Email and password fields are now full-width, rounded, 48px-tall inputs with a visible focus ring. Before, they were browser-default boxes, because the shared input styles didn't cover `email`/`password` fields.
  - The card has rounder corners and a softer shadow, the logo sits on a frosted tile, and the Sign In button has more weight.
  - In the installed app, the blue header is now a hero at the top of the screen. It used to be a stripe floating mid-screen with empty space above, and the form now sits directly beneath it.
  - High-contrast mode gets matching input borders and a yellow focus ring.

### Tests / CI
- **Tests now wait for app startup** (issue #422). `src/app.js` sets `<html data-app-ready="true">` once the app has been constructed and `init()` has settled, even if startup fails. The shared `app_page` fixture waits for that marker after the page loads and after every `page.reload()`. This removes the "`window.app` is undefined" race behind most intermittent local and CI failures.
  - Waiting properly exposed tests that had relied on that race. They read the lazily loaded Reconcile and Reports pages, or a reconciliation alert, before the async render finished; they now `await` the render.
  - New tests: `tests/features/test_app_ready.py` (including the startup-failure path) and `tests/features/test_import_person_remap.py`, plus Jest coverage for the person-remap helpers.

## [6.52.0] — 2026-10-28

### Added
- **Recurring templates: new Income type** (issue #252), for regular side income such as freelance retainers, dividends or weekly tutoring. Income templates show a "+" amount and a 💰 badge and default to the "Income" category. They post as inflows, so the Ledger, Accounts, Forecast and Reports all count them as money coming in.
  - The old "Reimbursement / Income" type is now labeled **Reimbursement**. Existing templates are unchanged.
  - Both calendar feeds title these events `Income - Name`.
  - Postgres migration `1755600000028` adds `income` to the allowed recurring types. Rolling it back first converts income templates to reimbursements, so the rollback can't fail or lose rows.
- Design spec: `docs/superpowers/specs/2026-10-28-recurring-income-type-design.md`.

### Changed
- **Health now counts recurring templates in your cash flow.** This month's subscriptions count as outflow, and income and reimbursement templates count as inflow, per occurrence, so weekly and biweekly templates are counted correctly. Transfers, paused, archived and skipped-month templates are excluded.
  - This affects Monthly Cash Flow, Savings Rate, the FIRE estimate, the trend arrow, emergency-fund coverage and Budget Allocation. The cash-flow card adds "Recurring income" and "Recurring" rows.
  - **DTI, mortgage DTI, interest burden and Home Purchase affordability are unchanged** and still use salary and bonus income only.

### Fixed
- **Health trend arrows were hard to read in dark mode.** The red ▼ (worse than last month) had a contrast ratio of 3.0:1 against the dark card, below the WCAG AA minimum of 4.5:1. Dark mode now uses lighter red and green arrows. CI's accessibility audit caught this once Health's trend started reflecting recurring templates.

## [6.51.0] — 2026-10-28

### Added
- **Debt ownership split** (issue #272). A debt linked to two or more people can be **Shared equally** (the default) or given a **Custom split** with auto-balancing percentage inputs, in both the Add Debt form and the inline editor. Debt cards show the split, for example "Alex 60% · Sam 40%".
  - The split is stored on the debt as `ownershipSplit`. It is sanitized and normalized on load and import, survives export/import, and is saved to the optional Postgres backend (new nullable `debts.ownership_split jsonb` column, migration `1755600000026`).
  - **Income is intentionally not split:** each income stays 100% owned by its single linked person.

### Changed
- **People page summary tiles now count each person's share of a shared debt.** Total Debt, Monthly Net, DTI and Credit Utilization previously counted the full debt for every linked person. Deleting a person renormalizes their share across the remaining owners, and replacing a person moves the share to the replacement.

### Fixed
- **Importing a JSON backup could break debt-to-person links.** In both replace and merge modes, imported people get new ids, but debts' person links (`personIds`) were not updated to match, so debts could end up pointing at the wrong person or no one. They are now remapped to the new ids.

## [6.50.0] — 2026-10-28

### Added
- **Health: adjustable FIRE target** (issue #361). The FIRE card's target was hardcoded at 25× annual expenses; you can now set it with two linked inputs, "Years of expenses" (default 25) and "Withdrawal rate %" (default 4), where changing one updates the other. Any positive value is accepted, up to 1,000×. Invalid input is rejected inline, and the previous value is kept. The FIRE number, years-away and FI badge recalculate immediately. The value is stored as the `fireMultiplier` setting, so it syncs to Postgres and survives export/import. New strings are translated in en/es/pl.
- **Plan: refinancing what-if** (issue #320). A collapsible "Refinancing scenario" section in the What-If Simulator lets you pick a single debt and enter a new APR. It shows the new payoff date, months saved or added, and interest saved or extra cost, for any of the four strategies. Your debts are never modified. The section resets on Clear, on recalculating, and when you navigate back to the Plan page.

## [6.49.0] — 2026-10-28

### Added
- **Category Budgets** (issue #255): a new panel on Liabilities → Expenses. Each spending category gets either a **Fixed** monthly budget or stays **Derived**. Derived is the month's scheduled bills, expenses and recurring items, which matches the previous behavior. Invalid amounts are rejected inline, and each category has a Reset button.
- **Reports → Variance: "Budget vs. Actual" table.** Columns are budget (marked Fixed or Derived), actual, difference and % used. Over-budget rows are highlighted. The table follows the selected date range: a Fixed budget is multiplied by the number of months, and Derived budgets are summed month by month. On mobile, rows restack into cards.
- `budgetCategories` is persisted in:
  - local and session storage;
  - JSON export/import (replace, and merge by category);
  - the optional Postgres backend: migration `1755600000027` adds a nullable `plan_settings.budget_categories jsonb` column, and the server re-sanitizes it on every save.
  The sanitizer drops invalid entries rather than turning them into $0 budgets: negative or non-numeric amounts, unknown modes, and prototype-polluting keys. It caps names at 40 characters, amounts at 1e9 and the list at 200 entries, and reports each dropped entry as an import warning.
- Design spec: `docs/superpowers/specs/2026-10-28-category-budgets-design.md`.

## [6.48.2] — 2026-10-27

### Fixed
- **Plan page: "plan is out of date" banner always showed** — `.plan-stale-warning` sets `display: flex`, which overrode the `hidden` attribute, so the stale-plan banner was visible even with a fresh plan or no plan at all. Added `.plan-stale-warning[hidden] { display: none; }`.
- **Debt paid-off celebration modal ignored Escape right after opening** — the modal had no `tabindex`, so `modal.focus()` was a no-op and Escape only worked once the 30ms timer focused the Archive button. The modal is now focusable (`tabIndex = -1`).

### Tests / CI
- **16 test files never ran in CI** (issue #415) — the feature/UI shards in `ci.yml` list files explicitly, and 12 `tests/features/` + 4 `tests/ui/` files were never added (the same gap that let What's New go stale, fixed in 6.48.1). New `test-features-j`, `test-features-k`, and `test-ui-d` jobs run them. 5 of the files had rotted while unsharded (31 failures): both bugs above, plus tests left behind by intentional UI changes (renamed command-palette ids, collapsed add forms, required account/start-date fields, the shared delete-confirm modal, autofocus races, a UTC-vs-local date seed) — repaired to exercise current behavior, and the version-pinned `test_versioning_6_26_0` removed (covered by `test_versioning.py`).
- New `tests/features/test_ci_shard_coverage.py` fails CI when a `tests/features|ui` test file is missing from every shard, listed in two shards, or a shard references a file that no longer exists.

## [6.48.1] — 2026-10-27

### Fixed
- **What's New modal stuck at 6.41.0** — `WHATS_NEW_ENTRIES` (`src/ui.js`) hadn't been updated since 6.41.0; entries for 6.42.0–6.48.0 added. The staleness guard `test_whats_new_entries_not_stale` (which allowed up to 3 minor versions of drift) never caught it because `tests/features/test_whats_new.py` wasn't listed in any `ci.yml` feature shard, so it never ran in CI. The file is now in `test-features-i`, the guard requires the newest entry's major.minor to equal `APP_VERSION`'s, and two new file-parsing tests fail on any CHANGELOG minor release missing from What's New and on out-of-order/ahead-of-app entries.
- **Plan page: Monthly Payment Amount field unusable on phones** — the mobile rule `.strategy-controls .btn { width: 100% }` (meant to stack Calculate/Clear) also caught the inline Suggest button, which then squeezed `#monthlyPayment` (`flex: 1; min-width: 0`) to ~0px and overflowed the card. `.strategy-controls .input-with-action .btn` now opts out (`width: auto; margin-top: 0`), so the input fills the row with Suggest beside it.
- **Liabilities: debt card select checkbox covered the debt name** — the bulk-select checkbox (`.debt-select-label`) moved from top-left to top-right, and `.debt-card .debt-name` reserves right padding so long names wrap clear of it.
- New `tests/ui/test_mobile_layout_fixes.py` (in `test-ui-b`) asserts the geometry at phone and desktop widths (input ≥ 50% of the row, Suggest inline and inside the card, Calculate still full-width, checkbox on the right half and never overlapping the name text, including a long wrapping name); verified failing against the previous CSS.

## [6.48.0] — 2026-10-27

### Added
- **Configurable $0 ledger amount policy** (issue #412) — new Settings → Advanced select ("$0 ledger amounts": Allow / Warn / Block, default Allow) controls whether a $0 amount may be saved in the Ledger override modal and in recurring templates (add and inline edit). Warn asks for confirmation; Block shows a notice and saves nothing. Recurring templates of type Transfer, and one-off transfers, still require an amount above $0 regardless of the policy. Recurring forms now accept $0 (previously rejected).

### Fixed
- A blank amount in the Ledger override modal was silently saved as $0; blank or whitespace-only amounts are now always rejected ("Please enter a valid number."). Type 0 for a deliberate $0 entry.

## [6.47.0] — 2026-10-27

### Changed
- **Accessibility: ARIA label audit across interactive controls** (issue #331) — per-item action buttons now carry item-specific accessible names (`Edit Visa card`, `Delete Netflix`, `Save changes to Main Checking`, `Cancel editing Visa card`, `Transfer from Main Checking`, `History for Visa card`, `Contribute to Vacation Fund`, etc.) on the Accounts, Income/Bonuses, People, Liabilities (Debts + Budget), Recurring, Savings (Emergency/Sinking), Reconcile, Retirement, and Ledger (override/transfer/cleared/select) controls; each label starts with the button's visible text, and item names are escaped with `escapeHtml()` before reaching the attribute. Toggle-style buttons (Liabilities/Savings sub-tabs, 1M/3M/6M/12M and Project range chips, Monthly/Yearly summary toggle, Budget cash-flow tabs, Show/Hide archived) now expose an explicit `aria-pressed` that is kept in sync on every change. The Ledger and Plan debt-summary sortable column headers are now keyboard-focusable (Enter/Space), expose `aria-sort`, and carry a direction-aware `aria-label` (e.g. "Sort by Amount, descending"). Reports month navigation gains `aria-label`s (previously `title`-only), the disabled bonus year arrows keep a label, and Plan's amortization "View" buttons name their debt. New Retirement strings are localized (`retirement.deleteSnapshotAria`, `retirement.addSnapshotAria`, `retirement.logSalaryReviewAria` in `en`/`es`/`pl`).

### Added
- `tests/ui/test_aria_labels.py` — automated scan asserting every visible `button`/`[role=button]`/`[role=tab]` has a non-empty accessible name on every top-level page and Reports sub-tab, plus positive and negative (XSS-safe literal item names, `aria-pressed="false"` never missing, untouched text buttons not overridden) checks for the labels above.

## [6.46.0] — 2026-10-27

### Fixed
- **Home Purchase plan now syncs to the optional Postgres backend** (issue #405) — the plan from #249 previously persisted only in the browser's local/session storage even when the Postgres backend was active. It is now stored as a nullable `home_purchase_plan jsonb` column on `plan_settings` (migration `1755600000025`) and travels through the existing `/api/plan-settings` GET/PATCH, re-sanitized server-side with `sanitizeHomePurchasePlan()` (invalid payloads become `null`). Load, save, clear-all (`pgDeleteAll`), and Postgres replace/merge import (including rollback snapshots) all carry it. Also fixes a JSON import containing only a Home Purchase plan being rejected as "no data".

## [6.45.0] — 2026-10-27

### Added
- **Reports: custom date range for Spending and Variance** (issue #329) — both the Spending Analysis and Budget Variance ("What Changed") reports gain a shared Range selector (Single Month/Quarter/Half Year/Year), generalizing their existing single-month comparison into an N-month window ending at the currently-navigated report month. `computeSpendingByCategoryRange(app, year, month, rangeMonths)` (`src/spending.js`) sums `computeSpendingByCategory()`'s per-category totals across every month in the range; `reportsVariance.js`'s new `_sumRangeTotals()` does the same for its five income/expense/recurring/debt/savings buckets. Both reports compare the selected range against the equivalent-length range immediately before it (e.g. a quarter compares against the prior quarter) via new shared helpers in `src/utils.js` (`reportRangeMonthsList`, `getPriorEquivalentRangeEnd`, `formatReportRangeLabel`); Spending's existing year-over-year toggle (issue #332) is generalized the same way (same N-month range, one year prior). The shared `app._reportRangeMonths` state (default `1`, the original single-month behavior) persists across Spending/Variance tab switches and resets to `1` on navigating away from and back to Reports, matching the existing `app._reportMonthOffset` reset convention in `renderPageData`.
- Fixed a latent, intermittent circular-import hazard surfaced by this work: `spending.js` (imports `ledgerTransactions.js`) → `ledgerTransactions.js` (imports `recurring.js`) → `recurring.js` (imported `PINNED_COLORS` from `spending.js`) formed a 3-module ES import cycle through a `const` export, which the browser's module loader intermittently evaluated out of order, throwing `ReferenceError: Cannot access 'PINNED_COLORS' before initialization`. `PINNED_COLORS` now lives in `src/utils.js` (a leaf module with no edge back into this cycle), removing the `recurring.js → spending.js` edge entirely. See the "Module import constraints" section in `CLAUDE.md` for the same hazard class.

## [6.44.0] — 2026-10-27

### Added
- **Export charts as PNG** (issue #271) — a new "Export Charts as PNG" button in the Backup & Restore modal's Export tab (`exportChartsAsPng()` in `src/dataExport.js`) exports every currently-visible Chart.js `<canvas>` as a sequentially-downloaded PNG (`<canvas-id-kebab-cased>-<date>.png`), using `canvas.toDataURL('image/png')` directly — no Chart.js instance tracking needed, and no new dependency (sequential downloads, not a ZIP). This is a deliberately different UX from the per-chart overlay-button version shipped and rolled back same-day in June 2026 for cluttering the chart views (see `ROADMAP.md`): the only new UI lives inside the already-existing modal, so no chart page gains any new markup. The button is disabled with an explanatory tooltip when no chart is currently visible (e.g. a page with no charts, or a chart hidden behind an empty-state).

## [6.43.0] — 2026-10-27

### Added
- **Recurring: pause with auto-resume date** (issue #299) — pausing a recurring template now opens a modal (`openRecurringPauseModal()` in `src/recurring.js`) with an optional "Resume on" date picker instead of pausing immediately; leaving it blank pauses indefinitely as before. The date is stored as `pauseUntil` (ISO date string or `null`) via `sanitizeRecurringTemplate()`. A new `isEffectivelyPaused(template, now)` helper treats a paused template as active again, with no manual unpause needed, once the current date reaches `pauseUntil` — applied everywhere `paused` previously gated behavior (`getRecurringOccurrencesInMonth`, `isOverdue`, the "Upcoming this month" panel, and the Recurring page card's badge/buttons/styling), so a template auto-resumes consistently across the Recurring page, Ledger, and Forecast. The Recurring page shows "⏸ Paused until Oct 31" on paused templates that have a resume date set. Manually resuming (the existing "▶ Resume" action) still clears `pauseUntil`. Wired to the optional Postgres backend via a new `pause_until` column (migration `1755600000024`) and the `/api/recurring-templates` route; the server-side calendar feed generator (`server/src/calendarGenerator.js`, which duplicates the occurrence engine since it can't import DOM-dependent frontend modules) mirrors the same auto-resume check.

## [6.42.0] — 2026-10-27

### Added
- **Savings: savings rate summary panel** (issue #303) — a new summary panel at the top of the Savings page (above the Emergency Fund/Sinking Funds/Home Purchase sub-tabs, so it's visible regardless of which sub-tab is active) shows what percentage of this month's net income is going to active savings contributions: `(emergency fund monthly contributions + sinking fund monthly allocations) ÷ computeMonthlyIncomeForMonth`. A new `computeTotalSavingsContribution(app)` helper in `src/utils.js` extracts the exact contribution-sum formula the Health page's existing Savings Rate card already used, so the two cannot drift apart on what counts as "saving"; `savingsStatus()` (`src/health.js`) is now exported and reused for the same green ≥20% / yellow 10–19% / red <10% thresholds and badge styling (`.health-status--*`/`.health-badge`). The panel shows both the rate (e.g. "18.0%") and the raw amounts ("Saving $900.00 of $5,000.00/mo income").

## [6.41.0] — 2026-10-26

### Added
- **Accounts: transfer tracking between accounts** (issue #248) — a new `transfer` record type (`app.transfers`: `fromAccountId`, `toAccountId`, `amount`, `date`, `memo`), reachable via a "⇄ Transfer" action on each Accounts page card or the Ledger toolbar's "⇄ Transfer" button. `sanitizeTransfer()` (`src/sanitizers.js`) rejects records with a missing/equal from/to account or a non-positive amount; a transfer referencing a since-deleted account is dropped on import with a warning. Two opposite-signed legs per transfer are generated in `buildProjectedAccountTransactions` (`src/ledgerTransactions.js`), the exact same `addTx()` mechanism every other transaction source (bills, income, the existing recurring-template transfer type) already uses — `computeAccountBalance()`, Reports, Forecast, and Net Worth needed **no changes** to handle transfers correctly, since they already just sum whatever that one generator produces per account; a transfer nets to zero across the two accounts by construction, not by special-casing. The Ledger shows both legs with a distinct `⇄` indicator (`src/ledger.js`), excludes them from `ledgerAmountOverrides` (overriding one leg independently would break the zero-sum guarantee) while still allowing each leg to be marked cleared independently, and offers inline Edit/Delete actions that act on the whole record. New `src/transfers.js` module (lazy-loaded per the issue #278 code-splitting pattern) owns the CRUD + modal UI. Wired through local/session storage, export/import (including FK remap through the same `accountIdMap` `balanceHistory` already uses, in both replace and merge-by-name import modes), and the optional Postgres backend via a new `transfers` table/`/api/transfers` CRUD route following the `retirementSnapshots`/`planHistory` recipe. See `docs/superpowers/specs/2026-10-26-account-transfer-tracking-design.md`. A follow-up, **issue #399**, will extend the same `⇄` indicator to the existing recurring-template transfer type's ledger rows (currently plain `type: 'recurring'` rows), split out since it touches already-shipped behavior.

## [6.40.0] — 2026-10-26

### Added
- **Reconciliation: partial/in-progress state** (issue #343) — closing the Reconcile modal (via Cancel, the × button, the Escape key, or a backdrop click) with unsaved edits now offers "Save Progress" / "Discard" / "Keep Editing" instead of silently losing the review, via a new `showReconSaveProgressModal()` in `src/ui.js`. "Keep Editing" (and Escape inside that prompt) leaves the Reconcile modal open and untouched — unlike the destructive-by-default `showDeleteConfirmModal`, Escape here is deliberately non-destructive. Closing with no changes at all (the common case) still closes immediately with no prompt. Saved progress is stored per account under a standalone `debtTrackerReconInProgress` `localStorage` key — written directly, not through the storage adapter or the main `debtTrackerData` payload, since it's transient per-device UI state that must not round-trip through export/import/Postgres sync — and includes the statement balance, start/end dates, note, and which expected transactions the user had checked off as reviewed during that session (keyed by the same `type|sourceId|accountId|date` format as `app.ledgerClearedTransactions`, via a new per-row checkbox column that only renders in the modal's expected-transactions table, not the Reconcile page's inline cards). Reopening the modal for an account with saved progress restores all of the above and shows a "Resumed in-progress reconciliation" banner; completing the reconciliation, or choosing Discard, clears that account's saved state. `clearAllData` now also removes the `debtTrackerReconInProgress` key outright.

## [6.39.0] — 2026-10-26

### Added
- **Retirement: multi-scenario projections** (issue #264) — the Retirement page's projection panel and a new "Projected Growth" chart now show conservative/moderate/aggressive bands instead of a single projected value. Moderate stays exactly each account's own `rateOfReturn` (unchanged behavior); conservative/aggressive are derived by applying a user-configurable delta (default −2 / +3 percentage points, giving the suggested 5%/7%/10% band for a typical 7% account) to that per-account rate, clamped to 0–100%, rather than three flat global rates — preserving each account's own assumption instead of overwriting it. Pension accounts (contribution-based, not rate-driven) show the same value in all three scenarios. New pure functions `computeScenarioRates`/`computeRetirementProjectionScenarios`/`computeRetirementProjectionSeries` in `src/retirementCalculator.js`; `computeRetirementProjection()` itself is unchanged. The withdrawal-rate ("monthly income in retirement") panel now shows three estimates, one per scenario, alongside the existing combined-total figure. See `docs/superpowers/specs/2026-10-25-retirement-multi-scenario-projections-design.md`.

## [6.38.0] — 2026-10-25

### Changed
- **Performance: dynamic `import()` code-splitting for non-critical modules** (issue #278) — `src/app.js` previously imported every feature module statically, so the whole module graph was fetched and evaluated before `DOMContentLoaded` fired, even for sessions that never visit the Retirement or Reconciliation pages or several Reports sub-tabs. A new `src/lazyModules.js` wraps native ES module dynamic `import()` with a per-module cache (fetched at most once; a failed load isn't cached, so a later retry re-fetches instead of being stuck): `retirement.js`/`retirementCalculator.js`, `reconciliation.js`, `strategyCalendar.js` (the Plan page's Calendar sub-tab), and the five Reports sub-tab modules (`reportsCalendar.js`, `reportsMoneyFlowSankey.js`, `reportsCashFlow.js`, `reportsVariance.js`, `reportsSummary.js`) now load on first navigation to their page/tab rather than at startup. A failed `import()` (e.g. a network error) shows an in-page error message instead of crashing or leaving a blank section. `reportsNetWorth.js` was deliberately kept static despite being a plausible-looking candidate — it's also used as a cross-page Accounts widget and from the app's startup auto-snapshot logic, not just the Reports page. No build step, bundler, or `index.html` script tag was introduced or changed; three `<link rel="modulepreload">` hints for now-lazy files were removed, since preloading them would have defeated the point. See `docs/superpowers/specs/2026-10-25-dynamic-import-code-splitting-design.md`.

## [6.37.0] — 2026-10-25

### Added
- **Income: gross vs. net modeling** (issue #251) — income sources gain an optional "Tax Withholding (%)" field (0–99.9%, default 0, backward compatible), sanitized via `sanitizeIncome()` and round-tripping through export/import. `computeMonthlyIncomeForMonth()` (`src/utils.js`) now applies withholding to return net (take-home) income, which flows through every one of its cash-flow call sites (Health's DTI/savings/cash-flow card, the Cash Flow summary, the Debt-to-Income chart, Home Purchase mortgage affordability, the Net Worth projection, and the Plan page's suggested-payment/income widgets) — all of which are more accurate against real take-home pay than gross. The Ledger's generated income transactions (and everything that derives from them: Account projections, Forecast, and the Cash Flow/Money Flow/Variance/Summary reports) likewise post the net amount. Income cards now show net as the primary amount with gross shown via tooltip/secondary text when withholding is set; the inline edit form and Add Income form still edit the raw gross amount. The Health page's DTI card now notes whether its income figure is gross or net. Wired to the optional Postgres backend via a new `withholding_percent` column (migration `1755600000022`) and the `/api/incomes` route.

## [6.36.0] — 2026-10-25

### Added
- **Home purchase planning** (issue #249) — a new "Home Purchase" sub-tab under Savings (alongside Emergency Fund and Sinking Funds) surfaces a down-payment goal tracker, a mortgage affordability calculator (Front-End/Back-End DTI, reusing the exact `mortgageFrontEndStatus`/`mortgageBackEndStatus` thresholds and `computeMonthlyIncomeForMonth` income derivation the Health page's mortgage DTI card already uses), a PMI threshold tracker (estimated monthly PMI cost while below 20% down, at a fixed ~1%/year assumed rate), and a "Debts to Clear Before Qualifying" panel that lists active debts smallest-balance-first (snowball order) and stops at the first point paying them off would bring the back-end ratio under the conventional 43% threshold. Logic lives in the new `src/homePurchase.js` module (`app.homePurchasePlan`, a single nullable plan object — not a record collection), sanitized on load/import via `sanitizeHomePurchasePlan()`, registered in the command palette, and wired into local/session storage save/load/export/import. Not yet wired to the optional Postgres backend (local/session storage only for this release).

## [6.35.0] — 2026-10-25

### Added
- **Plan: visual payoff Gantt chart** (issue #314) — the Plan page's Chart View tab adds a "Debt Elimination Timeline" horizontal-bar chart, with one bar per debt spanning from the plan's start to its own payoff month. Bars are sorted soonest-payoff-first so the chart visually cascades, colored with the same shared per-debt palette (`PLAN_CHART_PALETTE`) now used by the existing balance-over-time chart too, and their tooltip shows the payoff month plus total interest paid for that debt. Driven entirely by `app.lastPaymentPlan` — no new calculation — since every debt in the plan starts receiving payments in month 1, so each bar is a plain 0-to-payoff span with no floating-bar offset needed. Includes the standard `renderChartDataTable()` screen-reader fallback.

## [6.34.0] — 2026-10-25

### Added
- **Accounts: balance breakdown drill-down** (issue #257) — each account card's projected balance figure gains a "See breakdown" button that opens a read-only modal listing every transaction (income, debt payment, bill, expense, recurring item) that was summed to produce it, with a running balance shown after each row so the final total is traceable back to the account's starting balance. The list is the exact same `getLedgerTransactionsForMonth()` array `computeAccountBalance()` already sums, so the breakdown's final running balance always reconciles with the card's displayed figure by construction — no separate calculation to keep in sync. A "View in Ledger →" link pre-filters the Ledger page to this account (date range left at "All" since Ledger has no exact-calendar-month filter) and closes the modal. Follows the same accessible modal pattern (focus trap, Escape, backdrop click, `aria-labelledby`) established by the Spending report's category drill-down (#315).

## [6.33.0] — 2026-10-23

### Added
- **Health: per-card credit utilization breakdown** (issue #281) — the Credit Utilization card's "Show per-card breakdown" toggle lists every credit-card debt individually (balance, limit, percentage, color-coded status bar), not just the aggregate figure. Cards with no credit limit set show a "No limit set" label instead of disappearing — this now surfaces even when *no* card has a limit, a case that previously made the whole card fall back to its generic empty state. Reuses the existing `creditUtilizationStatus`/`statusFillCls` thresholds for consistency with the aggregate number.
- **Reports: Spending category → Ledger cross-navigation** (issue #315) — the Spending report's category drill-down modal gains a "View in Ledger →" link that jumps to the Ledger pre-filtered to that category, with a "Viewing: `<category>` · `<month>` — ← Back to Spending" breadcrumb that returns to the Spending tab. This required adding a real Category filter to the Ledger first — `getFilteredSortedLedgerTransactions` had no category filtering at all despite the issue's assumption that one already existed — now persisted alongside the existing Account/Date/Cleared filters. The category/pie-slice click itself still opens the existing drill-down modal unchanged (removing that to cross-navigate instead would have been a regression); the new link is additive, following the same "View in Ledger →" pattern issue #257 established for account balances.
- **Settings modal tabbed layout** (issue #322) — `#settingsModal` is reorganized into four tabs (Appearance, Data & Storage, Notifications, Advanced) using the same tab pattern already shipped for the Data Transfer modal's Export/Import tabs, under its own `settings-tab-*` class namespace. The active tab is remembered across open/close within the same page load, and opening the modal now focuses the first control of the active tab rather than a hardcoded checkbox that could end up hidden on a different tab.

## [6.32.1] — 2026-10-23

### Fixed
- **What's New notification content was stale since v6.24.0** — the `WHATS_NEW_ENTRIES` constant in `src/ui.js` carries an explicit "update this every version bump alongside CHANGELOG.md" comment, but no version from 6.25.0 through 6.32.0 actually added an entry. The notification mechanism (dot on upgrade, modal on click) kept working, but anyone upgrading past 6.24.0 only ever saw the 6.23.0/6.24.0 highlights. Backfilled entries for 6.25.0–6.32.0 from `CHANGELOG.md`, and added `test_whats_new_entries_not_stale` (`tests/features/test_whats_new.py`) asserting the newest entry stays within 3 minor versions of the running app version, so this can't silently regress again.

## [6.32.0] — 2026-10-23

### Added
- **Health: multi-model DTI view** (issue #253) — the Debt-to-Income card now shows Mortgage Front-End (housing cost ÷ income, green <28%/yellow <36%/red ≥36%) and Back-End (all debt minimums with housing cost swapped in ÷ income, green <43%/yellow <50%/red ≥50%) ratios alongside the existing Consumer DTI, in the same card. An editable "Est. monthly housing cost" field defaults to the sum of debts whose category matches the existing `/rent|mortgage|housing/i` pattern and persists via `getSetting`/`setSetting` (`HOUSING_COST_OVERRIDE`); with no housing debts and no override, Front-End is 0% and Back-End equals Consumer DTI exactly.
- **Health: customizable budget category thresholds** (issue #250) — a gear button on the Budget Allocation card opens a modal to set per-category healthy/warning % thresholds, replacing the previously hardcoded 28%/36% (housing) and 10%/15% (everything else) for categories a user wants to treat differently. `budgetCategoryStatusCls()` reads persisted thresholds and falls back to those same defaults when none are set; "Reset to Defaults" restores them. Thresholds are stored as two flat `getSetting`/`setSetting` entries per category (`bct:<category>:healthy`/`:warn`) rather than one JSON-blob setting, since `sanitizeSetting()` only accepts boolean/number/string values and would silently drop an object-valued entry on every load/import — the flat-key approach round-trips through export/import and the Postgres backend with zero sanitizer changes.

## [6.31.0] — 2026-10-22

### Added
- **Reports: year-over-year spending comparison** (issue #332) — the Spending Analysis report adds a "Compare:" toggle ("vs. last month" / "vs. same month last year") in the summary strip. In YoY mode, each category badge and the total badge recompute against the same calendar month one year prior instead of the prior calendar month; a category with no spending that far back shows no badge at all rather than a misleading 0%/divide-by-zero result. Default stays "vs. last month" — existing behavior is unchanged unless the toggle is switched.
- **Income Trend chart** (issue #262) — the Income page adds a stacked bar chart (Regular Income vs. Bonuses) over a trailing 12- or 24-month range (toggle), with an optional dashed overlay comparing each month to the same calendar month one year prior ("Compare to same month last year" checkbox). Hidden entirely when there's no income or bonus data at all. Follows the existing `renderChartDataTable` accessibility convention.
- **Net worth trajectory projection** (issue #335) — the Net Worth report's trend chart now extends forward 1/3/5 years (selectable) as a dashed continuation of the Net Worth line, with year-end values called out as milestone cards below the chart. `computeNetWorthProjection()` (`src/reportsNetWorth.js`) grows assets by (monthly income − non-debt expenses − cash actually paid to debt that month) and sources liabilities from `app.lastPaymentPlan`'s real per-debt balance schedule when one exists — avoiding double-counting principal, which is a dollar-for-dollar transfer from assets to a reduced liability, not a net-worth change by itself. Falls back to the issue's simplified flat model (net worth grows by a constant monthly income-minus-expenses delta, no debt-payoff compounding) once a plan ends or when none exists.

## [6.30.0] — 2026-10-22

### Added
- **Retirement: monthly income in retirement** (issue #345) — the Retirement page's projection panel now shows a "Monthly income in retirement" estimate derived from the combined projected balance using a configurable safe withdrawal rate (slider, 2%–8%, default 4%). `computeMonthlyWithdrawal(projectedBalance, withdrawalRatePct)` (`src/retirementCalculator.js`) is a pure arithmetic derivation of the existing projection — no new compounding logic. The rate updates the displayed estimate live as the slider moves and persists via `getSetting`/`setSetting` under `retirementWithdrawalRate` once released. A help icon explains the 4% rule for screen reader users.

### Notes
- Issue #346 (Coast FIRE calculation) was investigated but deferred — the suggested "infer target from the projection" approach is mathematically degenerate (growth-only compounding of today's balance can never catch up to a target that already assumes continued contributions over the same window), so it would almost always report "contributions required through retirement" regardless of actual progress. Needs a genuinely independent target-balance input before it can be implemented meaningfully; see the comment on #346.

## [6.29.0] — 2026-10-22

### Added
- **JSON import error surface** (issue #291) — importing a backup JSON file now reports what happened to every record, not just a generic success/failure toast. `sanitizeParsedState()` (`src/sanitizers.js`) optionally collects a `warnings` array alongside its normal sanitized output: one entry per field that was coerced to a default (record type, name, field, original value, new value) and one per record dropped entirely (missing/invalid required fields, or — for balance history — an orphaned reference to a debt/account that didn't survive the import). This covers every importable collection, including the ledger override/cleared-flag maps and the plan-history import cap. Soft warnings render as a collapsible "Import succeeded — N issues found (expand to see)" list inside the Backup & Restore modal's result banner (built with `createElement`/`textContent`, no `innerHTML` of untrusted content). A hard failure — the file isn't valid JSON at all — keeps the established inline (not popup-modal) error banner, but now includes the native parse error (which already includes a position and often a line/column) instead of only the old generic message; the existing "file too large" and "no data found" messaging is unchanged.
- **Focus-trap + restore on the Spending drill-down modal** (issue #310, N2 from the Oct 2026 a11y audit) — confirmed already implemented and extended test coverage for the three other flagged modals (Ledger Export, Ledger Mark-All-Cleared, Reports Calendar day detail): all four now have Playwright tests asserting that closing the modal restores focus to the control that opened it, in addition to the existing Tab-cycling/Escape coverage.

## [6.28.0] — 2026-10-22

### Added
- **Health "Top recommendations" panel** (issue #254) — the Health page now renders a panel below the metric cards surfacing up to 3 ranked recommendations (red status beats yellow/orange, then insertion priority) drawn from the existing DTI, savings rate, emergency fund, debt payoff timeline, cash flow, and credit utilization status functions — no new calculation logic. Each recommendation names the flagged metric, its current value, a one-sentence explanation (e.g. naming the highest-APR debt for a high DTI), and a navigable action link reusing the dashboard's existing in-app navigation. Shows an "All metrics healthy" message when every metric is green; hidden entirely on a brand-new empty dashboard.
- **Liabilities "Group by" (Person / Institution)** (issue #288) — a new Group by control on the Debts filter bar groups the debt list under person-name headers (a debt shared across multiple people appears under each) or institution headers (derived heuristically from the text before the first separator in the debt name, e.g. "Chase - Freedom" and "Chase - Sapphire" both group under "Chase"). Each group header shows a count, total balance, and total minimum payment. Sorting continues to apply within each group. The selection is a live UI control and does not persist across reload.

## [6.27.0] — 2026-10-22

### Added
- **Debt payoff celebration flow** (issue #294) — the "Archive" button shown on a paid-off debt card is replaced with a "🎉 Debt Paid Off!" button that opens a celebration modal (mirroring the #308 sinking-fund completion flow), congratulating the user and offering Archive Debt / Keep Active. Archiving from the modal goes through the existing archive-confirm step unchanged.
- **Upcoming-due urgency badge on recurring cards** (issue #382) — recurring template cards now show a small badge when the next occurrence this month is due soon: red for due in under 3 days (or today), yellow for under 7 days. Suppressed when paused, archived, skipped, already paid this month, or already shown as Overdue.
- **Health page stale-plan nudge** (issue #383) — a subtle banner appears on the Health page when the user has data but hasn't edited any debt or income record in 30+ days, nudging them to review their numbers. Income records now also track an `updatedAt` timestamp (mirroring the existing field on debts) to support this.

## [6.26.0] — 2026-10-20

### Added
- **A11Y-01 — Focus-trap on 3 modals** (issue #310) — keyboard Tab cycling is now fully trapped inside the Ledger Export CSV modal, Ledger Mark All Cleared modal, and the Reports Calendar day-detail modal. Each modal restores focus to the previously focused element on close.
- **SV-01 — Sinking fund priority ordering** (issue #304) — sinking funds now have a numeric `order` field (1–99, 0 = unset). The savings page renders funds sorted by `order` ascending, with unordered funds last. An "Order" input appears on the add form and inline edit; an order tag is shown on each card when set.
- **SV-02 — Sinking fund completion flow** (issue #308) — a "Complete this goal" button appears on fully funded sinking fund cards, opening a modal with Archive / Delete / Keep Active options. Archived funds gain a `completedDate` and are hidden by default behind an "archived" toggle. An empty state CTA appears when no active sinking funds exist.
- **ES-01 — Empty state CTAs across pages** (issue #276) — all major list pages now show a richly styled empty state with icon, heading, body, and a CTA button when no items exist: Debts (→ open add form), Accounts (→ scroll to form), Income (→ scroll to form), Health (→ navigate to Accounts), Ledger (contextual — distinguishes no accounts vs. no linked data vs. filtered). The Accounts and Debts pages also show a "no match" state when filters yield zero results.
- **RC-02 — Recurring actual-amount override** (issue #293) — clicking "Mark as paid" on a recurring template now opens a compact modal pre-filled with the budgeted amount; the user can edit to enter the actual amount paid this month. The actual amount is stored in a new `paidAmounts` map (`{ [YYYY-MM]: number }`) on the template record and shown on the paid badge when it differs from the budgeted amount.
- **LD-01 — Ledger cross-navigation** (issue #285) — debt payment, income, and recurring rows in the Ledger now each show a small `↗` button. Clicking it switches to the matching page (Liabilities / Income / Recurring) and scrolls to + briefly highlights the corresponding card.
- **LD-02 — Minimum payment trap warning** (issue #259) — each revolving debt card now computes the payoff timeline at only the minimum payment. When the result exceeds 36 months, a yellow "Min. payment trap" warning badge is shown with the years-to-payoff and estimated total interest cost, nudging users to pay more than the minimum.
- **LD-03 — Bulk debt actions** (issue #282) — each non-editing debt card now has a multi-select checkbox. Selecting one or more cards reveals a bulk action bar with Archive, Export CSV, and Delete buttons; archive and delete prompt for confirmation first. Export writes a CSV with Name, Type, Balance, Rate, MinPayment, DueDate, and Category columns.

## [6.25.0] — 2026-10-19

### Added
- **CP-01 — Bonus Advisor command palette + Health CTA** (issue #267) — the command palette now indexes a `keywords` field per command; a new "Open Bonus Advisor" command includes keywords `bonus windfall lump sum one-time payment` so searching any of those terms finds it. The Health page surplus section shows a "Got a bonus or windfall? Use the Bonus Advisor →" link when surplus > 0; clicking it navigates to the Income page and opens the Bonus Advisor modal.
- **LI-01 — Liabilities next payment due date** (issue #277) — a "Next Payment Due" date field is added to the Add Debt form, the inline edit form, and the sanitizer (`sanitizeDebt`). When set, the date is displayed on the debt card below Due Date. Both the client-side calendar feed (`src/calendarFeed.js`) and server-side calendar generator (`server/src/calendarGenerator.js`) use this date as an event override for the matching calendar month, falling back to the day-of-month `dueDate` otherwise.
- **RC-01 — Category datalist for Recurring & Expenses** (issue #298) — the `#recurringCategory` and `#expenseCategory` fields are converted from `<select>` dropdowns to `<input type="text" list="categoryOptions">` autocomplete inputs, backed by a shared `<datalist id="categoryOptions">` populated with 20 default categories, keys from `PINNED_COLORS` in `spending.js`, and any categories already used in the app state. The datalist is refreshed on every render of the Recurring page and the Income/Expenses page.
- **SP-01 — Strategy plan stale warning** (issue #325) — a `_planFingerprint` (sorted `id|balance|apr|minPayment` hash of all debts) is recorded in `app` whenever a payment plan is calculated. On the Strategy page a warning banner (`#planStaleWarning`) is shown when the current debt data no longer matches the fingerprint; a Recalculate button in the banner re-runs the plan and clears the warning.
- **I18N-01 — Retirement page full i18n** (issue #336) — all visible UI strings in `src/retirement.js` are now routed through `t()` from `src/i18n.js`. Forty-plus `retirement.*` keys are added to `src/locales/en.js` (canonical) and as English stubs to `src/locales/es.js` and `src/locales/pl.js`.
- **LF-01 — Ledger filter persistence** (issue #338) — account, date-range, cleared, and page-size filter selections on the Ledger page are saved to `localStorage` under `debtTrackerLedgerFilters` (a device UI preference, not part of `debtTrackerData`). They are restored automatically on the first render of the Ledger page per session. The "Clear filters" button also removes the stored preferences.
- **CI-01 — Circular import audit for people.js** (issue #340) — `src/people.js` was confirmed to form a `ui.js → people.js → postgresSync.js → ui.js` cycle. A comment at the top of `people.js` documents the cycle and confirms it is safe because all eight module exports are hoisted `function` declarations. CLAUDE.md updated accordingly.

## [6.24.0] — 2026-10-19

### Added
- **S-01 — Emergency fund auto-sync balance** (issue #313) — emergency fund records can now auto-sync their current amount from the linked account's projected balance. A new "Auto-sync balance from linked account" checkbox on the form enables this: when checked, the current-amount field is disabled (the balance derives from `computeAccountBalance`), and the card shows a ⟳ synced indicator. The manual + Contribute button is hidden when auto-sync is active. The `autoSyncBalance` field is added to `sanitizeEmergencyFund` so it survives export/import round-trips. Also fixes pre-existing bugs: EF ids are now plain numbers (not `ef-…` strings that mutated on each reload), and accountId is parsed as an integer on form submit (fixing duplicate-check false negatives and "Unknown Account" card display within the same session).
- **U-01 — What's New in-app notification** (issue #289) — after each version upgrade, a red notification dot appears on the account menu button. Clicking "What's New" in the account dropdown opens a modal with a summary of the current and previous releases. Dismissing the panel saves the current version to `debtTrackerLastSeenVersion` in localStorage and clears the dot. New installs silently set the current version and show no notification.

## [6.23.0] — 2026-10-19

### Added
- **L-02 — Ledger bulk clear/unclear** (issue #266) — the ledger table now has a row-selection checkbox column (hidden when the Cleared column is hidden). A select-all checkbox in the header selects all overridable rows on the current page. When one or more rows are selected, a "Bulk Actions" bar appears above the table showing the selection count and two buttons: "Mark Cleared" and "Mark Unclear". Each bulk action calls `setLedgerCleared` for every selected transaction, saves, and re-renders; selection resets automatically. The existing "Mark All Cleared" modal is preserved unchanged.
- **P-01 — Per-person financial summary card** (issue #284) — the People page person cards now show a four-tile KPI summary: Total Annual Income, Total Debt, Monthly Net (income minus debt minimums), and Credit Utilization % (with a color-coded `health-badge` using the same green/yellow/orange/red thresholds as the Health page). A DTI % badge appears in the card header when income is linked. Credit Utilization shows "N/A" when no CC debts with limits exist. The existing collapsible linked-items section is preserved below the KPI tiles. Cards are responsive below 480 px (single-column stacking). All KPI tiles carry `aria-label` attributes.

## [6.22.0] — 2026-10-19

### Added
- **RT-01 — Retirement contribution limit tracker** (issue #280) — each retirement account card now shows a year-to-date contribution progress bar against the IRS annual limit for that account subtype (401k, Traditional IRA, Roth IRA, HSA). The bar is green under 80%, amber at 80–99%, and red at or over 100%, with a "Near limit" / "Over limit" badge. A per-account "Catch-up (50+)" checkbox switches to the higher IRS catch-up limit; HSA accounts also get a Self-only / Family selector. Limits are stored as a year-keyed constant in `src/retirementCalculator.js` (covering 2024–2026) with a year-fallback for future years; `getContributionLimit()` and `computeYtdContributions()` are new pure exports covered by unit tests. Pension and Other accounts have no statutory limit and show no bar.

## [6.21.0] — 2026-10-19

### Added
- **RP-01 — Spending category drill-down UX** (issue #327) — ranked list rows and pie chart segments were already wired to `_openSpendingDrilldown`; this release adds keyboard activation (Enter/Space), a visible chevron affordance, focus management (focus moves to modal on open, is trapped inside, returns to the triggering element on close), and `aria-label="Close drill-down"` on the close button.
- **LD-01 — Ledger override memo field** (issue #341) — the ledger amount override modal now includes an optional memo/notes textarea (max 500 chars). The memo is stored in `app.ledgerAmountOverrides[key].memo` alongside the override amount, sanitized via `normalizeText` in `sanitizeLedgerOverrides`, shown as a title tooltip on the override icon, and survives JSON export/import round-trips. The Postgres PATCH payload includes it automatically via the existing `{ ...entry }` spread.

## [6.20.0] — 2026-10-18

### Added
- **CI-01 — Stryker coverage for 7 additional sanitizer functions** (issue #265) — unit tests added to `tests/unit/sanitizers.test.js` for `sanitizeBonus`, `sanitizeEmergencyFund`, `sanitizeSinkingFund`, `sanitizeNetWorthSnapshot`, `sanitizeForecastSettings`, `sanitizeSetting`, and `sanitizePlanHistoryEntry`; `stryker.config.mjs` extended with line ranges `89-99`, `179-245`, and `269-283` covering those functions.
- **PR-01 — Debounce `saveToStorage()`** (issue #273) — `saveToStorage()` for local/session backends now batches rapid-fire writes with a 300 ms trailing debounce; a `flushStorageSave()` export is wired to `beforeunload` in `app.js` so no edits are lost on tab close. The Postgres backend is unaffected. `switchStorageBackend` bypasses the debounce and calls the internal write directly (required for its synchronous migration result). Unit tests added to `tests/unit/storage.test.js`.

## [6.19.0] — 2026-10-18

### Added
- **X-01 — Keyboard shortcuts help panel** (issue #283) — new "Keyboard Shortcuts" modal listing every active shortcut (Ctrl/⌘+K, Esc, palette arrow/Enter navigation, dialog Tab/Enter, Reports-calendar Enter/Space), opened from a new "Keyboard shortcuts" command-palette command or the account menu's new "Keyboard Shortcuts" item. Content is generated from the single `KEYBOARD_SHORTCUTS` constant in the new `src/keyboardShortcuts.js` (DOM built via `textContent`, CSP-safe); the panel is a focus-trapped `role="dialog"` that closes on Escape, backdrop click, or ×/Done, restoring focus to its opener.
- **RC-02 — Reconciliation statement start/end dates** (issue #275) — the Reconcile page cards and the Ledger quick-reconcile modal replace the single "Statement Date" with "Statement Start Date" / "Statement End Date". The start defaults to the day after the account's most recent reconciliation (1st of the month if none), the end to today. The expected-transactions list (now also shown in the modal) is recomputed from the explicit range as you edit it. An inverted or missing range shows an inline `role="alert"` error and disables Reconcile; `applyReconciliation` re-validates. Entries now store `statementStartDate`/`statementEndDate` (sanitized in `sanitizeReconciliation`, nullable for legacy records, inverted start dropped) and the History table shows the statement period. `applyReconciliation`'s 5th argument accepts `{ statementStartDate, statementEndDate }`; a plain date string is still accepted as the end date. Postgres: migration `1755600000021` adds nullable `statement_start_date`/`statement_end_date` columns to `reconciliations`.

### Changed
- Reconcile modal: Enter now confirms only from a form field. Pressing Enter on Cancel/× or on the new "Expected transactions" disclosure keeps its native behavior instead of submitting the reconciliation.
- `stryker.config.mjs` — added `sanitizeReconciliation` to the mutation scope and corrected the stale `sanitizeBalanceHistoryEntry` line range.

## [6.18.0] — 2026-10-07

### Added
- **ST-02 — Export payment schedule to CSV** (issue #324) — new "Export Schedule as CSV" button in the payment schedule (tabular view) exports a CSV with columns: Month, Debt Name, Payment, Principal, Interest, Remaining Balance.
- **X-06 — Auto-capture monthly net worth snapshot** (issue #292) — new "Auto-capture monthly net worth snapshot" toggle in Settings; when enabled, captures a net worth snapshot on the first app load of each calendar month if one doesn't already exist for that month.
- **NEW-02 — Health FIRE number card** (issue #316) — new card on the Health page showing FIRE Number (25 × annual expenses), estimated years to Financial Independence based on current monthly surplus and net worth, and current net worth progress; green <10 years away, yellow 10–25 years, red >25 years or no surplus; empty state when no expense data.

## [6.17.0] — 2026-10-07

### Added
- **Debt notes/memo field** (issue #287) — free-text notes field (up to 500 chars) added to the debt form and inline edit; notes are displayed on the debt card and survive export/import round-trips via `sanitizeDebt()`.
- **Plan auto-fill suggested payment** (issue #319) — "Suggest" button next to the monthly payment input on the Plan page; computes `max(0, income − bills − expenses − debt minimums)` for the current month and prefills the field.
- **Print-friendly CSS** (issue #256) — comprehensive `@media print` rules hide interactive chrome (nav, toolbar, modals, buttons, forms) and show only the active page section; cards and tables styled for print with no box-shadows.

## [6.16.0] — 2026-10-07

### Added
- **Interest Burden Rate health card** (issue #321) — new card on the Health page showing monthly interest cost as a % of income; green ≤5%, yellow >5–10%, red >10%; shows empty state when no active debts.
- **Debt-to-Asset Ratio health card** (issue #339) — new card on the Health page showing total liabilities ÷ total assets (using projected account balances); green <0.5, yellow 0.5–1.0, red ≥1.0; shows empty state when no account assets exist; i18n keys added to `src/locales/en.js`.

## [6.15.1] — 2026-10-07

### Fixed
- **Calendar feed modal Escape key** — `initCalendarFeedModal` switched from `modal.onkeydown` to `document.addEventListener('keydown', ...)` so the Escape key closes the modal regardless of focus location (fixes `test_modal_closes_on_escape`).
- **People tests `#debtList` selector** — `tests/features/test_people.py` corrected all 5 `#debtList` references to `#debtsList` (the actual element ID in `index.html`); `test_people.py` and `test_calendar_feed.py` re-added to CI shards E and I respectively.

## [6.15.0] — 2026-10-07

### Added
- **CI-01 — 9 unsharded test files assigned to CI shard jobs** — `test_filter_sort.py`, `test_account_menu.py`, `test_balance_history.py`, `test_people.py`, `test_recurring_archive.py`, `test_recurring_r01_r02.py`, `test_analytics.py`, and `test_retirement.py` are now distributed across shards A–E; `test_performance.py` and `test_calendar_feed.py` go into a new shard-I (closes #297).
- **A11Y N1 — `renderChartDataTable` added to 4 charts missing sr-table fallbacks** — `rptIncomeChart`, `rptOutflowChart`, `rptMoneyFlowChart` (in `reportsCashFlow.js`), and `rptNetWorthCompositionChart` (in `reportsNetWorth.js`) now each have a paired `.sr-only` data table for screen reader users (closes #302).
- **A11Y N2 — CI gate test for chart sr-tables** — `tests/ui/test_chart_accessibility.py` extended with 3 new tests covering all 4 newly-fixed canvases; the block comment documents intent as a CI gate so new charts can't ship without sr-tables (closes #333).
- **A11Y N3 — `role=tabpanel` on 8 Reports tab panels** — all 8 `rpt-tab-panel` divs now carry `role="tabpanel"` + `aria-labelledby`; matching `id` attributes added to all 8 tab buttons (closes #323).
- **A11Y N4 — Strategy Schedule inner sub-tabs ARIA wiring** — `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, and `id` added to the Tabular/Calendar/Chart sub-tab buttons; `role="tabpanel"` + `aria-labelledby` added to the three content panels; `switchTab()` in `ui.js` now toggles `aria-selected` alongside the `.active` class (closes #328).

## [6.14.0] — 2026-10-07

### Added
- **R-01 — "Upcoming this month" summary panel on Recurring page** — a new panel above the recurring template list shows four stats for the current month: occurrences count, total amount, paid count, and overdue count (overdue only shown when > 0). Paused and archived templates are excluded. The panel has `aria-live="polite"` for screen reader support (closes #305).
- **R-02 — Overdue indicator on recurring cards** — monthly templates with a `dayOfMonth` that have passed for the current month without being marked paid or skipped show a red "Overdue" badge on their card and a red left border. Paused, archived, and non-monthly templates are never marked overdue (closes #309).

### Changed
- **CSS** — added `.recurring-overdue-badge` (red badge), `.recurring-card--overdue` (red left border), `.recurring-upcoming-panel` and child classes; all with dark-mode variants.

## [6.13.0] — 2026-10-07

### Fixed
- **I18N-01 — People nav + 3 Settings strings missing translations** — added `data-i18n="nav.people"` to the People nav button and `data-i18n` attributes to the "Show archived debts", "Show archived recurring templates", and "Send test email" Settings elements; added corresponding `nav.people`, `settings.showArchivedDebts`, `settings.showArchivedRecurring`, `settings.sendTestEmail` keys to `en.js`, `es.js`, and `pl.js` (closes #306).
- **I18N-02 — Surplus sparkline `renderChartDataTable` caption hardcoded English** — replaced the hardcoded `"Projected balance over ${windowDays} days"` string with `t('health.surplusSparklineCaption', { days: windowDays })`; added the key to all three locale files (closes #311).

## [6.12.0] — 2026-10-07

### Added
- **D-03 — Break-even shortcut button on debt cards** — interest-bearing debts with a positive balance now show a "Break-even" button in their action row. Clicking it reveals the break-even section (reusing the existing `[data-be-show]` mechanism) and scrolls it into view. Fixed-amount debts and 0% APR debts do not show the button (closes #360).
- **L-01 — Override indicator (pencil icon) in Ledger amount cell** — rows with an active override now display a `✎` pencil icon (`ledger-override-icon`) inline next to the effective amount. The icon's `title` shows the original pre-override amount as a tooltip, and clicking the icon opens the existing override modal (reuses the `[data-ledger-override]` click delegation already wired in `ledger.js`) (closes #361).

### Changed
- **CSS** — added `.debt-breakeven-btn` (small margin); `.ledger-override-icon` (primary-color, hover/focus outline, dark-mode variant).

## [6.11.0] — 2026-10-07

### Added
- **I-02 — Variable / estimated income flag** — income sources now have a "Variable / hourly amount" checkbox. Checking it marks the income as `isVariable: true` and shows a `~ Est.` amber badge on the income card to signal the amount may differ paycheck to paycheck. Field is sanitized (`sanitizeIncome`), persists through export/import, and is wired to Postgres via migration `020_add-is-variable-to-incomes` and `is_variable` column on `/api/incomes` (closes #356).
- **L-03 — Quick "Enter actual" for variable-income Ledger rows** — payday rows for variable income sources show an "Enter actual" primary button instead of the normal greyed-out Override link, and a `~ Est.` badge in the amount cell, to surface the task directly on the Ledger. Clicking it opens the existing override modal. Once an override is saved the badge disappears and the button changes to "Edit actual". No new modal UI — reuses `openLedgerOverrideModal` (closes #357).

### Changed
- **CSS** — added `.income-variable-badge` (amber); `.income-variable-group` / `.income-variable-label` checkbox wrapper; `.ledger-est-badge` (amber inline badge); `.ledger-enter-actual-btn` (primary-colour override button).

## [6.10.9] — 2026-10-07

### Added
- **H-01 — Trend arrows on Health dashboard** — DTI, Savings Rate, and Cash Flow cards now show a ▲/▼ trend arrow (green = improving, red = worsening) comparing the current month to the previous month's income-derived metrics. Arrows appear only when both months have data and the delta exceeds a 0.05% noise threshold. Tooltip shows the prior-month value (closes #270).
- **H-02 — Clickable Health metric cards** — every metric card on the Health dashboard now navigates to its related page (Liabilities, Savings, Strategy, Income, Accounts) when clicked. Cards gain a pointer cursor and accent-color hover border. Clicks on interactive elements inside the card (links, buttons, selects) continue to work as before (closes #271).
- **A-01 — Account archive/unarchive** — accounts can now be archived rather than deleted. Archived accounts are hidden by default; an "Show N archived" toggle appears at the bottom of the Accounts list when any exist. Archived accounts still participate in all calculations and storage round-trips. Fully wired for Postgres via new migration `018_add-archived-to-accounts` and the `archived` column on the `/api/accounts` CRUD resource (closes #274 partial — archive feature; A-02 was already implemented).
- **I-01 — Income categories** — income sources now have a Category field (Salary / Freelance / Rental / Investment / Other, defaulting to Salary). Category is shown as a badge on the income card and in the edit form. Stored in `sanitizeIncome` and wired to Postgres via migration `019_add-category-to-incomes` and `category` column on `/api/incomes` (closes #278).

### Changed
- **CSS** — added `.health-trend` / `.health-trend--good` / `.health-trend--bad` for trend arrows; `.health-metric-card[data-card-nav]` hover style; `.acct-card--archived` opacity; `.acct-archived-badge`; `.income-category-badge`; `.acct-archived-toggle`.

## [6.10.8] — 2026-10-06

### Security
- **Rate-limit `POST /auth/reset-password`** — the reset-password endpoint was missing the same `rateLimit` middleware already applied to `/auth/forgot-password` (5 req / 15 min window). Added `resetPasswordLimiter` (closes #301).

### Changed
- **Document `t()` vars contract** — added an explicit code comment on `src/i18n.js`'s `t()` function clarifying that `vars` values are not HTML-escaped and must never receive raw user input (closes #342).

### Tests
- `server/test/auth.test.js` — new: 6th `POST /auth/reset-password` attempt within 15 min returns 429.
- `tests/postgres/test_password_reset.py` — new: integration test confirming rate-limiter returns 429 on the live stack.

## [6.10.7] — 2026-10-06

### Fixed
- **Liabilities filter dropdowns still clipped** — the filter-pair stacked layout was only activating at ≤640px, but `.debts-layout` switches to single-column at ≤900px. In the 641–900px range the twelve flat flex items (6 labels + 6 selects via `display: contents`) had a minimum combined width of ~660px which overflowed the column and was hard-clipped by `overflow-x: clip`. Fix: raise the filter breakpoint to ≤900px to match the grid, add `max-width: 100%` + `overflow: hidden` on `.filter-pair`, and set `width: 0` (basis) on the select so flex grow fills the row without asserting an intrinsic minimum.

## [6.10.6] — 2026-10-06

### Fixed
- **Debt card action buttons clipped on mobile** — `.debt-actions` now uses `flex-wrap: wrap; gap: 6px` at ≤768px so the five buttons (Edit, Update Balance, History, Archive, Delete) wrap into two rows instead of overflowing the card's right edge.

## [6.10.5] — 2026-10-06

### Fixed
- **Liabilities filter dropdowns clipped on mobile** — replaced the flat label/select CSS-grid approach with explicit `<div class="filter-pair">` wrappers; each pair is a self-contained `display: flex` row on mobile (`display: contents` on desktop so children flow into the parent flex as before). `.debts-list-header` now uses `display: block` at ≤640px so the filter always occupies its own full-width row rather than sharing a flex line with the "Your Debts" heading.

## [6.10.4] — 2026-10-06

### Fixed
- **PWA horizontal scroll** — `.container` in `display-mode: standalone` had `overflow: visible`, which let child overflow propagate past all page-section clips to the document level; changed to `overflow-x: clip` to contain it.
- **Dark-mode native select arrows invisible** — added `color-scheme: dark` to `body.dark-mode` so browsers render native form control indicators (select chevrons, scrollbars, checkboxes) in light colors that are visible against dark backgrounds.

## [6.10.3] — 2026-10-06

### Fixed
- **Page-level horizontal overflow (restored)** — `overflow-x: clip` was re-added to `.page-section.active` after the Columns floating popover (which had been clipped by it) was replaced with a native `<select multiple>`; all pages including Liabilities now correctly contain horizontal overflow without breaking sticky filter bars.

## [6.10.2] — 2026-10-06

### Changed
- **Ledger column selector** — replaced the floating popover with a `<select multiple>` list box; all six columns are always visible and individually togglable without opening a separate panel, eliminating positioning/overflow issues on mobile.

### Fixed
- **Liabilities filter horizontal overflow** — at ≤640px the debt filter toolbar now uses a 2-column label/select grid (`auto 1fr`) instead of a flat flex row, so it can never be wider than the viewport.

## [6.10.1] — 2026-10-06

### Fixed
- **Ledger "Columns" popover layout** — the column-visibility popover now renders as an absolutely-positioned overlay instead of a block element that pushed filter controls onto a new line on mobile.
- **Mobile page gutters** — Ledger, Recurring Templates, and Savings pages use an outer-card container that compounded with `main`'s mobile padding; side padding now reduces at ≤480px so all pages have equivalent usable content width on narrow screens.
- **Section heading size** — `section h2` reduced from `1.5rem` to `1.4rem` to match the Ledger/Recurring/Savings overrides that already used `1.4rem`; all page headings now use a consistent size.
- **Liabilities debt filter selects** — `.category-filter` dropdowns now have the same border, padding, background, and dark-mode treatment as `.select-styled` filters used on other pages.

## [6.10.0] — 2026-10-05

### Added
- **Bonus/deposit year filter** — the "One-time Bonuses & Deposits" list on the Income page now defaults to showing the current year with prev/next year navigation and an "All time" toggle, preventing old entries from dominating the view.
- **Ledger column visibility** — a "Columns ▾" button in the Ledger filter bar opens an inline checklist to show/hide any of the six columns (Date, Account, Transaction, Amount, Running Balance, Cleared); preference persists per device in `localStorage`.

### Fixed
- **People page dark-mode link contrast** — income/debt navigation links inside person cards were near-invisible in dark mode (medium blue on dark navy); corrected to a lighter `#60a5fa` with high-contrast mode also covered.
- **Reports tab bar mobile layout** — replaced the horizontal scroll strip with a compact wrapping pill grid at ≤640px; all report tabs are now visible without scrolling.
- **Retirement page horizontal overflow** — retirement account cards and their nested snapshot tables no longer cause page-level horizontal scroll on mobile (`min-width: 0`, `overflow-x: hidden` on card containers).

## [6.9.0] — 2026-10-05

### Added
- **Surplus Analysis — payoff acceleration** — each debt recommendation now shows a "X mo sooner" badge indicating how many months earlier the debt would be paid off if the suggested amount were applied as a one-time extra payment today, computed by running `DebtCalculator.calculatePaymentPlan` twice per debt (baseline vs. reduced balance).
- **Surplus Analysis — balance dip warning** — a visible warning appears when the projected running balance dips below the minimum reserve at any point during the window, even when the net surplus is positive. Surfaces cash-flow timing risk hidden by net-only analysis.
- **Surplus Analysis — running balance sparkline** — a compact Chart.js line chart inside the card plots the projected account balance across the window, with a dashed amber reference line at the minimum reserve floor.
- **Surplus Analysis — allocation slider** — when both debt and savings recommendations are present, a range slider (0–100%) lets the user split the surplus between debt paydown and savings goals; recommendation amounts update live in-place without re-running the projection.

## [6.8.0] — 2026-10-05

### Added
- **Surplus Analysis transparency view** — the Surplus Analysis card now has a collapsible "Show projected transactions" toggle that reveals the individual income and expense transactions driving the window estimates, so users can verify exactly what's included in the calculation.

### Fixed
- **Zero-balance recommendations** — the Surplus Analysis recommendations list now filters out any debt with a zero balance before building strategy suggestions, and applies a final guard so no recommendation with a $0 suggested amount can appear for any category.

## [6.7.0] — 2026-10-05

### Added
- **Surplus Analysis** (issue #237) — new full-width card on the Health page that estimates free cash flow over a user-defined rolling window (default 90 days) for a selected account. Calculates projected income and expenses using the ledger projection engine, applies a configurable cushion percentage (default 20%) on top of the net outflow to determine a minimum reserve, then displays the difference as surplus or deficit. When a surplus exists, the card surfaces up to five read-only recommendations: the three best debt-paydown targets by strategy (highest APR, highest balance, snowball) and up to two open savings goals. The selected account, window length, and cushion percentage are all sticky settings persisted via `getSetting`/`setSetting`.

## [6.6.2] — 2026-10-05

### Fixed
- **Sync error toast on every Postgres session start** (issue #232) — `seedMissingBalanceHistory` was POSTing balance history entries with `date` values taken directly from `debt.updatedAt`, which the Postgres API returns as a full ISO timestamp (`"2026-10-05T12:34:56.789Z"`). The server sanitizer heals this, but the comparison `debt.debtStartDate < debt.updatedAt` used the raw timestamp in string comparison, and could produce unexpected branch behavior. `seedHistoryForDebt` now slices the date to `YYYY-MM-DD` before use.
- **`clearedFilter` preference lost on Postgres reload** — the `PATCH /api/plan-settings` handler rebuilt `ledgerSettings` from only four explicit fields, silently dropping `clearedFilter`. The field is now preserved.
- **`pgFetch` error logging now includes the server response body** — previously only the HTTP status code was logged on a non-ok response, making it impossible to see the server's error message. The response JSON is now logged alongside the status.

## [6.6.1] — 2026-10-04

### Changed
- **Calendar shortcut / nav changes** (issue #233):
  - Added a **Reports → Calendar shortcut** button to the toolbar (next to the command palette button) — clicking it navigates directly to the Reports page with the Calendar sub-tab active.
  - Added a **"Reports — Calendar"** entry to the command palette (Ctrl+K) for keyboard-first navigation to that sub-tab.
  - **Moved Calendar Feed** out of the toolbar and into the account dropdown menu (alongside Backup & Restore and Settings).

## [6.6.0] — 2026-10-04

### Added
- **Sort and filter controls** (issue #219) — all three list pages now have sort/filter toolbars:
  - **Liabilities (Debts)**: Sort by Balance, Interest Rate, Min Payment, Payoff Progress, Utilization, or Due Soonest. Filter by Category, Account, Interest type, Payoff Progress, and Utilization. Debts where progress/utilization cannot be calculated (no credit limit or original balance) sort to the bottom.
  - **Recurring**: Sort by Amount or Due Soonest (day of month). Filter by Category, Account, and Month (shows only templates with at least one occurrence in the selected month).
  - **Accounts**: Sort by Name, Type, Balance (projected), or APY. Filter by Type.
  - All controls are in-page DOM selects — no persistence, resets naturally on page reload.

## [6.5.3] — 2026-10-04

### Changed
- **Account menu** (issue #221) — the toolbar's Backup & Restore and Settings buttons are now consolidated into an Account menu (person icon, top right). The dropdown shows the logged-in email (display-only, Postgres mode only), Backup & Restore, Settings, and a Sign Out button (Postgres mode only). The Calendar feed button remains in the toolbar. Existing keyboard/command-palette shortcuts for Settings and Backup & Restore still work.
### Added
- **Recurring template archiving** (issue #222) — recurring templates can now be archived via an **Archive** button on each card. Archived templates are excluded from the ledger, calendar feed, and occurrence calculations everywhere (the same behavior as archived debts). A **Show archived** toggle in Settings makes archived templates visible on the Recurring page with a muted appearance and an **Unarchive** button. The archived count is shown as a note below the active list. The `archived` flag is persisted through all storage backends (local, session, Postgres).

## [6.5.2] — 2026-10-04

### Changed
- **Account linked-item chips** (issue #223) — account cards now show grouped count chips ("Income (2)", "Debts (1)", etc.) instead of one pill per item name. Recurring templates are now included (previously missing from the display). Each chip is clickable and navigates to the corresponding page. The chip set includes: Income (income + bonuses), Debts, Budget (bills + expenses), and Recurring. Accounts with no linked items show nothing.

## [6.5.1] — 2026-10-04

### Fixed
- **Expenses month scoping** (issue #220) — the Expenses list, category summary, cash flow totals, and outflow bar chart now all scope to the same calendar month. A `‹ Month Year ›` navigator above the expense list lets you browse other months. Previously, all expenses across all time were aggregated together, causing the list and summary figures to diverge from any single-month view.

## [6.5.0] — 2026-10-04

### Added
- **Balance History** (issue #TBD) — every debt and every Credit Card / Loan account now records a dated history of balance and minimum payment. A **History** button appears on each debt row and eligible account card, opening a modal with a line chart of balance over time and an editable entry table (add, edit, delete entries). Balance and minimum payment are auto-recorded whenever a debt or account is added, edited, or the balance is updated; the first entry is seeded from the current `accountBalance` / `startingBalance` on load. Fixed-Amount debt entries store `balance: null` and record `minimumPayment = fixedAmount`.
- **Account minimum payment field** — Credit Card and Loan accounts gain a **Minimum Payment** field (informational; does not affect forecasts or ledger calculations). Persisted across all three storage backends.
- Postgres backend: `balance_history` table with `debt_id` / `account_id` cascading FKs and a `CHECK` constraint enforcing exactly one owner; `minimum_payment` column on `accounts`; `/api/balance-history` CRUD route.
- Export/import: balance history round-trips through JSON export/import with owner-id remapping for all three backends (local, session, Postgres replace and merge modes).
- Jest/Stryker unit-test coverage for `src/balanceHistoryCore.js` pure helpers.

## [6.4.0] — 2026-09-28

### Added
- **Calendar Feed — paydays** (issue #217) — income paydays now appear in both the downloadable ICS and the server-side webcal subscription feed as all-day `Payday - Name` events (UID `income-<id>-<date>`), using the same weekly / biweekly / twice-monthly / monthly schedule as the Income page and Reports calendar. The description shows `Amount: $X`, the linked account, and the app link. The server generator carries a Node-side copy of `getIncomePaydaysInMonth()`.

### Changed
- **Calendar Feed — archived debts follow "Show archived debts"** (issue #217) — archived debts are omitted from the ICS download and the webcal feed by default (previously they always appeared). When Settings → Show archived debts is on, they are included and titled `Debt (Archived) - Name` so they're distinguishable from active debts. The server feed reads the `showArchivedDebts` row from the `settings` table.
- Calendar Feed modal and the Show-archived-debts setting helper text now mention paydays / the calendar feed behavior.

## [6.3.0] — 2026-09-28

### Changed
- **Calendar Feed** (issue #214) — all events (bills, debts, recurring, expenses) now render as all-day events in calendar apps (`DTSTART;VALUE=DATE`) rather than a 9–10 AM time slot; each event description now includes a "View in MyFinances" link back to the application.

## [6.2.0] — 2026-09-27

### Added
- **Calendar Feed** (issue #212) — export bills, debts, recurring templates, and expenses to a calendar application:
  - New toolbar calendar icon opens the Calendar Feed modal.
  - **Download .ics**: generates a standard iCal file (RFC 5545) covering a ±12-month window and triggers a browser download. Works for all storage backends (local, session, PostgreSQL).
  - **Live subscription** (PostgreSQL backend only): generates a `webcal://` URL backed by a per-user random token stored in `plan_settings.calendar_token`. Google Calendar and other apps can subscribe to this URL and receive automatic updates on each poll.
  - Token management: Generate / Regenerate buttons in the modal; token is a 128-bit random hex value. The public `GET /calendar.ics?token=<token>` endpoint bypasses session auth but validates the token before serving.
  - Events are titled `Bill - Name`, `Debt - Name`, `Subscription - Name`, `Reimbursement - Name`, `Transfer - Name`, or `Expense - Name`. Description includes amount, category, and linked account name.
  - All events scheduled at 9 AM floating local time; individual occurrences generated per month (not RRULE). Paused, skipped, and paid recurring months are excluded.
  - New DB migration `1755600000016_add-calendar-token.js` adds `calendar_token TEXT` column to `plan_settings`.

## [6.1.0] — 2026-09-20

### Added
- **Person association display** (follow-up to issue #203) — Family member linkages are now visible throughout the app without opening edit forms:
  - **Debt cards** (Liabilities page): each card shows green person pill(s) below the debt name for every linked family member.
  - **Income cards** (Income page): each card shows a green person pill when an income source is assigned to a family member.
  - **People page**: each person card gains a collapsible `<details>` section listing linked income sources and liabilities by name/amount; clicking any item navigates directly to that page and scrolls the card into view.
  - **Strategy / Payment Plan schedule table**: debt column headers show person pills so the payoff schedule can be read per-person at a glance.
  - **Ledger**: income and debt transaction rows show a person pill below the transaction name.
  - `buildPersonPillsHtml(personIds, persons)` added to `src/utils.js` as a shared pill-rendering helper.

## [6.0.1] — 2026-09-20

### Fixed
- **Person field in debt inline edit** — the Edit form on each debt card now includes a multi-select **People** field (visible only when persons exist), so family member assignments can be changed without re-opening the main debt form.

## [6.0.0] — 2026-09-20

### Added
- **Person / Family Member entity** (issue #203) — A new top-level **People** page lets you define family members and link financial data to them:
  - **Add, edit, delete** family members by name; deletion prompts for debt reassignment when the person owns debts.
  - **Income linking** — income records gain an optional `Person` selector; the person card derives annual income from linked income sources.
  - **Debt ownership (many-to-many)** — debts gain a multi-select `Family Member(s)` field; a debt can be shared between multiple persons (`personIds: []` on the debt record).
  - **Per-person dashboard** — the Health page Credit Utilization card now shows a per-person breakdown row (credit utilization % and DTI %) for every family member beneath the family total; persons with no CC debts show 0%.
  - **Full Postgres wiring** — `persons` table, new migration (`1755600000015_add-persons.js`), `/api/persons` CRUD route, `person_ids INTEGER[]` column on `debts`, `person_id` FK on `incomes`, full import/export round-trip support including ID remapping in both replace and merge modes.
  - **Command palette** — "People" page registered in the Ctrl/Cmd+K jump list.

---
## [5.16.0] — 2026-09-20

### Added
- **Ledger filters** (issue #201) — The Ledger page gains three new filter and action controls:
  - **Around Today (±7 days)** date range — new default Show option, displaying transactions from 7 days ago through 7 days ahead. Designed for reviewing items that are clearing close to today's date.
  - **Cleared status dropdown** — filters the ledger to "All" / "Uncleared Only" / "Cleared Only" transactions.
  - **Mark N as Cleared bulk action** — a button appears when the current filtered view contains uncleared rows; clicking it opens a confirmation modal and marks all visible uncleared transactions as cleared in one step.
  - **Clear Filters button + active badge** — when any filter deviates from its default, a "Clear Filters" button and an "N filters active" badge appear in the filter bar for a one-click reset.
  - **Sticky filter bar** — the filter controls row sticks to the top of the viewport when scrolling through long ledger views.
- All new filter state (`clearedFilter`) is persisted alongside existing ledger settings through localStorage, data export/import, and the optional Postgres backend.

---
## [5.15.0] — 2026-09-20

### Added
- **Credit limit & utilization tracking** (issue #200) — Credit-card debts now have an optional **Credit Limit** field (add form, inline edit). When set, each debt card shows a color-coded **utilization bar** immediately below the payoff-progress bar: ≤10% green (Good), 11-30% yellow (Fair), 31-50% orange (High), 51%+ red (Critical), ≥100% red (Maxed). The **Health dashboard** gains a 7th metric card showing aggregate utilization (sum of balances ÷ sum of limits) across all active credit-card debts that have a limit set, with the same 4-tier color scheme. If no limits are set the card shows an empty state with a link to the Liabilities page. New `credit_limit` column added to the Postgres `debts` table (migration 14); `archived` column also wired into the server-side columns map (existing gap).

---
## [5.14.0] — 2026-09-20

### Added
- **Archive paid-off debts** (issue #202) — Debt cards now show an **Archive** button once the debt is fully paid off (credit-card balance reaches $0, or a fixed-amount debt's end date has passed). Clicking it opens a confirmation modal and hides the debt from the Liabilities list. Archived debts are excluded from all calculations: debt overview totals, Strategy payoff plan, Health page DTI/timeline, account balance projections, and Ledger transactions. A new **Show archived debts** toggle in Settings reveals archived cards with an Unarchive button to restore them. The `archived` flag is persisted through all three storage backends (localStorage, sessionStorage, and Postgres via a new migration).

---
## [5.13.0] — 2026-09-15

### Fixed
- **Login gate UX hardening** — `link-btn` buttons ("Forgot password?" and "Back to sign in") now render as themed text links using `var(--primary-color)` / `var(--primary-hover)` in both light and dark mode; previously had no CSS definition and fell back to browser-default gray button chrome. `login-gate-forgot-link` centering rule also added.
- **Forgot-password form validation** — client-side email format check added; submitting an empty or `@`-less value now shows an inline error without sending a request.
- **Reset-password form validation** — 12-character minimum check added client-side to match the server-side guard, giving immediate feedback before the network round-trip.
- **In-flight double-submit prevention** — submit button is disabled on all four auth forms (forgot-password, reset-password, login, register) for the duration of the in-flight fetch request; re-enabled on every error path.
- **Forgot-password 429 surfacing** — rate-limit responses from `/auth/forgot-password` now show "Too many attempts. Try again later." rather than being silently swallowed; all other non-success responses still show the generic success message to preserve account-existence privacy.

---
## [5.12.0] — 2026-09-14

### Added
- **Currency preference** (issue #147) — Settings modal now has a Currency dropdown (20 major ISO 4217 codes). The selection is persisted under `debtTrackerCurrency` in `localStorage` (same device-preference pattern as `debtTrackerLocale`/`debtTrackerTheme`). `formatCurrency()` reads `getCurrencyCode()` from `i18n.js` instead of hardcoded `'USD'`, so all monetary displays update immediately on save.

---
## [5.11.0] — 2026-09-14

### Changed
- **DB schema hygiene** (issue #155) — `sessions.expires_at` index added (migration `1755600000012`) to support future session-sweep jobs without a full-table scan. `CLAUDE.md` gains a migration safety note covering two pitfalls: the `down()` risk profile change when the first alter-populated-table migration lands, and the correct `pgm.sql()` API for raw SQL (vs `db.query()` which throws).

---
## [5.10.0] — 2026-09-14

### Security
- **nginx proxy hardening** (issue #154) — explicit `proxy_connect_timeout 10s`, `proxy_read_timeout 30s`, `proxy_send_timeout 10s`, and `client_max_body_size 1m` on the `/api/` and `/auth/` proxy blocks; `client_max_body_size` is now documented alongside the matching `express.json({limit:'1mb'})` so the two limits can't silently drift. Commented-out `deploy.resources.limits` guidance added to all four services in `docker-compose.yml` (conservative starting points for shared-host deployments).

---
## [5.9.0] — 2026-09-14

### Security
- **Gate `/auth/register` behind `ALLOW_SETUP` env var** (issue #156) — `POST /auth/register` now returns 404 unless `ALLOW_SETUP=true` is set in the server container's environment, closing the deployment-sequencing window where a network-reachable server could be claimed by whoever reaches the endpoint first. The `setup.sh` / `setup.ps1` scripts set it automatically and prompt the operator to remove it after account creation. `docker-compose.yml` documents the variable; `server/README.md` explains the flow.

---
## [5.8.0] — 2026-09-14

### Added
- **Automated scheduled Postgres backups** (issue #159) — a `backup` service in `docker-compose.yml` runs `pg_dump` on a configurable cron schedule (default: 2 am daily) inside a `postgres:16-alpine` container, writing compressed `.dump` files to a dedicated `backup-data` named volume. No host-level cron required. `BACKUP_SCHEDULE` (cron syntax) and `BACKUP_RETENTION_DAYS` (default 7) env vars control the schedule and retention. Uses the existing `postgres_password` Docker secret.

---
## [5.7.0] — 2026-09-14

### Added
- **Password reset via email** (issue #176) — "Forgot password?" flow on the login gate: generates a time-limited (1 hour) single-use reset token, emails a reset link via the existing SMTP infrastructure, and provides a new reset-password form shown when `?reset_token=` is present in the URL. Token is stored hashed (SHA-256); the plaintext is only ever sent in email. Always returns HTTP 200 on the forgot-password endpoint to avoid leaking account existence.

---
## [5.6.0] — 2026-09-14

### Performance
- **JS module-fetch waterfall eliminated with modulepreload hints** (issue #146) — 16 transitive-import modules (not directly imported by `src/app.js` but pulled in one or two levels deep through `ui.js`, `reports.js`, `i18n.js`, `storage.js`, and others) now have `<link rel="modulepreload">` hints in `index.html`'s `<head>`. The browser fetches and links them in parallel while parsing `app.js` and its direct imports, collapsing the 3-level HTTP/1.1 waterfall. For deployments behind nginx proxy manager or any other TLS-terminating reverse proxy with HTTP/2 enabled, multiplexing already handles most of this; the hints remain valuable for local dev (`python -m http.server`) and any HTTP/1.1 path.
- **HTTP/2 guidance added to `nginx.conf`** — a comment explains that HTTP/2 should be enabled at the reverse proxy layer (nginx proxy manager, Caddy, Traefik), not in this backend's plain-HTTP `listen 80` block, which cannot carry HTTP/2 without TLS.
- **CSS split deferred** — `styles.css` (170 KB, ~93% unused on first paint per the Lighthouse audit) would benefit from a critical-CSS extraction, but doing this safely without a build step risks silent content-clipping regressions. Tracking as a follow-up that requires introducing a bundler.

### Tests
- **`tests/features/test_performance.py`** — 22 new tests covering: `lighthouserc.json` validity, all-four-category gating at `"error"` severity with `minScore >= 0.8`, nginx gzip config, the new modulepreload hints (presence, correct module list, real file hrefs, placement in `<head>`), the HTTP/2 proxy-layer comment, and negative cases that verify each check actually catches its target flaw rather than trivially passing.

---
## [5.5.0] — 2026-09-14

### Changed
- **Server: bump five server dependencies** (PR #169) — argon2 0.41→0.45, express 4.21→5.2 (major), express-rate-limit 7.4→8.7 (major), node-pg-migrate 7.6→9.0 (major), nodemailer 9.1→10.0 (major). The express 4→5 and node-pg-migrate 7→9 upgrades were the two breaking changes tracked in issue #141; both are now resolved: the `runner` named-export fix (PR #188) handles node-pg-migrate v9, and `app.set('trust proxy', 1)` already handles express-rate-limit v8's `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` check. Express 5 compat verified by three new tests in `server/test/app.test.js`.

---
## [5.4.4] — 2026-09-14

### Changed
- **CI: align codeql-action version across workflows** (issue #157) — `codeql.yml` now pins `github/codeql-action/{init,autobuild,analyze}@v4`, matching the `@v4` already used by the three `upload-sarif` steps in `trivy.yml`. Adds a regression test (`test_codeql_action_version_consistent` in `tests/security/test_static_scan.py`) that parses both workflow files and asserts every `github/codeql-action` reference uses the same major version, so drift cannot recur silently.

---
## [5.4.3] — 2026-09-13

### Changed
- **Deterministic test waits** — replaced all non-intentional `wait_for_timeout()` calls in the Playwright test suite with `wait_for_selector` / `wait_for_function` conditions (issue #150). Reduces flakiness from fixed-delay races and makes CI failures point to real problems rather than timing assumptions. Intentional exceptions kept: one `wait_for_timeout(20)` in `test_whatif_simulator.py` (below the 150 ms debounce threshold) and postgres-backend tests with multi-second waits for network-async bulk operations.

---
## [5.4.2] — 2026-09-13

### Changed
- **docs: `tests/README.md` prose write-ups complete** (issue #151) — added dedicated `#### test_x.py` sections for all 17 test files that were missing from the "Test Categories" prose: `test_validation_modals`, `test_storage_backend`, `test_i18n`, `test_pwa`, `test_pwa_icons`, `test_cash_flow_trend`, `test_money_flow_sankey`, `test_analytics`, `test_versioning`, `test_retirement`, `test_issue_92_export`, `test_issue_93_expense_save` (features) and `test_data_transfer_modal`, `test_delete_confirm_modal`, `test_settings_theme_location`, `test_pwa_update_banner`, `test_login_gate_theme` (UI). Also updated the directory tree to include all missing files and removed the stale "added since last revision" note.

---
## [5.4.1] — 2026-09-13

### Changed
- **CI: test-ui split from 2 → 3 parallel shards** (issue #153) — bin-packed all 30 UI test files by test count (a=83, b=85, c=86) rather than file count, keeping each shard well under the 20-minute budget. Also adds `test_login_gate_theme.py` to CI for the first time: it existed in `tests/ui/` but was inadvertently missing from both prior shards.

---
## [5.4.0] — 2026-09-13

### Added
- **Pension account type** — a new `Pension` retirement subtype (issue #174) on the Accounts page with five pension-specific fields: Annual Salary, Contribution Rate (% of salary), Vesting Years, Estimated Monthly Benefit (from the administrator's statement), and Years of Service. Pension accounts log annual salary reviews rather than balance snapshots — each review records the updated salary and auto-computes the monthly contribution (`salary × rate ÷ 12`). The Retirement page shows a dedicated salary history table for pension accounts and excludes them from the three investment charts (Balance Over Time, Contribution vs. Growth, Current Balance Breakdown) since those are market-driven metrics. The projection panel labels pension accounts as "total contributions accumulated" by the target date rather than a compounded balance. DB migration adds five `pension_*` columns to `accounts` and an `annual_salary` nullable column to `retirement_snapshots`; the `retirement_subtype` CHECK constraint is extended to include `'Pension'`.

---
## [5.3.0] — 2026-09-08

### Added
- Additional manifest links.
## [5.2.0] — 2026-09-08

### Added
- **PWA manifest completeness** — `manifest.json` now includes the three recommended-but-previously-missing fields: `id` (`"/"`) so an app's installed identity remains stable across any future `start_url` change; `categories` (`["finance", "productivity"]`) for app-store-style PWA listings; and `shortcuts` so the OS launcher can surface quick-jump actions — right-clicking the installed icon offers **Health Dashboard** (`/?page=health`) and **Ledger** (`/?page=ledger`). A matching two-line URL-routing hook in `app.js`'s `DOMContentLoaded` handler reads the `?page=` parameter after `init()` and calls `switchPage()`, so shortcut-launched sessions land directly on the right page. New `test_manifest_shortcuts_structure` and `test_manifest_shortcut_urls_use_known_page_names` tests; `id` and `categories` added to `REQUIRED_MANIFEST_FIELDS` (issue #158).

---
## [5.1.0] — 2026-09-08

### Changed
- **Login gate now matches the site's visual theme** — the full-page login/register overlay (`#loginGate`, Postgres backend only) previously used a plain flat background and a bare card with no branding. It now mirrors the rest of the app: the overlay uses the same gradient backdrop as `<body>`, and a new header band atop the card reuses the real `<header>`'s blue gradient plus the goal logo icon. The card body itself stays a flat, opaque surface so the form remains readable. Dark mode gets matching dark gradients; installed-PWA (standalone) mode drops the gradient backdrop and floating-card chrome for the same flat, edge-to-edge look `.container` already uses there; high-contrast mode forces both the overlay and header band to solid black, consistent with that tier's no-gradients rule (issue #33).

## [5.0.1] — 2026-09-08

### Fixed
- **XSS via retirement target date input** — the Retirement page's target-date `<input>` interpolated `app.retirementTargetDate` into its `value` attribute without `escapeHtml()`, so a value containing a `"` could break out of the attribute and inject arbitrary HTML on re-render (CodeQL `js/xss-through-dom`, high severity). New `tests/security/test_xss.py::test_xss_in_retirement_target_date_input_value` regression test.

---
## [5.0.0] — 2026-09-07

### Added
- **Retirement accounts dashboard** — a new `Retirement` account type (subtype, assumed rate of return, employer match %) alongside a manually-logged per-account balance/contribution history (`app.retirementSnapshots`), a pure projection calculator (`src/retirementCalculator.js`) that compounds monthly to a user-set target retirement date, and a new "Retirement" nav page with balance-over-time, contribution-vs-growth, and current-balance-breakdown charts plus a per-account and combined projected-value panel. Wired through all three storage backends, including a new `retirement_snapshots` table and `/api/retirement-snapshots` CRUD endpoint on the optional self-hosted Postgres server. New `tests/features/test_retirement.py`, `tests/unit/retirementCalculator.test.js`, `server/test/crudResources.test.js` case, and `tests/postgres/test_postgres_mutations.py` cases.

---
## [4.48.0] — 2026-09-07

### Added
- **Optional self-hosted Google Analytics (#131)** — a new `GA_MEASUREMENT_ID` environment variable (unset by default) on the `myfinances` service in `docker-compose.yml`. A new `docker-entrypoint.d/40-ga-env-config.sh` script (run automatically by the base nginx image's own entrypoint before nginx starts) validates the id and writes it into `/tmp/env-config.js`, served at `/env-config.js` by a new no-cache `nginx.conf` location block. `index.html`/`guide.html` load that file before the new `src/analytics.js`, which only injects `gtag.js` and initializes `dataLayer` when `window.__ENV__.GA_MEASUREMENT_ID` is actually present — a plain static deployment (`python -m http.server`, GitHub Pages, etc.) has no entrypoint to generate that file, so analytics stays off there with no code changes needed. This is a self-hosting-operator opt-in for their own instance, not a default the project ships tracking through: the CSP (`index.html` meta tag and `nginx.conf` header, kept in sync) now permanently allow-lists `googletagmanager.com`/`google-analytics.com` so the feature *can* load when configured, but nothing calls home unless the env var is set. New `tests/features/test_analytics.py`; `tests/security/test_static_scan.py` gained Dockerfile/nginx/docker-compose checks and its CSP-origin check now uses an explicit allowlist instead of a deny-list.

### Fixed
- **nginx was silently dropping the `Content-Security-Policy` and `X-XSS-Protection` headers on every response** — discovered while integration-testing the Google Analytics work above against a real container. nginx's `add_header` directives don't merge across levels: any `location` block that sets its own `add_header` fully replaces the server-level set for that location, rather than adding to it. Every content-serving `location` in `nginx.conf` (`/index.html`, `/manifest.json`, `/sw.js`, the CSS/JS and image/font regex blocks, and now `/env-config.js`) already redeclared `Cache-Control`/`X-Content-Type-Options`/`X-Frame-Options`/`Referrer-Policy` for itself, but none of them redeclared CSP or X-XSS-Protection — so despite the server-level `add_header Content-Security-Policy ...` looking correct in the file, curling a real running container showed it was never actually sent, on any path, including `/`. Only `index.html`'s `<meta>` tag CSP was ever enforced in production (which lacks `frame-ancestors`, since browsers ignore that directive in a meta tag), meaning the clickjacking protection SECURITY.md/DEPLOYMENT.md describe as coming from the nginx header was never actually active. Existing CSP tests never caught this because they run against `python -m http.server`, which never involves nginx at all. Every location block now redeclares both headers; verified against a real `docker build`/`docker run` (matching `docker-compose.yml`'s `read_only`/`tmpfs` constraints) that all response paths now carry both headers.

---
## [4.47.0] — 2026-09-06

### Added
- **Plan History on the Payment Plan page (#162)** — every "Calculate Payment Plan" submission now appends a read-only history entry (date, monthly payment, strategy, total interest, time to pay off, payoff date) to a new collapsible "📜 Plan History" panel, capped at the 20 most recent submissions (older entries are trimmed, and deleted server-side on the Postgres backend). Only the main Calculate flow records an entry — the Target Payoff Date back-calculator remains purely exploratory and doesn't. Separately, reloading the app now silently recalculates and reveals the Results section using the already-persisted last-used monthly payment/strategy (`_savedMonthlyPayment`/`_savedStrategy`, previously only used to pre-fill the form inputs), so the previous plan's results are visible again without re-clicking Calculate. New `plan_history` table/migration, `/api/plan-history` CRUD endpoint (`server/src/routes/planHistory.js`), and `sanitizePlanHistoryEntry()` (`src/sanitizers.js`, shared client/server); wired into JSON export/import and both Postgres import modes (replace/merge) alongside the existing `reconciliations` resource. New `tests/features/test_plan_history.py`, `server/test/planHistory.test.js`, and a `tests/postgres/test_postgres_mutations.py` case.

---
## [4.46.0] — 2026-09-06

### Fixed
- **Postgres backend is now auto-detected and forced, closing a login bypass (#164)** — `app._storageBackendKind` was previously decided purely from the per-browser `debtTrackerStorageBackend` `localStorage` key. A fresh browser profile (e.g. an incognito window) that never set this key silently defaulted to local-storage mode forever and never saw the login gate, even when the app was served from a live Postgres-backed deployment — so a visitor could end up entering data into a disconnected local-only copy of the app without ever being asked to authenticate. `init()` (`src/app.js`) now calls a new `checkPostgresBackendPresent()` (`src/storage.js` — `GET /auth/setup-status`, same endpoint the login gate already used) whenever the backend preference isn't already Postgres; a successful response forces Postgres mode and persists it, so every subsequent boot goes straight through the existing session-check/login-gate/local-data-migration flow. A plain static/local-only deployment has no `/auth` router, so the detection fetch fails fast and behavior is unchanged. As a side effect, the Settings modal's local/session storage options are now permanently hidden for any browser that has ever detected a Postgres server at this origin (existing UI logic, previously only reachable via a manual Settings switch). New `tests/postgres/test_postgres_forced_detection.py` (3 tests, run against the real docker-compose stack); `tests/postgres/test_postgres_bootstrap.py::test_settings_postgres_option_reloads_to_gate` updated since its old premise — a browser with existing local data staying unauthenticated long enough to open Settings on a real Postgres origin — is exactly the loophole this closes.

---
## [4.45.0] — 2026-09-04

### Fixed
- **Third audit follow-up pass, same day** (`docs/audit/AUDIT_SUMMARY_2026-09-02.md`'s "Fixed 2026-09-04 (round 3)"), picking off the last well-scoped remaining findings:
  - **`sanitizeDebt()` allowlist** — removed the `...record` spread-then-override; the function already built a complete allowlist, so this was a pure removal. New test asserts an injected unknown field (and a `__proto__` pollution attempt) doesn't survive sanitization.
  - **Reports page only re-renders the active tab** — `renderReportsPage()` (`src/reports.js`) previously rebuilt all 8 sub-panels and 11 Chart.js instances on every tab click, month-nav, or range change. Now scoped to whichever tab is actually visible, for every trigger. Surfaced and fixed: `reportsNetWorth.js`'s two charts had no self-destroy guard (every other chart-owning render function already did); 2 of the 11 tracked chart-instance keys were dead code, never created anywhere; and 6 pre-existing tests across 4 files silently depended on the old "render everything" behavior without ever switching to the tab they were actually checking.
  - **What-If slider debounced** — the Strategy page's payoff-simulation slider (`strategyComparison.js`) recomputed the full simulation on every raw `input` event; now debounced 150ms via a new `debounce()` utility (`src/utils.js`), with the extra-amount label still updating immediately for responsive feedback. New `tests/ui/test_whatif_simulator.py` (zero prior coverage of this panel).
  - **CI shard rebalancing** — `test-features-b`/`-c` had grown to ~123 tests each, ~3x every sibling shard. Rebalanced all 24 files across `b`/`c`/new `h` (82/81/83 tests, 8 files each).

---
## [4.44.0] — 2026-09-04

### Added
- **Strategy mini-calendar now shows expense and bonus days**, not just debt payments/paydays/bill due-dates — `src/strategyCalendar.js` gained purple expense (`📊`) and teal bonus (`🎁`) day-markers using the existing `getExpensesByDayForMonth`/`getBonusesByDayForMonth` helpers, which had sat unused since they were originally written alongside `getBillsByDayForMonth`. Matching legend entries and dark-mode/high-contrast styling. Resolves a "some helpers exist but aren't wired in — unclear if intentional" finding from the 2026-09-02 features audit; decided in favor of completing the feature. New `tests/ui/test_strategy_calendar.py` (4 tests — the calendar view had zero prior coverage).

### Fixed
- **Second follow-up pass on the 2026-09-02 audit** (`docs/audit/AUDIT_SUMMARY_2026-09-02.md`), across four batches — full detail in that file's "Fixed 2026-09-04" section:
  - **Session cookie `Secure` flag, done properly this time.** The 2026-09-03 attempt (`NODE_ENV: production` in `docker-compose.yml`) was reverted for breaking plain-HTTP login. The real fix: `server/src/app.js` now sets `app.set('trust proxy', 1)`, and `server/src/routes/auth.js` derives the `Secure` flag from per-request `req.secure` (Express reads nginx's `X-Forwarded-Proto` once `trust proxy` is set) instead of a static env-var check — correct automatically in both plain-HTTP local testing and a real HTTPS deployment, no manual step either way. `trust proxy` also fixes `express-rate-limit` keying off nginx's container IP instead of the real client.
  - **Postgres connection pool hardening** — `server/src/db.js` gained `statement_timeout`, explicit `max`/`idleTimeoutMillis`/`connectionTimeoutMillis`, and conditional `ssl` (required with full certificate validation for any non-local host, no insecure opt-out).
  - **3 modals gained a real Tab focus-trap and focus-restore** (Reconcile, the app-wide delete-confirm modal, the account-replacement modal) — previously a keyboard/screen-reader user could Tab straight out into background page controls, and dismissing lost focus context entirely for the latter two. 6 new Tab-cycling tests in `tests/ui/test_accessibility.py`.
  - **i18n gaps closed**: Health page's DTI/Savings gauge screen-reader tables and the Settings modal's PostgreSQL storage option/note now translate (`en`/`es`/`pl`), previously hardcoded English inside otherwise-translated UI.
  - **5 dead exports removed** (`renderBillList`, `getLocalePreference`, `getRecurringTotalsForMonth`, `calculateSavingsProjection`, `incomeDaysInMonth`); `CLAUDE.md` and `stryker.config.mjs` updated to match.
  - Plus: mobile Health-page Print button now meets the 44×44 tap-target size (fix applied to the shared `.page-print-btn` class, benefiting every page); a suspected dark-mode contrast false-positive confirmed via direct reproduction as a CSS-transition sampling artifact and the audit script's timing fixed so it doesn't recur; `CLAUDE.md`/`server/README.md` corrected on the `/auth/register` endpoint; stale `.plans/MIGRATION_PLAN.md` deleted; the `qs`/`body-parser` audit finding's "fixable via plain `npm audit fix`" claim corrected (verified false — needs an Express 4→5 major bump instead).

---
## [4.43.0] — 2026-09-03

### Fixed
- **Follow-up fixes from the 2026-09-02 audit** (`docs/audit/AUDIT_SUMMARY_2026-09-02.md`) — the highest-impact remaining items not already covered by the database-hardening (4.41.0) or ledger-timestamp (4.40.1) fixes:
  - **Render-blocking `debtCalculator.js`** — added `defer` to its `<script>` tag in `index.html` (Lighthouse-confirmed ~640ms render-blocking); safe since its only consumer, `app.js`, is itself a deferred `type="module"` script.
  - **7 Chart.js canvases missing screen-reader table fallbacks** — all 5 Strategy/Plan charts (`src/charts.js`: payoff timeline, payment progress, interest-vs-principal, payment distribution, debt-to-income) and both Budget cash-flow charts (`src/bills.js`: cash-flow donut, obligations bar) now call `renderChartDataTable()`, matching the convention already followed everywhere else. New `tests/ui/test_chart_accessibility.py` coverage for both tab groups closes the gap that let this slip past the existing suite (which never visited those tabs).
  - **Stale Stryker mutation scope** — `stryker.config.mjs`'s `sanitizers.js` line ranges no longer matched current line numbers after the 4.40.0 ledger-cleared feature shifted them; `sanitizeRecurringTemplate` was partially out of scope and `sanitizeLedgerOverrides`/`sanitizeLedgerClearedTransactions` had zero mutation coverage. Ranges corrected, both functions added to scope, and 8 new Jest tests added in `tests/unit/sanitizers.test.js` to actually exercise them. Thresholds re-derived from a real local run (46.93%).

  A fourth finding — `docker-compose.yml` never setting `NODE_ENV=production` — was investigated and its obvious fix (setting it unconditionally) was reverted: `DEPLOYMENT.md`'s "HTTPS Requirement" section already documents, deliberately, that this must be set only *after* HTTPS is terminated in front of the stack, since the session cookie's `Secure` flag has no protocol-detection fallback and would otherwise silently break login over plain HTTP. Remains open pending a real fix.

---
## [4.42.0] — 2026-09-03

### Added
- **SMTP email infrastructure + template system** (`docs/superpowers/specs/2026-09-03-smtp-email-notifications-design.md`): a server-only foundation for future notifications. `server/src/email/` provides a `nodemailer`-based transport (configured via `SMTP_HOST`/`PORT`/`USER`/`FROM`/`SECURE` env vars plus a `secrets/smtp_password.txt` Docker secret, mirroring the existing Postgres-password pattern — entirely optional, silently disabled when unconfigured) and a plain-JS template system (`testEmail`, `welcomeEmail`, `alertEmail`). A new authenticated `POST /api/notifications/test-email` endpoint (Settings modal's new "Send test email" button, visible only on the PostgreSQL backend) sends a verification email to the logged-in user's own address — never a client-supplied one, avoiding an open-relay vector. `server/scripts/create-user.js` and `POST /auth/register` now send a best-effort welcome email on account creation. `setup.sh`/`setup.ps1` gained an optional interactive SMTP configuration step.

### Upgrading from < 4.42.0
- `docker-compose.yml`'s `server` service now requires `secrets/smtp_password.txt` to exist (it can be empty — an empty file means SMTP stays disabled, same as leaving `SMTP_HOST` unset). Deployments that ran `setup.sh`/`setup.ps1` already have this file. Manual/Portainer deployments must create it once: `touch secrets/smtp_password.txt` (or copy `secrets/smtp_password.txt.example`) before the next `docker compose up -d`.

---
## [4.41.0] — 2026-09-02

### Added
- **Postgres backend hardening from the database audit** (`docs/audit/database/DATABASE_AUDIT_2026-09-02.md`, findings H1/H2/M3):
  - **Indexes on every `user_id`/`account_id` foreign-key column** — new migration `server/migrations/1755600000006_add-user-and-account-indexes.js` adds a `CREATE INDEX` for each FK column across all eleven affected tables (tables whose primary key already leads with `user_id` were skipped, since that already serves single-column lookups). Every `crudRouter.js`/`keyedRouter.js` `WHERE user_id = $1` query and every `ON DELETE SET NULL` account-deletion cascade previously sequential-scanned; both now use an index.
  - **`CHECK` constraints on enum-shaped columns** — new migration `server/migrations/1755600000007_add-enum-check-constraints.js` adds constraints on `recurring_templates.frequency`/`.type`, `sinking_funds.allocation_method`, and `incomes.frequency`, matching the allow-lists their sanitizers already enforce at the application layer (bringing them in line with `bonuses.purpose`, the one column that already had one). DB-level integrity no longer depends entirely on every write path remembering to sanitize.
  - **`backup.sh`/`backup.ps1` and `restore.sh`/`restore.ps1`** — root-level scripts wrapping `pg_dump -Fc`/`pg_restore --clean --if-exists` against the `postgres-data` volume, the only durability layer for the optional self-hosted Postgres backend, which previously had no backup story anywhere in the repo. Documented in `DEPLOYMENT.md`'s new "Backup and Restore" section under "PostgreSQL Backend Deployment", along with `docs/examples/myfinances-backup.{cron,service,timer}` and a Windows Task Scheduler snippet for actually scheduling them (nothing runs backups automatically by default).
  - New `server/test/migrations.test.js` coverage: every expected FK index exists (`pg_indexes` lookup), and each new `CHECK` constraint actually rejects an out-of-range value — both run against a real Postgres container per this repo's server-test convention.

---
## [4.40.1] — 2026-09-02

### Fixed
- **Ledger cleared-transaction timestamp no longer truncated to midnight** — `sanitizeLedgerClearedTransactions()` and `sanitizeLedgerOverrides()` (`src/sanitizers.js`) reused `sanitizeDateISO()`, a helper built to reduce any value to a bare `YYYY-MM-DD` date, on the full-precision `clearedAt`/`updatedAt` timestamp fields added in 4.40.0. Every load, JSON import, or Postgres write silently discarded the time-of-day, so the Ledger's "Cleared" checkbox tooltip always showed midnight regardless of when it was actually checked. New `sanitizeTimestampISO()` helper (`src/utils.js`) preserves full precision and is now used in `src/sanitizers.js` and `server/src/routes/ledgerCleared.js`.

### Documentation
- **Full-repo audit pass** — nine audits (documentation, security, accessibility, i18n, features, performance, database, testing, dependencies/PWA/tech-debt) with live-verified results, consolidated in `docs/audit/AUDIT_SUMMARY_2026-09-02.md`. Fixed stale setup instructions along the way: wrong port in `setup.ps1` and `server/README.md`, a nonexistent `COOKIE_SECURE` env var in `DEPLOYMENT.md` (the code actually checks `NODE_ENV`, now documented in `.env.example`), and badly outdated version/test-count references across `README.md`, `ROADMAP.md`, and `tests/README.md`.

---
## [4.40.0] — 2026-09-02

### Added
- **Ledger cleared-transaction tracking** — a "Cleared" checkbox on each Ledger transaction row records whether it has actually posted to the account, and stamps a `clearedAt` timestamp when checked (shown as the checkbox's tooltip). Purely informational — it doesn't affect running balances — intended to surface scheduled transactions (bills, recurring items) that haven't posted on their expected day. Keyed the same way as amount overrides (`type|id|accountId|date`) via new module `src/ledgerCleared.js` / `app.ledgerClearedTransactions`, so state survives ledger re-sorts and regeneration. Round-trips through localStorage/sessionStorage, full JSON export/import, and the Ledger CSV export's column picker (new "Cleared"/"Cleared At" columns). Full parity with the optional self-hosted Postgres backend: new `ledger_cleared_transactions` table/migration, `/api/ledger-cleared` keyed-resource route, and wiring through `loadFromPostgres`, `postgresSync.js`, and `postgresImport.js`'s replace/merge/rollback paths.

---
## [4.39.2] — 2026-09-02

### Fixed
- **loginGate focus race in CI** — `emailInput.focus()` delay reduced from 30 ms to 0 ms. The 30 ms `setTimeout` was racing with Playwright's CDP fill commands in CI: after `#loginGate` became visible Playwright immediately called `fill('#loginGatePassword')`, but the 30 ms timer fired mid-fill and stole focus back to the email input, leaving the password field empty. A 0 ms timeout fires on the next event-loop tick before any CDP round-trips, so focus is settled before the test fills the field.

---
## [4.39.1] — 2026-09-02

### Changed
- **CI: split test-features-a into two shards** — `test_accounts.py` (27 tests, multi-modal deletion flows) and `test_forecast.py` (16 tests, multi-month projection rendering) moved to a new parallel `test-features-d` shard after the deletion-with-replacement feature (#135) added 11 complex modal-interaction tests and pushed shard A past the 20-minute timeout. Shard A shrinks from 129 → 86 tests; B and C are unchanged.

---
## [4.39.0] — 2026-09-02

### Changed
- **Account selectors now show "Name (Type)" in all dropdowns** — every account selector across the app (income add/edit, debt inline-edit, bill/expense add/edit, recurring add/edit, savings, ledger account filter, and reconciliation history filter) now displays account options as "Jay BCU (Checking)" instead of just "Jay BCU". This makes it unambiguous which account is which when names are similar or when multiple accounts of the same type exist. Affected helpers: `buildAccountOptionsHtml` in `src/accounts.js`, `refreshRecurringAccountSelectors` in `src/recurring.js`, the debt inline-edit account map in `src/debts.js`, the reconciliation history filter in `src/reconciliation.js`, and the ledger account filter in `src/ledger.js`.

### Added
- **Test coverage** — `test_account_type_shown_in_selectors` in `tests/features/test_accounts.py` verifies that the income, debt, and ledger account selectors all render options in "Name (Type)" format after an account is created.

---
## [4.38.0] — 2026-09-01

### Changed
- **Exposed port changed from 5500 to 32900**: `docker-compose.yml` host-side port binding updated
  from `5500:80` to `32900:80`. All test `BASE_URL` constants, CI workflow server startup commands,
  `lighthouserc.json` target URLs, documentation (`README.md`, `DEPLOYMENT.md`, `CLAUDE.md`,
  `tests/README.md`, `.github/copilot-instructions.md`), `setup.sh`, and debug tooling updated
  to match. Closes #127.

## [4.37.0] — 2026-09-01

### Changed
- **Node.js upgrade to 24 LTS**: `server/Dockerfile` base image updated from `node:20-alpine`
  (EOL April 2026) to `node:24-alpine` (Active LTS). `server/package.json` `engines` field
  updated to `>=24`.
- **CI — `actions/setup-node` v4 → v5**: both the `test-unit` and `mutation-testing` jobs now
  use `actions/setup-node@v5`, which runs on the Node.js 22 action runner and resolves the
  GitHub deprecation warning for the `node20` runner runtime.
- **Security — non-root Docker user**: `server/Dockerfile` now runs as the built-in `node`
  user (uid 1000) instead of root. All file ownership is set via `chown -R node:node /app /src`
  before the `USER node` directive; Docker Compose `file:` secrets default to `0444` so the
  entrypoint script can still read `/run/secrets/postgres_password` without root.

## [4.36.0] — 2026-09-01

### Changed
- **CI — test job splitting** (PR #130): `test-features` (34 test files) split into three
  parallel shards (`test-features-a/b/c`, ~11 files each) and `test-ui` (27 files) split
  into two shards (`test-ui-a/b`, ~13 files each). Each shard runs comfortably under the
  20-minute timeout that previously caused the monolithic jobs to time out.
- **CI — Playwright browser caching**: `~/.cache/ms-playwright` is now cached per job using
  `actions/cache@v4` keyed on `tests/requirements.txt` hash. Avoids re-downloading the 130 MB
  Chromium binary on every runner; with 8+ browser-test jobs the saving is ~4-8 min of
  total runner time per CI run.
- **CI — pip caching**: new `tests/requirements.txt` pins `playwright`, `pytest`, and
  `pytest-asyncio`. All jobs now use `actions/setup-python cache: pip` with
  `cache-dependency-path: tests/requirements.txt` so pip packages are restored from cache.
- **CI — mutation testing split**: `mutation-testing` job separated into `test-unit` (fast
  Jest run, executes on every PR for immediate feedback) and `mutation-testing` (slow Stryker
  run, executes on push to `main` only, timeout raised to 45 min).
- **CI — Trivy code-scanning fix**: Added `trivy.yaml` at repo root (required by
  `trivy-action` v0.36.0+; absence caused "configuration not found" and GitHub Code
  Scanning showing as "not configured"). All `trivy-action` steps now reference `trivy.yaml`
  via `trivy-config`. Removed `hashFiles()` guards from SARIF upload steps (they were
  silently skipping uploads when scans produced no findings, preventing Code Scanning
  initialization). SARIF uploads now have `continue-on-error: true` so a transient upload
  failure does not fail the security gate.
- **CI — Lighthouse timeout**: raised from 20 to 30 minutes to accommodate Docker Compose
  build time on cold runners.

---
## [4.35.0] — 2026-09-01

### Changed
- **Account deletion now requires a replacement when linked items exist** — clicking Delete on an account that has income, bonuses, debts, bills, expenses, or recurring transfers linked to it opens a new `#accountReplacementModal`. The modal lists every linked item by category and presents a replacement-account dropdown with no pre-selection. The "Delete and Reassign" button stays disabled until a replacement is explicitly chosen. A second confirmation names the target account before committing. Cancelling either modal leaves the account and all linked items untouched. Accounts with no linked items follow the existing single-confirm flow. All linked `accountId` (and `targetAccountId` for recurring transfers) fields are updated in memory before the account is removed and storage is saved.

### Added
- **Comprehensive account-deletion tests** — `tests/features/test_accounts.py` covers both the no-links and has-links deletion paths: confirm modal appears for unlinked accounts; replacement modal appears for linked accounts; confirm button is disabled without a selection; cancelling either modal preserves all data; the second confirmation names the replacement; delete-and-reassign correctly moves income, debts, bills, expenses, and recurring transfers to the replacement account; and post-deletion navigation through health/reports/ledger produces no errors.

## [4.34.0] — 2026-09-01

### Added
- **Themed validation-error modal** — all browser `alert()` popups triggered when a form submission is invalid (or when an action cannot proceed due to missing/invalid data) are now replaced by a themed `#alertModal` dialog that respects dark mode and the app's design system. The new `showAlertModal(message, title?)` function in `src/ui.js` follows the same Promise-based pattern as `showDeleteConfirmModal`, resolves on OK-click or Escape/Enter key. Affected modules: `accounts`, `bills`, `bonusAdvisor`, `debts`, `income`, `ledgerOverrides`, `reconciliation`, `recurring`, `savings`, `strategyPlanCalculation`, and the `app.js` callbacks. Sync functions that previously called `alert()` are promoted to `async` where needed (`saveEditAccount`, `saveEditBill`, `saveEditExpense`, `saveEditIncome`, `addBonus`, `saveEditBonus`, `saveEditRecurring`, `saveEdit` in debts, `saveInlineEdit` in debts, `showBonusAdvice`, `calculatePaymentPlanFromInputs`).
- **Weekly and Twice-per-month income frequencies** — the Income page now supports two new payment schedules in addition to bi-weekly and monthly. `weekly` generates a payday every 7 days anchored to the first-pay-date. `twice_monthly` generates paydays on the 15th and the last day of every month, independent of the first-pay-date anchor. Annual income estimates use 52× (weekly) and 24× (twice-monthly) multipliers. Both frequencies are available in the Add and Edit income forms.
- **Account type shown in account list card names** — account cards now display the type in parentheses inline with the name (e.g. "Jay - BCU (Checking)"), making account type scannable without hovering over the badge.
- **Expense categories aligned with Recurring Templates** — the Expense budget category list (add form, inline-edit dropdown) now matches the Recurring Templates categories: Subscription, Insurance, Rent / Mortgage, Utilities, Transport, Food, Entertainment, Health, Education, Savings, Transfer, Reimbursement, Other.

## [4.33.4] — 2026-09-01

### Fixed
- **Edit and Delete buttons silently failed on the PostgreSQL backend** (all pages — Debts, Income, Accounts, Savings, Recurring, etc.): The node-postgres (pg) library returns BIGSERIAL/BIGINT column values as JavaScript **strings** by default to preserve 64-bit precision. Every id flowing from the server into pp.debts, pp.accounts, etc. was therefore a string (e.g. "1"), while the data-debt-id attribute HTML integer parsed via parseInt was a number (e.g. 1). The strict === comparison pp.editingDebtId === debt.id (number vs. string) was always false, so the inline edit form was never rendered. The same mismatch caused pp.debts.filter(d => d.id !== debtId) to never filter anything out, leaving deleted items in place. Fix: add a global type parser for pg OID 20 (bigint) in server/src/db.js so all BIGINT/BIGSERIAL columns — primary keys and foreign keys alike — are returned as JavaScript numbers. Pure frontend with no backend API running is unaffected.

---
## [4.33.3] — 2026-09-01

### Fixed
- **Delete and Clear All Data dialogs replaced with themed modals**: All five native confirm() browser dialogs (Delete Debt, Delete Emergency Fund, Delete Sinking Fund, Delete Recurring Template, Clear All Data) have been replaced with a Promise-based themed modal (#deleteConfirmModal). Chrome can suppress native confirm() dialogs if the user previously checked "Prevent this page from creating additional dialogs", causing all delete operations to silently fail with no feedback. The new modal is keyboard-navigable (Escape cancels), theme-aware, and consistent with the app's existing modal patterns. The deleteDebt, deleteEmergencyFund, deleteSinkingFund functions are now sync; the recurring-template list's event handler and the Settings "Clear All Data" handler are also async.

---
## [4.33.2] — 2026-09-01

### Fixed
- **Setup wizard blocks all UI interaction** (this PR): The first-run setup wizard modal (`z-index: 10002`) intercepted all pointer events, making every Edit and Delete button in the app appear completely unresponsive until the user happened to click one of the wizard's two specific buttons. Two bugs compounded the problem: (1) the wizard re-appeared on every page refresh until a button was clicked, because no storage key was written until then — leaving `isFirstRun = true` indefinitely; (2) there was no Escape or backdrop-click path out of the wizard. Fix: `maybeShowSetupWizard` now calls `setSetting(app, RECONCILIATION_ADJUSTS_BALANCE, false)` immediately before showing the modal, writing `debtTrackerData` to localStorage so subsequent loads treat the session as returning. Escape key and backdrop-click handlers are also wired so users are never stuck. Three new regression tests added to `tests/ui/test_setup_wizard.py`.

---
## [4.33.1] — 2026-09-01

### Fixed
- **Server auto-migration on startup** (PR #123): The PostgreSQL server now runs `node-pg-migrate up` automatically at startup before accepting connections. Previously, migrations only ran via the explicit `npm run migrate` CLI step — if a Portainer deployment reused an existing Postgres volume, Docker skipped the container init scripts and the schema was never applied, causing `relation "users" does not exist` errors on every request. The migration run is idempotent (tracked via the `pgmigrations` table), so redeployments do not re-apply completed migrations. If migration fails, the process exits with code 1 so Docker restarts the container rather than serving against a broken schema.

---

## [4.33.0] — 2026-08-31

### Added
- **Frontend setup wizard** (issue #121): Fresh PostgreSQL deploys no longer require running `server/scripts/create-user.js` from the command line. On first boot with an empty database, the login gate automatically switches to a "Create your account" form with a confirm-password field. After successful registration the session is created immediately (no separate login step). The CLI script remains available as a fallback for headless/scripted deployments.
  - `GET /auth/setup-status` — unauthenticated endpoint returning `{ needsSetup: bool }`; rate-limited at 20 requests/15 min.
  - `POST /auth/register` — one-shot unauthenticated endpoint that validates email + 12-char minimum password, atomically inserts the first user (`INSERT ... WHERE NOT EXISTS`), creates the session, and sets `session`/`csrf` cookies; rate-limited at 5 requests/15 min; returns 409 once a user exists.
  - `src/loginGate.js` probes `/auth/setup-status` on load and renders either the setup form or the login form accordingly.
  - New server tests in `server/test/setup.test.js` (positive, negative, boundary, rate-limit, conflict).
  - New Playwright tests in `tests/postgres/test_postgres_setup_wizard.py` using `page.route()` mocks (form rendering, client-side validation, request shape, gate hide on success).

---

## [4.32.0] — 2026-08-31

### Fixed
- **PostgreSQL dialog CSS theming** (issue #120): Login gate (email/password dialog) and Postgres modals now render correctly in light, dark, and high-contrast modes.
  - Defined --bg-primary (page backdrop) and --bg-secondary (card surface) CSS custom properties across all three theme tiers (:root, ody.dark-mode, ody.dark-mode.high-contrast-mode). The login gate CSS was already referencing these variables but they were never declared, causing transparent/invisible backgrounds in all themes.
  - Changed .modal-content from ackground: white to ackground: var(--bg-secondary, #ffffff); color: var(--text-primary), fixing all theme-unaware modals (pgMigrationModal, pgSwitchConfirmModal, calendarDayModal, setupWizardModal, dataTransferModal) in one change.
  - Changed .modal-description and .modal-helper-text to color: var(--text-secondary) instead of hardcoded #6b7280.
  - Added color: var(--text-primary) to .modal-close so the × button is visible in all themes.
  - Added missing .pg-migration-error CSS rule (class was referenced in HTML but had no styles).
  - Added 6 new themed regression tests across 	ests/ui/test_dark_mode.py and 	ests/ui/test_high_contrast_theme.py.

---
## [4.31.0] — 2026-08-31

### Added
- **GitHub Security Scanning** (issue #113): Comprehensive security scanning pipeline added to CI.
  - **CodeQL** (`.github/workflows/codeql.yml`): Static analysis of JavaScript/TypeScript source via GitHub's CodeQL engine. Runs on push/PR to `main` and weekly. Results appear in the GitHub Security tab.
  - **Trivy filesystem scan**: Scans repo source and lockfiles for known-vulnerable packages (CVEs) and secrets. CRITICAL/HIGH fixable findings gate the build. Results uploaded as SARIF to the Security tab under `trivy-fs` category.
  - **Trivy IaC scan**: Scans `Dockerfile`, `server/Dockerfile`, and `docker-compose.yml` for misconfigurations against CIS benchmarks. Informational only (no build gate). Results uploaded as SARIF under `trivy-iac` category.
  - **Dependency Review** (`.github/workflows/dependency-review.yml`): Blocks PRs that introduce new dependencies with HIGH or CRITICAL severity CVEs. Posts a summary comment on the PR.
  - The existing Docker image Trivy scan is unchanged; its SARIF output now uses the `trivy-image` category for clarity in the Security tab.

---
## [4.30.0] — 2026-08-31

### Changed
- **PostgreSQL backend switch confirmation** (issue #110): The one-time confirmation prompt shown when switching storage to PostgreSQL is now a theme-matching modal (#pgSwitchConfirmModal) instead of a browser confirm() dialog. Cancel and Escape both abort the switch; the Continue button is styled as destructive (`btn-danger`). Default focus is on Cancel to protect against accidental keyboard confirmation.

---

## [4.29.0] — 2026-08-31

### Changed
- **Documentation audit**: Comprehensive review and update of all project documentation to reflect the current state of the codebase (v4.29.0).
  - `README.md`: Updated test counts (553 → 675 across 72 files including new Postgres suite), file structure (added `i18n.js`, `loginGate.js`, `storageAdapters.js`, `serviceWorker.js`, `pgMigrationModal.js`, `postgresSync.js`, `postgresImport.js`, `dataTransferModal.js`, `guideNav.js`, `bonusAdvisor.js`, `settings.js`, `locales/`, `server/`), security section (optional Postgres backend with argon2id/CSRF), Quick Start, version footer (was stuck at v4.25.0).
  - `DEPLOYMENT.md`: Fixed nginx base image version (`nginx:1.27-alpine` → `nginx:1.29-alpine`), updated last-updated date.
  - `SECURITY.md`: Added Optional PostgreSQL Backend security section (argon2id, httpOnly cookies, CSRF double-submit), fixed broken audit link (`docs/SECURITY_AUDIT.md` → `docs/audit/security/`), updated Future Improvements to reflect shipped PWA.
  - `ROADMAP.md`: Updated version header (v4.6.1 → v4.29.0) and added gap-note covering all features from v4.7–v4.29.
  - `docs/audit/security/SECURITY_AUDIT.md`: Added Finding 13 — Server-Side Security for optional PostgreSQL backend; updated CSP connect-src and CSRF sections.
  - `docs/audit/test/TEST_SUITE_AUDIT_2026-08-31.md`: New comprehensive test audit replacing the stale June 19 document (324 → 675 tests, 41 → 72 files, all categories updated with current counts).
- **Dependabot** (v4.28.1, same release): `.github/dependabot.yml` added (backported note — actual file landed in v4.28.1 on a parallel branch).

---

## [4.28.1] — 2026-08-30

### Added
- **Dependabot**: Added .github/dependabot.yml to automate dependency update PRs on a weekly schedule. Covers five ecosystems:
  - **npm (root)** — dev tooling: Jest, Stryker, Babel (grouped into one PR)
  - **npm (server/)** — backend: Express, pg, argon2, node-pg-migrate (grouped into one PR)
  - **docker (root)** — frontend nginx base image
  - **docker (server/)** — backend Node.js base image
  - **github-actions** — all workflow action pins (grouped into one PR)
  - Note: Python pip dependencies (playwright, pytest, pytest-asyncio) are installed inline in CI without a requirements file; a requirements.txt would be needed to enable pip tracking.

---

## [4.28.0] — 2026-08-30

### Added
- **Issue #101 — Phase 2c: local->Postgres data migration**: When a user switches to the PostgreSQL backend and logs in for the first time on a fresh server account, the app detects existing localStorage data and presents a one-time migration modal. The modal shows a record summary and offers:
  - **Transfer**: posts all local records to Postgres via 
eplaceForPostgres (accounts first for FK remapping, remaining arrays in parallel, keyed resources, milestones, plan-settings). Clears localStorage.debtTrackerData on success; shows an inline error with a **Try Again** button on failure (Postgres is auto-rolled back).
  - **Skip for Now**: dismisses the modal; local data is preserved and the offer re-appears on the next login as long as Postgres remains empty.
- **One-way Postgres lock**: selecting PostgreSQL in Settings for the first time shows a window.confirm warning that the switch is permanent. After switching, the storage select in Settings is replaced by a read-only note: *You are using PostgreSQL. Switching back to local or session storage is not supported.*

### Technical
- New src/pgMigrationModal.js — modal lifecycle, record-count display, loading/error state, and localStorage cleanup.
- src/app.js init(): after loadFromPostgres, checks localStorage and array emptiness; awaits showPgMigrationModal when migration is needed.
- src/setupWizard.js initSettingsModal: open() hides the storage select and shows the lock note when already on Postgres; save() shows confirm before the first switch.
- src/pgMigrationModal.js added to the service worker precache list (sw.js).
- 8 new integration tests in tests/postgres/test_postgres_migration.py: 4 positive cases (modal shown, transfer, skip, re-prompt) and 4 negative/lock cases (no modal without data, no modal on non-empty Postgres, settings select hidden, confirm dialog shown).

---

## [4.27.0] — 2026-08-30

### Fixed
- **Issue #95**: JSON export/import now works correctly on the PostgreSQL backend.
  - **Export** was already correct (reads in-memory state populated from the server at boot); no change needed.
  - **Import replace mode**: previously `saveToStorage` only PATCHed `/api/plan-settings`, leaving all resource arrays (debts, accounts, incomes, etc.) unwritten to the server — on the next page reload, `loadFromPostgres` silently discarded the import. Import now: (1) wipes all server resources via `pgDeleteAll`, (2) POSTs accounts first to receive server-assigned IDs and builds a `localId → serverId` map, (3) remaps `accountId`/`targetAccountId` FK references across all other resources, (4) POSTs all resource arrays in parallel, (5) PUTs keyed resources (ledger overrides, net-worth snapshots, settings), (6) re-creates milestones, and (7) PATCHes plan-settings. On any failure it rolls back: wipes the partial write and re-POSTs the pre-import snapshot.
  - **Import merge mode**: builds an ID map from existing server accounts (matched by name), POSTs only new (unmatched) records per resource, PUTs keyed resources as upserts, and rolls back only newly created records on failure.
  - **`clearAllData` (pgDeleteAll)**: now also deletes milestones via `DELETE /api/plan-settings/milestones` and resets strategy/payment/stimulus fields on the plan-settings row, preventing them from surviving a full data clear.

### Added
- **Server**: `DELETE /api/plan-settings/milestones` endpoint — removes all net-worth milestones for the authenticated user. Used by the replace-mode import to wipe stale milestones before re-importing.

---## [4.26.0] — 2026-08-30

### Fixed
- **Issue #93**: Expenses silently disappeared after page reload. `addExpense` and `saveEditExpense` stored `expense.date` as a JavaScript `Date` object; `JSON.stringify` serialised it as a full UTC ISO-8601 timestamp (e.g. "2026-08-30T05:00:00.000Z"), which the `sanitizeDateISO` regex (`^\d{4}-\d{2}-\d{2}`) rejected on reload, causing `sanitizeParsedState` to silently drop every expense. Fixed by storing the date as a bare YYYY-MM-DD string. `sanitizeDateISO` also updated to accept full ISO timestamps, self-healing any records already corrupted in localStorage.
- **Issue #92**: `perMonthStimulus` (per-month extra payment schedule in the Strategy tab) was persisted to localStorage but absent from both `exportAllJSON` and `importAllJSON`, silently wiping it on every export/import cycle. Added to the export payload and restored in both import branches. Export `version` field now reads `APP_VERSION` instead of the hardcoded `'4.0.0'`. The "no data" guard in `importAllJSON` widened to accept files with only accounts, savings goals, or reconciliations. Merge mode now deduplicates all name-keyed collections (accounts, incomes, bills, recurring templates, sinking funds) instead of replacing them wholesale.

---
## [4.25.0] — 2026-08-30

### Fixed
- `docker-compose.yml`: Postgres secret file path is now configurable via `POSTGRES_SECRET_FILE` env var (default `./secrets/postgres_password.txt`), fixing Portainer GitOps deployments where the git checkout directory does not contain the gitignored secret file.

### Documentation
- `DEPLOYMENT.md`: new "PostgreSQL Backend Deployment" section covering prerequisites, `setup.sh`/`setup.ps1` first-time bootstrap, HTTPS requirements, Portainer GitOps wiring (including the `POSTGRES_SECRET_FILE` host-path step), update workflow, and bare-Node manual path.
- `server/README.md`: replaced outdated `cp .env.example .env` / `DATABASE_URL` instructions with `setup.sh` quick-start and bare-Node local-dev path; noted that Docker secrets replace `.env` for container deployments.

---
## [4.24.0] — 2026-08-26

### Added
- Deployment secrets automation: `setup.sh` (Linux/Mac) and `setup.ps1` (Windows) generate a cryptographically random Postgres password, write `secrets/postgres_password.txt`, start the Docker stack, run migrations, and prompt to create the first user — all in one command.
- `server/docker-entrypoint.sh`: server container now reads `/run/secrets/postgres_password` at startup and constructs `DATABASE_URL` internally so the database password is never exposed as an environment variable (invisible to `docker inspect`). Falls back to `DATABASE_URL` env var for local dev/test.
- `.env.example` documenting available environment variables for manual/Portainer deployments.
- Error toast (`showPgErrorToast`) surfaced in `src/ui.js` for failed Postgres sync operations, with `.pg-error-toast` styles in `styles-csp-classes.css`.

### Fixed
- Income mutations (`addIncome`) now call `pgPost /api/incomes` and swap the DB-assigned id — income entries were not persisting to Postgres.
- Net-worth snapshot captures now call `pgPut /api/net-worth-snapshots/:date` — snapshots were not persisting to Postgres.
- `docker-compose.yml`: server service mounts the `postgres_password` Docker secret; `DATABASE_URL`/`POSTGRES_PASSWORD` env var removed.
- CI `test-postgres` job uses `docker compose run --rm` for migrations and user creation so they go through the container entrypoint and inherit `DATABASE_URL`.

---

## [4.23.0] — 2026-08-25

PostgreSQL Phase 2b — per-resource mutation wiring. Every add/edit/delete operation in the frontend now persists directly to the Postgres REST API when the Postgres backend is selected. New `src/postgresSync.js` module provides `pgPost`/`pgPatch`/`pgDelete`/`pgPut`/`pgDeleteAll` helpers shared by all 11 feature modules. `addEmergencyFund` handles both create and update paths. `clearAllData` fans out delete-all requests to all 13 resource endpoints. Server adds `DELETE /` to both `crudRouter.js` and `keyedRouter.js` for bulk deletion. See `docs/superpowers/specs/2026-08-24-postgresql-storage-phase2b-design.md`..

---

## [4.22.0] — 2026-08-23

### Added
- PostgreSQL backend option in Settings modal: selecting "PostgreSQL (self-hosted server)" saves the preference and reloads the page
- Full-page `#loginGate` overlay shown before the app shell when Postgres is selected and no valid session exists
- Async app bootstrap: `DebtTrackerApp.init()` (called from an async `DOMContentLoaded` handler) handles session check, login gate, and parallel load from 14 REST endpoints via `Promise.all`
- `getCsrfCookie()` helper in `storage.js` for all authenticated Postgres mutation calls (Phase 2b will use this at every mutation site)

---

## [4.21.0] — 2026-08-23

### Added
- **Self-hosted PostgreSQL storage backend (Phase 1, issue #53)** — a standalone Node.js API (`server/`) with relational tables and granular REST endpoints for every record type, secured by argon2id password hashing and server-side sessions. Opt-in — the browser app's local-only, zero-setup mode is unchanged. Frontend integration (an async storage adapter, login UI, Settings backend picker) is a separate, upcoming Phase 2.

---

## [4.20.0] — 2026-08-18

### Changed
- **Installed PWA now fills the window edge-to-edge** — the standalone app window previously rendered the same centered `.container` card (capped at 1200px, gradient backdrop visible as side gutters) used in a browser tab, which read as "a website" rather than "an app." A new `@media (display-mode: standalone)` rule drops the card's max-width, rounding, shadow, and body padding so content fills the installed window at any size; browser-tab rendering is unchanged.

---

## [4.19.0] — 2026-08-17

### Fixed
- **Clipped tables on narrow/PWA viewports** — the Debt Overview card's category grid and the Reports "Account Balances" (Money Flow) grid used fixed-pixel columns inside an `overflow: hidden` container, so on narrow phone-width viewports the Balance/Projected columns were silently clipped instead of wrapping or scrolling. Both now restack into labelled cards below their breakpoint, matching the pattern already used by `.nw-history-table--compact` and `.var-row`.

### Changed
- **CI now required to merge to `main`** — branch protection requires all 9 CI jobs (tests, security, a11y, mutation testing, Docker build, Trivy, Lighthouse) to pass and the branch to be up to date before a PR can merge.

---

## [4.18.0] — 2026-08-17

### Added
- **Last updated date on debt cards** — every debt card now shows the date it was created or last edited (balance/minimum-payment updates via "Update Balance", and inline edits, both refresh the date). Preserved through export/import like any other debt field. (#88)

### Fixed
- **Stale data after import** — importing a backup now immediately refreshes whichever page you're currently viewing (Accounts, Reports, Ledger, etc.), not just the Debts list, so newly imported data shows up without navigating away and back. (#87)

---

## [4.17.0] — 2026-08-09

### Fixed
- **Version Update** — Updates version.

---

## [4.16.0] — 2026-08-09

### Fixed
- **Stale Chrome releases** — unhashed app-shell files now revalidate online instead of being marked immutable for a year, and the service worker now prefers fresh same-origin responses with offline cache fallback. This prevents older HTML, JavaScript, CSS, manifests, or service workers from keeping visitors on a prior release while preserving offline support. (#83)

---

## [4.15.0] — 2026-08-09

### Added
- **Money Flow Sankey diagram** — new single-month flow visualization on the Reports → Money Flow tab, showing money moving from income sources through the account to bills, expenses, recurring costs, debt minimums, and savings, as hand-drawn inline SVG (no new external dependency — Chart.js remains the app's only one). A Surplus/Shortfall node balances the diagram when income and outflow for the month don't match. (#79)

---

## [4.14.0] — 2026-08-09

### Added
- **Cash Flow Trend chart** — new multi-month (3M/6M/12M) view on the Reports → Money Flow tab, showing Income vs. Outflow per month as bars with a Net balance line overlaid, alongside the existing single-month Money Flow chart. Reuses the ledger-derived per-month totals that already power the Income vs Expenses report, so the two stay consistent. (#76)

---

## [4.13.0] — 2026-08-06

### Added
- **PWA support (installable + offline)** — added `manifest.json`, a root-scoped `sw.js` service worker (app-shell precaching + stale-while-revalidate runtime cache for the Chart.js CDN script), and a generated icon set (`icons/`, via `tools/generate-icons.js`), so the app can be installed to a home screen/desktop and loads with no network connectivity after a first visit. New service worker versions install and wait rather than silently taking over — a dismissible "Reload" banner prompts the user instead. See `docs/superpowers/specs/2026-08-06-pwa-support-design.md` (#75).

---

## [4.12.1] — 2026-08-05

### Fixed
- **CI pipeline failures on Trivy, Lighthouse, and accessibility checks** — the same 3 failures existed on `main` (not caused by prior PRs) and were fixed independently: `Dockerfile` now runs `apk update && apk upgrade` to pick up patched Alpine packages, clearing 11 fixable HIGH Trivy CVEs; `nginx.conf` gzips CSS/JS/JSON/SVG and the Lighthouse CI job now runs against the real `docker compose` nginx container instead of `python -m http.server`, bringing the performance score above the 0.8 minimum; `index.html`/`guide.html` gained `<meta name="description">` tags and the Health page's `data-health-nav` links gained `href="#"` (matching the existing pattern in `forecast.js`), fixing the SEO score that had been masked by the performance failure; a scoped color override for `.rpt-cal-today .rpt-cal-count` fixed a calendar contrast regression.

---

## [4.12.0] — 2026-08-05

### Changed
- **Consolidated Export/Import into a Backup & Restore modal** — the toolbar's separate ⬇️ Export / ⬆️ Import icon buttons are now one `#dataTransferBtn` button that opens a two-tab modal (Export / Import). `#exportJsonBtn`/`#importJsonBtn`/`#importJsonInput` kept their ids and behavior, just relocated. Import's feedback (invalid file, no recognisable data, file too large, read error, and the Replace-vs-Merge choice) moved from native `alert()`/`confirm()` popups into inline modal UI, styled with the existing `.target-result` success/warning/error banner pattern. See `docs/superpowers/specs/2026-08-05-data-transfer-modal-design.md`.

---

## [4.11.0] — 2026-08-04

### Changed
- **Theme selector moved into Settings (#71)** — the Light/Dark/High Contrast `<select>` no longer lives in the always-visible header toolbar; it's now the first control inside the Settings modal (⚙️ gear icon), grouped with Data Storage and Language. Its `id` (`themeSwitcher`), change-applies-immediately behavior, localStorage persistence, and the command palette's "Cycle theme" action are all unchanged — only its location moved. Translated strings moved from `toolbar.theme*` to `settings.theme*` in `src/locales/{en,es,pl}.js`.

---

## [4.10.0] — 2026-08-04

### Added
- **i18n infrastructure + Spanish/Polish pilot (#35)** — new `src/i18n.js` module (`t()` lookup with English fallback, `applyStaticTranslations()` for static markup, locale persisted under `debtTrackerLocale`) and `src/locales/{en,es,pl}.js` dictionaries. Navigation, the toolbar, the Settings modal, and the Health dashboard are translated into Spanish and Polish, selectable from a new Language control in Settings. `formatCurrency`/`formatShortDate`/`formatMonthYear` now format numbers/dates per the active locale everywhere in the app, not just the translated pages.

### Known limitations
- Only nav/toolbar/Settings/Health are translated — Accounts, Income, Liabilities, Recurring, Savings, Plan, Reports, Ledger, and Reconcile remain English pending follow-up issues.
- No grammatical pluralization — every translated string uses one fixed form regardless of count (e.g. Polish would grammatically need a different word form for 1 vs. 2-4 vs. 5+ months).
- No browser-language auto-detection on first run; the locale defaults to English until a user explicitly picks one in Settings.

---

## [4.9.0] — 2026-08-03

### Added
- **High Contrast theme (#33)** — the header's Light/Dark toggle is now a labeled 3-way selector (Light / Dark / High Contrast). High Contrast is built as Dark Mode plus extra overrides (`body.dark-mode.high-contrast-mode` in `styles.css`), so it inherits dark mode's existing surface colors and chart/gauge color logic, then swaps the ~20 shared CSS custom properties and a handful of known hardcoded-color spots (buttons, calendar pills, header/nav/inputs/tables, focus ring) to a pure black/white/bright-accent palette clearing WCAG AA (and mostly AAA) contrast. `guide.html`/`guide.css` pick up the same theme. The command palette's theme action now cycles Light → Dark → High Contrast.

### Fixed
- **`.nav-group-label` contrast (#33)** — the "Overview"/"Manage"/"Analyze" nav pills used translucent-white-on-translucent-white styling whose real contrast depended on the header gradient behind them; measured at ~2.9:1 in light mode against WCAG 1.4.3's 4.5:1 minimum (and intermittently flagged `pytest tests/a11y/` at other ratios due to a CSS-transition-timing artifact in the audit script). Redesigned as a solid dark badge with near-opaque text, which composites to ~6.8:1 (light) / ~12.7:1 (dark) regardless of theme.

### Known limitations
- High Contrast reuses dark mode's several hundred other component-specific hardcoded-color overrides as-is rather than giving each a bespoke high-contrast pass — see the scope note in `styles.css` above the `body.dark-mode.high-contrast-mode` block.

---

## [4.8.1] — 2026-08-03

### Fixed
- **Summary Report mobile table scroll (#31)** — the Reports → Summary tab's Cash Flow, Account Balances, and Net Worth tables shared the `.nw-history-table` class (and its 680px `min-width`) with genuinely wide tables like Net Worth History and Cash Flow Forecast, forcing an unnecessary horizontal scrollbar on mobile even though they only have 2–4 narrow columns. They now opt out via a new `.nw-history-table--compact` modifier and restack into label/value cards below 640px width, while the wider report tables keep their original scroll-in-wrapper behavior.

---

## [4.8.0] — 2026-08-02

### Added
- **Bonus Advisor (#64)** — one-time bonuses can now be tagged with a Purpose (Cash Flow or Long-term Savings), shown as a badge in the bonus list. A new "What should I do with this?" button computes real numbers for each option: interest saved and months-sooner debt payoff (via the existing `DebtCalculator` stimulus mechanism) vs. projected 1-year/5-year growth (via the existing account-interest helper) if left in a linked interest-bearing account. The Cash Flow card also includes a "Pay Off Debts Now" plan — which debts the bonus can eliminate outright (smallest balance first) plus any remainder applied to the highest-rate debt remaining — showing how much monthly cash flow frees up immediately, as a deliberately non-interest-optimal alternative to the avalanche/snowball result above it. New `src/bonusAdvisor.js` module; `purpose` added to the bonus record and sanitized in `src/sanitizers.js`. See `docs/superpowers/specs/2026-08-02-bonus-advisor-design.md`.
- **Interest-rate filters** — the Debts list toolbar gains an "Interest" dropdown (Any / Interest Bearing Only / No Interest Only, by actual APR) next to the existing category filter, and the Bonus Advisor's "Pay Off Debts Now" plan gets a matching filter to narrow which debts it considers.

---

## [4.7.3] — 2026-08-02

### Added
- **Stryker.js mutation testing (#52)** — new dev-only Jest + Stryker toolchain (`package.json`, `stryker.config.mjs`) mutation-tests the pure `src/debtCalculator.js`, `src/utils.js`, and `src/sanitizers.js` functions covered by new `tests/unit/*.test.js`. `stryker.config.mjs`'s `mutate` scope uses line ranges limited to the tested functions (a whole-file scope produced a ~22% score dominated by untested-function no-coverage mutants); the resulting real local score (47.04%) sets the `thresholds` (`low: 47`, `break: 37`, `high: 52`). Wired into a new `mutation-testing` CI job. See `docs/superpowers/specs/2026-08-02-stryker-js-mutation-testing-design.md` and `docs/superpowers/plans/2026-08-02-stryker-js-mutation-testing.md`.

---

## [4.7.2] — 2026-07-29

### Added
- **CI workflow (Story #57)** — `.github/workflows/ci.yml` runs pytest by category (security/feature/ui/integration), a Docker build, a Trivy image scan, and a Lighthouse audit (`lighthouserc.json`) on every push/PR. See `docs/superpowers/specs/2026-07-28-github-actions-ci-workflow-design.md` and `docs/superpowers/plans/2026-07-28-github-actions-ci-workflow.md`.
- **README CI/Docker badges** — CI, Copilot review, and Docker release status badges added to `README.md`.

### Fixed
- **CI reliability** — headless Chrome now launches with `--no-sandbox` under CI's containerized runner; the Docker base image was bumped to resolve known CVEs; the pytest job's broken pip cache was removed, `@lhci/cli` pinned to a real published version, server-readiness detection fixed, job timeouts added, and SARIF upload guarded so it doesn't fail on fork PRs (which don't have upload permissions).

### Changed
- **Docker image renamed** from `bookwheel` to `myfinances` in `docker-image.yml` to match the project name.

_Note: `4.7.1` was a version-only commit with no accompanying changes and has no changelog entry — see [#59](https://github.com/jasonkryst/MyFinances/issues/59)._

---

## [4.7.0] — 2026-07-17

### Changed
- **Internal src/ reorganization** — split six oversized modules (`reports.js`, `strategy.js`, `ledger.js`, `debts.js`, `storage.js`, `app.js`) into 15 new focused files (`sanitizers.js`, `dataExport.js`, `ledgerTransactions.js`, `ledgerOverrides.js`, `strategyPlanCalculation.js`, `strategyCalendar.js`, `strategyComparison.js`, `strategySummaryTable.js`, `strategyScheduleTable.js`, `debtBreakEven.js`, `reportsNetWorth.js`, `reportsCalendar.js`, `reportsCashFlow.js`, `reportsVariance.js`, `reportsSummary.js`), and consolidated a dozen instances of copy-pasted logic into shared helpers in `utils.js` and `accounts.js` (date formatting, `escapeHtml`, currency formatting, account-type icons, account `<option>`-list building, and a `recalculatePaymentPlan` helper unifying five near-duplicate payment-recalculation blocks). Fixed a real timezone-rollback bug found during the date-formatter consolidation (some copies padded bare `YYYY-MM-DD` strings before formatting and some didn't, which could render the wrong day near UTC midnight). Two misplaced functions moved to their correct modules (`switchLiabilitiesSubTab` to `ui.js`, an income-record migration to `storage.js`), and dead code removed (`app.js` compatibility shims, a defensive `formatCurrency` fallback with no live path). Pure refactor — no user-facing behavior change; see `docs/superpowers/specs/2026-07-16-src-reorganization-design.md` and `docs/superpowers/plans/2026-07-16-src-reorganization.md`.

---

## [4.6.1] — 2026-07-15

### Fixed
- **Ledger running-balance summation bug (#46)** — same-date rows (a "Balance Rollover" marker landing on the same day as that month's own transaction, two same-day real transactions, or a reconciliation sharing a date with either) could display in an order that didn't match the true running-balance chain. The tie-break lived only in `getLedgerTransactions`'s own fixed descending sort and used a type-priority heuristic (rollover/reconciliation always last); the actual on-screen order comes from `getFilteredSortedLedgerTransactions`'s separate sort, which had no tie-break at all and simply preserved whatever order rows arrived in — correct by accident under the default descending view, but visibly wrong under ascending (a $0.00 rollover row could appear to silently shift the balance by the amount of an adjacent transaction). Replaced the heuristic with a `_seq` field recording the true order each row's balance was computed in, and made the display sort break same-date ties by `_seq` in the same direction as the primary date sort. Added 7 tests (`tests/features/test_ledger.py`) covering the rollover/transaction collision, plain same-day real-transaction ties, a three-way rollover+bill+reconciliation collision, overrides applied to a colliding transaction, and multi-account independence — each verified in both ascending and descending sort.

---

## [4.6.0] — 2026-07-14

### Added
- **Storage abstraction layer (#41)** — `storage.js` now persists through a swappable adapter (`src/storageAdapters.js`) instead of calling `localStorage` directly. Users can choose Local Storage (default, persists across visits) or Session Storage (cleared when the tab closes) from the Settings modal; switching migrates existing data into the new backend and clears the old copy. The adapter interface stays synchronous by design — a documented seam for a future async backend (e.g. IndexedDB) exists but isn't implemented in this change. See `docs/superpowers/specs/2026-07-14-storage-abstraction-design.md`.

---

## [4.5.0] — 2026-07-14

### Fixed
- **Spending report UI tests (#43)** — `tests/ui/test_spending_ui.py` and `tests/ui/test_chart_accessibility.py::test_spending_charts_have_sr_tables` seeded expense fixtures with a hardcoded `2026-06` date; since `renderReportsSpending()` derives "this month" from the live system clock, the fixtures silently fell out of range once the wall clock passed June, leaving the Spending tab in its empty state for 7 tests. Added a `current_month_iso()` test helper (`tests/conftest.py`) and seed expense dates against the real current month instead

---

## [4.4.1] — 2026-07-15

### Added
- **10 Playwright tests** (`tests/features/test_accounts.py`) — dedicated Accounts-page coverage for the interest-rate APY badge introduced in 4.4.0 (#45): threshold boundary (0.01% shows, 0.009% doesn't), whole-number and max-rate (100%) formatting, per-card scoping across multiple mixed-rate accounts, badge removal on edit-to-zero, reload persistence, and import-clamped/invalid-rate display

### Changed
- Synced `README.md` and `tests/README.md` test counts/file listings with actual suite state (497 tests / 54 files); both had drifted since 4.3.0

---

## [4.4.0] — 2026-07-14

### Added
- **Interest Income (#30)** — accounts can now carry an annual interest rate (% APY). Non-zero rates auto-generate a monthly *Interest* deposit in the Ledger on the last day of each month, computed as APY ÷ 12 on the account's projected end-of-month balance and compounding month over month. Interest rows support the existing ledger amount override, and an overridden (true) amount feeds subsequent months' compounding. Interest counts as income in Reports (stat strip, income-by-source chart, month-over-month summary, summary metrics, calendar, and net-worth snapshot income). Zero/negative-balance months and sub-cent amounts generate nothing; debt-side interest remains modeled in the Debts module
- **Accounts UI** — Interest Rate (% APY) field on the Add Account form and inline edit card; accounts with a rate show a 📈 APY badge
- **23 Playwright tests** (`tests/features/test_interest_income.py`, `tests/features/test_storage_import.py`, `tests/integration/test_interest_income_workflow.py`) — engine math, compounding (ledger and Cash Flow Forecast), override feedback, last-day posting, projection-only persistence, negative/zero/sub-cent skips, accounts UI CRUD, reports integration (stat strip and summary metrics), import sanitization (clamping −5 → 0, 200 → 100, junk → 0, round-trip), and an end-to-end workflow

---

## [4.3.2] — 2026-07-01
### Fixed
- **Dark Mode Support** - Fixes issues with dark mode theme colors across various parts of the app.

## [4.3.1] — 2026-07-01
### Fixed
- **Modal Dialog** - Fixes issues with dark mode theme colors.

## [4.3.0] — 2026-06-30

### Added
- **Break-Even Analysis per Debt** — each credit-card debt card now shows a Payoff Analysis badge comparing your plan payment to minimum-payment-only: months to payoff, total interest, months saved, and interest saved; no-plan state shows a minimum-only estimate with a clear banner
- **Min-type toggle** — switch the minimum-payment scenario between Fixed (constant minimum) and % of Balance (recalculated each month) directly on the badge; updates live without page reload
- **Mini payoff chart** — Chart.js line chart on each debt card showing balance decay over time for both scenarios; fully accessible via a companion screen-reader data table
- **Accelerate modal** — "Accelerate this debt →" button opens a modal with a live extra-payment preview: type an amount and instantly see new payoff date, interest saved, and a comparison chart; "Apply to Plan" navigates to the Plan page with the new total pre-filled
- **Interest Saved / Months Saved columns** — two new sortable columns in the Plan page Debt Summary table showing per-debt savings vs. minimum-only; `fixedAmount` debts show `—`; footnote explains the comparison baseline
- **13 Playwright tests** (`tests/features/test_break_even.py`) — 8 positive + 5 negative/edge cases covering badge no-plan state, plan-active auto-render, min-type toggle, accelerate modal open/preview/apply, plan table columns, fixed-amount exclusion, 0% APR, balance=minimum, invalid percent, $0 extra, negative extra

### Fixed
- Dark mode contrast for `.break-even-show-link` (blue-400 `#60a5fa`), `.break-even-savings--positive`, `.be-col-saved`, and `.accelerate-preview-delta` (green-400 `#4ade80`) — matches the established dark mode color palette

---

## [4.2.1] — 2026-06-28

### Changed
- Reorganized README: removed three duplicate sections (Security & Compliance, Data Privacy & Security, stale Testing brief), extracted version history to dedicated `CHANGELOG.md`, expanded Features section with Navigation/Accessibility, Health Dashboard, Reconciliation, and Ledger sub-sections, updated all test counts to 452/51 files
- Created `CHANGELOG.md` — version history from v3.0 through v4.2.0 in Keep a Changelog format; README now links to it instead of growing inline
- Updated `ROADMAP.md`: added v4.2.0 entry, corrected release schedule from v3.x to v4.3/v4.4/v5.x, expanded Tier 5 with guide content audit and Savings Goals scope note
- Updated `tests/README.md`: 344→452 tests, 11 new test files added to directory listing and coverage matrix
- Created `docs/README.md`: index for the `docs/` folder describing audit, superpowers, and implementation subdirectories
- Saved full test-suite audit report `docs/audit/test/TEST_REPORT_2026-06-28.md` (452/452 passed, all June 19 coverage gaps closed)

---

## [4.2.0] — 2026-06-28

### Fixed
- Ledger running balance now snaps to the authoritative statement balance on reconciliation marker rows when "Reconciliation Adjusts Balance" mode is active, so all subsequent rows project forward from the correct value
- Added a sort tiebreaker so synthetic rows (rollover markers, reconciliation markers) always appear below same-date real transactions in newest-first view, eliminating confusing balance jumps from unstable ordering

### Added
- Inline ℹ info icon on every reconciliation marker row in the Ledger: muted-grey when the reconciliation mode is "Visible only" (informational), primary-blue when "Adjusts Balance" (balance-snapping active); tooltip explains current behaviour and references the setting by name; keyboard-accessible via `tabindex`

---

## [4.1.0] — 2026-06-24

### Added
- Print / Save as PDF button on Liabilities, Recurring, Plan (Strategy), Savings, Ledger, and Reconcile pages — completing the print-friendly rollout across every page; `@media print` rules hide forms and controls so only read-only data content prints

### Fixed
- Five tables in Reports, Reconciliation, and Ledger were not wrapped in `.table-wrapper`, causing columns to be cut off on narrow mobile viewports; now consistently wrapped in the horizontal-scroll pattern

---

## [4.0.0] — 2026-06-21

### Added
- Reconciliation marker rows now appear on the unified Ledger for full transparency, regardless of reconciliation mode
- Reconciliation Mode setting — **Adjust Balance** (reconciliation mutates `startingBalance` going forward) vs. **Visible Only** (recorded and shown on ledger, does not change the tracked balance); changeable any time via the Settings modal (⚙ gear icon or command palette)
- First-run setup wizard asks new users to choose their reconciliation mode once; existing users default silently to Visible Only
- Extensible `app.settings` array backed by `src/settings.js`; storage format bumped to `"4.0.0"` with round-trip sanitization
- Reports Calendar day cells now show compact dot-count indicators; clicking or pressing Enter/Space opens a `#calendarDayModal` with the full event list (icon, name, amount) at every viewport width
- Print / Save as PDF button added to Health, Accounts, Income, and Reports pages

---

## [3.9.0] — 2026-06-20

### Added
- Command palette (Ctrl/Cmd+K or toolbar 🔍 button) — fuzzy-filters across all 10 pages plus common actions (export/import JSON, toggle dark mode, calculate plan); Arrow-key navigation, Enter to activate, Escape restores prior focus; full `role="dialog"` / `role="listbox"` ARIA semantics (`src/commandPalette.js`)
- `prefers-reduced-motion` support — global CSS media query collapses all transitions and animations to near-instant; `Chart.defaults.animation` disabled app-wide when the OS preference is set
- Screen-reader `.sr-only` data-table fallback for all chart groups (Health gauges, Spending pie/bar, Forecast line, Net Worth trend); built by `renderChartDataTable()` in `src/utils.js` and rebuilt on every chart re-render
- localStorage quota monitoring — every save estimates the serialized payload against a conservative 5 MB limit and shows a dismissible soft-warning banner above ~80% usage; a hard-failure banner fires if `setItem` actually throws (quota exceeded)
- Test suite expanded from 344 → 365 tests / 41 → 45 files, zero regressions

### Fixed
- Unclosed Markdown code fence in README Quick Start was swallowing the entire Security & Privacy section into the code block

---

## [3.8.0] — 2026-06-19

### Added
- Regression tests for inline-edit negative-amount validation paths (`saveEditIncome`, `saveEditBonus`) — the underlying fix shipped in v3.7.0 but these two paths lacked dedicated test coverage; now closed (`test_edit_income_negative_amount_rejected`, `test_edit_bonus_negative_amount_rejected`)
- Test suite: 344 tests / 41 files

---

## [3.7.0] — 2026-06-19

### Fixed
- Negative-amount validation bypass in Income (`addIncome`, `saveEditIncome`, `addBonus`, `saveEditBonus`) and Fixed-Amount Debt (`addDebt`) forms — `sanitizeFiniteNumber(raw, NaN, {min: 0.01})` was clamping negative input up to `0.01` rather than to the NaN fallback, so the subsequent `amount <= 0` guard never fired; fixed by validating the raw string before clamping, matching the existing `bills.js` / `recurring.js` pattern
- Exception messages rendered via `innerHTML` in `src/ui.js` were not passed through `escapeHtml()`; now wrapped for defense-in-depth consistency with `src/strategy.js`
- Added a contract comment to `src/accounts.js` documenting that callers of the `innerHTML` option-list helper must pre-escape values via `escapeHtml()`

### Changed
- `tests/debug/` relocated to `tools/debug/` so the `tests/` tree contains only pytest-collected tests
- Test suite: 342 tests / 41 files

---

## [3.6.0] — 2026-06-17

### Fixed
- CSP violation: `connect-src` now allows `https://cdn.jsdelivr.net` (Chart.js sourcemap fetch) in both `index.html` meta tag and `nginx.conf` header
- `guide.html` inline `<script>` and `<style>` blocks externalized to `src/guideTheme.js` and `guide.css` for production CSP compliance (nginx's `Content-Security-Policy` header blocked inline scripts, unlike the `<meta>` tag)

### Added
- Static test asserting `index.html` CSP meta tag and `nginx.conf` CSP header remain in sync — catches this class of divergence automatically going forward
- Bills data-model test coverage (`tests/features/test_bills.py`)
- CSV schedule export tests in `tests/integration/test_workflows.py`
- Test suite expanded from 140 → 264 tests / 38 files

---

## [3.5.0] — 2026-06-16

### Added
- Spending Analysis tab in Reports (`src/spending.js`) — doughnut pie chart of all outflows for the selected month, 6-month stacked bar trend (current month at full opacity, prior 5 at reduced), ranked category list with month-over-month % change badges, drill-down modal with individual transactions per category; `.sr-only` screen-reader data tables for both charts via `renderChartDataTable()`
- Main navigation redesigned into three labeled groups — **Overview** (Health, Accounts, Income), **Manage** (Liabilities, Recurring, Savings, Plan), **Analyze** (Reports, Ledger, Reconcile) — with active-group highlighting, `aria-current`, keyboard reachability, and hamburger menu on ≤768px
- Reports navigation redesigned with a sticky, grouped tab bar replacing the previous flat row

---

## [3.4.0] — 2026-06-13

### Added
- Account Reconciliation tool (`src/reconciliation.js`) — Reconcile page with per-account statement balance entry, live colour-coded difference, "Expected transactions since {date}" listing, and history log recording previous → statement balance, difference, date, and an optional note; per-entry delete (does not revert balance)
- "🔄 Reconcile this account" quick-modal on the Ledger page when a single account is selected; Escape/Enter keyboard handling
- `app.reconciliations` round-trips through localStorage and JSON export/import with sanitization; orphaned entries (account deleted later) render as "Unknown account" rather than crashing

---

## [3.3.0] — 2026-06-10

### Added
- Cash Flow Forecast tab in Reports (`src/forecast.js`) — selectable 1/2/3/6/12 month horizon; "Total Cash Position" (all asset-type accounts) or per-account view; summary stats (current/lowest/highest projected balance); line chart with red lowest-month and green highest-month highlights, line turns red for any negative month-end balance; notable-month detection flags months whose outflow exceeds a configurable threshold (default 130% of average) with their top 3 drivers; negative-balance warning banner
- Intra-month dip detection — walks each month's transactions chronologically to find the true lowest balance mid-month (e.g. rent due before a paycheck arrives); surfaces warning banners, updates the "Lowest Projected" stat to the intra-month low with its date, and flags table rows even when the month ends positive
- Forecast settings (horizon, account, notable-month threshold) persisted to localStorage and JSON export/import

---

## [3.2.0] — 2026-06-14

### Added
- Debt Payoff Date display on every debt card — `📅 Payoff Date` row sourced from the plan calculation; shows "Run a plan to see" hint until a plan is calculated
- Recurring Template "Mark as Paid This Month" toggle — `paidMonths` array per template (mirrors `skippedMonths`); distinct from Skip (paid = occurred, skip = suppressed); resets each calendar month; round-trips through export/import

---

## [3.1.0] — 2026-06-08

### Added
- Financial Health Dashboard (`src/health.js`) — app's default landing page with six metric cards: Debt-to-Income Ratio (Chart.js doughnut gauge, Healthy/Moderate/High Risk badge), Savings Rate, Emergency Fund Runway, Debt Payoff Timeline, Monthly Cash Flow (Surplus/Break Even/Deficit), Budget Allocation; internal nav links route to relevant pages
- Net Worth Tracker — monthly snapshots with month-level upsert (auto on page load, manual capture button); historical trend chart (3/6/12 month range selector); Net Worth vs. Liabilities chart; Asset Growth vs. Debt Reduction chart; snapshot history audit table; milestone celebration toasts at +$5K net worth increments from the first snapshot; Accounts widget showing current net worth and change from prior snapshot
- Multi-account ledger: items without an account link route to a sentinel bucket and appear in report-wide aggregations but are excluded from per-account ledger views
- Import now preserves account IDs so all `accountId` cross-references remain valid after a full restore
- Reports aggregations now include items not linked to any account (previously only linked items were counted)
- Test suite: 22 new tests covering Health Dashboard (feature, security, integration)

---

## [3.0.0] and earlier

Core feature set: debt management (credit cards + fixed-amount recurring), account management with projected balances, income tracking (bi-weekly + monthly sources, one-time entries), budget tracking (bills + variable expenses), recurring transaction templates (subscriptions, reimbursements, transfers), savings goals (emergency fund + sinking funds with three allocation methods), unified ledger with amount overrides, calendar + reports (income vs. expenses, money flow, variance dashboard, net worth), debt payoff plan calculator with four strategies (Avalanche, Snowball, Priority-Low, Priority-High), what-if slider, target payoff date back-calculator (binary search), interest paid to date estimate, JSON export/import (legacy v1.0 + current v4.0.0 format), CSV schedule export, dark mode, in-app guide (`guide.html`), strict Content Security Policy.
