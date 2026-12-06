"use strict";

const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const PlatformConfig = sequelize.define(
    "PlatformConfig",
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        defaultValue: 1,
        allowNull: false,
        validate: {
          isOne(value) {
            if (value !== 1) {
              throw new Error("PlatformConfig is a singleton — id must be 1.");
            }
          },
        },
      },
      mode: {
        type: DataTypes.ENUM("READ_WRITE", "READ_ONLY"),
        defaultValue: "READ_WRITE",
        allowNull: false,
      },
      role: {
        type: DataTypes.ENUM("primary", "standby"),
        defaultValue: "primary",
        allowNull: false,
      },
      epoch: {
        type: DataTypes.INTEGER,
        defaultValue: 1,
        allowNull: false,
      },
      updated_at: {
        type: DataTypes.DATE(6),
        defaultValue: DataTypes.NOW,
        allowNull: false,
      },
    },
    {
      tableName: "platform_config",
      timestamps: false,
    }
  );

  /**
   * Ensure exactly one row exists (singleton).
   */
  PlatformConfig.ensureSingleton = async function () {
    const [row, created] = await PlatformConfig.findOrCreate({
      where: { id: 1 },
      defaults: {
        mode: process.env.PLATFORM_MODE || "READ_WRITE",
        role: process.env.PLATFORM_ROLE || "primary",
        epoch: 1,
      },
    });
    return row;
  };

  return PlatformConfig;
};
