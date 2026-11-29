# Devnet

Everything here runs on Solana devnet. The tokens are test tokens with no value, and prices are demo prices.

## Addresses

Treasury (public address): [`4H7CieRb7mFvq2SaNChTcVpVcdLVFtJ5Krf96Dqu7qL3`](https://explorer.solana.com/address/4H7CieRb7mFvq2SaNChTcVpVcdLVFtJ5Krf96Dqu7qL3?cluster=devnet)

Token-2022 mints with Scaled UI Amount, 8 decimals. Each address is derived from the treasury key and the ticker.

| Token | Mint |
|---|---|
| tNVDA | [`AszX3ybKPsWoDTGcweXtura9o1kELSpngD2KMB7dmADQ`](https://explorer.solana.com/address/AszX3ybKPsWoDTGcweXtura9o1kELSpngD2KMB7dmADQ?cluster=devnet) |
| tAAPL | [`3VSL7hpy7EHtZiWkKKXeim9kj1tL6an7WRnwg4HhJcHt`](https://explorer.solana.com/address/3VSL7hpy7EHtZiWkKKXeim9kj1tL6an7WRnwg4HhJcHt?cluster=devnet) |
| tSPY | [`EUh61qmfgXHvoiyNvMsYvBnbpNpWYYQsXzFoRVkUeCBw`](https://explorer.solana.com/address/EUh61qmfgXHvoiyNvMsYvBnbpNpWYYQsXzFoRVkUeCBw?cluster=devnet) |
| tTSLA | [`8fQ4sT2LuEYjq1QGpqAF3PXkokX7t2Eye9kweAf69RL7`](https://explorer.solana.com/address/8fQ4sT2LuEYjq1QGpqAF3PXkokX7t2Eye9kweAf69RL7?cluster=devnet) |
| tCOST | [`8ZymMMA7qsojkgM9KZtdSSDqrm4DvRfEMSMY5yAmhmNJ`](https://explorer.solana.com/address/8ZymMMA7qsojkgM9KZtdSSDqrm4DvRfEMSMY5yAmhmNJ?cluster=devnet) |

The [escrow program](escrow.md) is at [`eXVAv3pDTpMfobKopghfV6BQui7WKx61qcoacRvbtdB`](https://explorer.solana.com/address/eXVAv3pDTpMfobKopghfV6BQui7WKx61qcoacRvbtdB?cluster=devnet).

Payment token for wallet payments: Circle's devnet USDC, [`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`](https://explorer.solana.com/address/4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?cluster=devnet), 6 decimals.

## Setup

1. Copy `.env.example` to `.env`. Set `SOLANA_RPC_URL=https://api.devnet.solana.com` and `TREASURY_SECRET_KEY` to a devnet-only keypair (JSON byte array). Never commit or print it.
2. Fund the treasury address at [faucet.solana.com](https://faucet.solana.com). Mint setup used about 0.02 SOL.
3. Create the mints: `pnpm --filter @stoked/chain setup:mints`. Safe to rerun. `MINT_*` variables are optional because the addresses are derived.
4. In the Supabase SQL editor, run the files in `supabase/migrations/` in name order. Check first that the project holds no unrelated tables.
5. In Vercel, set these for Preview and Production, then redeploy:

   | Variable | Value |
   |---|---|
   | `SOLANA_RPC_URL` | The RPC address, starting with `https://` |
   | `TREASURY_SECRET_KEY` | The same keypair, stored as a secret |
   | `SUPABASE_URL` | The Supabase project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | The service-role key, stored as a secret |

6. Deploy. Vercel builds a preview for each pull request and deploys production when a change is merged to `main`. To deploy a preview by hand, run `vercel deploy --project stoked` from the repo root.

Escrow and wallet payments are off unless you set their variables: see [turning them on](escrow.md#turning-it-on). The live demo has wallet payments on; the [README](../README.md#try-it) shows how to try them.

To change a mint's multiplier, for example to show a dividend, run `pnpm --filter @stoked/chain multiplier tNVDA 1.002`.

## Token logos

Wallets such as Phantom read a token's name and symbol from the mint and load its image from the JSON at the mint's metadata `uri`. The JSON and 512x512 icons are in `web/public/tokens/`, served at `/tokens/<ticker>.json` and `.png`.

After those files are deployed, with `.env` set up as above (only the treasury can change the `uri`):

```sh
pnpm --filter @stoked/chain set:token-uris --ticker tNVDA   # try one first
pnpm --filter @stoked/chain set:token-uris                  # then the rest
```

- The site defaults to `https://stoked-ebon.vercel.app`. Another address can be given as the first argument, but each JSON names its image on the default site.
- Before sending anything, the script checks that every JSON it needs is reachable and matches the mint, and that its image is a PNG. `--skip-check` only works on a local validator.
- Mints that already have the right `uri` are skipped, so it is safe to rerun. It prints each mint and signature, and adds rent first if the account needs it.
- A wallet may keep showing the old blank icon for a while.

To redraw the icons: `pnpm --filter @stoked/web exec node scripts/render-token-icons.mjs` (needs Playwright's Chromium, installed as below).

## Smoke test

Creates, unwraps and claims a $10 gift on a deployment, then looks up the transfer by RPC and checks the mint, recipient and raw amount. It writes a real row and spends a little devnet SOL.

```sh
pnpm --filter @stoked/web exec playwright install chromium   # once
SMOKE_BASE_URL=https://<deployment> \
SMOKE_TREASURY_ADDRESS=4H7CieRb7mFvq2SaNChTcVpVcdLVFtJ5Krf96Dqu7qL3 \
VERCEL_OIDC_TOKEN="$(vercel project token stoked --json | jq -r .token)" \
pnpm --filter @stoked/web test:smoke
```

`VERCEL_OIDC_TOKEN` is only needed for previews, which sit behind Vercel's login.

On a deployment with wallet payments, also set `SMOKE_SENDER_SECRET` to a throwaway devnet keypair (JSON byte array) holding the payment token and some SOL. The test then pays from it, claims to a new wallet and checks both transactions.

The unpaid test is skipped when `SMOKE_SENDER_SECRET` is set. It fails with `STOKED_ESCROW=1`, because it expects the claim to debit the treasury.
