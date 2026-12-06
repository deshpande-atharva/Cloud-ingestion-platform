# AWS VPC Setup with Terraform

This project automates the creation of an AWS Virtual Private Cloud (VPC) using Terraform. It provisions public and private subnets across multiple availability zones (AZs) with proper routing and networking configurations.

## Features

- **VPC Creation**: Deploys a VPC with a customizable CIDR block.
- **Subnet Configuration**: Creates 3 public and 3 private subnets, each in different AZs.
- **Internet Gateway**: Attaches an Internet Gateway for public subnet access.
- **Routing Tables**: Configures separate public and private route tables.
- **Dynamic Configuration**: Uses Terraform variables to enable reuse.

## Prerequisites

Ensure you have the following installed and configured:

- **AWS CLI** ([Installation Guide](https://docs.aws.amazon.com/cli/latest/userguide/install-cliv2.html))
  ```sh
  aws configure
