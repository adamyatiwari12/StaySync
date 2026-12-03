try {
  rs.status();
} catch (error) {
  if (error.codeName !== "NotYetInitialized") throw error;
  const result = rs.initiate({
    _id: "rs0",
    members: [{ _id: 0, host: "mongo:27017" }],
  });
  if (result.ok !== 1) throw new Error("MongoDB replica set initialization failed");
}

for (let attempt = 0; attempt < 30; attempt += 1) {
  if (db.hello().isWritablePrimary) quit(0);
  sleep(1000);
}

throw new Error("MongoDB replica set did not elect a primary");
