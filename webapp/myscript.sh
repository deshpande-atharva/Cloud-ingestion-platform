#!/bin/bash


# Check if the required arguments for database username and password are provided
if [ -z "$1" ] || [ -z "$2" ]; then
    echo "Usage: $0 <DB_USER> <DB_PASSWORD>"
    exit 1
fi
# Variables
DB_NAME="mydatabase"
DB_USER="$1"
DB_PASSWORD="$2"
DB_HOST="localhost"
DB_GROUP="csye6225group"
APP_DIR="/opt/csye6225"
LOCAL_ZIP_NAME="atharva_deshpande_002343149_01.zip"  # Name of your zip file
ZIP_FILE="/tmp/$LOCAL_ZIP_NAME"  # Now points to /tmp directory



# Create /tmp directory if it doesn't exist
echo "Checking/Creating /tmp directory..."
sudo mkdir -p /tmp
sudo chmod 1777 /tmp  # Set standard tmp directory permissions

# Update the system
echo "Updating system packages..."
sudo apt update -y && sudo apt upgrade -y

# Install MySQL Server
echo "Installing MySQL Server..."
sudo apt install mysql-server -y

# Install Node.js and npm
echo "Installing Node.js and npm..."
sudo apt install nodejs npm -y

# Start MySQL service
echo "Starting MySQL service..."
sudo systemctl start mysql
sudo systemctl enable mysql

# Create Linux group
echo "Creating Linux group $DB_GROUP..."
sudo groupadd -f $DB_GROUP

# Create Linux user and add to group
echo "Creating Linux user $DB_USER and adding to group $DB_GROUP..."
sudo useradd -m -g $DB_GROUP -s /bin/bash $DB_USER || echo "User already exists"

# Create the database
echo "Creating the database $DB_NAME..."
sudo mysql -e "CREATE DATABASE IF NOT EXISTS $DB_NAME;"

# Create MySQL user and grant privileges to the group
echo "Creating MySQL user $DB_USER and granting privileges to group $DB_GROUP..."
sudo mysql -e "CREATE USER IF NOT EXISTS '$DB_USER'@'$DB_HOST' IDENTIFIED BY '$DB_PASSWORD';"
sudo mysql -e "GRANT ALL PRIVILEGES ON $DB_NAME.* TO '$DB_USER'@'$DB_HOST';"
sudo mysql -e "FLUSH PRIVILEGES;"

# Set ownership of the application directory
echo "Setting ownership of $APP_DIR directory..."
sudo mkdir -p $APP_DIR
sudo chown -R $DB_USER:$DB_GROUP $APP_DIR
sudo chmod -R 755 $APP_DIR

echo "Installing unzip..."
sudo apt install unzip -y

# Handle zip file from /tmp
echo "Checking for zip file in /tmp..."
if [ -f "$ZIP_FILE" ]; then
    echo "Unzipping application from /tmp..."
    sudo mkdir "$APP_DIR"
    sudo unzip -o "$ZIP_FILE" -d "$APP_DIR/"
    echo "Cleaning up zip file..."
    sudo rm -f "$ZIP_FILE"  # Remove the zip after extraction
else
    echo "Error: Zip file not found in /tmp. Attempting to copy from local machine..."
    scp -i ~/.ssh/do "C:\Users\athar\OneDrive\Desktop\atharva_deshpande_002343149_01.zip" root@167.172.137.198:/tmp/
    if [ -f "$ZIP_FILE" ]; then
        echo "File successfully copied. Unzipping application..."
        sudo unzip -o "$ZIP_FILE" -d "$APP_DIR/"
        echo "Cleaning up zip file..."
        sudo rm -f "$ZIP_FILE"  # Remove the zip after extraction
    else
        echo "Error: Failed to copy zip file to /tmp"
        echo "Please ensure the file exists at: C:\Users\athar\OneDrive\Desktop\atharva_deshpande_002343149_01.zip"
        echo "And that you have the correct permissions to access it."
    exit 1
    fi
fi

# Set permissions for the unzipped files
echo "Setting file permissions..."
sudo chown -R $DB_USER:$DB_GROUP $APP_DIR
sudo chmod -R 755 $APP_DIR

# Install application dependencies
# echo "Installing application dependencies..."
# cd $APP_DIR
# sudo -u $DB_USER npm install

# Finish
echo "Setup completed successfully!"
