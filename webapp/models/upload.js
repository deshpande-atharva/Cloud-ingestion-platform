const { DataTypes } = require("sequelize");

const Upload = (sequelize) => {
  return sequelize.define(
    "Upload",
    {
      id: {
        type: DataTypes.STRING(26),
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
      filename: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      content_type: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      size_bytes: {
        type: DataTypes.BIGINT,
        allowNull: false,
      },
      sha256: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      part_size_bytes: {
        type: DataTypes.INTEGER,
        defaultValue: 5242880, // 5 MB
      },
      s3_upload_id: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM(
          "INITIATING",
          "INITIATED",
          "UPLOADING",
          "COMPLETING",
          "COMPLETED",
          "ABORTING",
          "ABORTED",
          "FAILED"
        ),
        defaultValue: "INITIATING",
      },
      version: {
        type: DataTypes.INTEGER,
        defaultValue: 1,
      },
      created_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
      expires_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      completed_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      tableName: "uploads",
      timestamps: false,
    }
  );
};

module.exports = Upload;
