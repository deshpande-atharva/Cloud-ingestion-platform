const { DataTypes, UUIDV4 } = require("sequelize");

const FileStorage = (sequelize) => {
  return sequelize.define(
    "FileStorage",
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      file_name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      url: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      upload_date: {
        type: DataTypes.DATEONLY,
        defaultValue: DataTypes.NOW,
        allowNull: false,
      },
    },
    {
      tableName: "FileStorage",
      timestamps: false,
    }
  );
};

module.exports = FileStorage;
//something to upload
