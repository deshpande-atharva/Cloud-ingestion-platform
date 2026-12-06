const { DataTypes } = require("sequelize");

const ProcessedEvent = (sequelize) => {
  return sequelize.define(
    "ProcessedEvent",
    {
      consumer: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      event_id: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      processed_at: {
        type: DataTypes.DATE(6),
        defaultValue: DataTypes.NOW,
      },
    },
    {
      tableName: "processed_events",
      timestamps: false,
    }
  );
};

module.exports = ProcessedEvent;
