const { DataTypes } = require("sequelize");

const JobStage = (sequelize) => {
  return sequelize.define(
    "JobStage",
    {
      job_id: {
        type: DataTypes.STRING(30),
        primaryKey: true,
        allowNull: false,
        references: {
          model: "jobs",
          key: "id",
        },
      },
      stage: {
        type: DataTypes.ENUM(
          "validate",
          "scan",
          "extract",
          "thumbnail",
          "redact",
          "finalize"
        ),
        primaryKey: true,
        allowNull: false,
      },
      status: {
        type: DataTypes.ENUM(
          "PENDING",
          "QUEUED",
          "RUNNING",
          "SUCCEEDED",
          "SKIPPED",
          "FAILED_RETRYABLE",
          "FAILED_PERMANENT"
        ),
        defaultValue: "PENDING",
      },
      attempt: {
        type: DataTypes.INTEGER,
        defaultValue: 0,
      },
      lease_owner: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      lease_until: {
        type: DataTypes.DATE(6),
        allowNull: true,
      },
      version: {
        type: DataTypes.INTEGER,
        defaultValue: 1,
      },
      started_at: {
        type: DataTypes.DATE(6),
        allowNull: true,
      },
      finished_at: {
        type: DataTypes.DATE(6),
        allowNull: true,
      },
    },
    {
      tableName: "job_stages",
      timestamps: false,
    }
  );
};

module.exports = JobStage;
