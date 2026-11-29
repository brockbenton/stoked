/**
 * Setting the mints' metadata uri, against a real solana-test-validator.
 * The tests build on each other: nothing set, one mint, all mints, rerun.
 */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { TOKEN_2022_PROGRAM_ID, getMint, getTokenMetadata } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { TICKERS, type Ticker } from "@stoked/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MINT_ENV,
  buildClaimTransaction,
  deriveMintAddresses,
  getMultiplierSchedule,
  getTokenBalance,
  sendClaimTransaction,
  setTokenUris,
  setupMints,
  tokenUri,
  updateMultiplier,
  waitForClaim,
  type MintAddresses,
} from "../../src/index";
import { serveTokens } from "../token-server";

const url = process.env.SOLANA_RPC_URL;
if (!url) throw new Error("SOLANA_RPC_URL not set: run via `pnpm test:validator`");
const connection = new Connection(url, "confirmed");
const treasury = Keypair.generate();
let mints: MintAddresses;
let server: Awaited<ReturnType<typeof serveTokens>>;

const metadata = async (ticker: Ticker) =>
  (await getTokenMetadata(connection, mints[ticker], "confirmed", TOKEN_2022_PROGRAM_ID))!;
const uris = async () => Promise.all(TICKERS.map(async (t) => (await metadata(t)).uri));
/** Everything about the mints that setting a uri must leave alone. */
const state = async () =>
  Promise.all(
    TICKERS.map(async (t) => {
      const mint = await getMint(connection, mints[t], "confirmed", TOKEN_2022_PROGRAM_ID);
      const { uri: _uri, ...rest } = await metadata(t);
      return {
        supply: mint.supply,
        decimals: mint.decimals,
        mintAuthority: mint.mintAuthority?.toBase58(),
        freezeAuthority: mint.freezeAuthority?.toBase58() ?? null,
        schedule: await getMultiplierSchedule(connection, mints[t]),
        treasury: (await getTokenBalance(connection, mints[t], treasury.publicKey)).raw,
        metadata: rest,
      };
    }),
  );
const expectRentExempt = async (ticker: Ticker) => {
  const info = (await connection.getAccountInfo(mints[ticker]))!;
  expect(info.lamports).toBeGreaterThanOrEqual(await connection.getMinimumBalanceForRentExemption(info.data.length));
};
let before: Awaited<ReturnType<typeof state>>;

beforeAll(async () => {
  const sig = await connection.requestAirdrop(treasury.publicKey, 100 * LAMPORTS_PER_SOL);
  const bh = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  mints = deriveMintAddresses(treasury.publicKey);
  await setupMints({ connection, treasury });
  // A non-default multiplier, so "unchanged" means something.
  await updateMultiplier({ connection, treasury, mint: mints.tNVDA, multiplier: 1.002 });
  before = await state();
  server = await serveTokens();
});
afterAll(async () => {
  await server?.close();
});

describe("set token uris", () => {
  it("sends nothing if any hosted file is missing", async () => {
    const broken = await serveTokens({ "/tokens/tCOST.png": { status: 404 } });
    try {
      await expect(setTokenUris({ connection, treasury, baseUrl: broken.baseUrl })).rejects.toThrow(
        /tCOST\.png returned HTTP 404/,
      );
    } finally {
      await broken.close();
    }
    expect(await uris()).toEqual(["", "", "", "", ""]);
  });

  it("refuses a signer that isn't the update authority, and a mint that doesn't match its ticker", async () => {
    await expect(
      setTokenUris({ connection, treasury: Keypair.generate(), mints, baseUrl: server.baseUrl }),
    ).rejects.toThrow(/not the metadata update authority/);
    await expect(
      setTokenUris({ connection, treasury, mints: { ...mints, tNVDA: mints.tAAPL }, baseUrl: server.baseUrl }),
    ).rejects.toThrow(/wrong mint address/);
    await expect(setTokenUris({ connection, treasury: Keypair.generate(), baseUrl: server.baseUrl })).rejects.toThrow(
      /no mint at/,
    );
    expect(await uris()).toEqual(["", "", "", "", ""]);
  });

  it("sets a single ticker and leaves the others alone", async () => {
    const [result, ...rest] = await setTokenUris({ connection, treasury, baseUrl: server.baseUrl, tickers: ["tNVDA"] });
    expect(rest).toEqual([]);
    expect(result!.signature).toBeTruthy();
    const expected = tokenUri(server.baseUrl, "tNVDA");
    expect(await uris()).toEqual([expected, "", "", "", ""]);
    await expectRentExempt("tNVDA");
  });

  it("sets the rest, skipping the one already correct", async () => {
    const results = await setTokenUris({ connection, treasury, baseUrl: server.baseUrl });
    expect(results.map((r) => [r.ticker, Boolean(r.signature)])).toEqual(
      TICKERS.map((t) => [t, t !== "tNVDA"]),
    );
    expect(await uris()).toEqual(TICKERS.map((t) => tokenUri(server.baseUrl, t)));
    for (const t of TICKERS) await expectRentExempt(t);
  });

  it("does nothing on a rerun", async () => {
    const balance = await connection.getBalance(treasury.publicKey);
    const requests = server.requests.length;
    const seen: string[] = [];
    const results = await setTokenUris({
      connection,
      treasury,
      baseUrl: server.baseUrl,
      onResult: (r) => seen.push(r.ticker),
    });
    expect(results.every((r) => r.signature === undefined)).toBe(true);
    expect(seen).toEqual([...TICKERS]);
    expect(server.requests.length).toBe(requests);
    expect(await connection.getBalance(treasury.publicKey)).toBe(balance);
  });

  it("tops up rent when the longer uri needs a bigger account", async () => {
    // Longer than the spare rent left by mint setup. Nothing is served there, so skip the check.
    const longBase = `${server.baseUrl}/${"a".repeat(180)}`;
    const mint = mints.tAAPL;
    const old = (await connection.getAccountInfo(mint))!;
    await setTokenUris({ connection, treasury, baseUrl: longBase, tickers: ["tAAPL"], skipCheck: true });
    const grown = (await connection.getAccountInfo(mint))!;
    expect(grown.data.length).toBeGreaterThan(old.data.length);
    expect(grown.lamports).toBeGreaterThan(old.lamports);
    expect((await metadata("tAAPL")).uri).toBe(tokenUri(longBase, "tAAPL"));
    await expectRentExempt("tAAPL");

    await setTokenUris({ connection, treasury, baseUrl: server.baseUrl, tickers: ["tAAPL"] });
    expect((await metadata("tAAPL")).uri).toBe(tokenUri(server.baseUrl, "tAAPL"));
    await expectRentExempt("tAAPL");
  });

  it("leaves supply, authorities, multiplier and other metadata as they were", async () => {
    expect(await state()).toEqual(before);
  });

  it("leaves transfers, multiplier updates and mint setup working", async () => {
    const recipient = Keypair.generate().publicKey;
    const mint = mints.tNVDA;
    const claim = await buildClaimTransaction({ connection, treasury, mint, recipient, raw: 4_356_918n });
    await sendClaimTransaction(connection, claim);
    expect(await waitForClaim(connection, claim)).toEqual({ state: "confirmed" });
    expect((await getTokenBalance(connection, mint, recipient)).shownExact).toBe("0.04365631");
    await updateMultiplier({ connection, treasury, mint, multiplier: 1.004 });
    const balance = await getTokenBalance(connection, mint, recipient);
    expect(balance.raw).toBe(4_356_918n);
    expect((await getMultiplierSchedule(connection, mint)).multiplier).toBe(1.004);
    for (const r of await setupMints({ connection, treasury })) expect(r.actions).toEqual([]);
  });

  it("runs from the command line, once and then as a no-op", async () => {
    const other = await serveTokens();
    const run = () =>
      promisify(execFile)(
        process.execPath,
        ["--import", "tsx", "src/scripts/set-token-uris.ts", other.baseUrl, "--ticker", "tSPY"],
        {
          cwd: join(import.meta.dirname, "../.."),
          // Every variable the script reads is set, so no .env file can override this test.
          env: {
            ...process.env,
            SOLANA_RPC_URL: url,
            TREASURY_SECRET_KEY: JSON.stringify(Array.from(treasury.secretKey)),
            ...Object.fromEntries(TICKERS.map((t) => [MINT_ENV[t], mints[t].toBase58()])),
          },
        },
      );
    try {
      const first = await run();
      expect(first.stdout).toMatch(new RegExp(`tSPY ${mints.tSPY.toBase58()}: uri set, signature \\w{64,}`));
      expect(first.stdout).not.toContain("tNVDA");
      expect(first.stdout + first.stderr).not.toContain(JSON.stringify(Array.from(treasury.secretKey)).slice(1, 40));
      expect((await metadata("tSPY")).uri).toBe(tokenUri(other.baseUrl, "tSPY"));
      expect((await run()).stdout).toContain(`tSPY ${mints.tSPY.toBase58()}: already set`);
    } finally {
      await other.close();
    }
  });
});
