const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { authenticate } = require("../middleware/auth");
const { fail, userView } = require("../utils/http");

const router = express.Router();

router.post("/auth/tokens", async (req, res) => {
  const { grantType, email, password } = req.body || {};
  const details = [];
  if (grantType !== "password") details.push({ field: "grantType", issue: "UNSUPPORTED", message: "grantType phải là password." });
  if (typeof email !== "string" || !email.trim()) details.push({ field: "email", issue: "REQUIRED", message: "Hãy nhập email." });
  if (typeof password !== "string" || !password) details.push({ field: "password", issue: "REQUIRED", message: "Hãy nhập mật khẩu." });
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Thông tin đăng nhập không hợp lệ.", details);

  const user = await User.findOne({ email: email.trim().toLowerCase(), status: { $ne: "deleted" } }).select("+passwordHash");
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return fail(res, 401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  }
  if (user.status === "locked") return fail(res, 403, "ACCOUNT_LOCKED", "Tài khoản đã bị khóa.");

  user.lastLoginAt = new Date();
  await user.save();
  const { jwtSecret, ttl } = req.app.locals;
  const accessToken = jwt.sign({ sub: String(user._id) }, jwtSecret, { algorithm: "HS256", expiresIn: ttl });
  res.set("Cache-Control", "no-store").json({ tokenType: "Bearer", accessToken, expiresIn: ttl });
});

router.get("/me", authenticate, (req, res) => {
  res.json({ ...userView(req.user), permissions: [...req.permissions].sort() });
});

module.exports = router;
