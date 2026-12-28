# Eureka

Eureka tells you what broke in your website, who it hit and why. Add one line to a page and it records each error with its place in the code, the number of people affected and what they did just before. It also tracks page speed, logs, uptime and scheduled jobs.

It is for people who run a website without a team watching it: solo developers, freelancers, and small shops. Common errors are explained in plain words.

**Status:** a working project that runs on your own computer. It is not hosted anywhere yet and has no customers. See [what works and what is not finished](#what-works-and-what-is-not-finished).

![The Eureka home page, with the headline "Something broke."](docs/home.png)

| Everything to fix, in one list | One error, explained |
|---|---|
| ![List of errors with counts and a 24-hour chart](docs/issues.png) | ![One error with its history and the steps before it](app/public/home/issue.png) |

| Slow pages and requests | A one-off website check |
|---|---|
| ![Page and request times](app/public/home/speed.png) | ![A website answering in 130 milliseconds](app/public/home/uptime.png) |

The screenshots show the built-in demo, which uses made-up data, and a check of example.com.

## Run it

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 24 or newer. No accounts, keys or database setup are needed.

```sh
git clone https://github.com/enigenkushagra-stack/eureka.git
cd eureka/app
npm install
npm run build:web
cd ../server
npm start
```

Open http://localhost:8787. If that port is taken, use `PORT=8899 npm start` and open that port instead.

Things to try:

1. Break the pretend shop on the home page and watch the errors appear.
2. Press **Open the live demo** to explore the app with made-up data.
3. Start the free trial, add an app, then choose the practice shop to send real errors. No card is needed.

## How it is built

```mermaid
flowchart LR
  site["Your website + sdk/eureka.js"] -->|errors, visits, timings, logs| server["Node.js server"]
  other["Any language, over HTTP"] --> server
  server <--> db[("SQLite file")]
  server -->|uptime checks| web["Websites you watch"]
  app["Expo app: web, iOS, Android"] <-->|JSON API| server
```

| Folder | What it holds |
|---|---|
| `sdk/eureka.js` | Browser reporter in plain JavaScript, served at `/sdk.js` |
| `server/` | API, error grouping, uptime checks and job monitoring. Node.js built-in modules only, with no npm dependencies. Data is kept in SQLite |
| `app/` | One Expo and React Native app in TypeScript for web, iOS and Android |
| `app/public/home/` | Home page with the interactive shop, in plain HTML, CSS and JavaScript |
| `store/` | Draft App Store and Google Play text and screenshots |

Some decisions worth a look:

- **Uptime checks refuse private addresses** and connect to the exact address that was checked, so they cannot be used to reach the server's own network (`server/src/check.mjs`).
- **Sign-in uses one-time links**. The server stores only hashes of links and session cookies, and page scripts cannot read the cookie (`server/src/auth.mjs`, `server/src/store.mjs`).
- **The reporter does not record typed text, query strings, request bodies, headers or cookies.** It does record console warnings and errors, so a site should not print private data there (`sdk/eureka.js`).

## What works and what is not finished

**Works on a local computer**

- Recording, grouping, searching, fixing and hiding errors, with the steps that led to each one
- Page and request speed, logs, uptime checks, scheduled-job monitoring and in-app alerts
- The live demo, the practice shop and the 14-day trial
- Email sign-in, with links printed in the server's terminal
- 47 automated tests: 43 for the server and 4 for the app

**Not finished**

- There is no public website yet. The `Dockerfile` has not been tried on a real host.
- Real email delivery is written but has not been tested with a live email service.
- Card payments through Stripe have only been tested against a stand-in, never with a real Stripe account. They stay off until keys are set.
- The iPhone and Android apps have not been released or tested on real phones. Phone purchases and push alerts still need store and Expo accounts.
- The terms and privacy pages do not exist yet, and their links point to placeholder addresses.
- Clearing the browser's data allows a second free trial.
- Stack traces are shown as the browser reports them. Source maps are not supported, so minified code stays hard to read.
- Each account belongs to one person. There are no teams.

## Built with Claude Code

I built Eureka with help from [Claude Code](https://claude.com/claude-code), Anthropic's AI coding tool. Commits it helped write name Claude as a co-author.

## Work on the code

Run these in two terminals, both starting from the main folder:

```sh
cd server && DEV_PRO=1 DEV_ORIGIN=http://localhost:8081 npm start
```

```sh
cd app && EXPO_PUBLIC_DEV_PRO=1 npx expo start --web
```

`DEV_PRO` turns on test purchases, and `DEV_ORIGIN` lets the development page sign in. Never set either on a public server. For a phone, start the server with `HOST=0.0.0.0` and set `EXPO_PUBLIC_API_URL` to your computer's address.

## Email sign-in

People sign in on the website with a one-time link, without a password. Links work once and expire after 15 minutes. An account can start without an email and add one later under Settings, keeping its apps, trial and plan.

On your own computer, links are printed in the server's terminal instead of being emailed. To send real email, set one thing:

```sh
EMAIL_URL='https://:YOUR_KEY@api.resend.com/emails?from=login@yoursite.com'
```

It works with [Resend](https://resend.com) or any service that accepts the same format. Set `PUBLIC_URL` too, since links point there. A public site without `EMAIL_URL` refuses to send links rather than print them to its logs.

## How long data is kept

Detailed records (error events, visits, logs, timings, checks and alerts) are deleted after 90 days. Error titles, totals and notes stay until they are deleted by hand. The number is `RETENTION_DAYS` in `server/src/store.mjs`; if you change it, change the website's wording too.

## Free trial and payments

Anyone can explore the demo. Connecting a real app needs the 14-day free trial, which asks for no card. When it ends, recording stops until the person chooses a plan. Prices and trial length are set in `server/src/payments.mjs`.

To take card payments on the website, create a [Stripe](https://stripe.com) account, then start the server with:

| Name | Value |
|---|---|
| `PUBLIC_URL` | The website's own address, such as `https://eureka.example` |
| `STRIPE_SECRET_KEY` | Your Stripe secret key. Use a test key first |
| `STRIPE_WEBHOOK_SECRET` | The signing secret of a webhook that points to `/v1/webhooks/stripe` |

Send the webhook these events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`. Turn on the customer portal in Stripe so people can cancel. Never commit these keys.

## Publish it

One server hosts the home page, the app, the API and the reporter. Deploy the `Dockerfile` to any host that gives you HTTPS, and mount a permanent disk at `/data`. GitHub Pages cannot run it, because it needs the server.

## Test it

From the main folder, after `npm install` in `app/`:

```sh
(cd server && npm test)
(cd app && npm test && npm run typecheck)
```

## Send errors from any language

```sh
curl -X POST https://YOUR-SERVER/ingest/KEY/event -d '{"type":"TypeError","message":"x is null","level":"error","user":"u1","release":"1.0","frames":[{"file":"cart.js","function":"total","line":12}]}'
curl -X POST https://YOUR-SERVER/ingest/KEY/session -d '{"id":"visit-1","user":"u1","release":"1.0","status":"healthy"}'
```

```sh
curl -X POST https://YOUR-SERVER/ingest/KEY/log -d '{"level":"info","message":"Order placed"}'
curl -X POST https://YOUR-SERVER/ingest/KEY/spans -d '{"items":[{"kind":"request","name":"GET /api/cart","ms":240,"ok":true}]}'
```

An event may also carry `trail` (steps before it: `[{"at":1700000000000,"kind":"click","text":"Clicked Pay"}]`) and `tags` (`browser`, `system`, `device`, `page`).
Session status is `healthy`, `errored`, `crashed` or `abnormal`. Scheduled jobs post `in_progress`, `ok` or `error` to `/ingest/KEY/checkin`.

## Settings

| Where | Name | Purpose |
|---|---|---|
| Server | `PORT`, `HOST`, `DB_PATH` | Defaults: 8787, 127.0.0.1, `eureka.db` |
| Server | `CLIENT_IP_HEADER` | Behind a proxy, the header your host puts the visitor's address in, such as `x-real-ip`. Leave empty otherwise |
| Server | `REVENUECAT_WEBHOOK_SECRET` | Authorization value set on the RevenueCat webhook to `/v1/webhooks/revenuecat` |
| App | `EXPO_PUBLIC_API_URL` | Public HTTPS address of the server |
| App | `EXPO_PUBLIC_RC_IOS`, `EXPO_PUBLIC_RC_ANDROID` | RevenueCat public keys |

RevenueCat needs a default offering with monthly, annual and lifetime packages, all attached to one entitlement.

## Fonts

Bowlby One and Archivo, both under the SIL Open Font License. Their licences are in `app/public/home/`.
