require("dotenv").config();
const mongoose = require("mongoose");
const Permission = require("./models/Permission");
const Role = require("./models/Role");
const { permissions, roles } = require("./catalog");

async function seed() {
  if (!process.env.MONGODB_URI) throw new Error("Chưa cấu hình MONGODB_URI.");
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    await Promise.all([Permission.init(), Role.init()]);
    for (const permission of permissions) {
      await Permission.updateOne({ code: permission.code }, { $set: permission }, { upsert: true });
    }
    for (const role of roles) {
      const existing = await Role.findOne({ code: role.code });
      if (existing && !existing.isSystem) {
        throw new Error("Mã vai trò hệ thống trùng với vai trò tùy chỉnh: " + role.code);
      }
      if (existing) {
        existing.permissions = role.permissions;
        await existing.save();
      } else {
        await Role.create(role);
      }
    }
    console.log("Đã nạp 10 quyền và 4 vai trò hệ thống. Dữ liệu người dùng sẽ bổ sung sau.");
  } finally {
    await mongoose.disconnect();
  }
}

seed().catch(error => {
  console.error(error.name === "MongoServerSelectionError" ? "Không kết nối được MongoDB." : error.message);
  process.exitCode = 1;
});
