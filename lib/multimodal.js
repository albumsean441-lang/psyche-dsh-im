/** Browser-safe contracts shared by IM settings, the sticker picker and the server. */
export const languages = { zh: '中文', ja: '日语', en: '英语', ko: '韩语', ru: '俄语' }         ;
                                              
export const providers = {
  openai: 'OpenAI 兼容 · Audio Speech', gptSovits: 'GPT-SoVITS · API v2',
  azure: 'Azure Speech · SSML', http: '自定义 HTTP · JSON',
}         ;
                                                    
                             
                   
                
 
                                                 
                       
               
                 
                
                    
 
                               
                        
                      
                 
                       
 
                              
                                                                                
                                 
                                      
                  
                  
                      
                           
                      
                          
                     
                     
                         
                    
                    
                                 
                      
                
                                            
                                     
                      
                             
                                         
                            
                           
                    
                    
                        
                              
 
                                                                              
                                             
  
export function defaultMediaConfig()              {
  return {
    visionRoute: null, translationRoute: null,
    chatUrl: '', chatKey: '', visionModel: '', translationModel: '', tagUploads: false,
    collectGroups: [], confidence: 90, dailyLimit: 20,
    speechEnabled: false, speechUrl: '', speechKey: '', speechProvider: 'openai',
    speechModel: '', voice: '', voices: {}, scope: 'direct', probability: 20, delivery: 'both',
    languageMode: 'original', readLanguages: ['zh', 'ja', 'en'], targetLanguage: 'zh', emotions: false,
    reference: '', referenceText: '', referenceLanguage: 'zh',
  };
}
export function publicMediaConfig({ chatKey, speechKey, ...config }             )                    {
  return { ...config, hasChatKey: !!chatKey, hasSpeechKey: !!speechKey };
}
export function visionConfigured(c             ) {
  return !!(c.visionRoute || (c.chatUrl && c.visionModel));
}
export function customTranslation(c             ) {
  return c.translationModel || (!c.visionRoute ? c.visionModel : '');
}
export function supportsEmotion(provider                , model        )          {
  return provider === 'azure' || provider === 'http' ||
    (provider === 'openai' && !!model && !/^tts-1(?:-|$)/i.test(model));
}
export function canSendSticker(item                                      , room         )          {
  return (!item.status || item.status === 'ready') && (item.source !== 'group' || room === 'group');
}
export function invalid(message        )        {
  throw Object.assign(new Error(message), { statusCode: 400 });
}
function endpoint(value        )         {
  if (!value) return '';
  let url     ;
  try { url = new URL(value); } catch { return invalid('请输入完整的模型接口地址'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) invalid('模型接口仅支持 HTTPS 或本机回环 HTTP');
  if (url.username || url.password || url.search || url.hash) invalid('接口地址不能包含凭证、查询参数或片段');
  return url.href;
}

export function parseMediaConfig(previous             , input                         , groups          )              {
  const next = { ...previous };
  const defaults = defaultMediaConfig();
  const ids = Object.keys(languages)              ;
  const text = (s         , limit = 256) => {
    if (typeof s !== 'string' || s.length > limit || /[\u0000-\u001f]/.test(s)) invalid('字段过长或含有控制字符');
    return s.trim();
  };
  for (const [key, value] of Object.entries(input)) {
    if (key === 'hasChatKey' || key === 'hasSpeechKey') continue;
    if (!Object.hasOwn(defaults, key)) invalid('未知的多模态配置项');
    if (key === 'visionRoute' || key === 'translationRoute') {
      if (value === null) { next[key] = null; continue; }
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2 ||
          !Object.hasOwn(value, 'provider') || !Object.hasOwn(value, 'model')) invalid('DSH 模型选择无效');
      const route = value                           ;
      const provider = text(route.provider, 256);
      const model = text(route.model, 512);
      if (!provider || !model) invalid('请选择完整的 DSH 模型');
      next[key] = { provider, model };
      continue;
    }
    const base = defaults[key                     ];
    if (typeof value !== typeof base) invalid('配置字段类型错误');
    if (key === 'readLanguages' || key === 'collectGroups') {
      if (!Array.isArray(value) || value.some(v => !(key === 'collectGroups' ? groups : ids).includes(v))) {
        invalid('语种或群绑定无效，请刷新后重试');
      }
      Object.assign(next, { [key]: [...new Set(value)] });
    } else if (key === 'voices') {
      if (!value || Array.isArray(value)) invalid('分语种音色配置无效');
      next.voices = {};
      for (const [id, name] of Object.entries(value)) {
        if (!ids.includes(id            )) invalid('语种无效');
        next.voices[id            ] = text(name, 128);
      }
    } else {
      Object.assign(next, { [key]: typeof value === 'string' ? text(value, key.endsWith('Key') ? 4096 : 512) : value });
    }
  }
  for (const [choices, selected] of [
    [Object.keys(providers), next.speechProvider], [ids, next.targetLanguage], [ids, next.referenceLanguage],
    [['original', 'translate'], next.languageMode], [['both', 'voice'], next.delivery], [['direct', 'group', 'both'], next.scope],
  ]         ) {
    if (!(choices                     ).includes(selected)) invalid('多模态选项无效');
  }
  for (const [n, min, max] of [[next.confidence, 80, 100], [next.probability, 0, 100], [next.dailyLimit, 1, 200]]) {
    if (!Number.isInteger(n) || n < min || n > max) invalid('概率、置信度或每日上限超出范围');
  }
  next.chatUrl = endpoint(next.chatUrl);
  next.speechUrl = endpoint(next.speechUrl);
  // A saved secret may never follow a newly selected endpoint.
  if (next.chatUrl !== previous.chatUrl && input.chatKey === undefined) next.chatKey = '';
  if (next.speechUrl !== previous.speechUrl && input.speechKey === undefined) next.speechKey = '';
  if ((next.tagUploads || next.collectGroups.length) && !visionConfigured(next)) invalid('请选择 DSH 识图模型或填写自定义识图接口和模型');
  next.emotions &&= supportsEmotion(next.speechProvider, next.speechModel);
  if (next.speechEnabled) {
    if (!next.speechUrl) invalid('请填写语音合成接口');
    if (next.languageMode === 'translate' && !next.translationRoute && !(next.chatUrl && customTranslation(next))) invalid('指定语音语言需要翻译接口与模型');
    if (next.languageMode === 'original' && !next.readLanguages.length) invalid('请至少选择一个朗读语种');
    if (next.speechProvider === 'openai' && !next.speechModel) invalid('请填写语音模型名');
    if (next.speechProvider === 'gptSovits' && !next.reference) invalid('请填写合成服务端的参考音频路径');
    if (['azure', 'openai'].includes(next.speechProvider) && !next.voice &&
        (next.languageMode === 'original' ? next.readLanguages : [next.targetLanguage]).some(l => !next.voices[l])) {
      invalid('请填写默认音色或为每个启用语种指定音色');
    }
  }
  return next;
}


//# sourceURL=multimodal.ts