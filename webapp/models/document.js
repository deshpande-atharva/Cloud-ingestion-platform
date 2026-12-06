const { DataTypes } = require("sequelize");

const Document = (sequelize) => {
  return sequelize.define(
    "Document",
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
      upload_id: {
        type: DataTypes.STRING(26),
        allowNull: true,
        references: {
          model: "uploads",
          key: "id",
        },
      },
      job_id: {
        type: DataTypes.STRING(30),
        allowNull: true,
        references: {
          model: "jobs",
          key: "id",
        },
      },
      filename: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      content_type: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      size_bytes: {
        type: DataTypes.BIGINT,
        allowNull: true,
      },
      sha256: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      retention_policy_id: {
        type: DataTypes.UUID,
        allowNull: true,
        references: {
          model: "retention_policies",
          key: "id",
        },
      },
      retention_until: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      legal_hold: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
      },
      version: {
        type: DataTypes.INTEGER,
        defaultValue: 1,
      },
      created_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
      updated_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
      deleted_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      tableName: "documents",
      timestamps: false,
      paranoid: false,
    }
  );
};

module.exports = Document;
