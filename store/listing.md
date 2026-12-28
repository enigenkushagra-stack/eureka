# Store listing

**Name:** Eureka: Error Tracking
**Subtitle (30 max):** See what broke, and why
**Short description (80 max):** See every error in your app, who it hit and what they did just before.
**Category:** Developer Tools (Play: Tools)
**Keywords (100 max):** uptime,website,monitor,down,status,speed,crash,error,cron,ping,server,developer,ssl,certificate

## Description

Your app broke for someone today. See what happened.

Add one line to your website. Eureka records each error, where it is in the code, how many people it hit and what they did just before.

- Common errors explained in plain words
- See which browsers, pages and versions are affected
- Find slow pages and slow requests
- Read and search your logs
- Watch a site or a scheduled job and hear when it stops
- Check any site once and share the result as a card
- Set quiet hours, so nights stay quiet

Start with a 14-day free trial, no card needed. Eureka Pro covers 25 apps, 50 sites and 50 jobs. Subscriptions renew until cancelled in your store account. A one-time purchase is also available.

## Privacy answers

| Data | Collected | Linked to user | Tracking |
|---|---|---|---|
| Web addresses checked | Yes, for app function | Yes, to a random device ID | No |
| Purchase history | Yes, through RevenueCat | Yes, to the same ID | No |
| Crash, speed and log data from your own sites | Yes, for app function | Yes, to a random visitor ID | No |
| Push token | Only if alerts are turned on | Yes | No |
| Email address | Only on the website, for sign-in | Yes | No |
| Name, location, contacts | No | | |

Detailed records are deleted after 90 days. Error titles, totals and notes stay until the user deletes them.

Deletion: Settings, Erase my account. Permissions: notifications only, so no iOS usage strings are needed.
Encryption: standard HTTPS only (`usesNonExemptEncryption: false`).

## Before submitting

1. Choose the final name and check it for trademark conflicts.
2. Replace `com.example.eureka` in `app/app.json`, and the link, terms and privacy addresses in `app/src/lib/config.ts`.
3. Host the server over HTTPS and publish the terms and privacy pages.
4. Create the three products in both stores and RevenueCat, then set the keys and webhook secret.
5. Run `npx eas-cli@latest init`, which push notifications need, then `build` and `submit`.
6. Test one purchase, one restore and one push alert on a real phone of each kind.
