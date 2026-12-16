Welcome to your new TanStack Start app!

# Getting Started

To run this application:

```bash
npm install
npm run dev
```

## Environment Configuration

The optional registration map uses the public OpenStreetMap standard tile service.
Before production deployment, review and comply with its
[tile usage policy](https://operations.osmfoundation.org/policies/tiles/), including
attribution, caching and capacity requirements; use a suitable tile provider or
self-host tiles if the public service is not appropriate for the expected traffic.
Map tiles are requested directly by the visitor's browser from that provider.

For optional address autofill, set `REVERSE_GEOCODER_URL` in the server
environment to the full `/reverse` URL of an approved Nominatim-compatible
service. Use HTTPS (HTTP is accepted only on loopback for local development).
The server sends the selected pin while previewing it, not form or account details. Do not use
the public Nominatim instance for private address data; configure an approved
provider or self-hosted service. With no endpoint, manual address entry works
as before.

Copy `.env.example` to `.env.local` and set `DATABASE_URL` to a PostgreSQL connection URL before running the application or Drizzle commands. Server-side configuration validates that the URL is present and uses the PostgreSQL protocol.

Keep credentials in `.env.local` or deployment environment settings; do not commit them.

### Live updates

Apply `npm run db:migrate` to install the live-update triggers. Open pages receive change notifications through `/api/events` and refetch the current data. PostgreSQL `LISTEN` needs a connection that forwards asynchronous notifications. If your pooler does not forward them, set `REALTIME_DATABASE_URL` to a direct PostgreSQL connection to the same database. Configure any reverse proxy to stream `/api/events` without buffering. While notifications are unavailable, visible pages refresh their data about every three seconds.

To make a new screen live, use `liveQuery()` from `src/features/live/live-query.ts` with a resource key, its data-change topics, and its existing server function. Include the authenticated account scope and any search or filter inputs in private query keys, and pass the query's abort signal to the server function. Screens using the same query key share the cached data. On a notification, the live provider invalidates matching queries instead of reloading routes. Keep form drafts in component state and display loading or failure states only when there is no cached result. The SSE implementation is isolated in `src/features/live/event-stream.ts`; a future transport can use the same `ready`, `update`, and `disconnected` callbacks.

Production SMS OTPs use [Twilio Verify](https://www.twilio.com/docs/verify). Set
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_VERIFY_SERVICE_SID` (the `VA…`
SID under **Identity → Verify → Services**, not a `VE…` ID from a test
verification; use a six-digit code). A sender phone number is not needed.
For a local real-SMS test, set `TWILIO_VERIFY_IN_DEV=1` in the shell running
`npm run dev` (PowerShell: `$env:TWILIO_VERIFY_IN_DEV = "1"`). Don't set
`NODE_ENV=production` in an env file or in the shell running `npm run dev`.
Trial accounts can only send to eligible verified recipients. Close that
shell or unset the flag to use local development OTPs again.

## Seeding Initial Database Data

After applying the Drizzle migrations, run `npm run db:seed` to insert the `admin`, `customer`, and `technician` roles and the initial main service categories. The command is safe to rerun: existing rows with the same unique names are left unchanged.

Sub-service records are not seeded yet because their prices, durations, and coin requirements have not been defined. Technician registration uses main service categories only.

## Technician Availability

Approved, active technicians can save their own date-specific availability at
`/technician/availability`. Slots run hourly from 08:00–09:00 through
19:00–20:00 in Asia/Kolkata. Past dates are rejected, and today's already-started
slots cannot be newly added. Existing slots can still be kept or removed today.
The `Booked` legend is reserved for future booking integration; real booking
status and booked-slot locking are deferred until booking records exist.

## Technician subscription packages

Admins can add, edit, and activate one-time INR coin packages at `/admin/subscriptions`. Approved active technicians can browse active plans, see their balance, and view purchase history at `/technician/subscription`. Editing or deactivating a package does not change the price or coin amount on an existing order.

Apply the Drizzle migrations with `npm run db:migrate`. For coin purchases, set `RAZORPAY_KEY_ID` (`rzp_test_…`) and `RAZORPAY_KEY_SECRET` on the server, and configure Razorpay Test Mode for automatic capture. **Refresh status** in Purchase History checks pending coin purchases on the current page with Razorpay and refreshes the wallet. For automatic recovery without the technician returning, set `RAZORPAY_WEBHOOK_SECRET` and register `payment.captured` at `https://<your-public-test-host>/api/razorpay/subscription-webhook` with the same webhook secret. Razorpay cannot deliver webhooks to localhost directly. Live Razorpay keys are intentionally rejected.

### Booking Service Charge — Razorpay Test Mode

Booking checkout uses the same Test Mode API keys, with its own webhook. Register `payment.captured` at `https://<your-public-test-host>/api/razorpay/booking-webhook` using a separate `RAZORPAY_BOOKING_WEBHOOK_SECRET`. Keep Test Mode automatic capture enabled. Configure a recurring job (once a minute) to run `npm run bookings:reconcile` with the same environment before setting `RAZORPAY_BOOKING_CHECKOUT_ENABLED=1`. The start flag defaults to `0`; turning it off stops new checkout starts but leaves verification and reconciliation active for existing payments.

On a local development URL (`localhost`, `127.0.0.1`, or `[::1]`), set `RAZORPAY_BOOKING_CHECKOUT_ENABLED=1` in `.env.local` and start the dev server. Test Mode checkout can run locally without a webhook secret. The signed callback and **Check payment** still verify capture against Razorpay. Use reconciliation to recover missed callbacks and process late-payment refunds; the local checkout exception does not enable the webhook route without its secret.

After a verified booking payment, the customer can reschedule to an available slot with the same technician before arrival is verified. The technician starts each verification from **Bookings → Active Bookings**. The arrival and completion codes are emailed separately to the customer’s verified address using the existing SMTP settings. The completion email identifies whether the technician selected **Service completed** or **Visit only**. When the booking closes, the customer can leave one rating and optional comment from **My Bookings → History**.

Verifying a **Service completed** code queues one branded PDF invoice for that booking, addressed to the customer's verified email. It covers the captured Technosys Service Charge and uses the same SMTP settings as the codes. The app attempts delivery right away; the existing `npm run bookings:reconcile` job retries queued deliveries independently of Razorpay availability. A **Visit only** closure does not send a completed-service invoice. Set `INVOICE_BUSINESS_NAME`, `INVOICE_BUSINESS_ADDRESS`, `INVOICE_SUPPORT_EMAIL`, and `INVOICE_SUPPORT_PHONE` to show your actual business and support details; empty fields are omitted. Existing completed bookings are not emailed retroactively.

The job checks bound orders even if the customer leaves checkout and retries full refunds for expired or unfulfillable bookings. A booking only confirms if capture can be verified within the live reservation; later verification queues a refund. If order creation times out, the attempt is held for review without opening a second order. Check the Razorpay dashboard using the receipt `booking_` followed by the request UUID without hyphens. Review `booking_payments` rows in `review` or `refund_review`; don't reset or re-submit them without reconciling Razorpay’s records.

The signed subscription webhook can settle an order if the browser closes before confirmation. Only a matching captured INR payment credits the wallet, at most once per order. An unfinished checkout stays unconfirmed and does not credit coins. Coin-package checkout does not issue subscription invoices or set up recurring billing.

### Technician onboarding emails

After applying the Drizzle migrations, new technicians receive a welcome email when their application is saved and a separate email when an admin approves it. Both use the existing SMTP settings. Set `APP_PUBLIC_URL` to the deployment URL to include links to the technician workspace. The existing `npm run bookings:reconcile` job also retries queued technician emails.

## Authentication Foundations

Server-side authentication helpers are in `src/server/auth`. Passwords use scrypt hashes; sessions use random opaque tokens stored in the database only as SHA-256 hashes and are issued in `HttpOnly`, `SameSite=Lax` cookies (also `Secure` in production). Use `requireAuthenticatedUser` or `requireRole` inside protected server handlers, and apply `csrfMiddleware` to mutating server functions. Route visibility is not an authorization boundary.

## Creating the First Administrator

After running the migrations and seed command, an authorized operator can run `npm run admin:create` from an interactive terminal with `NODE_ENV` explicitly set to the intended environment. The script asks for the administrator's name and email, reads the password without echoing it, and creates the user and admin role assignment in one transaction. If `NODE_ENV=production`, it requires the exact confirmation `CREATE ADMIN IN PRODUCTION`.

The command refuses to reuse or promote an existing account. It does not create an administrator automatically and is not exposed as an application route.

# Building For Production

To build this application for production:

```bash
npm run build
```

## Styling

This project uses [Tailwind CSS](https://tailwindcss.com/) for styling.

### Removing Tailwind CSS

If you prefer not to use Tailwind CSS:

1. Remove the demo pages in `src/routes/demo/`
2. Replace the Tailwind import in `src/styles.css` with your own styles
3. Remove `tailwindcss()` from the plugins array in `vite.config.ts`
4. Remove `@tailwindcss/vite` and `tailwindcss` from `package.json`

## Linting & Formatting

This project uses [Biome](https://biomejs.dev/) for linting and formatting. The following scripts are available:


```bash
npm run lint
npm run format
npm run check
```



## Routing

This project uses [TanStack Router](https://tanstack.com/router) with file-based routing. Routes are managed as files in `src/routes`.

### Adding A Route

To add a new route to your application just add a new file in the `./src/routes` directory.

TanStack will automatically generate the content of the route file for you.

Now that you have two routes you can use a `Link` component to navigate between them.

### Adding Links

To use SPA (Single Page Application) navigation you will need to import the `Link` component from `@tanstack/react-router`.

```tsx
import { Link } from "@tanstack/react-router";
```

Then anywhere in your JSX you can use it like so:

```tsx
<Link to="/about">About</Link>
```

This will create a link that will navigate to the `/about` route.

More information on the `Link` component can be found in the [Link documentation](https://tanstack.com/router/v1/docs/framework/react/api/router/linkComponent).

### Using A Layout

In the File Based Routing setup the layout is located in `src/routes/__root.tsx`. Anything you add to the root route will appear in all the routes. The route content will appear in the JSX where you render `{children}` in the `shellComponent`.

Here is an example layout that includes a header:

```tsx
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'My App' },
    ],
  }),
  shellComponent: ({ children }) => (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <header>
          <nav>
            <Link to="/">Home</Link>
            <Link to="/about">About</Link>
          </nav>
        </header>
        {children}
        <Scripts />
      </body>
    </html>
  ),
})
```

More information on layouts can be found in the [Layouts documentation](https://tanstack.com/router/latest/docs/framework/react/guide/routing-concepts#layouts).

## Server Functions

TanStack Start provides server functions that allow you to write server-side code that seamlessly integrates with your client components.

```tsx
import { createServerFn } from '@tanstack/react-start'

const getServerTime = createServerFn({
  method: 'GET',
}).handler(async () => {
  return new Date().toISOString()
})

// Use in a component
function MyComponent() {
  const [time, setTime] = useState('')
  
  useEffect(() => {
    getServerTime().then(setTime)
  }, [])
  
  return <div>Server time: {time}</div>
}
```

## API Routes

You can create API routes by using the `server` property in your route definitions:

```tsx
import { createFileRoute } from '@tanstack/react-router'
import { json } from '@tanstack/react-start'

export const Route = createFileRoute('/api/hello')({
  server: {
    handlers: {
      GET: () => json({ message: 'Hello, World!' }),
    },
  },
})
```

## Data Fetching

There are multiple ways to fetch data in your application. You can use TanStack Query to fetch data from a server. But you can also use the `loader` functionality built into TanStack Router to load the data for a route before it's rendered.

For example:

```tsx
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/people')({
  loader: async () => {
    const response = await fetch('https://swapi.dev/api/people')
    return response.json()
  },
  component: PeopleComponent,
})

function PeopleComponent() {
  const data = Route.useLoaderData()
  return (
    <ul>
      {data.results.map((person) => (
        <li key={person.name}>{person.name}</li>
      ))}
    </ul>
  )
}
```

Loaders simplify your data fetching logic dramatically. Check out more information in the [Loader documentation](https://tanstack.com/router/latest/docs/framework/react/guide/data-loading#loader-parameters).



# Learn More

You can learn more about all of the offerings from TanStack in the [TanStack documentation](https://tanstack.com).

For TanStack Start specific documentation, visit [TanStack Start](https://tanstack.com/start).
# Staff password reset email

The shared staff sign-in page (`/technician/login`) offers **Forgot password?** to administrators and technicians. Reset codes use the existing Brevo SMTP relay:

```dotenv
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=your_brevo_smtp_login
SMTP_PASS=your_brevo_smtp_key
EMAIL_FROM=no-reply@your-verified-domain.example
```

Use a sender authorized in Brevo. SMTP requires TLS (STARTTLS on port 587, implicit TLS on port 465). The app sends only to the email stored on an active administrator or technician account; the request screen does not confirm whether an account exists. Codes last 10 minutes, with a 60-second resend cooldown and a limit of five requests per hour per address. Five incorrect submissions invalidate the current code. After verifying the code, staff have five minutes to set a password using a single-use reset token. A successful reset revokes all existing sessions; staff must sign in again. No database migration is required. In production, apply an additional edge rate limit to password recovery requests to limit abuse across addresses.

If a code does not arrive, check the server for `[Staff password reset]`. Events from the same request share a `ref`. `request.skipped` gives the reason no SMTP attempt was made; `smtp.send_failed` records the SMTP error code, numeric status and command when available. `smtp.relay_accepted` records the status and relay queue ID when the provider supplies one. Acceptance is not a guarantee of inbox delivery: in Brevo’s transactional email logs, filter by the registered recipient and attempt time (or queue ID if available) and check the delivery, bounce, block or deferral reason. The app does not log the recipient, password, OTP, SMTP credentials, raw SMTP reply or reset token.
