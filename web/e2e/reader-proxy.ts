import { once } from 'node:events';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';

export async function makeReaderProxy(target: string) {
  const upstream = new URL(target);
  const proxy = createServer((incoming, response) => {
    const path = incoming.url ?? '/';
    if (!path.startsWith('/reader/')) {
      response.writeHead(404).end();
      return;
    }
    const forwarded = request(
      {
        hostname: upstream.hostname,
        port: upstream.port,
        path: path.slice('/reader'.length),
        method: incoming.method,
        headers: incoming.headers,
      },
      (result) => {
        response.writeHead(result.statusCode ?? 502, result.headers);
        result.pipe(response);
      },
    );
    forwarded.on('error', () => response.writeHead(502).end());
    incoming.pipe(forwarded);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}/reader/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        proxy.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
