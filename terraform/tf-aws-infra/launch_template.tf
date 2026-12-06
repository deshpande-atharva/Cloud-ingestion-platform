resource "aws_launch_template" "web_server_template" {
  depends_on = [
    aws_s3_bucket.private_bucket,
    aws_security_group.application_sg,
    aws_db_instance.rds
  ]
  name          = "web-server-template"
  image_id      = var.custom_ami_id
  instance_type = var.instance_type



  vpc_security_group_ids = [aws_security_group.application_sg.id]
  iam_instance_profile {
    name = aws_iam_instance_profile.ec2_instance_profile.name
  }

  block_device_mappings {
    device_name = "/dev/xvda"
    ebs {
      volume_size           = 25
      volume_type           = "gp2"
      delete_on_termination = true
      #   kms keys for ec2
      encrypted  = true
      kms_key_id = aws_kms_key.ebs.arn
    }

  }
  monitoring {
    enabled = true
  }
  # now the db passsword will use ssm to get the db password
  user_data = base64encode(<<EOF
#!/bin/bash
DB_PASSWORD="${local.db_password}"
echo "export DB_PASSWORD=$DB_PASSWORD" >> /etc/environment
echo "export S3_BUCKET_URL=https://s3.${var.aws_region}.amazonaws.com/${aws_s3_bucket.private_bucket.id}" >> /etc/environment
echo "export DB_USER=csye6225" >> /etc/environment
echo "export DB_NAME=csye6225" >> /etc/environment
echo "export DB_HOST=${aws_db_instance.rds.address}" >> /etc/environment
echo "export ENVIRONMENT=production" >> /etc/environment
echo "export AWS_REGION=${aws_s3_bucket.private_bucket.region}" >> /etc/environment

sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config \
  -m ec2 \
  -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json \
  -s

echo "export S3_BUCKET=${aws_s3_bucket.private_bucket.id}" >> /opt/webapp/.env
echo "export S3_BUCKET_URL=https://s3.${var.aws_region}.amazonaws.com/${aws_s3_bucket.private_bucket.id}" >> /opt/webapp/.env

echo "export DB_PASSWORD=$DB_PASSWORD" >> /opt/webapp/.env
echo "export DB_USER=csye6225" >> /opt/webapp/.env
echo "export DB_NAME=csye6225" >> /opt/webapp/.env
echo "export DB_HOST=${aws_db_instance.rds.address}" >> /opt/webapp/.env
echo "export AWS_REGION=${aws_s3_bucket.private_bucket.region}" >> /opt/webapp/.env
echo "export ENVIRONMENT=production" >> /etc/environment

source /etc/environment
export $(cat /etc/environment | xargs)

echo "User data script executed successfully" >> /var/log/user_data.log
EOF
  )

  tag_specifications {
    resource_type = "instance"
    tags = {
      Name = "Web Server"
    }
  }
  # depends_on = [aws_kms_key.ebs, aws_iam_instance_profile.ec2_instance_profile, aws_kms_key.rds_kms,
  # aws_secretsmanager_secret_version.db_password_version]
}
data "aws_secretsmanager_secret_version" "db_password_secret_version" {
  depends_on = [
    aws_secretsmanager_secret_version.db_password_secret_version
  ]
  secret_id = aws_secretsmanager_secret.db_password_secret.id
}

locals {
  db_password = jsondecode(data.aws_secretsmanager_secret_version.db_password_secret_version.secret_string)["password"]
}
