# Deployment Options Comparison

**Prepared:** 18 December 2026  
**Workload:** PayLink's API, notifications worker, web app, PostgreSQL, RabbitMQ, and mock billers. This is an options comparison, not a claim that either cloud deployment has been provisioned.

**Scope note:** The local option below means Compose on a team laptop. The repository's current GitHub deployment workflow is a separate, manually triggered run on a temporary hosted runner; it is not the required persistent `main` deployment.

## Cost, scaling, and risk

| Option | Cost model | Scaling | Main risks |
|---|---|---|---|
| Local Docker Compose on a team laptop | No new cloud compute charge if the laptop is already owned; electricity, internet, and the laptop's opportunity cost remain. | One machine; mostly vertical/manual scaling. | Laptop/network outage, limited capacity, manual backup and access control, no high availability. Best for the course demo and reproducible development. |
| One Linux VM (example: Amazon EC2) | Instance-hours plus disk, public IPv4, data transfer, backups, and monitoring. The total depends on region and selected instance. The [AWS On-Demand pricing page](https://aws.amazon.com/ec2/pricing/on-demand/) and [AWS Pricing Calculator](https://calculator.aws/) should be used with the chosen region and size before quoting a monthly total. | Vertical resize is simple; horizontal scaling needs additional instances, load balancing, and deployment coordination. | Team owns OS patching, Docker/Compose, database and broker operations, backups, firewall, and recovery. A single VM is a single point of failure. Lowest-complexity cloud option for a small, steady demo stack. |
| Managed containers (example: Amazon ECS with AWS Fargate) | Compute is billed for requested vCPU, memory, and storage while tasks run; load balancer, networking/public IPv4, logs, data transfer, and managed database/broker are additional. | API and worker can scale independently; service health and task replacement are managed by the platform. | More IAM, networking, task-definition, and observability configuration. Managed dependencies increase the total bill; careless autoscaling can also increase spend. |

## Illustrative Fargate compute estimate

For comparison only, assume 730 hours/month in US East (N. Virginia), Linux/x86, one API task at 1 vCPU/2 GB, and one notifications-worker task at 0.25 vCPU/0.5 GB. At the rates shown in the [AWS Fargate pricing page](https://aws.amazon.com/fargate/pricing/) when checked for this report:

- API task: approximately **$36.04/month** for vCPU and memory.
- Worker task: approximately **$9.01/month** for vCPU and memory.
- Combined application compute: approximately **$45.05/month**.

This is **not the full PayLink bill**. It excludes PostgreSQL, RabbitMQ, persistent storage, load balancing, NAT/public IPv4, CloudWatch, transfer, taxes, and support. Fargate charges depend on requested vCPU, memory, OS, architecture, and storage, and are rounded to the nearest second; actual prices vary by region and configuration. Use the [AWS Pricing Calculator](https://calculator.aws/) for a complete estimate. See also [Fargate pricing details](https://aws.amazon.com/fargate/pricing/) and [EC2 pricing](https://aws.amazon.com/ec2/pricing/on-demand/).

For the VM option, use the same workload and account for whether PostgreSQL/RabbitMQ run on the VM or use managed services. A VM can be cheaper for a continuously running low-load demo, but it transfers more operational and availability responsibility to the team. The compute-only Fargate estimate is not directly comparable to a VM that also hosts the database and broker.

## Recommendation

Use the existing Compose setup for development, grading, and the recorded demo: it starts the full stack with one command and avoids cloud-service setup. For an inexpensive always-on staging environment, a VM is simpler if the team accepts single-host risk and owns backups and patching. For production-like independent scaling and task replacement, ECS/Fargate is the stronger fit, provided the team budgets for managed data services and configures health checks, secrets, network access, and alerts.

Sources: [README quick start](../README.md), [AWS EC2 On-Demand pricing](https://aws.amazon.com/ec2/pricing/on-demand/), [AWS Fargate pricing](https://aws.amazon.com/fargate/pricing/), and [AWS Pricing Calculator](https://calculator.aws/). Cloud figures are illustrative compute-only estimates, not complete monthly totals; no cloud environment has been provisioned for this project.
