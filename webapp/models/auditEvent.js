const { DataTypes } = require("sequelize");

const AuditEvent = (sequelize) => {
  const model = sequelize.define(
    "AuditEvent",
    {
      tenant_id: {
        type: DataTypes.UUID,
        allowNull: false,
        primaryKey: true,
      },
      seq: {
        type: DataTypes.BIGINT,
        allowNull: false,
        primaryKey: true,
      },
      event_id: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      actor_type: {
        type: DataTypes.ENUM("user", "system", "worker", "admin"),
        allowNull: false,
      },
      actor_id: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      action: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      resource_type: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      resource_id: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      request_id: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      at: {
        type: DataTypes.DATE(6),
        defaultValue: DataTypes.NOW,
      },
      details: {
        type: DataTypes.JSON,
        allowNull: true,
      },
      prev_hash: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      hash: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
    },
    {
      tableName: "audit_events",
      timestamps: false,
      indexes: [
        {
          fields: ["resource_type", "resource_id"],
        },
        {
          fields: ["action"],
        },
        {
          fields: ["at"],
        },
      ],
    }
  );

  return model;
};

module.exports = AuditEvent;
