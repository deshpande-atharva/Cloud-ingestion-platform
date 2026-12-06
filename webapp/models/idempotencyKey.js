const { DataTypes } = require("sequelize");

const IdempotencyKey = (sequelize) => {
  return sequelize.define(
    "IdempotencyKey",
    {
      tenant_id: {
        type: DataTypes.UUID,
        allowNull: false,
        primaryKey: true,
      },
      key: {
        type: DataTypes.STRING(255),
        allowNull: false,
        primaryKey: true,
      },
      endpoint: {
        type: DataTypes.STRING(255),
        allowNull: false,
        primaryKey: true,
      },
      request_hash: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      state: {
        type: DataTypes.ENUM("IN_PROGRESS", "COMPLETED"),
        defaultValue: "IN_PROGRESS",
      },
      response_status: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      response_body: {
        type: DataTypes.TEXT("long"),
        allowNull: true,
      },
      created_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
      expires_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      tableName: "idempotency_keys",
      timestamps: false,
      indexes: [
        {
          fields: ["expires_at"],
          name: "idx_idempotency_keys_expires_at",
        },
      ],
    }
  );
};

module.exports = IdempotencyKey;
