const { DataTypes } = require("sequelize");

const JobTransition = (sequelize) => {
  return sequelize.define(
    "JobTransition",
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      job_id: {
        type: DataTypes.STRING(30),
        allowNull: false,
        references: {
          model: "jobs",
          key: "id",
        },
      },
      from_status: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      to_status: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      actor: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      reason: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      at: {
        type: DataTypes.DATE(6),
        defaultValue: DataTypes.NOW,
      },
    },
    {
      tableName: "job_transitions",
      timestamps: false,
    }
  );
};

module.exports = JobTransition;
