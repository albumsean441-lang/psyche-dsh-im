                                                                     

/** Local decision evidence only. No display names, transport IDs or attachment URLs. */
export function groupHistory(
  rows                            , sessionId        , bindingKey        ,
  senderId        , now        ,
)                     {
  if (!Number.isFinite(now) || !senderId || !bindingKey) return [];
  const actors = new Map([[senderId, 1]]);
  const result                     = [];
  for (const row of rows.slice(-40)) {
    if (row.sessionId !== sessionId || row.bindingKey !== bindingKey || row.conversationType !== 'group' ||
        row.direction === 'system' || row.source === 'local_debug' ||
        (row.direction === 'inbound' && row.source === 'dsh_web')) continue;
    const sent = row.direction === 'outbound';
    // A draft's creation time can precede arrival by many other turns. Old
    // timelines have no reliable settlement time: never use them to claim a reply.
    if (sent && (row.status !== 'sent' || !row.deliveredAtIso)) continue;
    if (!sent && (!row.senderId || row.status === 'dry_run')) continue;
    const ageMs = now - Date.parse(sent ? row.deliveredAtIso  : row.createdAt);
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > 600_000) continue;
    if (!sent && !actors.has(row.senderId)) actors.set(row.senderId, actors.size + 1);
    const service = !!row.isThirdPartyBot || !!row.skipReason?.includes('third_party_bot');
    const toPeer = !!row.addressedElsewhere || row.skipReason === 'mentioned_other_member';
    result.push({
      speaker: sent ? 0 : actors.get(row.senderId) , ageMs, service, toPeer,
      entered: !sent && row.status === 'sent' && !row.directMentioned && !service && !toPeer,
      image: row.bubbles.some(b => b.kind === 'image' || b.kind === 'sticker'),
      text: service || toPeer ? '' : row.text.trim().slice(0, 180),
    });
  }
  return result.sort((a,b) => b.ageMs - a.ageMs);
}

/** The external classifier gets a separate, smaller window. Filter AFTER
 * slicing so skipped rows can never pull older local-only messages into it. */
export function groupDecisionTurns(
  rows                            , sessionId        , bindingKey        ,
  senderId        , now        ,
)           {
  return groupHistory(rows.slice(-8), sessionId, bindingKey, senderId, now)
    .filter(row => !row.service && !row.toPeer && row.text &&
      !/^(?:[/!#]\S|\[(?:卡片消息|合并转发|QQ小程序|JSON消息|XML消息)\])/iu.test(row.text))
    .map(row => {
      const speaker = row.speaker === 0 ? 'assistant' : 'speaker' + row.speaker;
      const body = row.text.replace(/https?:\/\/\S+|<@[^>]*>|@\S+|\d{7,}/giu, '…')
        .replace(/\s+/gu, ' ').trim().slice(0, 140);
      return speaker + ': ' + body;
    });
}


//# sourceURL=hub\group-history.ts