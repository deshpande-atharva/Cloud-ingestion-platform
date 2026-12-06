const { DataTypes } = require("sequelize");

const Operation = (sequelize) => {
  return sequelize.define(
    "Operation",
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      type: {
        type: DataTypes.STRING(50),
        allowNull: false,
      },
      status: {
        type: DataTypes.ENUM("PENDING", "RUNNING", "COMPLETED", "FAILED"),
        defaultValue: "PENDING",
      },
      total: {
        type: DataTypes.INTEGER,
        defaultValue: 0,
      },
      succeeded: {
        type: DataTypes.INTEGER,
        defaultValue: 0,
      },
      failed: {
        type: DataTypes.INTEGER,
        defaultValue: 0,
      },
      filter: {
        type: DataTypes.JSON,
        allowNull: true,
      },
      started_at: {
        type: DataTypes.DATE(6),
        allowNull: true,
      },
      completed_at: {
        type: DataTypes.DATE(6),
        allowNull: true,
      },
    },
    {
      tableName: "operations",
      timestamps: false,
    }
  );
};

module.exports = Operation;
