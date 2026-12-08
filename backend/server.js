require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
require("./models/Role");
const auth = require("./routes/auth");
const users = require("./routes/users");
const roles = require("./routes/roles");
const permissions = require("./routes/permissions");
const { ApiError } = require("./utils/admin");
const { fail } = require("./utils/http");

function createApp({ jwtSecret, ttl = 3600, origins = [] }) {
  if (!jwtSecret || !Number.isSafeInteger(ttl) || ttl < 1) throw new Error("Kiểm tra JWT_SECRET và ACCESS_TOKEN_TTL.");
  const app = express();
  Object.assign(app.locals, { jwtSecret, ttl });
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type"],
    exposedHeaders: ["Location"]
  }));
  app.use(express.json({ limit: "100kb" }));
  app.use("/api/v1", auth);
  app.use("/api/v1/users", users);
  app.use("/api/v1/roles", roles);
  app.use("/api/v1/permissions", permissions);
  app.use((req, res) => fail(res, 404, "ENDPOINT_NOT_FOUND", "Endpoint không tồn tại."));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ApiError) return fail(res, err.status, err.code, err.message, err.details);
    if (err.name === "ValidationError") {
      const details = Object.values(err.errors).map(item => ({
        field: item.path, issue: item.kind === "required" ? "REQUIRED" : "INVALID_VALUE", message: item.message
      }));
      return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", details);
    }
    if (err.code === 11000) {
      const fields = err.keyPattern || err.keyValue || {};
      if ("email" in fields) return fail(res, 409, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng.");
      if ("code" in fields) return fail(res, 409, "ROLE_CODE_EXISTS", "Mã vai trò đã tồn tại.");
    }
    if (err.type === "entity.parse.failed") return fail(res, 400, "MALFORMED_JSON", "JSON sai cú pháp.");
    if (err.type === "entity.too.large") return fail(res, 413, "PAYLOAD_TOO_LARGE", "Nội dung vượt giới hạn.");
    return fail(res, 500, "INTERNAL_ERROR", "Có lỗi khi xử lý yêu cầu.");
  });
  return app;
}

async function start() {
  if (!process.env.MONGODB_URI) throw new Error("Chưa cấu hình MONGODB_URI.");
  const app = createApp({
    jwtSecret: process.env.JWT_SECRET,
    ttl: Number(process.env.ACCESS_TOKEN_TTL || 3600),
    origins: (process.env.CORS_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean)
  });
  await mongoose.connect(process.env.MONGODB_URI);
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => console.log("RBAC API đang chạy ở cổng " + port));
}

if (require.main === module) {
  start().catch(error => {
    console.error(error.name === "MongoServerSelectionError" ? "Không kết nối được MongoDB." : error.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp };
