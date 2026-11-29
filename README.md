# Stoked

**Stock gifts that live in the conversation.** Send a friend $10 of Nvidia. They unwrap it, and test tokens representing the stock land in their wallet.

**Live demo:** https://stoked-ebon.vercel.app

Everything runs on Solana **devnet**. The stock tokens and the USDC are test tokens with no monetary value, and stock prices are fixed demo prices.

## Try it

The live demo has wallet payments on. Sending takes [Phantom](https://phantom.com) with devnet funds; receiving needs no funds.

1. In Phantom's Developer Settings, turn on Testnet Mode with Solana set to Devnet.
2. Get at least 0.01 devnet SOL from [faucet.solana.com](https://faucet.solana.com) and devnet USDC from [faucet.circle.com](https://faucet.circle.com). A $10 gift costs 10 USDC.
3. Open the live demo in a browser with Phantom, or on a phone with the Phantom app. On iPhone, use your default browser: Phantom returns there.
4. Fill in the gift, connect Phantom and approve the payment.
5. Send the private link, or follow **Open it as …** to play the recipient. Tap the box, then claim to Phantom or choose **Create a wallet here instead**. If Phantom is already connected, choose **Use a different wallet** to get that option.

When approving, Phantom may warn "This domain is new", and it lists devnet USDC as an unknown token.

## Runs on the live demo

Both on November 29, 2026 (UTC). In each, one transaction paid 10 USDC and locked the test stock tokens in escrow, and a second released them to the recipient.

| Run | Transactions |
|---|---|
| By hand on an iPhone, with Safari and the Phantom app: a $10 tSPY gift, shared in iMessage, unwrapped and claimed to the wallet that paid. Phantom then showed the token with its icon. | [Payment](https://explorer.solana.com/tx/2ZrFYGXmnGHnheULAJRWh8gCwMVg2co5gXYb9nZZZyvmRtHu9LqmhP6JSmJ1bmzEA2YgYN136YX2zM7rVi9HX446?cluster=devnet), [claim](https://explorer.solana.com/tx/g9f4uRHhbiLroZNVnJDvYWEBpY57jroq4GAnmCvS3aeQb8LQaJsG3dXXg8mL9juAA3gMN8reFUqhGJMsys59PUJ?cluster=devnet) |
| Automated, with a simulated Phantom and real devnet transactions: a $10 tNVDA gift, claimed to a second wallet. | [Payment](https://explorer.solana.com/tx/3FsGPzc18fpQR6BZxXoo8YxsVk4VdQDGcacricDmKkfUPMj1AE9BKJSZwaoWUSMT1NVBAGcXDQBtn2ogVJyWEGkK?cluster=devnet), [claim](https://explorer.solana.com/tx/oNe9N3sr6HZUywYp8nZnzKufU1YwkmmiyevnJmFo94VQ2hKwVMNibaq231REjgpsre5dNmZf6SC2ETTdeQoyYG4?cluster=devnet) |

## How it works

1. **Send.** Pick a stock (NVDA, AAPL, SPY, TSLA or COST), an amount ($10, $25 or $50), a note and an opening time. Approve one Phantom transaction that pays in USDC and locks the stock tokens in escrow: both happen or neither does.
2. **Share.** Send the private link. Its preview doesn't reveal the contents.
3. **Unwrap.** The link opens on the wrapped box. One tap unwraps it, with confetti.
4. **Claim.** The tokens go to the recipient's Phantom wallet, or to a wallet made in their browser with a non-exportable private key. The server pays the claim fee, and the sender sees the gift's status update.

On a phone browser, the page opens the Phantom app to connect and to approve, then comes back.

To prevent double payment, each claim's transaction signature is stored before sending and checked before any retry.

Wallet payments are a configuration flag (`STOKED_PAYMENT_MINT`; `GET /api/config` shows a deployment's setting). With it and `STOKED_ESCROW` both unset, sending needs no wallet, the server's treasury funds each gift, and the recipient claims to a browser wallet and can first swap to a different stock.

## Architecture

| Part | Choice | Code |
|---|---|---|
| Web app | Next.js and TypeScript on Vercel | [`web/app`](web/app), [`web/components`](web/components) |
| Gift API and claims | Next.js route handlers | [`service.ts`](web/lib/server/service.ts) |
| Payment check | The server co-signs only if the signed transaction keeps the instructions it built, adding at most compute-budget and Lighthouse ones that don't name the treasury | [`paid.ts`](packages/chain/escrow/paid.ts) |
| Phantom on phones | Encrypted deeplinks | [`phantom-link.ts`](web/lib/client/phantom-link.ts) |
| Data | Supabase Postgres, accessible only to the server | [`supabase/migrations`](supabase/migrations) |
| Tokens | Solana Token-2022 mints with Scaled UI Amount, which can represent dividends and splits | [`packages/chain/src`](packages/chain/src) |
| Escrow | Anchor program | [`programs/escrow`](programs/escrow) |

A server-held treasury issues the stock tokens, receives payments and pays claim fees.

### Escrow

The [escrow program](docs/escrow.md) locks each gift's tokens in its own vault. It releases them once, between the opening time and expiry; after that, only the sender can refund them. It is deployed to devnet and tested with LiteSVM and a local validator. It is not trustless: the server creates each claim token and signs every claim, and the program is upgradeable.

## Devnet addresses

| Account | Address |
|---|---|
| Escrow program | [`eXVAv3pDTpMfobKopghfV6BQui7WKx61qcoacRvbtdB`](https://explorer.solana.com/address/eXVAv3pDTpMfobKopghfV6BQui7WKx61qcoacRvbtdB?cluster=devnet) |
| Treasury | [`4H7CieRb7mFvq2SaNChTcVpVcdLVFtJ5Krf96Dqu7qL3`](https://explorer.solana.com/address/4H7CieRb7mFvq2SaNChTcVpVcdLVFtJ5Krf96Dqu7qL3?cluster=devnet) |
| Circle devnet USDC | [`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`](https://explorer.solana.com/address/4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?cluster=devnet) |

Stock token mint addresses and setup steps are in [docs/devnet.md](docs/devnet.md).

## Development

Requires Node 22 or later and pnpm. Browser tests also need the Solana CLI and Playwright's Chromium; escrow tests also need Rust.

```sh
pnpm install
pnpm lint && pnpm typecheck && pnpm test   # CI runs these and a build
pnpm --filter @stoked/web exec playwright install chromium
pnpm test:e2e      # not run in CI
pnpm test:escrow   # not run in CI
```

## Limitations

- Devnet only. The test tokens are not securities.
- Prices are demo values, not market data, and the app doesn't label them as such.
- The real Phantom app has been run through one flow: iPhone, Safari, claiming to the paying wallet. Not yet verified: Android, the desktop extension, claiming to a different wallet with the real app, and the in-browser wallet on a real phone.
- Swap is off for wallet-paid gifts, so the live demo doesn't offer it.
- A wallet-paid gift expires 30 days after its creation or opening time, whichever is later. The app can't refund an unclaimed one, and the payment isn't returned.
- Anyone with a gift's link can claim it.
- The app hides what's in a wrapped gift, but the stock and amount are public on chain.
- A browser wallet exists only in that browser. Clearing site data loses it.
- The escrow program has not been audited.
- A real-money version would need eligibility checks and legal review. Tokenized US stocks such as xStocks are offered only to eligible people outside the US.

## Documentation

- [Architecture](docs/build-plan.md): data, API and claim protocol
- [Escrow](docs/escrow.md): program design, threat model and deployment
- [Devnet](docs/devnet.md): addresses, setup and verification

## Hackathon disclosure

Dev3pack (November 27–29, 2026) allows earlier work and asks teams to disclose it. We found no published start time, so the line is drawn at a commit.

**Before:** everything up to and including the merge of pull request [#9](https://github.com/brockbenton/stoked/pull/9):

- Concept, mockups and build plan ([#1](https://github.com/brockbenton/stoked/pull/1))
- Workspace, shared contracts, database schema and CI ([#2](https://github.com/brockbenton/stoked/pull/2))
- Token-2022 mints and claim transfer ([#3](https://github.com/brockbenton/stoked/pull/3))
- Web app, API, browser wallet and tests ([#4](https://github.com/brockbenton/stoked/pull/4)–[#6](https://github.com/brockbenton/stoked/pull/6))
- Devnet deployment and interface refinements ([#7](https://github.com/brockbenton/stoked/pull/7)–[#9](https://github.com/brockbenton/stoked/pull/9))

**During** (dates are merge or transaction dates, UTC):

- November 27: escrow program, TypeScript client, API support behind a feature flag, and design document ([#10](https://github.com/brockbenton/stoked/pull/10))
- November 27: escrow program deployed to devnet ([transaction](https://explorer.solana.com/tx/9NJ8pxkGDWrwDDtsMVa1sEEfdjyqfZXG1ykUTofZUPXMS6zLST9SsSvZitMfwusKEKP37sSDWGtEdz7J6533rLb?cluster=devnet))
- November 27: MIT license and documentation cleanup ([#11](https://github.com/brockbenton/stoked/pull/11), [#12](https://github.com/brockbenton/stoked/pull/12))
- November 29: wallet payments, pay with Phantom and claim to Phantom ([#13](https://github.com/brockbenton/stoked/pull/13)), then turned on for the live demo
- November 29: the gift box opens when the recipient arrives ([#14](https://github.com/brockbenton/stoked/pull/14))
- November 29: token icons for wallets ([#15](https://github.com/brockbenton/stoked/pull/15)), set on all five devnet mints
- November 29: unwrap animation with confetti ([#16](https://github.com/brockbenton/stoked/pull/16))

## License

[MIT](LICENSE)
