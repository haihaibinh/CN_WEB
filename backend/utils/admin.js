const User = require("../models/User");
const Role = require("../models/Role");

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}
function reject(status, code, message, details) {
  throw new ApiError(status, code, message, details);
}
function invalid(field, issue, message) {
  reject(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", [{ field, issue, message }]);
}
const validId = value => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

function bodyFields(req, allowed) {
  const body = req.body;
  if (!body || Array.isArray(body) || typeof body !== "object") invalid("body", "INVALID_TYPE", "Cần một đối tượng JSON.");
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) invalid(key, "FIELD_NOT_ALLOWED", "Trường này không được phép gửi.");
    if (["email", "fullName", "password", "name", "code", "status"].includes(key) && typeof body[key] !== "string") {
      invalid(key, "INVALID_TYPE", "Giá trị phải là chuỗi.");
    }
    if (["phone", "description"].includes(key) && body[key] !== null && typeof body[key] !== "string") {
      invalid(key, "INVALID_TYPE", "Giá trị phải là chuỗi hoặc null.");
    }
  }
  return body;
}

async function getUser(id) {
  const user = validId(id) && await User.findOne({ _id: id, status: { $ne: "deleted" } }).populate("roles");
  if (!user) reject(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.");
  return user;
}
async function getRole(id) {
  const role = validId(id) && await Role.findById(id);
  if (!role) reject(404, "ROLE_NOT_FOUND", "Không tìm thấy vai trò.");
  return role;
}
function withinPermissions(codes, req) {
  if (codes.some(code => !req.permissions.has(code))) reject(403, "PRIVILEGE_ESCALATION", "Thao tác vượt quyền hiện tại.");
}
async function guardRemoval(user, req, removedRole) {
  if (user.id === req.user.id) reject(403, "SELF_ACTION_FORBIDDEN", "Không thể thực hiện thao tác này với chính mình.");
  const admin = user.roles.find(role => role.code === "super-admin");
  if (!admin || user.status !== "active" || (removedRole && removedRole.id !== admin.id)) return;
  const other = await User.exists({ _id: { $ne: user._id }, status: "active", roles: admin._id });
  if (!other) reject(409, "LAST_SUPER_ADMIN", "Phải còn một quản trị viên tối cao đang hoạt động.");
}

// Serialize administrative writes in this API process. Refresh privileges after waiting.
let pending = Promise.resolve();
function write(permission, handler) {
  return async (req, res) => {
    const previous = pending;
    let release;
    pending = new Promise(resolve => { release = resolve; });
    await previous;
    try {
      const actor = await User.findOne({ _id: req.user._id, status: "active" }).populate("roles");
      if (!actor) reject(401, "INVALID_TOKEN", "Phiên đăng nhập không còn hiệu lực.");
      req.user = actor;
      req.permissions = new Set(actor.roles.flatMap(role => role.permissions));
      if (!req.permissions.has(permission)) reject(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
      await handler(req, res);
    } finally {
      release();
    }
  };
}

function listing(query, fields, sortFields, fallback, users = false) {
  const details = [];
  const problem = (field, message) => details.push({ field, issue: "INVALID_VALUE", message });
  function number(key, fallbackValue, max) {
    if (query[key] === undefined) return fallbackValue;
    const n = Number(query[key]);
    if (typeof query[key] !== "string" || !/^\d+$/.test(query[key]) || !Number.isSafeInteger(n) || n < 1 || n > max) problem(key, "Số nguyên ngoài phạm vi.");
    return n;
  }
  const page = number("page", 1, Number.MAX_SAFE_INTEGER);
  const limit = number("limit", 10, 100);
  const sort = Object.create(null);
  for (const term of String(query.sort ?? fallback).split(",")) {
    const field = term.replace(/^-/, "");
    if (!sortFields.includes(field)) problem("sort", "Trường sắp xếp không hợp lệ.");
    else sort[field] = term.startsWith("-") ? -1 : 1;
  }
  sort._id = 1;
  const filter = users ? { status: { $ne: "deleted" } } : {};
  if (query.q !== undefined) {
    const q = typeof query.q === "string" ? query.q.trim() : "";
    if (q.length < (users ? 2 : 1)) problem("q", "Từ khóa quá ngắn.");
    else {
      const literal = q.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&");
      filter.$or = fields.map(field => ({ [field]: { $regex: literal, $options: "i" } }));
    }
  }
  if (users && query.status !== undefined) {
    if (!["active", "locked"].includes(query.status)) problem("status", "Trạng thái không hợp lệ.");
    else filter.status = query.status;
  }
  if (users && query.roleId !== undefined) {
    if (!validId(query.roleId)) problem("roleId", "ID không hợp lệ.");
    else filter.roles = query.roleId;
  }
  if (details.length) reject(400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);
  return { page, limit, filter, sort };
}
async function pageResult(model, options, view, populate) {
  const { filter, sort, page, limit } = options;
  const rows = model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  if (populate) rows.populate(populate);
  const [items, totalItems] = await Promise.all([rows, model.countDocuments(filter)]);
  return { data: await Promise.all(items.map(item => view(item))), meta: { page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)) } };
}
module.exports = { ApiError, reject, invalid, validId, bodyFields, getUser, getRole, withinPermissions, guardRemoval, write, listing, pageResult };
