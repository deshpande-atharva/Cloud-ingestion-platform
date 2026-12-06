const { DataTypes } = require("sequelize");

const Tenant = (sequelize) => {
  return sequelize.define(
    "Tenant",
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,
      },
      max_upload_bytes: {
        type: DataTypes.BIGINT,
        defaultValue: 10737418240, // 10 GB
      },
      max_concurrent_uploads: {
        type: DataTypes.INTEGER,
        defaultValue: 10,
      },
      created_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      tableName: "tenants",
      timestamps: false,
    }
  );
};

module.exports = Tenant;
