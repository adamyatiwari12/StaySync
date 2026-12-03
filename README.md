# StaySync

Room assignment and removal require a transaction-capable MongoDB deployment, such as Atlas or a local replica set. For local development, point `Mongo_URI` at your replica set.

To run the room assignment integration checks from `backend`, set `ROOM_TEST_MONGO_URI` to a test replica set. The suite creates and drops its own temporary database.

```sh
ROOM_TEST_MONGO_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node --test test/room-assignment.test.js
```
