const express = require("express");
const cors = require("cors");
const authRoutes = require("./routes/auth.routes");
const roomRoutes = require("./routes/room.routes");
const userRoutes = require("./routes/user.routes");
const complaintRoutes = require("./routes/complaint.routes");
const { runComplaintTriageJob } = require("./controllers/complaint.controller");
const paymentRoutes = require("./routes/payment.routes");
const bootstrapRoutes = require("./routes/bootstrap.routes");
const superAdminRoutes = require("./routes/superadmin.routes");
const pgAdminsRoutes = require("./routes/pg-admins.routes");


const app = express();

app.use(cors({
  origin: ["http://localhost:3000", "https://stay-sync-phi.vercel.app"],
  credentials: true
}));
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/rooms",roomRoutes);
app.use("/api/users", userRoutes);
app.use("/api/complaints",complaintRoutes);
app.post("/api/internal/triage", runComplaintTriageJob);
app.use("/api/payments",paymentRoutes);
app.use("/api/bootstrap", bootstrapRoutes);
app.use("/api/superadmin", superAdminRoutes);
app.use("/api/pg-admins", pgAdminsRoutes);

app.get('/', (req, res) => {
  res.send('API Running');
});

module.exports = app;
