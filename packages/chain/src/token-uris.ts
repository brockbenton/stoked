/**
 * Point each mint's on-chain metadata `uri` at the JSON the web app serves, so
 * wallets can show a token image (web/public/tokens/). Idempotent: a mint that
 * already has the right uri is left alone. The treasury is the metadata update
 * authority.
 */
import { TOKEN_2022_PROGRAM_ID, getTokenMetadata, tokenMetadataUpdateFieldWithRentTransfer } from "@solana/spl-token";
import type { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { TICKERS, type Ticker } from "@stoked/shared";
import { assertSafeCluster } from "./cluster";
import { deriveMintAddresses, type MintAddresses } from "./mints";

export const DEFAULT_TOKEN_BASE_URL = "https://stoked-ebon.vercel.app";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The metadata uri for `ticker` on the site at `baseUrl`. */
export function tokenUri(baseUrl: string, ticker: Ticker): string {
  const url = new URL(baseUrl);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.search || url.hash || url.username || url.password) {
    throw new Error("base URL must be a plain http(s) address, without credentials, query or fragment");
  }
  return `${url.href.replace(/\/+$/, "")}/tokens/${ticker}.json`;
}

async function fetchOk(url: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    throw new Error(`${url} is unreachable (${err instanceof Error ? err.message : String(err)})`, { cause: err });
  }
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return res;
}

/**
 * Throw unless `uri` serves JSON that matches the mint's name and symbol, and
 * that JSON's image is a reachable PNG.
 */
export async function checkHostedToken(uri: string, expected: { name: string; symbol: string }): Promise<void> {
  const res = await fetchOk(uri);
  let body: { name?: unknown; symbol?: unknown; image?: unknown } | null;
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw new Error(`${uri} is not JSON`);
  }
  for (const key of ["name", "symbol"] as const) {
    if (body?.[key] !== expected[key]) {
      throw new Error(`${uri} has ${key} ${JSON.stringify(body?.[key])}, but the mint has "${expected[key]}"`);
    }
  }
  const image = body?.image;
  if (typeof image !== "string" || !/^https?:\/\//.test(image)) throw new Error(`${uri} has no absolute image URL`);
  const png = await fetchOk(image);
  const type = png.headers.get("content-type") ?? "";
  const bytes = new Uint8Array(await png.arrayBuffer());
  if (!type.startsWith("image/png") || !PNG_SIGNATURE.every((b, i) => bytes[i] === b)) {
    throw new Error(`${image} is not a PNG (content-type "${type}")`);
  }
}

export interface SetTokenUrisOptions {
  connection: Connection;
  treasury: Keypair;
  /** Defaults to the addresses derived from the treasury key. */
  mints?: MintAddresses;
  /** Site that serves /tokens/<ticker>.json. */
  baseUrl?: string;
  tickers?: readonly Ticker[];
  /** Don't fetch the hosted files first. Refused anywhere but a local validator. */
  skipCheck?: boolean;
  /** Called as each mint is finished, so earlier signatures are reported even if a later one fails. */
  onResult?: (result: TokenUriResult) => void;
}

export interface TokenUriResult {
  ticker: Ticker;
  mint: PublicKey;
  uri: string;
  /** Absent when the mint already had this uri. */
  signature?: string;
}

/**
 * Set the metadata uri on existing mints. Every mint that needs a change is
 * checked (on chain and, unless skipped, the hosted files) before the first
 * transaction, so one bad file means nothing is sent.
 */
export async function setTokenUris(opts: SetTokenUrisOptions): Promise<TokenUriResult[]> {
  const { connection, treasury } = opts;
  const cluster = await assertSafeCluster(connection);
  if (opts.skipCheck && cluster !== "local") {
    throw new Error("the hosted-file check can only be skipped on a local validator");
  }
  const mints = opts.mints ?? deriveMintAddresses(treasury.publicKey);
  const baseUrl = opts.baseUrl ?? DEFAULT_TOKEN_BASE_URL;

  const plan: Array<TokenUriResult & { name: string; symbol: string; current: string }> = [];
  for (const ticker of opts.tickers ?? TICKERS) {
    const mint = mints[ticker];
    const uri = tokenUri(baseUrl, ticker);
    if (!(await connection.getAccountInfo(mint, "confirmed"))) {
      throw new Error(`${ticker}: no mint at ${mint.toBase58()} on this cluster; check the treasury and MINT_* values`);
    }
    const meta = await getTokenMetadata(connection, mint, "confirmed", TOKEN_2022_PROGRAM_ID);
    if (!meta) throw new Error(`${ticker}: mint ${mint.toBase58()} has no on-chain metadata`);
    if (meta.symbol !== ticker) {
      throw new Error(`${ticker}: mint ${mint.toBase58()} has symbol "${meta.symbol}"; wrong mint address?`);
    }
    if (meta.uri !== uri && !meta.updateAuthority?.equals(treasury.publicKey)) {
      throw new Error(`${ticker}: the treasury is not the metadata update authority of ${mint.toBase58()}`);
    }
    plan.push({ ticker, mint, uri, name: meta.name, symbol: meta.symbol, current: meta.uri });
  }

  if (!opts.skipCheck) {
    for (const p of plan) {
      if (p.current !== p.uri) await checkHostedToken(p.uri, p);
    }
  }

  const results: TokenUriResult[] = [];
  for (const { ticker, mint, uri, current } of plan) {
    const result: TokenUriResult = { ticker, mint, uri };
    if (current !== uri) {
      // One transaction: the extra rent the longer account needs (if any), then the field update.
      result.signature = await tokenMetadataUpdateFieldWithRentTransfer(
        connection,
        treasury,
        mint,
        treasury,
        "uri",
        uri,
        [],
        { commitment: "confirmed" },
        TOKEN_2022_PROGRAM_ID,
      );
    }
    results.push(result);
    opts.onResult?.(result);
  }
  return results;
}
