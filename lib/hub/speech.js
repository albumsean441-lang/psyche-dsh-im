                                                              
                                                   
                                                                              
                                                     

export function detectLanguage(text        )                       {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  if (/\p{Script=Cyrillic}/u.test(text)) return 'ru';
  if (/\p{Script=Latin}/u.test(text)) return 'en';
}

                                                                
export function chooseSpeech(c             , segments                            , room                    ,
  remaining        , random = Math.random) {
  if (!c.speechEnabled || !c.speechUrl || !c.probability || (c.scope !== 'both' && c.scope !== room)
      || segments.some(s => s.kind === 'voice' || s.kind === 'file')) return;
  const parts = segments.filter(s => s.kind === 'text');
  const original = parts.map(s => s.text.trim()).filter(Boolean).join('\n');
  if (!original || original.length > 280 || /https?:\/\/|www\.|\x60|<[^>]+>|\[(?:表情|sticker)[:：]/i.test(original)) return;
  const detected = detectLanguage(original);
  if (!detected || (c.languageMode === 'original' && !c.readLanguages.includes(detected))) return;
  const both = c.delivery === 'both';
  const first = segments.findIndex(s => s.kind === 'text');
  // Keep interleaved reactions in order. Do not move later words ahead of a sticker.
  if (!both && segments.slice(first, first + parts.length).some(s => s.kind !== 'text')) return;
  const count = both ? segments.length + 1 : segments.length - parts.length + 1;
  if (count > remaining || (c.probability < 100 && random() * 100 >= c.probability)) return;
  const language = c.languageMode === 'translate' ? c.targetLanguage : detected;
  return { original, language, translate: detected !== language, both, first, texts: parts.length };
}

export async function synthesize(c             , task                                              ,
  mood        , models             , media                        , signal             )                 {
  const input = task.translate ? await models.translate(c, task.original, task.language, signal) : task.original;
  if (task.translate && detectLanguage(input) !== task.language) throw new Error('译文语言不匹配');
  const audio = await models.speak(c, input, task.language, mood, signal);
  signal.throwIfAborted();
  const file = media.saveMediaBuffer(audio.buf, 'synthesized');
  return { kind: 'voice', text: task.original, localPath: file.localPath, mimeType: audio.mime, emotion: audio.emotion,
    textAlreadySent: task.both, index: 0, delayMs: 0 };
}


//# sourceURL=hub\speech.ts