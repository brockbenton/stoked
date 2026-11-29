/** Serve web/public/tokens on a loopback port, with image URLs pointing back at this server. */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DEFAULT_TOKEN_BASE_URL } from "../src/token-uris";

export const TOKENS_DIR = join(import.meta.dirname, "../../../web/public/tokens");

export type Override = { status: number; type?: string; body?: string };

/** `overrides` replaces the response for a path such as "/tokens/tNVDA.png". */
export async function serveTokens(overrides: Record<string, Override> = {}) {
  const requests: string[] = [];
  let baseUrl = "";
  const server = createServer((req, res) => {
    const path = req.url ?? "";
    requests.push(path);
    const send = ({ status, type = "text/plain", body = "" }: Override) =>
      res.writeHead(status, { "content-type": type }).end(body);
    const override = overrides[path];
    if (override) return send(override);
    const file = /^\/tokens\/([A-Za-z]+\.(json|png))$/.exec(path);
    if (!file) return send({ status: 404 });
    try {
      const data = readFileSync(join(TOKENS_DIR, file[1]!));
      if (file[2] === "png") return res.writeHead(200, { "content-type": "image/png" }).end(data);
      return send({
        status: 200,
        type: "application/json",
        body: data.toString("utf8").replaceAll(DEFAULT_TOKEN_BASE_URL, baseUrl),
      });
    } catch {
      return send({ status: 404 });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    baseUrl,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
