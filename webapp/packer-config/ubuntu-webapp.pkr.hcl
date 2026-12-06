

packer {
  required_plugins {
    amazon = {
      version = ">= 1.2.8"
      source  = "github.com/hashicorp/amazon"
    }
  }
}


source "amazon-ebs" "ubuntu" {
  region          = var.aws_region
  source_ami      = var.source_ami
  instance_type   = var.instance_type
  ssh_username    = var.ssh_username_ubuntu
  ami_name        = "${var.ami_name}-${local.timestamp}"
  ami_description = local.ami_description
  vpc_id          = var.vpc_id
  subnet_id       = var.subnet_id
  ami_users       = []

  tags = {
    Name        = "webappAMI"
    Environment = "Dev"
  }
}


build {
  sources = ["source.amazon-ebs.ubuntu"]



  provisioner "file" {
    source      = "../webapp.zip"
    destination = "/tmp/webapp.zip"
    generated   = true
  }

  provisioner "file" {
    source      = "../.env"
    destination = "/tmp/.env"
    generated   = true
  }

  provisioner "file" {
    source      = "webapp.service"
    destination = "/tmp/webapp.service"
  }


  provisioner "shell" {
    script = "setupfile.sh"
  }

  provisioner "shell" {
    script = "cloudagent.sh"
  }

  provisioner "shell" {
    script = "systemd.sh"
  }

  provisioner "shell" {
    inline = [
      "sudo chmod 644 /tmp/.env",
      "sudo mv /tmp/.env /opt/webapp/.env",
      "sudo chown ubuntu:ubuntu /opt/webapp/.env"
    ]
  }


}
