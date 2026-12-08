const router = require("express").Router();
const Role = require("../models/Role");
const User = require("../models/User");
const Permission = require("../models/Permission");
const { authenticate, requirePermission } = require("../middleware/auth");
const { reject, invalid, bodyFields, getRole, withinPermissions, write, listing, pageResult } = require("../utils/admin");

router.use(authenticate);

async function roleView(role) {
  const userCount = await User.countDocuments({ roles: role._id, status: { $ne: "deleted" } });
  return {
    id: role.id, code: role.code, name: role.name, description: role.description,
    isSystem: role.isSystem, permissions: role.permissions, userCount,
    createdAt: role.createdAt, updatedAt: role.updatedAt
  };
}

async function checkedPermissions(values) {
  if (!Array.isArray(values) || !values.every(code => typeof code === "string")) {
    invalid("permissions", "INVALID_TYPE", "Cần một mảng mã quyền.");
  }
  const codes = [...new Set(values)];
  const known = await Permission.distinct("code", { code: { $in: codes } });
  const missing = codes.filter(code => !known.includes(code));
  if (missing.length) reject(400, "PERMISSION_NOT_FOUND", "Có quyền không tồn tại.", missing.map(code => ({
    field: "permissions", issue: "NOT_FOUND", message: "Không tìm thấy quyền " + code
  })));
  return codes;
}

function protectSystem(role) {
  if (role.isSystem) reject(409, "SYSTEM_ROLE_PROTECTED", "Vai trò hệ thống được bảo vệ.");
}

router.get("/", requirePermission("roles:read"), async (req, res) => {
  const options = listing(req.query, ["name", "code"], ["name", "code", "createdAt"], "name");
  res.json(await pageResult(Role, options, roleView));
});

router.post("/", write("roles:create", async (req, res) => {
  const body = bodyFields(req, ["code", "name", "description", "permissions"]);
  const permissions = await checkedPermissions(body.permissions === undefined ? [] : body.permissions);
  withinPermissions(permissions, req);
  const role = await Role.create({ ...body, permissions });
  res.location(req.baseUrl + "/" + role.id).status(201).json(await roleView(role));
}));

router.get("/:roleId", requirePermission("roles:read"), async (req, res) => {
  res.json(await roleView(await getRole(req.params.roleId)));
});

router.patch("/:roleId", write("roles:update", async (req, res) => {
  const role = await getRole(req.params.roleId);
  role.set(bodyFields(req, ["name", "description"]));
  await role.save();
  res.json(await roleView(role));
}));

router.delete("/:roleId", write("roles:delete", async (req, res) => {
  const role = await getRole(req.params.roleId);
  protectSystem(role);
  if (await User.exists({ roles: role._id, status: { $ne: "deleted" } })) reject(409, "ROLE_IN_USE", "Vai trò đang được sử dụng.");
  await role.deleteOne();
  res.status(204).end();
}));

router.get("/:roleId/permissions", requirePermission("roles:read"), async (req, res) => {
  const role = await getRole(req.params.roleId);
  const data = await Permission.find({ code: { $in: role.permissions } }, "code resource action description -_id").sort({ resource: 1, code: 1 }).lean();
  res.json({ data, meta: { totalItems: data.length } });
});

router.put("/:roleId/permissions", write("roles:update", async (req, res) => {
  const role = await getRole(req.params.roleId);
  protectSystem(role);
  const body = bodyFields(req, ["permissions"]);
  const next = await checkedPermissions(body.permissions);
  const added = next.filter(code => !role.permissions.includes(code));
  const removed = role.permissions.filter(code => !next.includes(code));
  withinPermissions([...added, ...removed], req);
  role.permissions = next;
  await role.save();
  res.json(await roleView(role));
}));

module.exports = router;
