import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import path from "path";
import { fileURLToPath } from "url";
import rateLimit from "express-rate-limit";
import complaintRoutes from "./routes/complaints.js";
import staffRoutes from "./routes/staff.js";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "https://college-complain-managements-sys.vercel.app" }));
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "CampusVoice API" }));
app.use("/api/complaints", rateLimit({ windowMs: 15 * 60 * 1000, limit: 100 }), complaintRoutes);
app.use("/api/staff", staffRoutes);

app.use((err, _req, res, _next) => {
  console.error(err.message);
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ message: "Each evidence file must be 50 MB or smaller." });
  }
  if (err.message === "Only image and video files are allowed.") {
    return res.status(400).json({ message: err.message });
  }
  res.status(err.status || 500).json({ message: err.message || "Server error" });
});

const PORT = process.env.PORT || 5000;
if (!process.env.MONGO_URI || !process.env.JWT_SECRET || !process.env.STAFF_USERNAME || !process.env.STAFF_PASSWORD) {
  console.error("Missing required environment variables. Check backend/.env.");
  process.exit(1);
}
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log("MongoDB connected");
    app.listen(PORT, () => console.log(`CampusVoice API running on http://localhost:${PORT}`));
  })
  .catch((error) => {
    console.error("MongoDB connection failed:", error.message);
    process.exit(1);
  });
