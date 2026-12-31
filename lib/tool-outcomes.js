/** Local evidence only. No prompts, tool arguments, receipts or result content. */
import { randomUUID } from 'node:crypto';

                                                                                   
                                                      
                          
                                                     
                       
                   
              
  
                     
                                                       
                                       
  
                                                                               
                        
                   
                     
                                      
  
export const emptyBook = ()           => ({ enabled: true, costWeight: 20, entries: {} });
export const maxTrials = 40;
export const maxEntries = 80;

export function obtain(book          , id        , name        ) {
  if (!book.entries[id]) {
    const all = Object.entries(book.entries);
    if (all.length >= maxEntries) {
      const oldest = all.filter(([,r]) => !r.config.purpose && r.config.price === null)
        .sort(([,a],[,b]) => (a.trials.at(-1)?.at ?? 0) - (b.trials.at(-1)?.at ?? 0))[0];
      if (!oldest) return;
      delete book.entries[oldest[0]];
    }
    book.entries[id] = { name, config: { price: null }, trials: [] };
  }
  return book.entries[id];
}

export function appendTrial(row            , started        , outcome         , price               , now = Date.now()) {
  const trial        = { id: randomUUID(), at: now, outcome, cost: price, ms: Math.max(0, now - started) };
  row.trials = [...row.trials.slice(1 - maxTrials), trial];
  return trial;
}

export function summarize(trials          = []) {
  let ok = 0, failed = 0, empty = 0, sent = 0, cancelled = 0, useful = 0, votes = 0;
  let known = 0, sum = 0, latency = 0;
  for (const t of trials) {
    if (t.outcome === 'ok') ok++;
    if (t.outcome === 'failed') failed++;
    if (t.outcome === 'empty') empty++;
    if (t.outcome === 'cancelled') cancelled++;
    if (t.outcome === 'sent') sent++;
    if (t.voted !== undefined) { votes++; if (t.voted) useful++; }
    if (t.cost !== null) { sum += t.cost; known++; }
    latency += t.ms;
  }
  const resolved = ok + failed + empty;
  const count = trials.length;
  // A trial contributes at most once. A human assessment replaces its proxy
  // signal for learning but never edits the measured completion rate.
  let good = 0, evidence = 0;
  for (const t of trials) {
    if (t.voted !== undefined) { evidence++; if (t.voted) good++; }
    else if (['ok','failed','empty'].includes(t.outcome)) {
      evidence++; if (t.outcome === 'ok') good++;
    }
  }
  return { count, ok, failed, empty, cancelled, sent, unknown: count - resolved - sent - cancelled,
    resolved, success: resolved ? ok / resolved : null, votes, useful, evidence,
    quality: (good + 2) / (evidence + 4), unpriced: count - known,
    cost: known ? Number(sum.toFixed(6)) : null,
    costPerSuccess: ok && known===count ? Number((sum/ok).toFixed(6)) : null,
    averageMs: count ? Math.round(latency / count) : null };
}

                         
                                                                                          
 

/** Prefer proven effect. Prices saturate with a 1-fen half point. Unpriced
 * entries receive the highest uncertainty penalty, never a zero-price bonus.
 * Ties prefer evidence then a local tool over an extra message in the group. */
export function rank                  (options     , costWeight        ) {
  const cost = (p               ) => p === null ? 1 : p / (0.01 + p);
  return options.map(item => ({ ...item,
    score: item.stats.quality * 100 - costWeight * cost(item.price) }))
    .sort((a,b) => b.score - a.score || b.stats.evidence - a.stats.evidence ||
      Number(a.learned) - Number(b.learned) || a.id.localeCompare(b.id));
}

/** DSH isError=false alone attests to dispatch, not application success. */
export function classifyResult(result     )          {
  if (result?.isError === true) return 'failed';
  if (result?.isError !== false) return 'unknown';
  const v = result.value;
  if (v === false || v?.ok === false || v?.success === false || v?.error ||
      (typeof v?.status==='string' && /^(?:error|failed|denied|timeout)$/i.test(v.status))) return 'failed';
  const data = v?.results ?? v?.items ?? v?.result ?? v;
  if (data == null || data === '' || (Array.isArray(data) && !data.length) ||
      v?.status === 'empty' || v?.found === false) return 'empty';
  if (v?.ok === true || v?.success === true || v?.found === true || v?.status === 'success' ||
      typeof v === 'number' || (Array.isArray(data) && data.length)) return 'ok';
  return 'unknown';
}


//# sourceURL=tool-outcomes.ts