/**
 * Point the mints' metadata uri at the hosted token JSON, so wallets show an icon:
 *   pnpm --filter @stoked/chain set:token-uris [baseUrl] [--ticker tNVDA] [--skip-check]
 * Safe to rerun. --skip-check only works on a local validator.
 */
import { parseArgs } from "node:util";
import { TICKERS, Ticker } from "@stoked/shared";
import { DEFAULT_TOKEN_BASE_URL, chainConfigFromEnv, setTokenUris } from "../index";
import { loadEnv } from "./env";

function usage(): never {
  console.error(`usage: set:token-uris [baseUrl] [--ticker <${TICKERS.join("|")}>] [--skip-check]`);
  process.exit(2);
}

function readArgs() {
  try {
    const { values, positionals } = parseArgs({
      // Some package managers pass a literal "--" through.
      args: process.argv.slice(2).filter((a) => a !== "--"),
      options: { ticker: { type: "string", multiple: true }, "skip-check": { type: "boolean" } },
      allowPositionals: true,
    });
    if (positionals.length > 1) return usage();
    return {
      baseUrl: positionals[0] ?? DEFAULT_TOKEN_BASE_URL,
      tickers: values.ticker?.map((t) => Ticker.parse(t)),
      skipCheck: values["skip-check"] ?? false,
    };
  } catch {
    return usage();
  }
}

const { baseUrl, tickers, skipCheck } = readArgs();
loadEnv();
const { connection, treasury, mints } = chainConfigFromEnv();
// Host only: hosted RPC URLs often carry an API key in the path or query.
const host = new URL(connection.rpcEndpoint).host;
console.log(`treasury ${treasury.publicKey.toBase58()} on ${host}`);
console.log(`site ${baseUrl}`);
try {
  await setTokenUris({
    connection,
    treasury,
    mints,
    baseUrl,
    skipCheck,
    ...(tickers ? { tickers } : {}),
    onResult: (r) =>
      console.log(`${r.ticker} ${r.mint.toBase58()}: ${r.signature ? `uri set, signature ${r.signature}` : "already set"}`),
  });
} catch (err) {
  const message = err instanceof Error ? err.message || err.name : String(err);
  console.error(`failed: ${message.replaceAll(connection.rpcEndpoint, host)}`);
  process.exit(1);
}
