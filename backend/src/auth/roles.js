const roles = Object.freeze({
  SUPER_ADMIN: "super_admin",
  PG_ADMIN: "admin",
  TENANT: "tenant",
});

const pgRoles = Object.freeze([roles.PG_ADMIN, roles.TENANT]);

module.exports = { roles, pgRoles };
