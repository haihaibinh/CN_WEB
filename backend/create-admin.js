require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const readline = require("node:readline/promises");
const { Writable } = require("node:stream");
const User = require("./models/User");
const Role = require("./models/Role");

async function main() {
  if (!process.stdin.isTTY) throw new Error("Hãy chạy lệnh trong terminal tương tác.");
  await mongoose.connect(process.env.MONGODB_URI);
  if (mongoose.connection.name !== "it4409_rbac") throw new Error("Kiểm tra tên database trong .env.");
  if (await User.exists({})) throw new Error("Database đã có người dùng. Dừng tạo quản trị viên đầu tiên.");
  const role = await Role.findOne({ code: "super-admin", isSystem: true });
  if (!role) throw new Error("Hãy chạy npm.cmd run seed trước.");

  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (hidden) done();
      else process.stdout.write(chunk, encoding, done);
    }
  });
  const prompt = readline.createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  try {
    const fullName = await prompt.question("Họ tên: ");
    const email = await prompt.question("Email đăng nhập: ");
    process.stdout.write("Mật khẩu (ẩn khi nhập): ");
    hidden = true;
    const password = await prompt.question("");
    process.stdout.write("\n");
    if (password.length < 8 || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9\s]/.test(password) || bcrypt.truncates(password)) {
      throw new Error("Mật khẩu cần ít nhất 8 ký tự, có chữ hoa, số, ký tự đặc biệt và tối đa 72 byte.");
    }
    const passwordHash = await bcrypt.hash(password, 10);
    await User.create({ _id: role._id, fullName, email, passwordHash, roles: [role._id] });
    console.log("Đã tạo tài khoản quản trị cho " + email.trim().toLowerCase());
  } finally {
    prompt.close();
  }
}

main().catch(error => {
  console.error(error.name === "MongoServerError" || error.name === "MongoParseError"
    ? "Kiểm tra kết nối MongoDB và xem tài khoản đã tồn tại chưa." : error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
