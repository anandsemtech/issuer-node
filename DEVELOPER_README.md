Below is the **Developer Guide – Phase 2: Issuer Node + UI Setup (ADI Testnet Integration)**

You can copy this into:

```
docs/PHASE_2_ISSUER_SETUP.md
```

---

# PHASE 2 – Issuer Node + UI Setup (ADI Testnet Integration)

This document summarizes all corrections, fixes, configuration adjustments, and debugging steps performed while integrating:

* Privado / PolygonID Issuer Node
* Issuer UI (Docker)
* ADI Testnet (customBlockchain)
* Resolver configuration
* LocalStorage KMS
* Docker orchestration

This guide includes every issue encountered and how it was resolved.

---

# 1️⃣ Architecture Overview

We are running the following services via Docker:

| Service           | Port | Purpose                                        |
| ----------------- | ---- | ---------------------------------------------- |
| API               | 3001 | Issuer Node backend                            |
| UI                | 8088 | Issuer management UI (nginx + static frontend) |
| Postgres          | 5432 | Issuer DB                                      |
| Redis             | 6379 | Cache                                          |
| Pending Publisher | 3005 | State publishing worker                        |
| Notifications     | 3004 | Notification service                           |

Network name:

```
issuer-network
```

---

# 2️⃣ Critical Configuration Files

## Root-level Files Required

```
.env-issuer
.env-ui
resolvers_settings.yaml
payment_settings.yaml
localstoragekeys/   (directory)
```

---

# 3️⃣ .env-issuer (Final Stable Configuration)

⚠️ Important: We are using **localstorage KMS**, not Vault.

```env
# ------------------------------
# BASIC
# ------------------------------
ISSUER_SERVER_URL=http://localhost:3001
ISSUER_SERVER_PORT=3001
ISSUER_ENVIRONMENT=local
ISSUER_LOG_LEVEL=-4
ISSUER_LOG_MODE=2

ISSUER_ISSUER_NAME=ADI Test Issuer
ISSUER_ISSUER_LOGO=

# ------------------------------
# DATABASE
# ------------------------------
ISSUER_DATABASE_URL=postgres://polygonid:polygonid@postgres:5432/platformid?sslmode=disable

# ------------------------------
# API AUTH
# ------------------------------
ISSUER_API_AUTH_USER=admin
ISSUER_API_AUTH_PASSWORD=admin

# ------------------------------
# IPFS
# ------------------------------
ISSUER_IPFS_GATEWAY_URL=https://ipfs.io

# ------------------------------
# STATE PUBLISHING
# ------------------------------
ISSUER_PUBLISH_KEY_PATH=pbkey
ISSUER_ETHEREUM_TRANSFER_ACCOUNT_KEY_PATH=pbkey
ISSUER_ONCHAIN_PUBLISH_STATE_FREQUENCY=1m
ISSUER_ONCHAIN_CHECK_STATUS_FREQUENCY=1m

# ------------------------------
# KMS (LOCAL STORAGE ONLY)
# ------------------------------
ISSUER_KMS_BJJ_PROVIDER=localstorage
ISSUER_KMS_ETH_PROVIDER=localstorage
ISSUER_KMS_SOL_PROVIDER=localstorage
ISSUER_KMS_PROVIDER_LOCAL_STORAGE_FILE_PATH=./localstoragekeys

# ⚠️ MUST enable userpass if vault vars exist
ISSUER_VAULT_USERPASS_AUTH_ENABLED=true

# ------------------------------
# CACHE
# ------------------------------
ISSUER_CACHE_PROVIDER=redis
ISSUER_CACHE_URL=redis://@redis:6379/1

# ------------------------------
# CIRCUITS
# ------------------------------
ISSUER_PROVER_TIMEOUT=600s
ISSUER_CIRCUIT_PATH=./pkg/credentials/circuits

# ------------------------------
# RESOLVER CONFIG
# ------------------------------
ISSUER_RESOLVER_PATH=/resolvers_settings.yaml
ISSUER_RESOLVER_FILE=

# ------------------------------
# PAYMENTS
# ------------------------------
ISSUER_PAYMENTS_SETTINGS_PATH=./payment_settings.yaml

# ------------------------------
# OPTIONAL
# ------------------------------
ISSUER_MEDIA_TYPE_MANAGER_ENABLED=true
ISSUER_SCHEMA_CACHE=false
ISSUER_UNIVERSAL_LINKS_BASE_URL=https://wallet.privado.id
```

---

# 4️⃣ .env-ui (Final Working Version)

The UI build required both:

* ISSUER_UI_* (nginx auth + legacy config)
* VITE_* (runtime validation inside UI)

Final working config:

```env
ISSUER_UI_AUTH_USERNAME=admin
ISSUER_UI_AUTH_PASSWORD=admin

VITE_API_URL=http://localhost:3001
VITE_API_USERNAME=admin
VITE_API_PASSWORD=admin
VITE_IPFS_GATEWAY_URL=https://ipfs.io
VITE_ISSUER_NAME=ADI Test Issuer

ISSUER_UI_IPFS_GATEWAY_URL=https://ipfs-proxy-cache.privado.id
ISSUER_UI_SCHEMA_EXPLORER_AND_BUILDER_URL=https://tools.privado.id
ISSUER_UI_DISPLAY_METHOD_BUILDER_URL=https://display-method-dev.privado.id
ISSUER_UI_INSECURE=false
ISSUER_UI_BASE_URL=/
ISSUER_UI_PAYMENT_PAGES_ENABLED=false
```

---

# 5️⃣ .htpasswd / 403 Forbidden Fix

## Problem

UI returned:

```
403 Forbidden
open() "/etc/nginx/.htpasswd" failed
```

## Cause

nginx config expects `/etc/nginx/.htpasswd`, but it is only generated when:

```
ISSUER_UI_AUTH_USERNAME
ISSUER_UI_AUTH_PASSWORD
```

are provided.

## Fix

Add those to `.env-ui` and recreate container:

```bash
docker compose -p issuer --env-file ./.env-issuer \
  -f infrastructure/local/docker-compose.yml \
  up -d --force-recreate ui
```

Verify:

```bash
docker exec -it issuer-ui-1 ls -la /etc/nginx/.htpasswd
```

---

# 6️⃣ resolvers_settings.yaml (Final Working Version)

⚠️ The most sensitive part of the setup.

Important lessons:

* networkFlag MUST be unique
* Cannot reuse 0x0113 if already registered
* Must follow sample structure exactly
* Avoid type mismatch (string vs int errors)

Final working version:

```yaml
privado:
  main:
    contractAddress: "0x3C9acB2205Aa72A05F6D77d708b5Cf85FCa3a896"
    networkURL: "https://rpc-mainnet.privado.id"
    defaultGasLimit: 600000
    confirmationTimeout: "10s"
    confirmationBlockCount: 5
    receiptTimeout: "600s"
    minGasPrice: 0
    maxGasPrice: 1000000
    rpcResponseTimeout: "5s"
    waitReceiptCycleTime: "30s"
    waitBlockCycleTime: "30s"
    gasLess: false
    rhsSettings:
      mode: "None"
      contractAddress: "0x7dF78ED37d0B39Ffb6d4D527Bb1865Bf85B60f81"
      rhsUrl: "https://rhs-staging.polygonid.me"
      chainID: 21000
      publishingKey: "pbkey"

customBlockchain:
  adiTestnet:
    contractAddress: "0x60d87F9f91Ab8E4380FDABc1618272589920B51D"
    networkURL: "https://rpc.ab.testnet.adifoundation.ai"
    chainID: 99999
    networkFlag: 40961
    method: "iden3"
    defaultGasLimit: 600000
    confirmationTimeout: "10s"
    confirmationBlockCount: 5
    receiptTimeout: "600s"
    minGasPrice: 0
    maxGasPrice: 1000000
    rpcResponseTimeout: "5s"
    waitReceiptCycleTime: "30s"
    waitBlockCycleTime: "30s"
    gasLess: false
    rhsSettings:
      mode: "None"
      contractAddress: "0x0000000000000000000000000000000000000000"
      rhsUrl: "https://rhs-staging.polygonid.me"
      chainID: 99999
      publishingKey: "pbkey"
```

---

# 7️⃣ networkFlag Issue Explained

Error encountered:

```
DID network flag 10011 is already registered
```

Cause:

* networkFlag (0x0113 → 275 decimal → binary 10011)
* Already used by another iden3 network

Solution:

* Use a unique unused integer (e.g., 40961)

---

# 8️⃣ Docker Commands – Correct Sequence

## Clean everything

```bash
docker compose -p issuer -f infrastructure/local/docker-compose.yml down --remove-orphans
```

---

## Start infra

```bash
docker compose -p issuer \
  -f infrastructure/local/docker-compose-infra.yml \
  up -d redis postgres
```

---

## Start API

```bash
docker compose -p issuer --env-file ./.env-issuer \
  -f infrastructure/local/docker-compose.yml \
  up -d --force-recreate api
```

Verify:

```bash
docker logs -f issuer-api-1
```

Expected:

```
custom DID method registered
server started port=3001
```

---

## Start UI

```bash
docker compose -p issuer --env-file ./.env-issuer \
  -f infrastructure/local/docker-compose.yml \
  up -d --force-recreate ui
```

Access:

```
http://localhost:8088
```

Login:

```
admin / admin
```

---

# 9️⃣ Common Errors & Fixes

| Error                               | Cause                   | Fix                            |
| ----------------------------------- | ----------------------- | ------------------------------ |
| 403 Forbidden                       | .htpasswd missing       | Add ISSUER_UI_AUTH vars        |
| VITE_* validation error             | Missing runtime vars    | Add VITE_* in .env-ui          |
| failed to parse resolver settings   | YAML structure mismatch | Match sample exactly           |
| DID network flag already registered | Duplicate networkFlag   | Use new unique integer         |
| dial tcp postgres no such host      | infra not started       | Start postgres container       |
| vault token must be provided        | Vault config active     | Enable localstorage + userpass |

---

# 🔟 Final Working State

* API running on 3001
* UI running on 8088
* ADI Testnet custom DID registered
* LocalStorage KMS active
* Multi-chain resolver active
* Database migrated
* nginx auth working
* No infra modifications required

---

# Phase 2 Status: ✅ COMPLETE

Next logical phase:

* Credential schema creation
* ADI DID issuance test
* On-chain state publishing validation
* Cross-chain verification testing

