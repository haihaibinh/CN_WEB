const router = require("express").Router();
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Role = require("../models/Role");
const { authenticate, requirePermission } = require("../middleware/auth");
const { userView } = require("../utils/http");
const { reject, invalid, validId, bodyFields, getUser, getRole, withinPermissions, guardRemoval, write, listing, pageResult } = require("../utils/admin");

router.use(authenticate);

router.get("/", requirePermission("users:read"), async (req, res) => {
  const options = listing(req.query, ["fullName", "email"], ["fullName", "email", "createdAt", "lastLoginAt"], "-createdAt", true);
  res.json(await pageResult(User, options, userView, "roles"));
});

router.post("/", write("users:create", async (req, res) => {
  const body = bodyFields(req, ["email", "fullName", "phone", "password", "roleIds"]);
  if (!body.password) invalid("password", "REQUIRED", "Cần có mật khẩu.");
  if (!/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(body.password)) invalid("password", "WEAK_PASSWORD", "Mật khẩu chưa đủ mạnh.");
  let roles;
  if (Object.hasOwn(body, "roleIds")) {
    if (!Array.isArray(body.roleIds) || !body.roleIds.every(validId)) invalid("roleIds", "INVALID_VALUE", "Cần một mảng ObjectId.");
    if (!req.permissions.has("roles:assign")) reject(403, "FORBIDDEN", "Gán vai trò cần quyền roles:assign.");
  }
  if (body.roleIds?.length) {
    const ids = [...new Set(body.roleIds.map(id => id.toLowerCase()))];
    roles = await Role.find({ _id: { $in: ids } });
    if (roles.length !== ids.length) reject(400, "ROLE_NOT_FOUND", "Có vai trò không tồn tại.");
    withinPermissions(roles.flatMap(role => role.permissions), req);
  } else {
    const member = await Role.findOne({ code: "member", isSystem: true });
    if (!member) throw new Error("Missing member role");
    roles = [member];
  }
  const passwordHash = await bcrypt.hash(body.password, 10);
  const user = await User.create({ fullName: body.fullName, email: body.email, phone: body.phone, passwordHash, roles: roles.map(role => role._id) });
  await user.populate("roles");
  res.location(req.baseUrl + "/" + user.id).status(201).json(userView(user));
}));

router.get("/:userId", requirePermission("users:read"), async (req, res) => {
  res.json(userView(await getUser(req.params.userId)));
});

router.patch("/:userId", write("users:update", async (req, res) => {
  const user = await getUser(req.params.userId);
  const body = bodyFields(req, ["email", "fullName", "phone", "status"]);
  if ("status" in body && !["locked", "active"].includes(body.status)) invalid("status", "INVALID_VALUE", "Chọn active hoặc locked.");
  if (body.status === "locked") await guardRemoval(user, req);
  user.set(body);
  await user.save();
  res.json(userView(user));
}));

router.delete("/:userId", write("users:delete", async (req, res) => {
  const user = await getUser(req.params.userId);
  await guardRemoval(user, req);
  user.status = "deleted";
  await user.save();
  res.status(204).end();
}));

router.get("/:userId/roles", requirePermission("users:read"), async (req, res) => {
  const { roles } = userView(await getUser(req.params.userId));
  res.json({ data: roles, meta: { totalItems: roles.length } });
});

router.put("/:userId/roles/:roleId", write("roles:assign", async (req, res) => {
  const user = await getUser(req.params.userId);
  const role = await getRole(req.params.roleId);
  withinPermissions(role.permissions, req);
  await User.updateOne({ _id: user._id }, { $addToSet: { roles: role._id } });
  res.status(204).end();
}));

router.delete("/:userId/roles/:roleId", write("roles:assign", async (req, res) => {
  const user = await getUser(req.params.userId);
  const role = await getRole(req.params.roleId);
  await guardRemoval(user, req, role);
  withinPermissions(role.permissions, req);
  await User.updateOne({ _id: user._id }, { $pull: { roles: role._id } });
  res.status(204).end();
}));

module.exports = router;
