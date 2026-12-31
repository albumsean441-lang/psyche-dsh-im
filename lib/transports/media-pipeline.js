/**
 * Multimodal media, sticker, attachment prefetch, and optional SILK voice encoding pipeline.
 *
 * Designed for BOTH Phase 1 (Tencent Official QQ Bot image/file/voice transport + frontend IM)
 * and Phase 2 (`psyche-core` ① sticker semantics & ② TTS orchestration).
 */

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
                                                               
                                                                         

const ALLOWED_QQ_DOWNLOAD_HOSTS = [
  '.myqcloud.com',
  '.qpic.cn',
  '.qq.com',
  '.qq.com.cn',
  '.tencentcos.com',
  '.ugcimg.cn',
];

export const MAX_PREFETCH_BYTES = 20 * 1024 * 1024; // 20 MiB safety cap

export function sniffMimeType(buf        , fallbackName = '')         {
  if (buf.length >= 4) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
    if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      return 'image/webp';
    }
    if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
      return 'audio/wav';
    }
    if (buf.subarray(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
      return 'audio/mpeg';
    }
    if (buf.subarray(0, 10).toString('ascii').includes('#!SILK_V3')) {
      return 'audio/silk';
    }
  }
  const ext = extname(fallbackName).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.silk' || ext === '.slk') return 'audio/silk';
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.txt' || ext === '.md') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

export function extForMime(mime        )         {
  const m = mime.split(';')[0].trim().toLowerCase();
  if (m === 'image/png') return '.png';
  if (m === 'image/jpeg') return '.jpg';
  if (m === 'image/gif') return '.gif';
  if (m === 'image/webp') return '.webp';
  if (m === 'audio/wav') return '.wav';
  if (m === 'audio/mpeg') return '.mp3';
  if (m === 'audio/silk') return '.silk';
  if (m === 'application/pdf') return '.pdf';
  if (m === 'text/plain') return '.txt';
  return '.bin';
}

function isAllowedDownloadHost(rawUrl        )          {
  try {
    const parsed = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_QQ_DOWNLOAD_HOSTS.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
  } catch {
    return false;
  }
}

// Skip length-delimited metadata (including embedded EXIF thumbnails), byte
// stuffing and restart markers. A scan without its own EOI is incomplete.
export function completeJpeg(data        )          {
  let pos = 2;
  let scan = false;
  while (pos < data.length) {
    const marker = data.indexOf(0xff, pos);
    if (marker < 0) return false;
    pos = marker + 1;
    while (data[pos] === 0xff) pos++;
    if (pos >= data.length) return false;
    const tag = data[pos++];
    if (tag === 0xd9) return scan;
    if (tag === 0 || tag === 1 || (tag >= 0xd0 && tag <= 0xd7)) continue;
    if (pos + 2 > data.length) return false;
    const length = data.readUInt16BE(pos);
    if (length < 2 || pos + length > data.length) return false;
    if (tag === 0xda) scan = true;
    pos += length;
  }
  return false;
}

async function readBounded(response          )                         {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks               = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > MAX_PREFETCH_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, bytes);
  } finally {
    reader.releaseLock();
  }
}

                                   
                       
                              
                            
                                  
                            
 

export class CompanionMediaPipeline {
                   store                       ;
                   fetchImpl              ;
          silkModulePromise                             = null;

                   warn                           ;

  constructor(store                       , fetchImpl               = fetch,
    warn                            = () => {}) {
    this.warn = warn;
    this.store = store;
    this.fetchImpl = fetchImpl;
    mkdirSync(this.store.mediaDir, { recursive: true });
    mkdirSync(this.store.stickerDir, { recursive: true });
  }

          async download(att                        , url        , signal             )                         {
    const attempts = att.kind === 'image' ? 2 : 1;
    for (let attempt = 0; attempt < attempts && !signal.aborted; attempt++) {
      let reason = 'NETWORK';
      try {
        const res = await this.fetchImpl(url, {
          method: 'GET', signal, redirect: 'follow', cache: attempt ? 'no-store' : 'default',
        });
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          if (att.kind === 'image') this.warn(`[companion-im] image fetch HTTP ${res.status}`);
          return null;
        }
        const buf = await readBounded(res);
        if (signal.aborted) return null;
        if (buf === null) {
          if (att.kind === 'image') this.warn('[companion-im] image over size limit');
          return null;
        }
        const expected = Number(res.headers.get('content-length'));
        if (!buf.length || res.status === 206 ||
            (!res.headers.get('content-encoding') && expected > 0 && buf.length !== expected)) {
          reason = 'INCOMPLETE_BODY';
        } else if (att.kind === 'image' && sniffMimeType(buf) === 'image/jpeg' && !completeJpeg(buf)) {
          reason = 'INCOMPLETE_JPEG';
        } else if (att.kind === 'image' && !sniffMimeType(buf).startsWith('image/')) {
          reason = 'UNKNOWN_IMAGE';
        } else {
          return buf;
        }
      } catch {
        if (signal.aborted) return null;
      }
      if (att.kind === 'image') {
        this.warn(`[companion-im] image fetch ${reason} ${attempt + 1 === attempts ? 'unavailable' : 'retry'}`);
      }
    }
    return null;
  }

  /**
   * Prefetch QQ attachment URLs immediately on receipt so signed QQ URLs never expire
   * before DSH's model or the frontend IM UI displays them.
   */
  async prefetchInboundAttachments(
    attachments                                   ,
    signal              ,
  )                                    {
    const out                           = [];
    for (const att of attachments) {
      if (att.localPath && existsSync(att.localPath)) {
        out.push(att);
        continue;
      }
      if (!att.url || !isAllowedDownloadHost(att.url)) {
        out.push(att);
        continue;
      }
      try {
        const normalizedUrl = att.url.startsWith('//') ? `https:${att.url}` : att.url;
        // Both attempts share one deadline. Never cache a truncated response.
        const timeout = AbortSignal.timeout(15_000);
        const buf = await this.download(att, normalizedUrl, signal ? AbortSignal.any([signal, timeout]) : timeout);
        if (!buf) {
          out.push(att);
          continue;
        }
        const detected = sniffMimeType(buf);
        const mimeType = att.kind === 'image' && detected.startsWith('image/')
          ? detected
          : att.mimeType || sniffMimeType(buf, att.fileName ?? '');
        const hash = createHash('sha256').update(buf).digest('hex').slice(0, 16);
        const fileName = `${hash}${extForMime(mimeType)}`;
        const localPath = join(this.store.mediaDir, fileName);
        if (!existsSync(localPath)) {
          writeFileSync(localPath, buf);
        }
        out.push({
          ...att,
          mimeType,
          sizeBytes: buf.length,
          localPath,
        });
      } catch {
        out.push(att);
      }
    }
    return out;
  }

  saveMediaBuffer(buf        , preferredName = 'upload')   
                             
                               
                              
                              
    {
    const mimeType = sniffMimeType(buf, preferredName);
    const hash = createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const assetId = `${hash}${extForMime(mimeType)}`;
    const localPath = join(this.store.mediaDir, assetId);
    if (!existsSync(localPath)) {
      writeFileSync(localPath, buf);
    }
    return {
      assetId,
      localPath,
      mimeType,
      assetUrl: `/api/companion-im/assets/media/${encodeURIComponent(assetId)}`,
    };
  }

  saveStickerBuffer(tag        , buf        , originalName = 'sticker',
    meta                                                                              = {})                {
    const cleanTag = tag.trim() || '未命名表情';
    const mimeType = sniffMimeType(buf, originalName);
    const id = `stk_${randomUUID().slice(0, 10)}`;
    const fileName = `${id}${extForMime(mimeType)}`;
    const localPath = join(this.store.stickerDir, fileName);
    writeFileSync(localPath, buf);
    const record                = {
      ...meta,
      digest: createHash('sha256').update(buf).digest('hex'),
      stickerId: id,
      tag: cleanTag,
      fileName,
      localPath,
      mimeType,
      createdAt: new Date().toISOString(),
    };
    return this.store.upsertSticker(record);
  }

  resolveAssetFile(bucket                      , fileName        )                                            {
    const clean = fileName.replace(/[^a-zA-Z0-9._-]/g, '');
    if (!clean || clean !== fileName || clean.includes('..')) return null;
    const baseDir = bucket === 'stickers' ? this.store.stickerDir : this.store.mediaDir;
    const fullPath = join(baseDir, clean);
    if (!existsSync(fullPath)) return null;
    const head = readFileSync(fullPath).subarray(0, 32);
    return { path: fullPath, mimeType: sniffMimeType(head, clean) };
  }

          async loadSilkWasm()                      {
    if (!this.silkModulePromise) {
      this.silkModulePromise = import('silk-wasm')
        .then((mod) => mod)
        .catch(() => null);
    }
    return this.silkModulePromise;
  }

  /**
   * Prepare an audio file or base64 payload for Tencent Official QQ Bot `sendVoice`.
   * - If already SILK v3, passes straight through.
   * - If PCM WAV (16-bit LE) and optional `silk-wasm` is installed, encodes to `.silk`.
   * - Otherwise preserves the original WAV/MP3 path so `@tencent-connect/qqbot-nodejs`
   *   or fallback logic can handle it cleanly without crashing.
   */
  async prepareVoiceForQq(params   
                                
                                  
                               
   )                            {
    let buf                = null;
    let sourcePath = params.localPath;
    if (sourcePath && existsSync(sourcePath)) {
      buf = readFileSync(sourcePath);
    } else if (params.audioBase64) {
      buf = Buffer.from(params.audioBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
      const saved = this.saveMediaBuffer(buf, 'voice.wav');
      sourcePath = saved.localPath;
    }
    if (!buf || !sourcePath) {
      return {
        ok: false,
        mimeType: 'audio/silk',
        encodedAsSilk: false,
        warning: 'No audio payload available for voice segment',
      };
    }

    const mime = params.mimeType || sniffMimeType(buf, sourcePath);
    if (mime === 'audio/silk') {
      return { ok: true, localPath: sourcePath, mimeType: 'audio/silk', encodedAsSilk: true };
    }

    // Attempt WAV PCM -> SILK v3 conversion when optional silk-wasm is available
    if (mime === 'audio/wav' && buf.length > 44 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
      const silkMod = await this.loadSilkWasm();
      if (silkMod && typeof silkMod.encode === 'function') {
        try {
          // WAV may contain LIST, extended fmt or other chunks before data.
          // silk-wasm reads the full WAV header and determines the sample rate.
          const encoded = await silkMod.encode(buf, 0);
          const silkBytes = Buffer.from(encoded.data ?? encoded);
          const hash = createHash('sha256').update(silkBytes).digest('hex').slice(0, 16);
          const silkPath = join(this.store.mediaDir, `${hash}.silk`);
          writeFileSync(silkPath, silkBytes);
          return { ok: true, localPath: silkPath, mimeType: 'audio/silk', encodedAsSilk: true };
        } catch (err) {
          return {
            ok: true,
            localPath: sourcePath,
            mimeType: mime,
            encodedAsSilk: false,
            warning: `SILK encode failed, passing raw audio: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }
    }

    return {
      ok: true,
      localPath: sourcePath,
      mimeType: mime,
      encodedAsSilk: false,
      warning: 'silk-wasm unavailable or non-WAV input; passing original audio file',
    };
  }
}


//# sourceURL=transports\media-pipeline.ts