# StaySync

Room assignment and removal require a transaction-capable MongoDB deployment, such as Atlas or a local replica set. For local development, point `Mongo_URI` at your replica set.

To run the backend suite from `backend`, set `TEST_MONGO_URI` to a test replica set. Each integration suite creates and drops its own temporary database. Razorpay is simulated.

```sh
TEST_MONGO_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node --test
```

The Google sign-in API uses `GOOGLE_CLIENT_ID` in the backend environment. Set it to the web application's OAuth client ID from Google Cloud. Google sign-in uses an existing StaySync account linked within its PG. Link requests require the user's current StaySync password and a verified Google email matching the account.
