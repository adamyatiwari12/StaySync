# StaySync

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
