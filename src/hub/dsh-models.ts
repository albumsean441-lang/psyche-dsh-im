import { invalid, type MediaConfig, type ModelCatalog, type ModelChoice, type ModelRoute } from '../multimodal.ts';

type Provider = { id: string; name?: string };
type Info = { inputModalities?: readonly string[] };
type Entry = Provider & Info & { provider?: string };
type Chunk = { type: string; index: number; text?: string; block?: { type: string; text?: string }; reason?: { kind: string } };
type Stream = { stream(options: object): AsyncIterable<Chunk> };
type Llm = Stream & {
  listProviders(): Provider[];
  listModels(provider: string): Promise<Entry[]>;
  resolveModelInfo?(provider: string, model: string, signal: AbortSignal): Promise<Info>;
  prepareCall?(config: object, signal: AbortSignal): Promise<Stream & Info & { config: ModelRoute }>;
};
type Attachments = { admitPromptContent(blocks: unknown[]): Promise<{ type: string; attachment?: { attachmentId: string } }[]> };
const same = (a: ModelRoute, b: ModelRoute) => a.provider === b.provider && a.model === b.model;

export function validateRoutes(config: MediaConfig, catalog: ModelCatalog) {
  if (config.visionRoute && (!catalog.attachments ||
      !catalog.models.some(m => same(m, config.visionRoute!) && m.image))) {
    invalid('所选 DSH 模型不可用、未声明图片输入或缺少附件服务，请刷新后重选');
  }
  if (config.translationRoute && !catalog.models.some(m => same(m, config.translationRoute!) && m.text)) {
    invalid('所选 DSH 翻译模型不可用或不支持文本输入，请刷新后重选');
  }
}

// Some adapters do not accept a signal for catalog lookup or attachment admission.
async function bounded<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let stop!: () => void;
  const abort = new Promise<never>((_, reject) => {
    stop = () => reject(new Error('请求中止'));
    signal.addEventListener('abort', stop, { once: true });
  });
  try { return await Promise.race([abort, fn()]); }
  finally { signal.removeEventListener('abort', stop); }
}

async function choices(llm: Llm, p: Provider, signal: AbortSignal, only?: string): Promise<ModelChoice[]> {
  const entries = await llm.listModels(p.id);
  const result: ModelChoice[] = [];
  for (const entry of entries) {
    signal.throwIfAborted();
    if (!entry.id || (only && entry.id !== only) || (entry.provider && entry.provider !== p.id)) continue;
    let modalities = entry.inputModalities;
    if (!modalities && llm.resolveModelInfo) {
      try { modalities = (await llm.resolveModelInfo(p.id, entry.id, signal)).inputModalities; }
      catch { /* Unknown modalities never grant image input. */ }
    }
    result.push({ provider: p.id, providerName: p.name || p.id, model: entry.id, name: entry.name || entry.id,
      declared: !!modalities, text: modalities?.includes('text') ?? true, image: modalities?.includes('image') ?? false });
  }
  return result;
}

async function readAnswer(stream: AsyncIterable<Chunk>, signal: AbortSignal) {
  const blocks = new Map<number, string>();
  let size = 0, finished = false;
  for await (const part of stream) {
    signal.throwIfAborted();
    if (part.type === 'finish') {
      if (part.reason?.kind !== 'stop') throw new Error('模型未完整返回');
      finished = true;
    } else if (part.type === 'tool-call-delta' || part.block?.type === 'tool-call') {
      throw new Error('不允许调用工具');
    } else if (part.type === 'text-delta' || (part.type === 'block-end' && part.block?.type === 'text')) {
      const old = blocks.get(part.index) ?? '';
      const next = part.type === 'text-delta' ? old + (part.text ?? '') : part.block?.text ?? '';
      size += next.length - old.length;
      if (size > 96 * 1024 || blocks.size > 128) throw new Error('响应过大');
      blocks.set(part.index, next);
    }
  }
  const answer = [...blocks].sort((a, b) => a[0] - b[0]).map(([, text]) => text).join('').trim();
  if (!finished || !answer) throw new Error('无有效回答');
  return answer;
}

/** Stay on the configured DSH provider. The IM client never receives provider credentials. */
export class DshMediaModels {
  private readonly get: (key: string) => unknown;
  constructor(get: (key: string) => unknown) { this.get = get; }

  async catalog(): Promise<ModelCatalog> {
    const result: ModelCatalog = { models: [], unavailable: 0, ready: false, attachments: false };
    try { result.attachments = !!(this.get('attachments') as Attachments)?.admitPromptContent; } catch {}
    try {
      const llm = this.get('llm') as Llm;
      if (!llm?.listProviders || !llm.listModels) return result;
      const providers = llm.listProviders();
      result.ready = true;
      const lists = await Promise.all(providers.map(p => {
        const signal = AbortSignal.timeout(3500);
        return bounded(signal, () => choices(llm, p, signal)).catch(() => { result.unavailable++; return []; });
      }));
      result.models = lists.flat();
    } catch { result.ready = false; }
    return result;
  }

  async complete(route: ModelRoute, system: string, text: string, parent: AbortSignal, image?: { data: Buffer; mime: string }) {
    const signal = AbortSignal.any([parent, AbortSignal.timeout(20_000)]);
    try {
      return await bounded(signal, async () => {
        const llm = this.get('llm') as Llm;
        const provider = llm.listProviders().find(p => p.id === route.provider);
        if (!provider) throw new Error();
        const [choice] = await choices(llm, provider, signal, route.model);
        if (!choice || !(image ? choice.image : choice.text)) throw new Error();
        signal.throwIfAborted();
        const config = { provider: route.provider, model: route.model, maxTokens: 1024 };
        const call = await llm.prepareCall?.(config, signal);
        if (call && (!same(call.config, route) ||
            (call.inputModalities && !call.inputModalities.includes(image ? 'image' : 'text')))) throw new Error();
        signal.throwIfAborted();
        const content: object[] = [{ type: 'text', text }];
        if (image) {
          const attachments = this.get('attachments') as Attachments;
          const [part] = await attachments.admitPromptContent([{ type: 'image', mediaType: image.mime,
            name: 'image.' + image.mime.slice(6), data: image.data.toString('base64') }]);
          if (part?.type !== 'image' || !part.attachment?.attachmentId) throw new Error();
          content.push({ type: 'image', attachment: part.attachment });
        }
        signal.throwIfAborted();
        return readAnswer((call ?? llm).stream({ ...(call?.config ?? config), system, signal,
          purpose: image ? 'companion-im-vision' : 'companion-im-translation',
          messages: [{ role: 'user', content }] }), signal);
      });
    } catch {
      parent.throwIfAborted();
      throw new Error('DSH 模型调用失败，请检查模型、输入能力和附件服务');
    }
  }
}
