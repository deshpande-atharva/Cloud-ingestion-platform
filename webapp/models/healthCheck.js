const { DataTypes } = require("sequelize");

const HealthCheck = (sequelize) => {
  return sequelize.define(
    "HealthCheck",
    {
      check_id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      //something to commit
      datetime: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      tableName: "HealthCheck",
      timestamps: false,
    }
  );
};

module.exports = HealthCheck;
