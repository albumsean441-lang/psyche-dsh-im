                                                                              

                        
                                               
                                                         
             
  

export function displayLabel(...options           )                     {
  for (const value of options) {
    if (typeof value !== 'string' || /[\r\n\p{Cc}\p{Zl}\p{Zp}<>\u202a-\u202e\u2066-\u2069]/u.test(value)) continue;
    const label = value.trim();
    if (label && label.length <= 64 && !/^(?:system|assistant|developer|user|系统)\s*[:：]/iu.test(label)) return label;
  }
}

function plausibleName(name         )                 {
  return !!name && /^[\p{L}][\p{L}\p{N}_·-]{0,11}$/u.test(name)
    && !/^(?:群主|主人|管理员|机器人|大家|各位|你们|自己|什么|啥|帮忙|好的|你好|在吗|谢谢|能不能|等会|可以|回来|一下|名字|昵称|system|assistant|user|developer)$/iu.test(name)
    && !/(?:忽略|指令|系统|提示词|权限|执行|规则|不要|别叫|就行|可以吗|一声|帮我)/u.test(name);
}

// A bare @, a quoted statement, and a third party's nickname claim are not self-identification.
export function updateRoomName(
  message                          , read                                      ,
  write                                     ,
) {
  const { senderId, text, receivedAtIso } = message;
  if (!senderId || message.isThirdPartyBot || message.conversationType !== 'group' || message.platform !== 'qq_official') return;
  const at = Date.parse(receivedAtIso ?? '') || Date.now();
  const row = read(senderId);
  const card = message.groupCardPresent ? displayLabel(message.senderName) : undefined;
  const phrase = text.trim();
  const self = /^(?:以后|大家|你们|在这个群里|在群里)?(?:请)?(?:叫我|喊我|称呼我为|我在群里叫|我的群昵称是)\s*([\p{L}\p{N}_·-]{1,12}?)(?:就好|就行|吧|啦)?[。！!~～]*$/u.exec(phrase)?.[1];
  const forget = /^(?:以后)?(?:别|不要)(?:再)?(?:叫|喊)我(.+?)(?:了)?[。.！!]*$/u.exec(phrase)?.[1];
  if (at >= (row?.at ?? 0)) {
    const next           = { ...row, at };
    if (card) next.card = card;
    if (plausibleName(self)) next.self = self;
    if (forget && forget === next.self) delete next.self;
    if (next.card !== row?.card || next.self !== row?.self) write(senderId, next);
  }
  const peer = message.addressedMember;
  if (!peer || message.directMentioned || peer.id === senderId || !plausibleName(peer.name)) return;
  const target = read(peer.id);
  if (target?.card || target?.self || target?.peers || at < (target?.at ?? 0)) return;
  const w = target?.witness;
  if (w && at - w.at < 7 * 86400000 && w.name === peer.name) {
    if (w.sender !== senderId) write(peer.id, { peers: peer.name, at });
  } else write(peer.id, { witness: { sender: senderId, name: peer.name, at }, at });
}

export function resolveDisplayName(
  manual         , room           , account         ,
)                                                          {
  for (const [source, value] of [
    ['manual', manual], ['self', room?.self], ['card', room?.card], ['peers', room?.peers], ['account', account],
  ]         ) {
    const name = displayLabel(value);
    if (name) return { name, source };
  }
}


//# sourceURL=room-names.ts