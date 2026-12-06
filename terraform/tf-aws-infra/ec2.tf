# resource "aws_instance" "web_server" {
#   ami           = var.custom_ami_id
#   instance_type = var.instance_type

#   vpc_security_group_ids = [
#     aws_security_group.application_sg.id
#   ]

#   subnet_id = aws_subnet.public[0].id # Launch in the first public subnet

#   # Attach IAM Role to EC2 Instance
#   iam_instance_profile = aws_iam_instance_profile.ec2_instance_profile.name

#   root_block_device {
#     volume_size           = 25
#     volume_type           = "gp2"
#     delete_on_termination = true
#   }

#   # Pass S3 and rds details to the instance via user_data
#   user_data = <<EOF
# #!/bin/bash
# echo "export S3_BUCKET=${aws_s3_bucket.private_bucket.id}" >> /etc/environment
# echo "export S3_BUCKET_URL=https://s3.${var.aws_region}.amazonaws.com/${aws_s3_bucket.private_bucket.id}" >> /etc/environment
# echo "export DB_USER=csye6225" >> /etc/environment
# echo "export DB_PASSWORD=${random_password.db_password.result}" >> /etc/environment
# echo "export DB_NAME=csye6225" >> /etc/environment
# echo "export DB_HOST=${aws_db_instance.rds.address}" >> /etc/environment
# echo "export ENVIRONMENT=production" >> /etc/environment

# echo "export AWS_REGION=${aws_s3_bucket.private_bucket.region}" >> /etc/environment

# sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
#   -a fetch-config \
#   -m ec2 \
#   -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json \
#   -s

# # check if we can directly pass the env variables to env

# echo "export S3_BUCKET=${aws_s3_bucket.private_bucket.id}" >> /opt/webapp/.env
# echo "export S3_BUCKET_URL=https://s3.${var.aws_region}.amazonaws.com/${aws_s3_bucket.private_bucket.id}" >> /opt/webapp/.env
# echo "export DB_USER=csye6225" >> /opt/webapp/.env
# echo "export DB_PASSWORD=${random_password.db_password.result}" >> /opt/webapp/.env
# echo "export DB_NAME=csye6225" >> /opt/webapp/.env
# echo "export DB_HOST=${aws_db_instance.rds.address}" >> /opt/webapp/.env
# echo "export AWS_REGION=${aws_s3_bucket.private_bucket.region}" >> /opt/webapp/.env
# echo "export ENVIRONMENT=production" >> /etc/environment


# source /etc/environment
# export $(cat /etc/environment | xargs)

# # Log output to check if script ran correctly
# echo "User data script executed successfully" >> /var/log/user_data.log
# EOF
#   tags = {
#     Name = "Web Server"
#   }
# }



