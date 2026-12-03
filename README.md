# StaySync

## Run locally with Docker Compose

From the repository root, copy `.env.example` to `.env` and replace `JWT_SECRET` with the output of `openssl rand -hex 32`. Then start the stack and open [StaySync](http://localhost:3000).

```sh
docker compose up --build --wait
```

The frontend and API use localhost ports 3000 and 5001. MongoDB runs inside the Compose network. The initializer configures a single-node replica set and waits for a writable primary so room assignments can use transactions. The named volume retains data across `docker compose down` and subsequent starts.

For a local demo, bootstrap can create the first PG and admin on a database with no PG or platform admins. Replace the example email and password with your local admin credentials.

```sh
ENABLE_BOOTSTRAP=true docker compose up -d --wait backend
curl --fail-with-body http://localhost:5001/api/bootstrap \
  -H 'Content-Type: application/json' \
  --data '{"stayName":"Demo PG","stayCode":"DEMO","email":"admin@example.test","password":"LocalDemo!123"}'
docker compose up -d --wait backend
```

Sign in with that email, password, and PG code. Set `GOOGLE_CLIENT_ID`, `OPENAI_API_KEY`, or the Razorpay keys in the root `.env` to enable those integrations. Run `docker compose up --build --wait` after changing the Google client ID because the frontend includes it at build time.

## Run without Docker

Room assignment and removal require a transaction-capable MongoDB deployment, such as Atlas or a local replica set. For local development, point `Mongo_URI` at your replica set.

To run the backend suite from `backend`, set `TEST_MONGO_URI` to a test replica set. Each integration suite creates and drops its own temporary database. Razorpay is simulated.

```sh
TEST_MONGO_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node --test
```

## Google sign-in

Create a Web application OAuth client in Google Cloud. Add the frontend origins to its authorized JavaScript origins. For the default local frontend, use `http://localhost` and `http://localhost:3000`. Set the same client ID as `GOOGLE_CLIENT_ID` in the backend environment and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in the frontend environment, then restart both apps. For a deployed frontend, set the public variable before building. [Google setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

Sign in with your StaySync password first. In Profile → Security → Google account, confirm your current password and choose a Google account with the same verified email. On the sign-in page, enter that PG's code to see the Google button.

## Superadmin accounts

A superadmin account belongs to the platform. PG admins and residents sign in with a PG code and act within their assigned PG.

From the repository root, create a platform account in the running Docker stack. The prompt reads the password without displaying it. Use at least 12 characters with upper and lower case, a number, and a symbol.

```sh
printf 'Superadmin password: '
IFS= read -rs staysync_admin_password
printf '\n'
printf '%s\n' "$staysync_admin_password" |
  docker compose exec -T backend node src/scripts/create-superadmin.js superadmin@example.test
unset staysync_admin_password
```

When running the backend directly, pipe the password into `node src/scripts/create-superadmin.js <email>` from `backend`. The script uses the configured `Mongo_URI`. Sign in through `POST /api/auth/superadmin/signin` with a JSON body containing `email` and `password`.

In the app, use **Superadmin sign-in** on the sign-in page. The dashboard lets you create and revoke invitations, check their status, and copy an invitation link when it is issued.

Use the superadmin bearer token to manage PG onboarding invitations.

| Method | Endpoint | What it does |
| --- | --- | --- |
| POST | `/api/superadmin/invitations` | Issues a 72-hour invitation for the email in the JSON body. The response includes the token once. |
| GET | `/api/superadmin/invitations` | Lists invitation status and expiry. Pass `nextCursor` back as the `before` query parameter to get the next page. |
| POST | `/api/superadmin/invitations/:id/revoke` | Revokes a pending invitation and records who revoked it. |

The server stores a hash of the invitation token. A revoked or expired invitation can be replaced with a new one.

### Redeem a PG invitation

Open the invitation link or choose **Create a PG by invitation** from the sign-in page and paste the token. The form signs you in and shows the PG code after setup.

Send a JSON body with `token`, `username`, `password`, `stayName`, and `stayCode` to `POST /api/auth/pg-onboarding`. You can include an `address`. The code is case-sensitive and may use letters, numbers, hyphens, and underscores.

The invitee's account uses the email on the invitation. StaySync creates the PG, creates its first admin, and marks the invitation accepted in one transaction. The response includes the new PG and a normal admin session. If the PG code is taken, choose another and submit the same invitation again. After a successful redemption, the admin can also sign in with their email, password, and PG code.

### Manage co-admins for an existing PG

The first PG admin can manage co-admins. In older PGs with no creator recorded, the earliest active admin has that responsibility. The authenticated session determines the PG for each management request.

Open **Team** from the PG admin navigation to view co-admins, send out invitation links, or remove access. Invitees can also choose **Join as a co-admin** from the sign-in page and paste the token.

| Method | Endpoint | What it does |
| --- | --- | --- |
| GET | `/api/pg-admins` | Lists active co-admins. |
| GET | `/api/pg-admins/invitations` | Lists invitation history for this PG. |
| POST | `/api/pg-admins/invitations` | Issues a 72-hour invitation for the submitted `email`. |
| POST | `/api/pg-admins/invitations/:id/revoke` | Revokes a pending invitation. |
| POST | `/api/pg-admins/:id/revoke` | Removes co-admin access and invalidates existing sessions. |

An invitee sends `token`, `username`, and `password` to `POST /api/auth/co-admin-onboarding`. New users choose their own password. Existing PG users use their current password, and their username is taken from their account. Removing a co-admin restores resident access for previously promoted residents and disables accounts created for co-admin access. A disabled co-admin can accept a new invitation with their existing password.

## Complaint triage

Set `OPENAI_API_KEY` in the backend environment to enable `POST /api/complaints/:id/triage` for a property admin. It returns a suggested priority, reason, next action, draft reply, and supporting complaint records. `OPENAI_TRIAGE_MODEL` optionally overrides the default `gpt-5.4-mini` model.

In the admin Issues page, choose **AI triage** on a complaint and select **Generate recommendation**.

Triage sends limited complaint excerpts to the OpenAI API. The backend omits resident account details and redacts common email addresses and phone numbers from those excerpts. The tools can read related complaints and room history within the requesting admin's PG. The admin reviews the recommendation before taking action.

### Background triage with Kronos

Set `KRONOS_URL` to your private Kronos API origin, `KRONOS_SERVICE_TOKEN` to the token configured on that API, and `STAYSYNC_WORKER_TOKEN` to the callback token configured on the workers. The browser talks only to StaySync. Kronos queues a complaint reference and calls the existing property-scoped triage service over an authenticated server connection.

Run `bash scripts/with-local-postgres.sh python benchmark/staysync_burst.py --staysync ../StaySync` from the Kronos repository for the reproducible 10-admin scenario. The helper uses disposable databases and a local stand-in for the AI provider.
