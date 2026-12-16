# ADR-019: Private non-production application access

Status: PROPOSED, 15 December 2026. Not accepted or deployed.

Related: ADR-009 and backlog A03-WEB1.

## Context

The owner supplied the platform decision prohibiting public ingress in
Innovation/Non-Production and requested a private alternative. The prepared
public HTTP API/CloudFront pattern remains blocked.

## Proposed decision

Use API Gateway REST API with PRIVATE endpoint type through an execute-api
interface VPC endpoint. Restrict API resource and endpoint policies and security
groups to approved private clients. Connect through VPC Link V2 to an internal
shared ALB and existing five API targets, preserving route ownership and excluding
Visa Simulator. AWS supports REST VPC Link V2 integration directly with an ALB.

Host React privately, potentially using a static web container behind an internal
ALB. This is frontend hosting, not a new business microservice. Review the exact
hosting/listener arrangement before implementation. No public CloudFront, S3
website, public ALB or tunnel is proposed. Use approved private DNS and HTTPS.

Preserve Cognito PKCE, backend token verification and customer/role checks.
Validate REST Cognito authorizer/access-token scopes explicitly rather than copy
HTTP API JWT configuration. Review identity-provider egress separately: private
application ingress does not make Cognito login endpoints VPC private.

Browser access requires an approved corporate network route (VPN/Direct Connect)
or an approved desktop within the connected AWS network. AWS console login does
not attach a laptop to the VPC. VPC CloudShell supports terminal checks, not a
laptop browser route.

## Preconditions and acceptance

Platform must confirm private REST API creation, interface endpoints, private UI,
internal ALB, DNS/TLS and a usable browser network path are permitted. A private
design does not prove the SCP permits creation. Do not bypass the denial using
another principal, region or public access technology.

Accept this ADR before implementation; verify regional/CDK support and prepare
reviewable reproducible definitions without public fallback. Preserve current
services, memberships and image pins. Acceptance requires endpoint restrictions,
HTTPS, private UI/PKCE, invalid/expired-token rejection, customer/role isolation,
API routing and connected browser journeys. Track progress under A03-WEB1;
payment and issuer functional acceptance remain separate gates.

The original public design requires Production and corporate approvals. This
proposal does not authorize a Production request or decommissioning. ALB-only
access is not selected; API Gateway remains required.

## Sources

- [AWS private REST APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-private-apis.html)
- [AWS private integrations and ALB support](https://docs.aws.amazon.com/apigateway/latest/developerguide/private-integration.html)
- Owner-supplied platform decision, 15 December 2026 (private correspondence not reproduced).
