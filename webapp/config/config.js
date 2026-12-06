const { Sequelize } = require("sequelize");
const mysql = require("mysql2/promise");
require("dotenv").config();
const pino = require("pino");
const logger = pino();

const initDatabase = async () => {
  try {
    // Create the database if it doesn't exist
    const connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      port: process.env.DB_PORT,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    });

    await connection.query(
      `CREATE DATABASE IF NOT EXISTS ${process.env.DB_NAME};`
    );
    await connection.end();

    // Initialize Sequelize
    const sequelize = new Sequelize(
      process.env.DB_NAME,
      process.env.DB_USER,
      process.env.DB_PASSWORD,
      {
        host: process.env.DB_HOST,
        port: process.env.DB_PORT,
        dialect: "mysql",
        dialectOptions: {
          // added this as I was getting error for the 200okay response
          authPlugins: {
            mysql_clear_password: () => () =>
              Buffer.from(process.env.DB_PASSWORD + "\0"),
          },
        },
        timezone: "+00:00",
      }
    );

    await sequelize.authenticate();
    // console.log("Connection has been established successfully.");
    logger.info("Connection has been established successfully.");
    return sequelize;
  } catch (error) {
    // console.error("Unable to connect to the database:", error);
    logger.error("Unable to connect to the database:", error);
    throw error;
  }
};

module.exports = initDatabase;
