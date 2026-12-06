const { DataTypes } = require("sequelize");

const ApiKey = (sequelize) => {
  return sequelize.define(
    "ApiKey",
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      tenant_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: "tenants",
          key: "id",
        },
      },
      key_hash: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      scopes: {
        type: DataTypes.JSON,
        defaultValue: ["upload", "read"],
      },
      created_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
      revoked_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      tableName: "api_keys",
      timestamps: false,
    }
  );
};

module.exports = ApiKey;
