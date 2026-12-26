const HEARTBEAT_INTERVAL_MS = 25_000;
const PHONES_CHANGED_EVENT = 'phones-changed';

/**
 * Server-Sent Events channel that tells open dashboards a phone record was saved.
 * Clients are held in memory, so this works for a single server process.
 * @returns {{
 *   publish: (record: object) => void,
 *   handleStream: (req: import('express').Request, res: import('express').Response) => void,
 * }}
 */
export function createPhoneEvents() {
  const clients = new Set();

  return {
    publish(record) {
      const message = `event: ${PHONES_CHANGED_EVENT}\ndata: ${JSON.stringify(record)}\n\n`;
      clients.forEach((client) => client.write(message));
    },

    handleStream(req, res) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(': connected\n\n');
      clients.add(res);

      // Comment lines keep proxies from closing an idle connection.
      const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_INTERVAL_MS);
      req.on('close', () => {
        clearInterval(heartbeat);
        clients.delete(res);
      });
    },
  };
}
