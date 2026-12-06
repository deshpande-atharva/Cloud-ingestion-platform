const { DataTypes } = require("sequelize");

const Job = (sequelize) => {
  return sequelize.define(
    "Job",
    {
      id: {
        type: DataTypes.STRING(30),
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
      upload_id: {
        type: DataTypes.STRING(26),
        allowNull: false,
        unique: true,
        references: {
          model: "uploads",
          key: "id",
        },
      },
      status: {
        type: DataTypes.ENUM(
          "PENDING",
          "QUEUED",
          "PROCESSING",
          "COMPLETED",
          "QUARANTINED",
          "DEAD_LETTERED",
          "CANCELLED"
        ),
        defaultValue: "PENDING",
      },
      version: {
        type: DataTypes.INTEGER,
        defaultValue: 1,
      },
      cancel_requested: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
      },
      created_at: {
        type: DataTypes.DATE(6),
        defaultValue: DataTypes.NOW,
      },
      updated_at: {
        type: DataTypes.DATE(6),
        defaultValue: DataTypes.NOW,
      },
      terminal_at: {
        type: DataTypes.DATE(6),
        allowNull: true,
      },
      error_class: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      error_detail: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
    },
    {
      tableName: "jobs",
      timestamps: false,
    }
  );
};

module.exports = Job;
