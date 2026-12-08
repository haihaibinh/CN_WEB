const router = require("express").Router();
const Permission = require("../models/Permission");
const { authenticate, requirePermission } = require("../middleware/auth");
const { reject } = require("../utils/admin");

router.get("/", authenticate, requirePermission("permissions:read"), async (req, res) => {
  const filter = {};
  if (req.query.resource !== undefined) {
    if (typeof req.query.resource !== "string") reject(400, "INVALID_QUERY_PARAMETER", "resource phải là chuỗi.", [
      { field: "resource", issue: "INVALID_VALUE", message: "resource phải là chuỗi." }
    ]);
    filter.resource = req.query.resource;
  }
  const data = await Permission.find(filter, "code resource action description -_id").sort({ resource: 1, code: 1 }).lean();
  res.json({ data, meta: { totalItems: data.length } });
});

module.exports = router;
