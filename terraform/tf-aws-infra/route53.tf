# resource "aws_route53_zone" "main" {
#   name = var.domain_name # Replace with the actual domain name or a variable
# }

# resource "aws_route53_record" "web_app_record" {
#   zone_id = aws_route53_zone.main.zone_id
#   name    = "dev.${var.domain_name}"
#   type    = "A"
#   alias {
#     name                   = aws_lb.web_alb.dns_name
#     zone_id                = aws_lb.web_alb.zone_id
#     evaluate_target_health = true
#   }
# }

# resource "aws_route53_record" "web_app_record_dev" {
#   zone_id = aws_route53_zone.main.zone_id
#   name    = "dev.${var.domain_name}"
#   type    = "A"
#   alias {
#     name                   = aws_lb.web_alb.dns_name
#     zone_id                = aws_lb.web_alb.zone_id
#     evaluate_target_health = true
#   }
# }

# resource "aws_route53_record" "web_app_record_demo" {
#   zone_id = aws_route53_zone.main.zone_id
#   name    = "demo.${var.domain_name}"
#   type    = "A"
#   alias {
#     name                   = aws_lb.web_alb.dns_name
#     zone_id                = aws_lb.web_alb.zone_id
#     evaluate_target_health = true
#   }
# }
# data "aws_route53_zone" "main" {
#   name = var.domain_name
# }

# resource "aws_route53_record" "web_app_record_dev" {
#   zone_id = data.aws_route53_zone.main.zone_id
#   name    = "dev.${var.domain_name}"
#   type    = "A"
#   alias {
#     name                   = aws_lb.web_alb.dns_name
#     zone_id                = aws_lb.web_alb.zone_id
#     evaluate_target_health = true
#   }
# }

# resource "aws_route53_record" "web_app_record_demo" {
#   zone_id = data.aws_route53_zone.main.zone_id
#   name    = "demo.${var.domain_name}"
#   type    = "A"
#   alias {
#     name                   = aws_lb.web_alb.dns_name
#     zone_id                = aws_lb.web_alb.zone_id
#     evaluate_target_health = true
#   }
# }

# Import the existing Route 53 hosted zone
# data "aws_route53_zone" "main" {
#   name = "atharvadeshpande.me." # The name of your domain
# }

# # Create A record for dev subdomain
# resource "aws_route53_record" "web_app_record_dev" {
#   zone_id = data.aws_route53_zone.main.zone_id # Use the zone_id of the existing hosted zone
#   name    = "dev.atharvadeshpande.me"          # The subdomain you want to create the record for
#   type    = "A"
#   alias {
#     name                   = aws_lb.web_alb.dns_name # Point to the Load Balancer
#     zone_id                = aws_lb.web_alb.zone_id
#     evaluate_target_health = true
#   }
# }

# # Create A record for demo subdomain
# resource "aws_route53_record" "web_app_record_demo" {
#   zone_id = data.aws_route53_zone.main.zone_id # Use the zone_id of the existing hosted zone
#   name    = "demo.atharvadeshpande.me"         # The subdomain you want to create the record for
#   type    = "A"
#   alias {
#     name                   = aws_lb.web_alb.dns_name # Point to the Load Balancer
#     zone_id                = aws_lb.web_alb.zone_id
#     evaluate_target_health = true
#   }
# }
# Update Route 53 DNS settings
resource "aws_route53_record" "app_record" {
  zone_id = var.route53_zone_id
  name    = "demo.${var.domain_name}"
  type    = "A"
  alias {
    evaluate_target_health = true
    name                   = aws_lb.web_alb.dns_name
    zone_id                = aws_lb.web_alb.zone_id
  }
}
