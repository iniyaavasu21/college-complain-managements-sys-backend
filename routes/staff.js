import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import requireStaff from "../middleware/requireStaff.js";

const router = Router();

router.post("/login", async (req, res) => {
  const { username, password } = req.body || {};
  const validUsername = username === process.env.STAFF_USERNAME;
  // Compare a hash to avoid a plain string comparison for the password.
  const passwordHash = await bcrypt.hash(process.env.STAFF_PASSWORD, 10);
  const validPassword = typeof password === "string" && await bcrypt.compare(password, passwordHash);
  if (!validUsername || !validPassword) return res.status(401).json({ message: "Incorrect username or password." });
  const token = jwt.sign({ role: "staff" }, process.env.JWT_SECRET, { expiresIn: "8h" });
  res.json({ token, message: "Signed in successfully." });
});

router.get("/check", requireStaff, (_req, res) => res.json({ authenticated: true }));
export default router;
