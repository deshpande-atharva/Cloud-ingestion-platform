#!/bin/bash
 # Update system packages
# sudo apt update -y
# sudo apt upgrade -y

# Install MySQL 
# echo "Installing MySQL..."
# sudo apt-get install -y gnupg curl
# curl -fsSL https://repo.mysql.com/RPM-GPG-KEY-mysql-2022 | sudo gpg --dearmor -o /usr/share/keyrings/mysql-archive-keyring.gpg
# echo 'deb [signed-by=/usr/share/keyrings/mysql-archive-keyring.gpg] http://repo.mysql.com/apt/ubuntu jammy mysql-8.0' | sudo tee /etc/apt/sources.list.d/mysql.list
# sudo apt-get update
# sudo apt-get install -y mysql-server
# sudo systemctl start mysql
# sudo systemctl enable mysql

# Install unzip
# sudo apt install unzip -y

# # Move service file and unzip application
# sudo mv /tmp/webapp.service /etc/systemd/system
# sudo rm -rf /opt/webapp/*
# sudo unzip /tmp/webapp.zip -d /opt/webapp

# sudo mv /tmp/.env /opt/webapp

# # Create webapp user
# sudo groupadd -f csye6225
# sudo useradd -r -M -g csye6225 -s /usr/sbin/nologin csye6225
# sudo useradd -r -s /usr/sbin/nologin -m csye6225
# sudo chown -R csye6225:csye6225 /tmp/webapp.zip
# sudo chown -R csye6225:csye6225 /opt/webapp
# sudo chmod -R 777 /opt/webapp

# # Install Node.js instead of Python
# echo "Installing Node.js..."
# curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
# #sudo apt-get install -y nodejs
# sudo apt-get install -y nodejs

# # Verify installation
# node -v
# npm -v

# # Ensure latest npm version
# sudo npm install -g npm@latest

# sudo apt-get install -y npm
# sudo apt install npm

# echo "nodejs and npm installed"


# echo "Installing application dependencies..."
# cd /opt/webapp
# npm ci
# npm install
# npm install dotenv express mysql2 sequelize

# echo "Application dependencies installed"

# # Set up MySQL database and user for the application
# echo "Configuring MySQL for the webapp..."
# sudo mysql -e 'CREATE DATABASE IF NOT EXISTS mydatabase;'
# sudo mysql -e "CREATE USER IF NOT EXISTS 'csye6225'@'localhost' IDENTIFIED BY 'Persistent@0205';"
# sudo mysql -e "GRANT ALL PRIVILEGES ON mydatabase.* TO 'csye6225'@'localhost';"
# sudo mysql -e 'FLUSH PRIVILEGES;'

# # Run npm install in the webapp directory
# cd /opt/webapp
# sudo apt install npm
# sudo npm ci
# npm install dotenv express mysql2 sequelize


# # Enable and restart the service
# sudo systemctl daemon-reload
# sudo systemctl enable webapp
# sudo systemctl start webapp

# echo "Webapp deployment completed successfully"

# Update system packages
sudo apt update -y
sudo apt upgrade -y

# Install unzip
sudo apt install unzip -y


# Move service file and unzip application
sudo mv /tmp/webapp.service /etc/systemd/system
sudo chmod 644 /etc/systemd/system/webapp.service

sudo rm -rf /opt/webapp/*
sudo unzip /tmp/webapp.zip -d /opt/webapp

# sudo mv /tmp/.env /opt/webapp


# Create webapp user
sudo groupadd -f csye6225
# sudo useradd -r -M -g csye6225 -s /usr/sbin/nologin csye6225
# sudo useradd -r -s /usr/sbin/nologin -m csye6225
sudo useradd -r -m -g csye6225 -s /usr/sbin/nologin csye6225

sudo chown -R csye6225:csye6225 /tmp/webapp.zip
sudo chown -R csye6225:csye6225 /opt/webapp
sudo chmod -R 755 /opt/webapp

# add the owenership to /var/log file as well 
sudo mkdir -p /opt/webapp/logs
sudo chown -R csye6225:csye6225 /opt/webapp/logs
sudo chmod -R 755 /opt/webapp/logs
sudo chmod 755 /var/log/myapp

sudo mkdir -p /var/log/myapp
sudo chown -R csye6225:csye6225 /var/log/myapp
sudo chmod 755 /var/log/myapp
sudo touch /var/log/myapp/myapp.log
sudo chown csye6225:csye6225 /var/log/myapp/myapp.log
sudo chmod 644 /var/log/myapp/myapp.log

# sudo mkdir -p /var/log/myapp
# sudo touch /var/log/myapp/myapp.log
# sudo chown csye6225:csye6225 /var/log/myapp/myapp.log

# Install Node.js
echo "Installing Node.js..."
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# Verify installation
node -v
npm -v

# Ensure latest npm version
sudo npm install -g npm@latest

# sudo apt-get install -y npm
# sudo apt install npm


sudo apt-get install -y npm
sudo apt install npm

echo "Node.js and npm installed"

echo "Installing application dependencies..."
cd /opt/webapp
sudo apt install npm
sudo npm ci
npm install dotenv express mysql2 sequelize
npm ci
npm install
npm install dotenv express  sequelize

# Fetch RDS and S3 details from Terraform outputs
RDS_ENDPOINT=$(terraform output -raw rds_endpoint)
DB_USER=$(terraform output -raw db_user)
DB_PASSWORD=$(terraform output -raw db_password)
S3_BUCKET_URL=$(terraform output -raw s3_bucket_url)
RDS_PORT=$(terraform output -raw rds_port)
ENVIRONMENT=$(terraform output -raw Enivronment_for_logger)


# Set up environment variables in .env file
echo "DB_HOST=$RDS_ENDPOINT" >> /opt/webapp/.env
echo "DB_USER=$DB_USER" >> /opt/webapp/.env
echo "DB_PASSWORD=$DB_PASSWORD" >> /opt/webapp/.env
echo "S3_BUCKET_URL=$S3_BUCKET_URL" >> /opt/webapp/.env
echo "DB_PORT=$RDS_PORT" >> /opt/webapp/.env
echo "ENVIRONMENT=$ENVIRONMENT" >>/opt/webapp/.env
echo "AWS_REGION=us-east-1" >> /opt/webapp/.env


echo "Application dependencies installed"

# Set up the MySQL connection to RDS in the app
echo "Configuring MySQL for the webapp (connecting to RDS)..."
# Modify application to use the RDS database and credentials stored in .env

# Run npm install in the webapp directory
cd /opt/webapp
sudo npm ci
# npm install dotenv express mysql2 sequelize

# Enable and restart the service
# sudo chmod +x /opt/webapp/packer-config/setup.sh
# sudo /opt/webapp/packer-config/setup.sh

sudo systemctl daemon-reload
sudo systemctl enable webapp
sudo systemctl start webapp

echo "Webapp deployment completed successfully"
