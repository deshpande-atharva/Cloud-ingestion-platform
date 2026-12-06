#!/bin/bash


sudo systemctl daemon-reload
sudo systemctl restart webapp
sudo systemctl status webapp

# Restart CloudWatch agent
sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config \
  -m ec2 \
  -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json \
  -s
 
# sudo systemctl daemon-reload
# sudo systemctl enable webapp.service