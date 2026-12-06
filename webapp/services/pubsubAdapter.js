"use strict";

const { PubSub } = require("@google-cloud/pubsub");
const logger = require("../logger/logger");

class PubSubAdapter {
  constructor() {
    this.projectId = process.env.GCP_PROJECT_ID;
    this.client = new PubSub({
      projectId: this.projectId,
    });
    this._subscriptions = new Map();
  }

  /**
   * Publish a message to a Pub/Sub topic.
   * @param {string} topicName - Topic name (not full resource path)
   * @param {object|string} message - Message body (will be JSON-stringified if object)
   * @param {object} [attributes={}] - Message attributes for filtering
   * @returns {Promise<string>} Message ID
   */
  async publish(topicName, message, attributes = {}) {
    const topic = this.client.topic(topicName, {
      enableMessageOrdering: true,
    });

    const data = typeof message === "string" ? message : JSON.stringify(message);
    const dataBuffer = Buffer.from(data);

    // Use job_id as ordering key when available for FIFO-like ordering per job
    const orderingKey = attributes.job_id || attributes.tenant_id || "";

    const messageId = await topic.publishMessage({
      data: dataBuffer,
      attributes: {
        ...attributes,
        published_at: new Date().toISOString(),
      },
      orderingKey,
    });

    logger.info(
      { topicName, messageId, attributes },
      "Published message to Pub/Sub"
    );

    return messageId;
  }

  /**
   * Subscribe to a Pub/Sub subscription and process messages.
   * @param {string} subscriptionName - Subscription name
   * @param {function} handler - Async handler function(message) => void
   * @param {object} [options={}] - Subscriber options
   * @returns {object} Subscription object (call .close() to stop)
   */
  subscribe(subscriptionName, handler, options = {}) {
    const subscription = this.client.subscription(subscriptionName, {
      flowControl: {
        maxMessages: options.maxMessages || 10,
        allowExcessMessages: false,
      },
      ackDeadline: options.ackDeadline || 30,
    });

    const messageHandler = async (message) => {
      const startTime = Date.now();
      try {
        const body = JSON.parse(message.data.toString());
        const attrs = message.attributes || {};

        logger.info(
          {
            subscriptionName,
            messageId: message.id,
            attributes: attrs,
          },
          "Received Pub/Sub message"
        );

        await handler({
          id: message.id,
          body,
          attributes: attrs,
          publishTime: message.publishTime,
          orderingKey: message.orderingKey,
          // Provide ack/nack so handler can control acknowledgement
          ack: () => message.ack(),
          nack: () => message.nack(),
          // Convenience: raw message reference
          raw: message,
        });

        // If handler did not explicitly ack, ack now
        if (!message.acked) {
          message.ack();
        }

        logger.info(
          {
            subscriptionName,
            messageId: message.id,
            durationMs: Date.now() - startTime,
          },
          "Processed Pub/Sub message"
        );
      } catch (err) {
        logger.error(
          {
            subscriptionName,
            messageId: message.id,
            error: err.message,
            stack: err.stack,
            durationMs: Date.now() - startTime,
          },
          "Error processing Pub/Sub message — nacking"
        );
        message.nack();
      }
    };

    subscription.on("message", messageHandler);

    subscription.on("error", (err) => {
      logger.error(
        { subscriptionName, error: err.message },
        "Pub/Sub subscription error"
      );
    });

    // Track active subscriptions for graceful shutdown
    this._subscriptions.set(subscriptionName, subscription);

    logger.info({ subscriptionName }, "Started Pub/Sub subscription");

    return subscription;
  }

  /**
   * Close a specific subscription.
   * @param {string} subscriptionName
   */
  async closeSubscription(subscriptionName) {
    const subscription = this._subscriptions.get(subscriptionName);
    if (subscription) {
      await subscription.close();
      this._subscriptions.delete(subscriptionName);
      logger.info({ subscriptionName }, "Closed Pub/Sub subscription");
    }
  }

  /**
   * Gracefully close all active subscriptions.
   */
  async shutdown() {
    const names = [...this._subscriptions.keys()];
    await Promise.all(names.map((name) => this.closeSubscription(name)));
    logger.info("All Pub/Sub subscriptions closed");
  }
}

module.exports = new PubSubAdapter();
