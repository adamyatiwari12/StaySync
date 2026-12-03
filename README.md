# StaySync

## Run locally with Docker Compose

From the repository root, copy `.env.example` to `.env` and replace `JWT_SECRET` with the output of `openssl rand -hex 32`. Then start the stack and open [StaySync](http://localhost:3000).

```sh
docker compose up --build --wait
```

The frontend and API use localhost ports 3000 and 5001. MongoDB runs inside the Compose network. The initializer configures a single-node replica set and waits for a writable primary so room assignments can use transactions. The named volume retains data across `docker compose down` and subsequent starts.

On a fresh database, temporarily enable bootstrap to create the first PG and admin. Replace the example email and password with your local admin credentials.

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

## Complaint triage

Set `OPENAI_API_KEY` in the backend environment to enable `POST /api/complaints/:id/triage` for a property admin. It returns a suggested priority, reason, next action, draft reply, and supporting complaint records. `OPENAI_TRIAGE_MODEL` optionally overrides the default `gpt-5.4-mini` model.

In the admin Issues page, choose **AI triage** on a complaint and select **Generate recommendation**.

Triage sends limited complaint excerpts to the OpenAI API. The backend omits resident account details and redacts common email addresses and phone numbers from those excerpts. The tools can read related complaints and room history within the requesting admin's PG. The admin reviews the recommendation before taking action.
