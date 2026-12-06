"use strict";

const logger = require("../logger/logger");

const CLOUD_PROVIDER = (process.env.CLOUD_PROVIDER || "aws").toLowerCase();

/**
 * Cloud Factory — returns the correct adapter based on CLOUD_PROVIDER env var.
 *
 * Supported providers: "aws" (default), "gcp"
 */
const cloudFactory = {
  /**
   * @returns {string} Current cloud provider
   */
  getProvider() {
    return CLOUD_PROVIDER;
  },

  /**
   * Get the blob store adapter (S3 or GCS).
   * @returns {object} BlobStore instance with methods:
   *   createMultipartUpload, getPresignedUrl, completeMultipartUpload,
   *   abortMultipartUpload, headObject, getPresignedGetUrl, deleteObject, listParts
   */
  getBlobStore() {
    if (CLOUD_PROVIDER === "gcp") {
      return require("./blobStoreGcs");
    }
    return require("./blobStore");
  },

  /**
   * Get the message publisher adapter (SNS or Pub/Sub).
   * Returns an object with a publish() method.
   *
   * SNS interface: publish(topicArn, message, attributes)
   * Pub/Sub interface: publish(topicName, message, attributes)
   *
   * @returns {object} Publisher with publish(topic, message, attributes)
   */
  getPublisher() {
    if (CLOUD_PROVIDER === "gcp") {
      const pubsubAdapter = require("./pubsubAdapter");
      return {
        /**
         * @param {string} topicName - Pub/Sub topic name
         * @param {object|string} message - Message payload
         * @param {object} [attributes={}] - Message attributes
         * @returns {Promise<string>} Message ID
         */
        async publish(topicName, message, attributes = {}) {
          return pubsubAdapter.publish(topicName, message, attributes);
        },
      };
    }

    // AWS SNS publisher
    const AWS = require("aws-sdk");
    const sns = new AWS.SNS({ region: process.env.AWS_REGION || "us-east-1" });
    const SNS_TOPIC_ARN = process.env.SNS_TOPIC_ARN;

    return {
      /**
       * @param {string} topicArn - SNS topic ARN (ignored if SNS_TOPIC_ARN env is set)
       * @param {object|string} message - Message payload
       * @param {object} [attributes={}] - Message attributes
       * @returns {Promise<string>} Message ID
       */
      async publish(topicArn, message, attributes = {}) {
        const targetArn = topicArn || SNS_TOPIC_ARN;
        const data = typeof message === "string" ? message : JSON.stringify(message);

        const messageAttributes = {};
        for (const [k, v] of Object.entries(attributes)) {
          messageAttributes[k] = {
            DataType: "String",
            StringValue: String(v),
          };
        }

        const result = await sns
          .publish({
            TopicArn: targetArn,
            Message: data,
            MessageAttributes: messageAttributes,
          })
          .promise();

        return result.MessageId;
      },
    };
  },

  /**
   * Get the message consumer adapter (SQS or Pub/Sub subscription).
   *
   * @returns {object} Consumer with subscribe(queueOrSubscription, handler, options)
   */
  getConsumer() {
    if (CLOUD_PROVIDER === "gcp") {
      const pubsubAdapter = require("./pubsubAdapter");
      return {
        /**
         * @param {string} subscriptionName - Pub/Sub subscription name
         * @param {function} handler - Message handler
         * @param {object} [options={}]
         * @returns {object} Subscription handle with close()
         */
        subscribe(subscriptionName, handler, options = {}) {
          return pubsubAdapter.subscribe(subscriptionName, handler, options);
        },

        /**
         * Gracefully stop consuming.
         */
        async shutdown() {
          return pubsubAdapter.shutdown();
        },
      };
    }

    // AWS SQS consumer
    const AWS = require("aws-sdk");
    const sqs = new AWS.SQS({ region: process.env.AWS_REGION || "us-east-1" });

    return {
      /**
       * Poll an SQS queue in a loop, calling handler for each message.
       * @param {string} queueUrl - SQS queue URL
       * @param {function} handler - Async handler(message)
       * @param {object} [options={}]
       * @returns {object} Control object with stop()
       */
      subscribe(queueUrl, handler, options = {}) {
        let running = true;

        const poll = async () => {
          while (running) {
            try {
              const result = await sqs
                .receiveMessage({
                  QueueUrl: queueUrl,
                  MaxNumberOfMessages: options.maxMessages || 10,
                  WaitTimeSeconds: options.waitTimeSeconds || 20,
                  VisibilityTimeout: options.visibilityTimeout || 300,
                  MessageAttributeNames: ["All"],
                })
                .promise();

              const messages = result.Messages || [];

              for (const msg of messages) {
                try {
                  let body;
                  try {
                    const outer = JSON.parse(msg.Body);
                    body = outer.Message ? JSON.parse(outer.Message) : outer;
                  } catch {
                    body = msg.Body;
                  }

                  const attributes = {};
                  if (msg.MessageAttributes) {
                    for (const [k, v] of Object.entries(msg.MessageAttributes)) {
                      attributes[k] = v.StringValue;
                    }
                  }

                  await handler({
                    id: msg.MessageId,
                    body,
                    attributes,
                    receiptHandle: msg.ReceiptHandle,
                    ack: async () => {
                      await sqs
                        .deleteMessage({
                          QueueUrl: queueUrl,
                          ReceiptHandle: msg.ReceiptHandle,
                        })
                        .promise();
                    },
                    nack: () => {
                      // SQS will automatically re-deliver after visibility timeout
                    },
                    raw: msg,
                  });
                } catch (err) {
                  logger.error(
                    { queueUrl, messageId: msg.MessageId, error: err.message },
                    "Error processing SQS message"
                  );
                }
              }
            } catch (err) {
              logger.error({ queueUrl, error: err.message }, "SQS poll error");
              await new Promise((r) => setTimeout(r, 5000));
            }
          }
        };

        // Start polling in background
        poll().catch((err) => {
          logger.error({ error: err.message }, "SQS consumer fatal error");
        });

        return {
          close: async () => {
            running = false;
          },
        };
      },

      async shutdown() {
        // No-op; individual subscriptions should be closed via their handles
      },
    };
  },
};

module.exports = cloudFactory;
