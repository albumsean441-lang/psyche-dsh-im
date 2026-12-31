// Shared validation and defaults for the authenticated IM settings panel and host.
export const searchModes = ['off','manual','addressed','auto']         ;
                                                    
                                                                                              
export const sourceStyles = ['links','domains','none']         ;
export const searchRanges = {
  dailyLimit: [1,2000], groupLimit: [1,1000], ownerLimit: [1,1000],
  groupCooldown: [0,3600], ownerCooldown: [0,3600], perTurn: [1,3], timeoutSeconds: [2,45],
  maxAgeSeconds: [15,300], resultCount: [1,5], snippetChars: [0,240], maxQueryChars: [8,100],
}         ;
                                                                         
                   
                     
                                       
                         
                         
                        
  
export const searchDefaults = ()                 => ({
  mode: 'auto', shortcuts: true, sources: 'links', dailyLimit: 100, ownerLimit: 40, groupLimit: 25,
  ownerCooldown: 5, groupCooldown: 20, perTurn: 1, timeoutSeconds: 12, maxAgeSeconds: 90,
  resultCount: 3, snippetChars: 100, maxQueryChars: 80, blockedWords: [], allowDomains: [], denyDomains: [],
});

function invalid(field        )        {
  throw Object.assign(new Error('联网搜索设置无效，请检查 ' + field), { statusCode: 400 });
}
function fields(input         , keys          )                         {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(k => !keys.includes(k))) invalid('字段');
  return input                          ;
}
function integer(n         , range                   , key        )         {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < range[0] || n > range[1]) invalid(key);
  return n;
}
function choice                  (v         , options              , field        )    {
  if (typeof v !== 'string' || !options.includes(v     )) invalid(field);
  return v     ;
}
function list(v         , domain         )           {
  if (!Array.isArray(v) || v.length > 64) invalid('过滤列表，至多 64 项');
  const result = new Set        ();
  for (const val of v) {
    if (typeof val !== 'string') invalid('过滤项');
    const s = val.trim().normalize('NFKC').toLowerCase();
    if (!s) continue;
    if (s.length > (domain ? 128 : 32) || /[\p{C}<>]/u.test(s)) invalid('过滤项');
    if (domain && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(s)) invalid('域名，请勿填写网址或路径');
    result.add(s);
  }
  return [...result];
}
export function parseSearchSettings(before                , input         )                 {
  const patch = fields(input,Object.keys(searchDefaults()));
  const next = { ...before };
  for (const key of Object.keys(searchRanges)                                 ) {
    if (Object.hasOwn(patch,key)) next[key] = integer(patch[key],searchRanges[key],key);
  }
  if ('mode' in patch) next.mode = choice(patch.mode,searchModes,'模式');
  if ('sources' in patch) next.sources = choice(patch.sources,sourceStyles,'来源显示');
  if ('shortcuts' in patch) {
    if (typeof patch.shortcuts !== 'boolean') invalid('快捷指令');
    next.shortcuts = patch.shortcuts;
  }
  for (const key of ['blockedWords','allowDomains','denyDomains']         ) {
    if (key in patch) next[key] = list(patch[key],key !== 'blockedWords');
  }
  return next;
}

export function parseSearchRule(input         )             {
  const patch = fields(input,['mode','dailyLimit','cooldownSeconds']);
  const next             = {};
  if ('mode' in patch) next.mode = choice(patch.mode,searchModes,'会话模式');
  if ('dailyLimit' in patch) next.dailyLimit = integer(patch.dailyLimit,searchRanges.groupLimit,'会话限额');
  if ('cooldownSeconds' in patch) next.cooldownSeconds = integer(patch.cooldownSeconds,searchRanges.groupCooldown,'会话冷却');
  return next;
}

export function searchPolicy(cfg                , binding                                                                                ) {
  const group = binding.conversationType === 'group';
  const rule = binding.searchRule ?? {};
  const level = Math.min(searchModes.indexOf(cfg.mode),searchModes.indexOf(rule.mode ?? cfg.mode));
  return {
    mode: binding.searchEnabled ? searchModes[level] ?? 'off' : 'off',
    dailyLimit: Math.min(cfg.dailyLimit, rule.dailyLimit ?? (group ? cfg.groupLimit : cfg.ownerLimit)),
    cooldownSeconds: rule.cooldownSeconds ?? (group ? cfg.groupCooldown : cfg.ownerCooldown),
  };
}


//# sourceURL=search-config.ts