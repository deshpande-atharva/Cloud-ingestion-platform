const initDatabase = require("../config/config");
const HealthCheck = require("./healthCheck");
const FileStorage = require("./fileUpload");
const Tenant = require("./tenant");
const ApiKey = require("./apiKey");
const Upload = require("./upload");
const IdempotencyKey = require("./idempotencyKey");
const Job = require("./job");
const JobStage = require("./jobStage");
const JobTransition = require("./jobTransition");
const Outbox = require("./outbox");
const ProcessedEvent = require("./processedEvent");
const Operation = require("./operation");
const AuditEvent = require("./auditEvent");
const AuditHead = require("./auditHead");
const RetentionPolicy = require("./retentionPolicy");
const Document = require("./document");
const PlatformConfig = require("./platformConfig");

let sequelize;
let models = {};

const initializeModels = async () => {
  sequelize = await initDatabase();
  models.HealthCheck = HealthCheck(sequelize);
  models.FileStorage = FileStorage(sequelize);
  models.Tenant = Tenant(sequelize);
  models.ApiKey = ApiKey(sequelize);
  models.Upload = Upload(sequelize);
  models.IdempotencyKey = IdempotencyKey(sequelize);
  models.Job = Job(sequelize);
  models.JobStage = JobStage(sequelize);
  models.JobTransition = JobTransition(sequelize);
  models.Outbox = Outbox(sequelize);
  models.ProcessedEvent = ProcessedEvent(sequelize);
  models.Operation = Operation(sequelize);
  models.AuditEvent = AuditEvent(sequelize);
  models.AuditHead = AuditHead(sequelize);
  models.RetentionPolicy = RetentionPolicy(sequelize);
  models.Document = Document(sequelize);
  models.PlatformConfig = PlatformConfig(sequelize);

  // Associations — ApiKey <-> Tenant
  models.Tenant.hasMany(models.ApiKey, { foreignKey: "tenant_id", as: "apiKeys" });
  models.ApiKey.belongsTo(models.Tenant, { foreignKey: "tenant_id", as: "tenant" });

  // Upload <-> Tenant
  models.Tenant.hasMany(models.Upload, { foreignKey: "tenant_id", as: "uploads" });
  models.Upload.belongsTo(models.Tenant, { foreignKey: "tenant_id", as: "tenant" });

  // Job <-> Tenant
  models.Job.belongsTo(models.Tenant, { foreignKey: "tenant_id", as: "tenant" });
  models.Tenant.hasMany(models.Job, { foreignKey: "tenant_id", as: "jobs" });

  // Job <-> Upload
  models.Job.belongsTo(models.Upload, { foreignKey: "upload_id", as: "upload" });
  models.Upload.hasOne(models.Job, { foreignKey: "upload_id", as: "job" });

  // Job <-> JobStage
  models.Job.hasMany(models.JobStage, { foreignKey: "job_id", as: "stages" });
  models.JobStage.belongsTo(models.Job, { foreignKey: "job_id", as: "job" });

  // Job <-> JobTransition
  models.Job.hasMany(models.JobTransition, { foreignKey: "job_id", as: "transitions" });
  models.JobTransition.belongsTo(models.Job, { foreignKey: "job_id", as: "job" });

  // Document <-> Tenant
  models.Document.belongsTo(models.Tenant, { foreignKey: "tenant_id", as: "tenant" });
  models.Tenant.hasMany(models.Document, { foreignKey: "tenant_id", as: "documents" });

  // Document <-> RetentionPolicy
  models.Document.belongsTo(models.RetentionPolicy, { foreignKey: "retention_policy_id", as: "retentionPolicy" });
  models.RetentionPolicy.hasMany(models.Document, { foreignKey: "retention_policy_id", as: "documents" });

  // Document <-> Upload
  models.Document.belongsTo(models.Upload, { foreignKey: "upload_id", as: "upload" });
  models.Upload.hasOne(models.Document, { foreignKey: "upload_id", as: "document" });

  // Document <-> Job
  models.Document.belongsTo(models.Job, { foreignKey: "job_id", as: "job" });
  models.Job.hasOne(models.Document, { foreignKey: "job_id", as: "document" });

  await sequelize.sync();

  // Ensure the PlatformConfig singleton row exists
  await models.PlatformConfig.ensureSingleton();
};

module.exports = {
  initializeModels,
  getModels: () => models,
  getSequelize: () => sequelize,
};
