import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Keypair, type Connection } from "@solana/web3.js";
import { TICKERS, UNDERLYING } from "@stoked/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_TOKEN_BASE_URL,
  GENESIS_HASHES,
  checkHostedToken,
  setTokenUris,
  tokenMetadataFor,
  tokenUri,
} from "../src/index";
import { TOKENS_DIR, serveTokens, type Override } from "./token-server";

const readJson = (name: string) => JSON.parse(readFileSync(join(TOKENS_DIR, name), "utf8"));

describe("hosted token files", () => {
  it("are exactly one JSON and one PNG per ticker", () => {
    expect(readdirSync(TOKENS_DIR).sort()).toEqual(TICKERS.flatMap((t) => [`${t}.json`, `${t}.png`]).sort());
  });

  it.each(TICKERS)("%s: the JSON and PNG agree with each other and the mint", (ticker) => {
    const key = Keypair.generate().publicKey;
    const onChain = tokenMetadataFor(ticker, key, key);
    const json = readJson(`${ticker}.json`);
    const image = `${DEFAULT_TOKEN_BASE_URL}/tokens/${ticker}.png`;
    expect(json.name).toBe(onChain.name);
    expect(json.symbol).toBe(onChain.symbol);
    expect(json.image).toBe(image);
    expect(json.properties.files).toEqual([{ uri: image, type: "image/png" }]);
    expect(json.description).toMatch(/devnet test token/);
    expect(json.description).toMatch(/no value/);
    expect(json.description).toContain(UNDERLYING[ticker].symbol);

    const png = readFileSync(join(TOKENS_DIR, `${ticker}.png`));
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // IHDR is the first chunk: width and height follow its 8-byte header.
    expect(png.toString("ascii", 12, 16)).toBe("IHDR");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([512, 512]);
  });

  it("use a different image for every ticker", () => {
    const hashes = TICKERS.map((t) =>
      createHash("sha256")
        .update(readFileSync(join(TOKENS_DIR, `${t}.png`)))
        .digest("hex"),
    );
    expect(new Set(hashes).size).toBe(TICKERS.length);
  });
});

describe("token uri", () => {
  it("joins the base URL and ticker", () => {
    const expected = "https://stoked-ebon.vercel.app/tokens/tNVDA.json";
    expect(tokenUri(DEFAULT_TOKEN_BASE_URL, "tNVDA")).toBe(expected);
    expect(tokenUri(`${DEFAULT_TOKEN_BASE_URL}//`, "tNVDA")).toBe(expected);
    expect(tokenUri("http://127.0.0.1:3000/sub/", "tSPY")).toBe("http://127.0.0.1:3000/sub/tokens/tSPY.json");
  });
  it("refuses anything but a plain http(s) address", () => {
    for (const bad of ["stoked-ebon.vercel.app", "ftp://x.test", "https://x.test/?a=1", "https://u:p@x.test"]) {
      expect(() => tokenUri(bad, "tNVDA")).toThrow();
    }
  });
});

describe("hosted file check", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
  });
  const expected = { name: "Nvidia (devnet test token)", symbol: "tNVDA" };
  const check = async (overrides: Record<string, Override> = {}, want = expected) => {
    const server = await serveTokens(overrides);
    close = server.close;
    return checkHostedToken(tokenUri(server.baseUrl, "tNVDA"), want);
  };

  it("passes when the JSON and image are served", async () => {
    await expect(check()).resolves.toBeUndefined();
  });
  it("fails when the JSON is missing or isn't JSON", async () => {
    await expect(check({ "/tokens/tNVDA.json": { status: 404 } })).rejects.toThrow(/HTTP 404/);
    await close?.();
    await expect(check({ "/tokens/tNVDA.json": { status: 200, body: "<html>" } })).rejects.toThrow(/not JSON/);
  });
  it("fails when the JSON doesn't match the mint", async () => {
    await expect(check({}, { ...expected, name: "Something else" })).rejects.toThrow(/has name/);
    await close?.();
    await expect(check({}, { ...expected, symbol: "tAAPL" })).rejects.toThrow(/has symbol/);
  });
  it("fails without an absolute image URL", async () => {
    const body = JSON.stringify({ ...expected, image: "/tokens/tNVDA.png" });
    await expect(check({ "/tokens/tNVDA.json": { status: 200, body } })).rejects.toThrow(/absolute image URL/);
  });
  it("fails when the image is missing or isn't a PNG", async () => {
    await expect(check({ "/tokens/tNVDA.png": { status: 404 } })).rejects.toThrow(/tNVDA\.png returned HTTP 404/);
    await close?.();
    await expect(
      check({ "/tokens/tNVDA.png": { status: 200, type: "text/html", body: "<html>" } }),
    ).rejects.toThrow(/not a PNG/);
  });
  it("fails when nothing is listening", async () => {
    const server = await serveTokens();
    await server.close();
    await expect(checkHostedToken(tokenUri(server.baseUrl, "tNVDA"), expected)).rejects.toThrow(/unreachable/);
  });
});

describe("set token uris: cluster guard", () => {
  const conn = (hash: string) =>
    ({ getGenesisHash: async () => hash, rpcEndpoint: "https://rpc.example.com" }) as unknown as Connection;
  const treasury = Keypair.generate();

  it("refuses mainnet", async () => {
    await expect(setTokenUris({ connection: conn(GENESIS_HASHES.mainnet), treasury })).rejects.toThrow(/mainnet/);
  });
  it("refuses to skip the hosted-file check on devnet", async () => {
    await expect(
      setTokenUris({ connection: conn(GENESIS_HASHES.devnet), treasury, skipCheck: true }),
    ).rejects.toThrow(/only be skipped on a local validator/);
  });
});
