# FlexiWalls website and admin panel

This Next.js app serves the public wallpaper catalog, Premium purchases and account information. The admin dashboard manages uploads, categories and users. It shares the [FlexiWalls API](https://github.com/sudeep-gorai-arch/backend-trail) with the [mobile app](https://github.com/sudeep-gorai-arch/App).

## Start locally

Use Node 22.18 or newer and run `npm ci`. Set these public build variables in `.env.local` for development.

| Variable | Purpose |
| --- | --- |
| NEXT_PUBLIC_API_URL | Full API base including /api. Defaults to the hosted API. Use an isolated development API for testing. |
| NEXT_PUBLIC_GOOGLE_CLIENT_ID | Web OAuth client ID matching the backend GOOGLE_CLIENT_ID. Defaults to the mobile app's web client ID. |

Allow the website origin in the API CORS configuration and the Google web client's authorized JavaScript origins. Use `http://localhost:3000` for the default local server. Run `npm run dev`, then open [the site](http://localhost:3000). Rebuild after changing public variables.

## Accounts and Premium

Use Google to create an account or sign in with the same identity as the mobile app. Existing local accounts can sign in by password. The API ends previous sessions on sign-in. The admin dashboard is at `/admin`.

The Premium page loads the backend plan list. Deploy the API with quarterly order support before enabling this website version. The browser submits only the plan code to create a Razorpay order and checks the returned total against the displayed price. The server verifies the signed result and captured amount. A failed verification can be retried from the same tab after refresh. Keep the payment reference for support if verification remains pending.

Use Razorpay test keys on an isolated backend for [provider testing](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/). Verify success, cancellation and delayed capture before release. Only the public checkout key reaches the browser.

## Build and test

```sh
npx tsc --noEmit
npm run build
npx playwright install chromium
npm run start -- -H 127.0.0.1 -p 3210
```

In another terminal run `npm run test:checkout`. This mobile-width browser test intercepts Google, Razorpay and API requests. It checks sign-in, pricing, cancellation, changed order totals, repeated clicks and verification recovery. It makes no payment. Set CHROMIUM_PATH to use an installed Chromium executable.
