#!/bin/bash

set -e  # Exit on error

# Update package list
sudo apt update

# Install dependencies
sudo apt install -y curl unzip

# Download and install Amazon CloudWatch Agent
cd /tmp
curl -O https://s3.amazonaws.com/amazoncloudwatch-agent/ubuntu/amd64/latest/amazon-cloudwatch-agent.deb
sudo dpkg -i amazon-cloudwatch-agent.deb

# Ensure installation is successful
if ! command -v /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl &> /dev/null; then
    echo "Error: CloudWatch Agent installation failed!"
    exit 1
fi

# Create CloudWatch Agent configuration
sudo mkdir -p /opt/aws/amazon-cloudwatch-agent/etc/

sudo tee /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json > /dev/null <<EOL

{
  "agent": {
    "metrics_collection_interval": 60,
    "logfile": "/opt/aws/amazon-cloudwatch-agent/logs/amazon-cloudwatch-agent.log"
  },
  "metrics": {
    "namespace": "webapp",
    "metrics_collected": {
      "statsd": {
        "service_address": ":8125",
        "metrics_collection_interval": 60,
        "metrics_aggregation_interval": 60
      }
    }
  },
  "logs": {
    "logs_collected": {
      "files": {
        "collect_list": [
          {
            "file_path": "/var/log/myapp/myapp.log",
            "log_group_name": "webapp",
            "log_stream_name": "{instance_id}",
            "retention_in_days": 7,
            "timezone": "UTC"
          }
        ]
      }
    }
  }
}
EOL

if [ ! -f /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json ]; then
    echo "Error: CloudWatch configuration file does not exist!"
    exit 1
fi

cat /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json


# Ensure the log directory exists
sudo mkdir -p /var/log/myapp
sudo touch /var/log/myapp/myapp.log
sudo chown csye6225:csye6225 /var/log/myapp/myapp.log


sleep 5

# Start and enable CloudWatch Agent
# sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
#   -a fetch-config \
#   -m ec2 \
#   -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json \
#   -s

# Enable CloudWatch Agent service to start on boot
sudo systemctl enable amazon-cloudwatch-agent
sudo systemctl start amazon-cloudwatch-agent

# Verify CloudWatch Agent status
if ! systemctl is-active --quiet amazon-cloudwatch-agent; then
    echo "Error: CloudWatch Agent failed to start!"
    exit 1
fi

echo "Amazon CloudWatch Agent successfully installed and running!"
