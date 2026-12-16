# Optional AWS issuer runtime configuration

This describes the unpublished A03-I1 runtime adapter, not a deployment command.
It does not provision Besu, wallets, secrets, KMS keys or a token. Keep all issuer
features disabled in the existing AWS deployment until prerequisites and managed
validation pass. Burning/redemption remains excluded.

The existing services CDK entry point accepts an ignored issuerConfig JSON file.
It also requires the existing validated membershipConfig and both explicit
cluster confirmations. The issuer state defaults to observer. Observer disables
workers and submission; processing enables workers but not transaction submission;
mint-enabled additionally requires issuerMintConfirmation equal to the exact
lowercase issuer contract address. Processing is not a read-only mode: enabled
workers can progress simulated screening, bookkeeping and other issuance phases.
The observer application API can still accept authorized requests; disabling
workers is not a replacement for authorization or a read-only API.

The exact input keys are:

| Key | Required contents |
| --- | --- |
| customerId / customerActor | Recorded customer and subject UUIDs; actor must receive ISSUER_CUSTOMER explicitly. |
| issuerMemberships | Additions for recorded same-customer subjects only: exactly one ISSUER_OPERATOR and at least two independent ISSUER_APPROVER subjects. No ISSUER_ADMIN. Preserve the baseline payment-role map. |
| legacyPaymentSigner | Reviewed nonzero public address of the existing payment signer; must differ from issuer minter. Never provide a private key. |
| identity | chainId 20261125, genesisHash, distinct contract/minter/customerWallet, and deployed contract codeHash. Confirm these against retained chain evidence. |
| policy | Exact decimal-string maximumOperationUsd/maximumOutstandingUsd, policyVersion, positive integer-string maximumGasWei, explicit simulatedScreeningResult (APPROVED, REJECTED or UNAVAILABLE). This is labelled simulation, not live screening. |
| signer | Full keystoreSecretArn and passwordSecretArn beneath stablecoins/testing/issuer/minter, plus the exact us-west-2/account KMS key ARN. Secret contents are not deployment inputs. |
| rpc | Private url in 10.1.0.0/16 or stablecoins-testing.internal, dedicated securityGroupId and four distinct validator addresses. HTTP port8545 or HTTPS443/8545 only; no URL credentials/query. |

Only blockchain-service receives the two secret references and RPC/validator
settings. Its task role receives exact GetSecretValue access and KMS Decrypt
restricted to Secrets Manager and the two secret encryption contexts. Other
issuer service owners receive policy, identity and memberships; Visa receives
only the baseline payment configuration. The dedicated RPC security group is
allowed from the blockchain service group only on the selected port. The actual
KMS key policy, secret encryption keys and existing network rules require review;
these CDK statements do not establish effective permissions or network reachability.

The AWS runtime requires aws-dev without local/aws/prod/production profiles,
AWS_PRIVATE_DEMO, the expected account/region and SECRETS_MANAGER_KEYSTORE. It
rejects local keystore/password files and payment-signer reuse. Keystore/password
are read lazily from Secrets Manager when signing is needed; observer setup does
not unlock keys. Encrypted V3 keystore and exact password values are separate
secrets. Decryption failures return sanitized errors without credential-bearing
causes. No key generation, privileged contract role grant or mint occurs through
configuration validation alone.

Preserve existing runtime image pins and memberships on future deployments.
The PRIVATE API design remains proposed ADR-019 pending acceptance and platform
approval; the prepared public HTTP API must not be deployed as a shortcut.
See AWS-MINTING-ACCEPTANCE.md for issuance evidence and the central backlog
I03/I04/A03-I1 for remaining implementation and acceptance. A successful synth
or unit test does not establish a confirmed mint or reserve backing.
