const { DataTypes } = require("sequelize");

const Outbox = (sequelize) => {
  return sequelize.define(
    "Outbox",
    {
      id: {
        type: DataTypes.BLOB(16),
        primaryKey: true,
      },
      aggregate_type: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      aggregate_id: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      event_type: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      payload: {
        type: DataTypes.JSON,
        allowNull: false,
      },
      traceparent: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      created_at: {
        type: DataTypes.DATE(6),
        defaultValue: DataTypes.NOW,
      },
      published_at: {
        type: DataTypes.DATE(6),
        allowNull: true,
      },
      publish_attempts: {
        type: DataTypes.INTEGER,
        defaultValue: 0,
      },
    },
    {
      tableName: "outbox",
      timestamps: false,
      indexes: [
        {
          name: "idx_outbox_relay_poll",
          fields: ["published_at", "created_at"],
        },
      ],
    }
  );
};

module.exports = Outbox;
