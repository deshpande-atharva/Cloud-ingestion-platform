const { DataTypes } = require("sequelize");

const AuditHead = (sequelize) => {
  return sequelize.define(
    "AuditHead",
    {
      tenant_id: {
        type: DataTypes.UUID,
        primaryKey: true,
      },
      last_seq: {
        type: DataTypes.BIGINT,
        allowNull: false,
      },
      last_hash: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
    },
    {
      tableName: "audit_heads",
      timestamps: false,
    }
  );
};

module.exports = AuditHead;
