function fail(res, status, code, message, details) {
  const error = { code, message };
  if (details?.length) error.details = details;
  return res.status(status).json({ error });
}

function userView(user) {
  return {
    id: String(user._id), email: user.email, fullName: user.fullName,
    phone: user.phone, status: user.status,
    roles: user.roles.map(role => ({ id: String(role._id), code: role.code, name: role.name })),
    lastLoginAt: user.lastLoginAt, createdAt: user.createdAt, updatedAt: user.updatedAt
  };
}

module.exports = { fail, userView };
