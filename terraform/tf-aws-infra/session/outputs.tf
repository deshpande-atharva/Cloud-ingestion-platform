output "alb_dns" {
  description = "DNS name of the Application Load Balancer"
  value       = aws_lb.web.dns_name
}

output "rds_endpoint" {
  description = "RDS MySQL endpoint (host:port)"
  value       = aws_db_instance.mysql.endpoint
}

output "asg_name" {
  description = "Name of the Auto Scaling Group"
  value       = aws_autoscaling_group.web.name
}

output "app_url" {
  description = "Application URL"
  value       = "https://${var.environment}.${var.domain_name}"
}

output "lb_security_group_id" {
  description = "Security group ID of the load balancer"
  value       = aws_security_group.lb.id
}

output "app_security_group_id" {
  description = "Security group ID of the application instances"
  value       = aws_security_group.app.id
}

output "rds_security_group_id" {
  description = "Security group ID of the RDS instance"
  value       = aws_security_group.rds.id
}
