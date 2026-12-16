                                                                 

                   
                                                                          
                                                                  
  

// DSH 0.3 supplies the admitted Peer. Older web servers pass only req/res.
// Check before parsing the body, opening SSE or delegating to a local HTTP app.
export function admitRoute(req                 , res                , peer         ,
  resolve                              )          {
  if (peer && typeof peer === 'object') return true;
  let status = 503;
  try {
    const connection = resolve();
    if (connection?.admit) {
      const result = connection.admit(req);
      if (result?.peer && typeof result.peer === 'object' && result.rejection === undefined) return true;
      if (result?.rejection === 401 || result?.rejection === 403) status = result.rejection;
    } else if (connection?.requestRejection) {
      const denied = connection.requestRejection(req);
      if (denied === undefined) return true;
      if (denied === 401 || denied === 403) status = denied;
    }
  } catch { /* Host credentials are unavailable during shutdown. */ }
  res.writeHead(status, { 'Cache-Control': 'no-store' });
  res.end();
  return false;
}


//# sourceURL=route-admission.ts