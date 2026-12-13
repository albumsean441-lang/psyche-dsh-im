/**
 * Lightweight Server-Sent Events (SSE) broadcast bus for `dsh-companion-im`.
 * Streams real-time timeline entries, bot connection status, QR login progress,
 * delivery pacing updates, and `psyche-core` life-state / cue events to all
 * mounted DSH session-window slots and the full-page IM workbench.
 */

                                                

                              
                        
                                     
                      
                            
 

                     
                      
                               
                                        
 

export class CompanionSseBus {
          nextClientId = 1;
                   clients = new Map                   ();
          heartbeatTimer                                        = null;
                   heartbeatMs        ;

  constructor(heartbeatMs = 20_000) {
    this.heartbeatMs = heartbeatMs;
  }

  get clientCount()         {
    return this.clients.size;
  }

  attach(res                , sessionFilter                = null)             {
    const id = this.nextClientId++;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 3000\n`);
    res.write(
      `event: connected\ndata: ${JSON.stringify({ clientId: id, sessionFilter, at: new Date().toISOString() })}\n\n`,
    );

    this.clients.set(id, { id, res, sessionFilter });
    this.ensureHeartbeat();

    const cleanup = () => {
      if (this.clients.delete(id) && this.clients.size === 0) {
        this.stopHeartbeat();
      }
    };
    res.on('close', cleanup);
    res.on('error', cleanup);
    return cleanup;
  }

  publish(type        , payload         , sessionId                = null)       {
    if (this.clients.size === 0) return;
    const envelope              = {
      type,
      sessionId,
      at: new Date().toISOString(),
      payload,
    };
    const chunk = `event: ${type}\ndata: ${JSON.stringify(envelope)}\n\n`;
    for (const [id, client] of this.clients) {
      if (client.sessionFilter && sessionId && client.sessionFilter !== sessionId) {
        continue;
      }
      try {
        if (client.res.writableEnded || client.res.destroyed) {
          this.clients.delete(id);
          continue;
        }
        client.res.write(chunk);
      } catch {
        this.clients.delete(id);
      }
    }
    if (this.clients.size === 0) {
      this.stopHeartbeat();
    }
  }

  dispose()       {
    this.stopHeartbeat();
    for (const client of this.clients.values()) {
      try {
        client.res.end();
      } catch {
        // ignore close errors
      }
    }
    this.clients.clear();
  }

          ensureHeartbeat()       {
    if (this.heartbeatTimer || this.heartbeatMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      for (const [id, client] of this.clients) {
        try {
          if (client.res.writableEnded || client.res.destroyed) {
            this.clients.delete(id);
            continue;
          }
          client.res.write(': ping\n\n');
        } catch {
          this.clients.delete(id);
        }
      }
      if (this.clients.size === 0) this.stopHeartbeat();
    }, this.heartbeatMs);
    this.heartbeatTimer.unref?.();
  }

          stopHeartbeat()       {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}


//# sourceURL=hub\sse-bus.ts