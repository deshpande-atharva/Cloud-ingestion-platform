resource "aws_db_subnet_group" "private_db_subnet_group" {
  name       = "private-db-subnet-group"
  subnet_ids = [aws_subnet.private[0].id, aws_subnet.private[1].id] # Reference your private subnets here

  tags = {
    Name = "Private DB Subnet Group"
  }
}

resource "aws_security_group" "rds_sg" {
  name        = "rds-security-group"
  description = "Allow EC2 to connect to RDS"
  vpc_id      = aws_vpc.main.id

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }



  ingress {
    description     = "Allow MySQL traffic from EC2 instances"
    from_port       = 3306
    to_port         = 3306
    protocol        = "tcp"
    security_groups = [aws_security_group.application_sg.id]


  }
}

# resource "random_password" "db_password" {
#   length  = 16
#   special = false
# }


resource "aws_db_instance" "rds" {
  identifier             = "csye6225"
  engine                 = "mysql"
  instance_class         = "db.t3.micro" # Cheapest instance class
  allocated_storage      = 20
  db_name                = "csye6225"
  username               = "csye6225"
  password               = random_password.db_password.result
  db_subnet_group_name   = aws_db_subnet_group.private_db_subnet_group.name
  vpc_security_group_ids = [aws_security_group.rds_sg.id]
  multi_az               = false
  publicly_accessible    = false
  skip_final_snapshot    = true
  parameter_group_name   = aws_db_parameter_group.rds_param_group.name
  storage_encrypted      = true
  kms_key_id             = aws_kms_key.rds_kms.arn
  tags = {
    Name = "csye6225-rds"
  }
}

# /parameter group of rds
resource "aws_db_parameter_group" "rds_param_group" {
  name        = "custom-mysql-param-group"
  family      = "mysql8.0" # Match your MySQL engine version
  description = "Custom parameter group for MySQL RDS instance"
}
