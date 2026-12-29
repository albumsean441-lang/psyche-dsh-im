                                                                                               
import { validMember } from '../social.js';

                                         
                                                                
             
                               
                            
                    
  
const lifetime = 86_400_000;

function bounded      (map           , key   , value   , limit        ) {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value );
}

// Transport-only, before debounce and silence gates. No message bodies or timeline scans.
export class GroupPeerTracker {
          rooms = new Map              ();

  clear() { this.rooms.clear(); }

  observe(e                          , binding                 , consumed         , now = Date.now())                               {
    const fact = e.qqEvent;
    if (!fact || e.platform !== 'qq_official' || e.conversationType !== 'group' ||
        binding.platform !== e.platform || binding.conversationType !== 'group' || binding.dryRun ||
        binding.chatId !== e.chatId || binding.botId !== e.botId || !binding.sessionId ||
        !e.messageId || e.messageId.length > 256 || !validMember(e.senderId) ||
        !Number.isFinite(fact.time) || fact.time < now - lifetime || fact.time > now + 60_000) return;

    const key = JSON.stringify([e.botId, e.chatId, binding.sessionId]);
    const room = this.rooms.get(key) ?? { refs: new Map(), seen: new Map(), bots: new Set        () };
    bounded(this.rooms, key, room, 96);
    if (fact.authorBot || e.isThirdPartyBot) room.bots.add(e.senderId);
    for (const peer of fact.peers ?? []) if (peer.bot) room.bots.add(peer.id);
    while (room.bots.size > 1024) room.bots.delete(room.bots.values().next().value );
    const sender = !consumed && !room.bots.has(e.senderId) ? {id: e.senderId, name: e.senderName} : undefined;
    const targets = new Map                                             ();
    if (sender) {
      for (const peer of fact.peers ?? []) {
        if (peer.id === sender.id || room.bots.has(peer.id) || !validMember(peer.id)) continue;
        // SDK 'id' alone can be in a different namespace. Require a recent same-room author.
        const witness = room.seen.get(peer.id);
        if (peer.needsWitness && (!witness || witness > fact.time || fact.time - witness > lifetime)) continue;
        targets.set(peer.id, { id: peer.id, name: peer.name, kind: 'mention' });
      }
      const quoted = e.replyToMessageId && room.refs.get(e.replyToMessageId);
      if (quoted && quoted.author && quoted.event !== e.messageId && quoted.author.id !== e.senderId &&
          quoted.at <= fact.time && fact.time - quoted.at <= lifetime && !room.bots.has(quoted.author.id)) {
        // QQ may repeat the quoted member as an @. Count only the stronger evidence.
        targets.set(quoted.author.id, { ...quoted.author, kind: 'reply' });
      }
      bounded(room.seen, sender.id, fact.time, 2048);
    }
    if (e.messageIndex && e.messageIndex.length <= 128) {
      const previous = room.refs.get(e.messageIndex);
      const ambiguous = previous && fact.time - previous.at <= lifetime &&
        (previous.event !== e.messageId || previous.author?.id !== sender?.id);
      bounded(room.refs, e.messageIndex, {event: e.messageId, at: fact.time,
        author: ambiguous ? undefined : sender}, 2048);
    }
    if (!sender || !targets.size) return;
    return {sessionId: binding.sessionId, botId: e.botId, chatId: e.chatId, eventId: e.messageId,
      roomLabel: binding.title?.startsWith('QQ 群 · ') ? undefined : binding.title,
      atMs: fact.time, sender, targets: [...targets.values()].slice(0, 16)};
  }
}


//# sourceURL=hub\group-peers.ts