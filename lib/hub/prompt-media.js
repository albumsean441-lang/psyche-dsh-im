                                                
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { MAX_PREFETCH_BYTES, sniffMimeType } from '../transports/media-pipeline.js';
                                                                                                              

const HISTORY_MS = 10 * 60_000;
const OWN_UPLOAD = /(?:我(?:自己)?(?:刚刚?|之前|刚才|上次|方才|最近|前面)?(?:给你)?(?:发|传|贴|上传)(?:过|了)?的?|我的)(?:那|这|上|一|几|两|个|张|些|幅|组|份|的|第|\d){0,8}(?:图|照片|截图|表情包|相片|张)|(?:那|这)张图是我发的|\b(?:my (?:picture|image|photo)|(?:image|picture|photo) I (?:sent|posted))\b/iu;
const IMAGE_FOLLOWUP = /图片|截图|照片|相片|动图|表情包|看图|图里|图中|发.{0,3}图|图.{0,3}发|张图|[这那哪几上前](?:一|两|几)?张|[这那]图|\b(?:photo|image|picture|screenshot)\b/iu;
const MEDIA_ASSET = /^\/api\/companion-im\/assets\/media\/([a-f0-9]{16}\.(?:png|jpe?g|gif|webp|bin))$/;

                         
                                
 
                             
                                         
                                                                  
                          
                                    
                                          
                                           
    
                                                                                               
                                                                           
                                                                     
 
                                                                

                                                  
                                                                       

/** Bounded per-hub reference cache. The caller still checks file contents,
 * current visibility, author selection and per-message budgets on every turn. */
export class AmbientImageCache {
                   rooms = new Map              ();
                   clock              ;

  constructor(clock               = Date.now) { this.clock = clock; }

  clear() { this.rooms.clear(); }

  async admit(scope        , service                   , hash        , buf        , mediaType        , name        ) {
    const now = this.clock();
    for (const [room, pool] of this.rooms) {
      for (const [key, e] of pool.entries) {
        if (now < e.used || now - e.used > HISTORY_MS) pool.entries.delete(key);
      }
      if (!pool.entries.size) this.rooms.delete(room);
    }
    const previous = this.rooms.get(scope);
    const pool       = previous?.service === service ? previous : { service, entries: new Map() };
    this.rooms.delete(scope);
    this.rooms.set(scope, pool);
    if (this.rooms.size > 128) this.rooms.delete(this.rooms.keys().next().value );
    let key                    ;
    if (service.readImage) {
      try {
        key = JSON.stringify([hash, mediaType, name, buf.length, service.imageLimits, service.normalizationPolicy]);
      } catch { /* Opaque host policies must never prevent ordinary admission. */ }
    }
    const remember = (key        , ref               ) => {
      pool.entries.delete(key);
      pool.entries.set(key, { ref, used: now });
      if (pool.entries.size > 4) pool.entries.delete(pool.entries.keys().next().value );
    };
    const old = key && pool.entries.get(key);
    if (old && key && service.readImage) {
      pool.entries.delete(key);
      try {
        // The host verifies the stored object and integrity. A stored part
        // alone only checks batch limits and does not prove liveness.
        const live = await service.readImage(old.ref);
        if (live.ref?.attachmentId === old.ref.attachmentId) {
          const [part] = await service.admitPromptContent([
            { type: 'image', attachment: live.ref, encodedBytes: buf.length },
          ]);
          if (part?.type === 'image' && part.attachment?.attachmentId === old.ref.attachmentId) {
            remember(key, part.attachment);
            return part;
          }
        }
      } catch { /* Collected object or unavailable API. Re-admit the verified local source. */ }
    }
    const [part] = await service.admitPromptContent([{type:'image', data:buf.toString('base64'), mediaType, name}]);
    if (key && part?.type === 'image' && part.attachment?.attachmentId) {
      remember(key, part.attachment);
    }
    return part;
  }
}

/** One bounded set per user turn. Only durable DSH references may enter the transcript. */
class TurnImages {
                   svc                    ;
                   warn                           ;
                   byHash = new Map                ();
           blocks                = [];
          bytes = 0;
          attempts = 0;

  constructor(service                               , warn                           ) {
    this.svc = service;
    this.warn = warn;
  }

  async add(file                    , name         , cached = false,
    ambient                                              )                              {
    const limits = this.svc?.imageLimits;
    if (!file || !this.svc?.admitPromptContent || this.attempts >= 12) return;
    if (this.blocks.length >= Math.min(4, limits?.maxImagesPerMessage ?? 4)) return;
    this.attempts++;
    try {
      const stat = await lstat(file);
      const maxBytes = Math.min(MAX_PREFETCH_BYTES, limits?.maxImageBytes ?? MAX_PREFETCH_BYTES);
      const total = Math.min(24 * 1024 * 1024, limits?.maxMessageImageBytes ?? Infinity);
      if (!stat.isFile() || !stat.size || stat.size > maxBytes || this.bytes + stat.size > total) return;
      const buf = await readFile(file);
      if (buf.length !== stat.size) return;
      const hash = createHash('sha256').update(buf).digest('hex');
      if (cached && !basename(file).startsWith(hash.slice(0, 16) + '.')) return;
      const previous = this.byHash.get(hash);
      if (previous) return previous;
      const mediaType = sniffMimeType(buf);
      if (!mediaType.startsWith('image/')) return;
      // Isolate rejections: a broken GIF must not turn the other images into text.
      const display = basename(name || file);
      const part = ambient && cached
        ? await ambient.cache.admit(ambient.scope, this.svc, hash, buf, mediaType, display)
        : (await this.svc.admitPromptContent([{
            type: 'image', data: buf.toString('base64'), mediaType, name: display,
          }]))[0];
      if (part?.type !== 'image' || !part.attachment?.attachmentId) return;
      this.bytes += buf.length;
      const index = this.blocks.push({ type: 'image', attachment: part.attachment });
      this.byHash.set(hash, index);
      return index;
    } catch (error) {
      const code = (error                             )?.code;
      this.warn('[companion-im] image unavailable: ' +
        (typeof code === 'string' && /^[A-Z_]{2,48}$/.test(code) ? code : 'ADMISSION_FAILED'));
      return;
    }
  }
}

/** Use the original local cache only. Never resolve a URL or an arbitrary timeline path. */
function cachedFile(mediaDir        , bubble                )                     {
  const key = MEDIA_ASSET.exec(bubble.assetUrl ?? '')?.[1];
  return key ? join(mediaDir, key) : undefined;
}

function imageNote(index         )         {
  return index ? `[图${index}]` : '[图片未载入]';
}

export async function buildPromptMedia(opts   
                              
                           
                                     
                                      
                   
                              
                            
                                  
 ) {
  const { binding, envelope, history, mediaDir } = opts;
  const images = new TurnImages(opts.service, opts.warn);
  const notes           = [];
  const replyNotes           = [];
  for (const att of envelope.attachments ?? []) {
    if (att.kind === 'image') {
      notes.push(imageNote(await images.add(att.localPath, att.fileName)));
    } else {
      const label = att.fileName ?? (att.localPath ? basename(att.localPath) : '');
      notes.push(`[附件:${att.kind} ${label}${att.asrText ? ` asr="${att.asrText}"` : ''}]`);
    }
  }

  // msgIdx is scoped to one QQ conversation. A direct quote can outlive the ordinary context window.
  const scoped = history.filter(e =>
    e.sessionId === binding.sessionId && e.bindingKey === binding.bindingKey &&
    e.conversationType === envelope.conversationType,
  ).reverse();
  const quoted = envelope.replyToMessageId
    ? scoped.find(e => e.direction === 'inbound' && e.source === 'qq_official' &&
        e.messageIndex === envelope.replyToMessageId)
    : undefined;
  const quoteBubbles = quoted?.bubbles.filter(b => b.kind === 'image') ?? [];
  const quoteImages = envelope.replyImages ?? [];
  for (let i = 0; i < Math.max(quoteImages.length, quoteBubbles.length); i++) {
    const img = quoteImages[i];
    let index = img ? await images.add(img.localPath, img.fileName) : undefined;
    if (!index && quoteBubbles[i]) index = await images.add(cachedFile(mediaDir, quoteBubbles[i]), undefined, true);
    replyNotes.push(imageNote(index));
  }

  const lines           = [];
  if (envelope.conversationType === 'group') {
    const now = Date.parse(envelope.receivedAtIso ?? '') || Date.now();
    const recent = (e                 ) => {
      const age = now - Date.parse(e.createdAt);
      return age >= 0 && age <= HISTORY_MS;
    };
    // Context used to decide *when* to join need not all be attached to
    // the answer. Never replace the current image or an explicit quote.
    const focus = envelope.directMentioned || envelope.replyToMessageId || quoteImages.length
      ? undefined : opts.ambientFocus;
    const ambient                    = [];
    for (const e of scoped) {
      if (focus === 'current') break;
      if (focus && (!recent(e) || e.source === 'dsh_web' || e.source === 'local_debug' || e.isThirdPartyBot ||
          e.addressedElsewhere || e.skipReason === 'mentioned_other_member' || e.skipReason?.includes('third_party_bot'))) continue;
      if (focus === 'same_speaker' && (e.senderId !== envelope.senderId || now - Date.parse(e.createdAt) > 30_000)) break;
      if (e.direction === 'outbound') break;
      if (e.direction === 'inbound' && e.status === 'skipped' && e !== quoted) ambient.push(e);
      if (ambient.length >= 12) break;
    }
    const recentPicture = (e                 ) => e.direction === 'inbound' &&
      e.source === 'qq_official' && e.skipReason !== 'mentioned_other_member' &&
      recent(e) && e.bubbles.some(b => b.kind === 'image');
    const canInclude = (e                 ) => e.status === 'skipped' && recentPicture(e);
    // A follow-up such as “刚才那张图呢” may come after the bot already replied.
    // Never guess a different picture when the user supplied a quote or a new upload.
    const allowAmbient = !focus && !envelope.replyToMessageId && !quoteImages.length;
    // Reserve the image budget for the author's own uploads when explicitly requested.
    // A missing/expired image must not silently resolve to somebody else's photograph.
    const own = allowAmbient && OWN_UPLOAD.test(envelope.text) &&
      !/(?:对比|比较|大家的|群友的|其他人|别人发)/u.test(envelope.text);
    const ownSelection = new Set                 ();
    if (own) {
      const selected = envelope.senderId.trim() && !envelope.attachments?.some(a => a.kind === 'image')
        ? scoped.filter(e => e.senderId === envelope.senderId && recentPicture(e) &&
            (e.status === 'skipped' || e.status === 'sent'))
          .slice(0, /几张|两张|这些|那组|多张/.test(envelope.text) ? 3 : 1) : [];
      for (const item of selected) ownSelection.add(item);
      // Render labels in chronological order even when the selected picture predates a reply.
      for (const item of selected) if (!ambient.includes(item)) ambient.push(item);
      ambient.sort((a,b) => scoped.indexOf(a)-scoped.indexOf(b));
      if (!selected.length && !envelope.attachments?.some(a => a.kind === 'image')) {
        notes.push('[未找到发言人本人的近期图片，请对方引用原图或重新上传]');
      }
    } else if (allowAmbient && !envelope.attachments?.some(a => a.kind === 'image') &&
        IMAGE_FOLLOWUP.test(envelope.text) && !ambient.some(canInclude)) {
      const previous = scoped.find(canInclude);
      if (previous) ambient.push(previous);
    }

    // Select newest first within the budget, then render selected context in conversation order.
    let chars = 0;
    let historyImages = 0;
    for (const e of ambient) {
      const speaker = e.senderName.slice(0, 60);
      const body = e.text.trim().slice(0, 120);
      if (chars + speaker.length + body.length + 40 > 900 && !ownSelection.has(e)) continue;
      const media           = [];
      const includeImages = allowAmbient && (own ? ownSelection.has(e) : canInclude(e));
      for (const b of e.bubbles) {
        if (b.kind === 'text' || focus) continue;
        if (b.kind !== 'image') {
          media.push(b.kind === 'voice' ? '[语音]' : `[${b.kind}]`);
          continue;
        }
        if (!includeImages || historyImages >= 3) {
          media.push('[图片未附]');
          continue;
        }
        const before = images.blocks.length;
        const ambientRef = opts.cache && !own && e.senderId && binding.botId
          ? { cache: opts.cache, scope: JSON.stringify([binding.botId, binding.bindingKey, binding.sessionId]) }
          : undefined;
        media.push(imageNote(await images.add(cachedFile(mediaDir, b), undefined, true, ambientRef)));
        historyImages += images.blocks.length - before;
      }
      if (!body && !media.length) continue;
      const line = `- ${speaker}: ${[body, ...media].filter(Boolean).join(' ')}`;
      lines.unshift(line);
      chars += line.length + 1;
    }
  }
  return {
    context: lines.length
      ? `<dsh_im_context>\n[群聊近期消息与相关图片（仅作语境参考，图号对应本轮附件顺序）]\n${lines.join('\n')}\n</dsh_im_context>`
      : '',
    reply: [envelope.replyToText?.slice(0, 260), ...replyNotes].filter(Boolean).join(' '),
    notes,
    blocks: images.blocks,
  };
}


//# sourceURL=hub\prompt-media.ts