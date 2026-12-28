# Eureka

See what broke in your app, and why. Eureka records every error in your website: what broke, where it is in the code, how many people it hit and what they did just before. It also tracks speed, logs and uptime.

![The Eureka home page](docs/home.png)

| Everything to fix, in one list | One error, explained |
|---|---|
| ![List of errors](docs/issues.png) | ![One error in detail](app/public/home/issue.png) |

## Try it in two minutes

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
cd app && npm install && npm run build:web
cd ../server && npm start
```

Open http://localhost:8787. Catch the bugs on the home page, break the pretend shop, or press **Open the live demo**.
To send real errors without a website, start the free trial, add an app, then choose the practice shop.

## What is inside

- `app/` Expo app for iOS, Android and web
- `server/` Node 24+ server, no dependencies, SQLite storage
- `sdk/eureka.js` browser reporter for errors, steps, speed and logs, served at `/sdk.js`
- `app/public/home/` home page with the interactive demo
- `store/` App Store and Google Play material

## Work on the code

```sh
cd server && DEV_PRO=1 DEV_ORIGIN=http://localhost:8081 npm start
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

```sh
cd server && npm test
cd app && npm test && npm run typecheck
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
