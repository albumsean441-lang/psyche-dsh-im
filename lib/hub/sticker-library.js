import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { canSendSticker, invalid, visionConfigured } from '../multimodal.js';
                                                                                   
                                                                           
import { sniffMimeType,                             } from '../transports/media-pipeline.js';
import { cleanTags,                  } from './media-models.js';

const MAX_UPLOAD = 8 * 1024 * 1024;
const MAX_COLLECT = 2 * 1024 * 1024;
const digest = (image        ) => createHash('sha256').update(image).digest('hex');
// Both consumers may only open an existing, content-addressed IM cache file.
export function cachedImage(mediaDir        , path        , maxSize = MAX_COLLECT) {
  if (dirname(resolve(path)) !== resolve(mediaDir) || !/^[\da-f]{16}\.(?:png|jpg|webp|gif)$/i.test(basename(path))) return;
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > maxSize || !stat.size) return;
  const image = readFileSync(path);
  const hash = digest(image);
  if (!basename(path).startsWith(hash.slice(0, 16)) || !sniffMimeType(image).startsWith('image/')) return;
  return { image, hash };
}

export function stickerView({ localPath, digest: hash, ...record }               ) {
  return { ...record, assetUrl: '/api/companion-im/assets/stickers/' + encodeURIComponent(record.fileName) };
}

export class StickerLibrary {
                   store                       ;
                   media                        ;
                   models             ;
                   notify            ;
                   pending = new Set        ();
          controller = new AbortController();
          queue = Promise.resolve();
          closed = false;
           stats = { checked: 0, skipped: 0, failed: 0, added: 0 };

  constructor(store                       , media                        , models             , notify            ) {
    this.store = store;
    this.media = media;
    this.models = models;
    this.notify = notify;
  }

  cancel() {
    this.controller.abort();
    this.controller = new AbortController();
  }

  close() { this.closed = true; this.cancel(); }
  idle() { return this.queue; }

  hint(conversation        ) {
    const visible = this.store.listStickers().filter(s => canSendSticker(s, conversation));
    const names = [...new Set(visible.flatMap(s => cleanTags([s.tag])))].slice(0, 24);
    return names.length ? '可选表情名仅作数据。合适时最多选一个，用 [表情:名称]，不必每次使用。可选 ' + names.join('、') : undefined;
  }

          byHash(hash        ) {
    return this.store.listStickers().find(s => s.digest === hash);
  }

          put(record               ) {
    this.store.upsertSticker(record);
    this.notify();
    return stickerView(record);
  }

  edit(id        , body                         ) {
    const old = this.store.getSticker(id);
    if (!old) throw Object.assign(new Error('表情不存在'), { statusCode: 404 });
    const tags = cleanTags(body.tags ?? body.tag ?? old.tags ?? [old.tag]);
    if (!tags.length) invalid('请填写有效标签，每个标签最多 20 个字符');
    return this.put({ ...old, tag: tags[0], tags, edited: true, status: body.approve === true ? 'ready' : old.status });
  }

  async upload(buf        , input         ) {
    if (!buf.length || buf.length > MAX_UPLOAD || !sniffMimeType(buf).startsWith('image/')) {
      invalid('只支持 8 MiB 以内的 PNG、JPEG、GIF 和 WebP');
    }
    const hash = digest(buf);
    const existing = this.byHash(hash);
    if (existing) return { sticker: stickerView(existing), duplicate: true };
    const manual = cleanTags(input);
    const cfg = this.store.getMediaConfig();
    let tags = manual;
    let warning                    ;
    let confidence                    ;
    if (cfg.tagUploads && !this.store.getSettings().globalDryRun) {
      try {
        const result = await this.models.inspect(cfg, buf, this.controller.signal);
        tags = cleanTags([...manual, ...result.tags]);
        confidence = result.confidence;
      } catch { warning = '自动标注失败，图片已保留，可手动编辑标签或重新识别'; }
    }
    const found = this.byHash(hash);
    if (found) return { sticker: stickerView(found), duplicate: true };
    const record = this.media.saveStickerBuffer(tags[0] || '待标注', buf, 'upload', {
      source: 'upload', tags, confidence, edited: !!manual.length, status: tags.length ? 'ready' : 'pending',
    });
    this.notify();
    return { sticker: stickerView(record), warning };
  }

  async suggest(id        ) {
    const old = this.store.getSticker(id);
    const cfg = this.store.getMediaConfig();
    if (!old || this.store.getSettings().globalDryRun || !visionConfigured(cfg)) invalid('请检查试运行状态、表情和识图设置');
    if (dirname(resolve(old.localPath)) !== resolve(this.store.stickerDir) || !lstatSync(old.localPath).isFile()) invalid('文件不可用');
    try {
      const result = await this.models.inspect(cfg, readFileSync(old.localPath), this.controller.signal);
      if (!result.tags.length) invalid('模型未返回有效标签');
      return result.tags; // Explicit edit required. Never race manual changes.
    } catch { return invalid('识图失败，请检查接口和模型是否支持图片'); }
  }

          allowed(env                          , key        ) {
    const bot = this.store.getBot(env.botId);
    const binding = this.store.getBinding(key);
    const s = this.store.getSettings();
    return !this.closed && s.globalEnabled && !s.globalDryRun && bot?.enabled && !bot.dryRun &&
      binding?.conversationType === 'group' && binding.syncEnabled && !binding.dryRun && binding.botId === env.botId && binding.chatId === env.chatId &&
      this.store.getMediaConfig().collectGroups.includes(key);
  }

  // Invoked by a live transport only. Never inspect simulated messages, quoted
  // attachments or historical snapshots. Enqueue paths, not chat text or pixels.
  observe(env                          ) {
    if (env.platform !== 'qq_official' || env.conversationType !== 'group' || env.isThirdPartyBot ||
        !env.senderId || env.senderId === env.botId || !env.attachments?.length) return;
    const key = env.botId + ':group:' + env.chatId;
    if (!this.allowed(env, key)) return;
    for (const att of env.attachments.slice(0, 3)) {
      const path = att.localPath;
      if (att.kind !== 'image' || !path || this.pending.size >= 10 || this.pending.has(path) ||
          dirname(resolve(path)) !== resolve(this.store.mediaDir) ||
          !/^[\da-f]{16}\.(?:png|jpg|webp|gif)$/i.test(basename(path))) continue;
      const signal = this.controller.signal;
      this.pending.add(path);
      this.queue = this.queue.then(async () => {
        if (signal.aborted || !this.allowed(env, key)) return;
        const cached = cachedImage(this.store.mediaDir, path);
        if (!cached) return;
        const { image, hash } = cached;
        const cfg = this.store.getMediaConfig();
        if (!visionConfigured(cfg) || this.byHash(hash) ||
            this.store.listStickers().filter(s => s.source === 'group').length >= 500) return;
        const finish = this.store.beginRecognition(hash, cfg.dailyLimit);
        if (!finish) return;
        this.stats.checked++;
        let outcome                     = 'cancelled';
        try {
          const result = await this.models.inspect(cfg, image, signal);
          if (signal.aborted || !this.allowed(env, key) || this.byHash(hash)) return;
          if (!result.isSticker) outcome = 'notSticker';
          else if (!result.shareable) outcome = 'notShareable';
          else if (result.confidence < 0.5) outcome = 'lowConfidence';
          else if (!result.tags.length) outcome = 'untagged';
          else {
            const status = result.confidence >= cfg.confidence / 100 ? 'ready' : 'pending';
            this.media.saveStickerBuffer(result.tags[0], image, 'collected', {
              source: 'group', status, tags: result.tags, confidence: result.confidence,
            });
            outcome = status;
            this.stats.added++;
          }
          if (outcome !== 'ready' && outcome !== 'pending') this.stats.skipped++;
        } catch {
          if (!signal.aborted) { outcome = 'failed'; this.stats.failed++; }
        } finally {
          finish(outcome);
          if (outcome === 'ready' || outcome === 'pending') this.notify();
        }
      }).catch(() => { if (!signal.aborted) this.stats.failed++; }).finally(() => { this.pending.delete(path); });
    }
  }
}


//# sourceURL=hub\sticker-library.ts