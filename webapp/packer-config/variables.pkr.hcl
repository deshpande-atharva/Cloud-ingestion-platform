
// Common Variables
variable "image_name" {
  type        = string
  default     = "webapp-{{timestamp}}"
  description = "The name to use for the generated images"
}

variable "source_image" {
  type    = string
  default = "ubuntu-2004-focal-v20250213"
}
variable "image_storage_locations" {
  type    = list(string)
  default = ["us"]
}
variable "aws_instance_type" {
  type        = string
  default     = "t2.micro"
  description = "The instance type to use for building the AMI"
}

variable "project_id" {
  description = "The ID of the Google Cloud project"
  default     = "myproject-452005"
}


variable "disk_size" {
  default = 100
}

variable "image_description" {
  type    = string
  default = "Canonical, Ubuntu, 24.04 LTS Minimal, arm64 noble minimal image built on 2025-02-21"
}


variable "image_family" {
  type    = string
  default = "ubuntu-minimal-2404-lts-arm64"
}

variable "aws_ssh_username" {
  type        = string
  default     = "ubuntu"
  description = "The username to use for SSH access to the AWS instance"
}

// GCP Variables
variable "gcp_project_id" {
  type    = string
  default = "myproject-452005"
}

variable "gcp_zone" {
  type    = string
  default = "us-central1-a"
}

variable "gcp_machine_type" {
  type    = string
  default = "e2-medium"
}

variable "gcp_ssh_username" {
  type    = string
  default = "packer"
}

variable "disk_type" {
  description = "The type of disk to use"
  default     = "pd-standard"
}


variable "aws_access_key" {
  type    = string
  default = ""
}
variable "aws_secret_key" {
  type    = string
  default = ""

}

# variable "source_image_family" {
#   type    = string
#   default = "ubuntu-minimal-2404-lts-arm64"
# }

variable "MYSQL_USER" {
  default = "root"
}
variable "MYSQL_DATABASE" {
  default = "mydatabase"
}

variable "MYSQL_PASSWORD" {
  default = "Persistent@0205"
}


variable "aws_region" {
  default = "us-east-1"
}

variable "source_ami" {
  description = "Ubuntu 24.04 LTS AMI ID"
  default     = "ami-04b4f1a9cf54c11d0"
}

variable "instance_type" {
  default = "t2.micro"
}

variable "vpc_id" {
  description = "VPC ID where the instance should be launched"
  default     = "vpc-00d40bdbc518fd143"
}

variable "subnet_id" {
  description = "Subnet ID in the specified VPC"
  default     = "subnet-0e86079c02aa2d504"
}

variable "webapp_zip_path" {
  type    = string
  default = "webapp.zip"
}

variable "ami_name" {
  default = "webappAMI"
}

variable "source_image_family" {
  description = "The family of the source image to use for building the custom image"
  default     = "ubuntu-2004-focal-v20250213"
}

variable "zone" {
  description = "The zone in which to build the image"
  default     = "us-central1-a"
}


variable "ssh_username_ubuntu" {
  default = "ubuntu"
}

locals {
  ami_description = "Image for webapp"
  timestamp       = regex_replace(timestamp(), "[- TZ:]", "")
}