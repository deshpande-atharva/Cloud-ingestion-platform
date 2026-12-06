// const pino = require("pino");

// // Determine log file path based on environment
// const logFilePath =
//   process.env.ENVIRONMENT === "localdev"
//     ? "logs/myapp.log"
//     : "/var/log/webapp.log";

// // Create a Pino logger instance
// const logger = pino(
//   {
//     level: "debug", // Set log level
//     timestamp: pino.stdTimeFunctions.isoTime, // Format timestamps
//   },
//   pino.multistream([
//     { stream: process.stdout }, // Logs to console
//     { stream: pino.destination(logFilePath) }, // Logs to file
//   ]),
//   pino.destination(logFilePath) // Log output destination
// );

// module.exports = logger;
// const pino = require("pino");

// // Determine log file path based on the environment
// let logFilePath;
// let logLevel;

// // Environment-based log path and level
// switch (process.env.ENVIRONMENT) {
//   case "test":
//     logFilePath = "/dev/null"; // Suppress logs in test environment by redirecting them to /dev/null
//     logLevel = "silent"; // Optionally, set log level to silent to avoid logs during tests
//     break;
//   case "localdev":
//     logFilePath = "logs/myapp.log"; // Use local log file in local development
//     logLevel = "debug"; // Debug level for local development
//     break;
//   case "production":
//     logFilePath = "/var/log/webapp.log"; // Use production log path
//     logLevel = "info"; // Info level for production
//     break;
//   default:
//     logFilePath = "logs/myapp.log"; // Default to local dev log path
//     logLevel = "debug"; // Default level for other environments
// }

// // Create a Pino logger instance
// const logger = pino(
//   {
//     level: logLevel, // Set the log level based on the environment
//     timestamp: pino.stdTimeFunctions.isoTime, // Format timestamps
//   },
//   pino.multistream([
//     { stream: process.stdout }, // Logs to console (always enabled)
//     { stream: pino.destination(logFilePath) }, // Logs to file
//   ])
// );

// module.exports = logger;

// const pino = require("pino");
// const os = require("os");

// // Check if the system is running on Windows
// const isWindows = os.platform() === "win32";

// // Determine log file path based on environment
// const logFilePath =
//   process.env.ENVIRONMENT === "test"
//     ? isWindows
//       ? "NUL" // Suppress logs on Windows
//       : "/dev/null" // Suppress logs on Linux/macOS
//     : process.env.ENVIRONMENT === "localdev"
//     ? "logs/myapp.log" // Local development logs
//     : "/var/log/webapp.log"; // Default to production logs

// // Determine log level based on environment
// const logLevel =
//   process.env.ENVIRONMENT === "test"
//     ? "silent"
//     : process.env.ENVIRONMENT === "production"
//     ? "info"
//     : "debug";

// // Create a Pino logger instance
// const logger = pino(
//   {
//     level: logLevel, // Set log level dynamically
//     timestamp: pino.stdTimeFunctions.isoTime, // Use ISO timestamp format
//   },
//   logLevel === "silent"
//     ? undefined // Disable logging completely in test mode
//     : pino.multistream([
//         { stream: process.stdout }, // Log to console
//         { stream: pino.destination(logFilePath) }, // Log to a file (or suppress logs in test mode)
//       ])
// );

// module.exports = logger;

// const pino = require("pino");
// const os = require("os");

// // Check if the system is running on Windows
// const isWindows = os.platform() === "win32";

// // Determine log file path based on environment
// const logFilePath =
//   process.env.ENVIRONMENT === "test" || process.env.ENVIRONMENT === "localdev"
//     ? "/var/log/webapp.log" // Log for test and localdev
//     : "/var/log/webapp.log"; // Default log path for any other environment

// // Determine log level based on environment
// const logLevel =
//   process.env.ENVIRONMENT === "test" || process.env.ENVIRONMENT === "localdev"
//     ? "debug" // Allow full logging in test and localdev
//     : "info"; // Default log level for other environments

// // Create a Pino logger instance
// const logger = pino(
//   {
//     level: logLevel, // Set log level dynamically
//     timestamp: pino.stdTimeFunctions.isoTime, // Use ISO timestamp format
//   },
//   pino.multistream([
//     { stream: process.stdout }, // Log to console
//     { stream: pino.destination(logFilePath) }, // Log to a file
//   ])
// );

// module.exports = logger;

// const pino = require("pino");

// // Determine log file path based on environment
// const logFilePath =
//   process.env.ENVIRONMENT === "localdev"
//     ? "logs/myapp.log"
//     : "/var/log/myapp.log"; // Default for all other environments

// // Determine log level based on environment
// const logLevel = process.env.ENVIRONMENT === "localdev" ? "debug" : "info";

// // Create a Pino logger instance
// const logger = pino(
//   {
//     level: logLevel, // Set log level dynamically
//     timestamp: pino.stdTimeFunctions.isoTime, // Use ISO timestamp format
//   },
//   pino.multistream([
//     { stream: process.stdout }, // Log to console
//     { stream: pino.destination(logFilePath) }, // Log to a file
//   ])
// );

// module.exports = logger;
const pino = require("pino");
const fs = require("fs");
const path = require("path");

// Define log file path based on environment
const isLocalOrTest = ["localdev", "test"].includes(process.env.ENVIRONMENT);
const logFilePath = isLocalOrTest
  ? "logs/myapp.log"
  : "/var/log/myapp/myapp.log";

// Ensure the log file and directory exist for localdev and test
if (isLocalOrTest) {
  const logDir = path.dirname(logFilePath);
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }
  if (!fs.existsSync(logFilePath)) {
    fs.writeFileSync(logFilePath, ""); // Create an empty log file if it doesn't exist
  }
}

// Set log level (debug for localdev, info for others)
const logLevel = isLocalOrTest ? "debug" : "info";

// Create a Pino logger instance
const logger = pino(
  {
    level: logLevel,
    timestamp: pino.stdTimeFunctions.isoTime,
  },
  pino.multistream([
    { stream: process.stdout },
    { stream: pino.destination(logFilePath) },
  ])
);

module.exports = logger;
