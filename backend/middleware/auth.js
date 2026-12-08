const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { fail } = require("../utils/http");

async function authenticate(req, res, next) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get("Authorization") || "");
  if (!match) return fail(res, 401, "UNAUTHENTICATED", "Thiếu Bearer token.");
  let payload;
  try {
    payload = jwt.verify(match[1], req.app.locals.jwtSecret, { algorithms: ["HS256"] });
  } catch (error) {
    if (error.name === "TokenExpiredError") return fail(res, 401, "TOKEN_EXPIRED", "Phiên đăng nhập đã hết hạn.");
    return fail(res, 401, "INVALID_TOKEN", "Token không hợp lệ.");
  }
  if (typeof payload.sub !== "string" || !/^[a-f\d]{24}$/i.test(payload.sub)) {
    return fail(res, 401, "INVALID_TOKEN", "Token không hợp lệ.");
  }
  const user = await User.findOne({ _id: payload.sub, status: "active" }).populate("roles");
  if (!user) return fail(res, 401, "INVALID_TOKEN", "Phiên đăng nhập không còn hiệu lực.");
  req.user = user;
  req.permissions = new Set(user.roles.flatMap(role => role.permissions));
  next();
}

function requirePermission(code) {
  return (req, res, next) => {
    if (!req.permissions.has(code)) return fail(res, 403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
    next();
  };
}

module.exports = { authenticate, requirePermission };
