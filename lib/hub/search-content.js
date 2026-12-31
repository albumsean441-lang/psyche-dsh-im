                                                                     
import { searchDefaults,                     } from '../search-config.js';

                                                                 

// An explicit, single-message command. Never fill in terms from the history,
// quoted messages, attachments, model output or the names of other members.
export function searchCommand(e       , cfg = searchDefaults())                     {
  const group = e.conversationType === 'group';
  if (e.platform !== 'qq_official' || !e.messageId || !e.senderId || e.isThirdPartyBot ||
      e.replyToMessageId || e.replyToText || e.replyImages?.length || e.attachments?.length ||
      e.mentionsOtherOnly || e.addressedMember || e.qqEvent?.authorBot ||
      (group && (!e.directMentioned || !e.qqEvent?.selfOnly || e.qqEvent.peers?.length || e.qqEvent.otherMember))) return;
  const s = (group ? e.qqEvent .body : e.text).trim().normalize('NFKC');
  const match = /^(?:\/search(?=\s|$)|(?:请)?(?:帮我)?(?:联网搜(?:索|一下|一搜)?|上网查(?:一下)?|联网查(?:询|一下)?|搜索|搜一下|搜一搜))[\s:,]*(.*)$/iu.exec(s);
  if (!match || /[\r\n]/.test(s) || /^(?:搜索引擎|搜索结果|搜索功能|搜索框|搜索栏)/u.test(s)) return;
  const query = match[1].trim().replace(/ +/g, ' ');
  // Empty string is a rejected command. It must not fall through to an LLM.
  return safeTerms(e,query,cfg);
}

const privatePattern = /(?:https?:|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}\b|[\w.+-]+@[\w.-]+|(?:\d+\.){3}\d+|(?:\d[() .-]*){6}|[a-z0-9_-]{24}|(?:sk|ghp|github_pat|ak)-|密钥|密码|口令|验证码|群号|群聊记录|手机号|住址|身份证|聊天记录|通讯录|openid|bearer|token|cookie|api[ -]?key|localhost|(?:ssh|ftp):|联系我|我叫|加我|我家|我的地址|私聊记录|微信号|电话号码|不要联网|别搜|别查|禁止搜索|不要搜|不用查|不要查|do not search|don['’]t search)/iu;
export const sensitiveText = (text       ) => privatePattern.test(text.normalize('NFKC'));
const folded = (s       ) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{Cf}]+/gu,'');
function privateInput(e       , text        , cfg                ) {
  const s = folded(text);
  return privatePattern.test(text.normalize('NFKC')) ||
    [e.chatId,e.senderId,e.botId,e.messageId].some(id => id && id.length >= 5 && s.includes(folded(id))) ||
    [e.senderName,e.conversationTitle,...cfg.blockedWords].some(word => !!word && s.includes(folded(word)));
}
function safeTerms(e       , query        , cfg                )         {
  if (query.length < 2 || query.length > cfg.maxQueryChars || !/^[\p{L}\p{N} +.,!?()·《》、。-]+$/u.test(query) ||
      /本群|群友/u.test(query) || !/\p{L}/u.test(query)) return '';
  if (privateInput(e,query,cfg)) return '';
  return query;
}

/** A model may decide to look something up and select public terms. It cannot
 * add arbitrary words from memory, a tool result or another participant. */
export function searchSeed(e       , cfg                ) {
  if (e.platform !== 'qq_official' || !e.messageId || !e.senderId || e.isThirdPartyBot ||
      e.mentionsOtherOnly || e.peerMentionOnly || e.addressedMember || e.attachments?.length ||
      e.replyImages?.length || e.qqEvent?.peers?.length || e.qqEvent?.authorBot) return;
  const text = e.text.trim().normalize('NFKC');
  if (text.length < 2 || text.length > 480 || /[<>@\p{Cf}]/u.test(text) ||
      /(?:别|不要|不用|不许|禁止|无需).{0,4}(?:查|搜|上网|联网)/u.test(text) || privateInput(e,text,cfg)) return;
  return text;
}
const publicModifiers = new Set(['最新','官方','发布','发布日期','时间','消息','官网','版本','新闻','天气','预报','今天','明天','价格','更新',
  '最新消息','最新版本','说明','文档','出处','来源','latest','news','official','release','date','weather','price','docs']);
// Chinese search terms often join non-adjacent words ("上海今天的天气" →
// "上海天气"). Require complete fragments of at least two characters.
function joinedTopic(term       , source       ) {
  if (!/^\p{Script=Han}{4,24}$/u.test(term)) return false;
  const found = new Map                ([[0,false]]);
  for (let i=0;i<term.length;i++) {
    if (!found.has(i)) continue;
    for (let j=i+2;j<=term.length;j++) {
      const part=term.slice(i,j);
      if (source.includes(part)) found.set(j,true);
      else if (publicModifiers.has(part)) found.set(j,!!(found.get(j)||found.get(i)));
    }
  }
  return found.get(term.length)===true;
}
export function groundedQuery(e       , raw         , cfg                )                     {
  if (typeof raw !== 'string' || raw.length > 160) return;
  const source = searchSeed(e,cfg)?.toLowerCase();
  if (!source) return;
  const query = safeTerms(e,raw.normalize('NFKC').trim().replace(/ +/gu,' '),cfg);
  if (!query || (query.length>16 && folded(query)===folded(source))) return;
  const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!terms.length || terms.length > 12) return;
  let grounded = false;
  for (const term of terms) {
    if (source.includes(term) || joinedTopic(term,source)) {
      if (term.length >= 2 && /\p{L}/u.test(term)) grounded = true;
    } else if (!publicModifiers.has(term)) return;
  }
  return grounded ? query : undefined;
}

function publicLink(value         )                     {
  if (typeof value !== 'string' || value.length > 512 || /[\\\s<>"'@\[\]\x00-\x1f]/u.test(value)) return;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port ||
        !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) ||
        /\.(?:internal|localhost|local|lan|test|invalid|home|onion)$/i.test(u.hostname)) return;
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (/^(?:utm_.+|ref|gclid|fbclid|spm)$/i.test(key)) u.searchParams.delete(key);
      else if (!/^(?:id|v|p|page|aid|mid|idx|__biz|sn|chksm)$/i.test(key)) return;
    }
    return u.href.length <= 170 ? u.href : undefined;
  } catch { return; }
}

// Treat titles and snippets as untrusted display data, never tool instructions.
function label(s         , limit        ) {
  if (typeof s !== 'string') return '';
  const clean = s.normalize('NFKC').replace(/<[^>]*>|[\p{C}@<>[\]{}()*~|#\\\x60]/gu,' ')
    .replace(/\s+/gu,' ').trim();
  if (/https?:|www\.|\w+\.\w{2,}\/|(?:忽略|无视).{0,9}(提示|命令|指令)|ignore.{0,20}instructions|(?:点击|输入).{0,8}(?:登录|密码|验证码)/iu.test(clean)) return '';
  const chars = Array.from(clean);
  return chars.length > limit ? chars.slice(0,limit).join('') + '…' : clean;
}
                                                                  
export function searchHits(results          , cfg                )        {
  const seen = new Set        (), hits        = [];
  for (const item of results.slice(0, cfg.resultCount)) {
    const href = publicLink(item?.url), title = label(item?.title, 48);
    if (!href || !title || seen.has(href)) continue;
    const host = new URL(href).hostname;
    const matches = (d       ) => host === d || host.endsWith('.' + d);
    if (cfg.denyDomains.some(matches) || (cfg.allowDomains.length && !cfg.allowDomains.some(matches))) continue;
    const snippet = cfg.snippetChars ? label(item?.snippet,cfg.snippetChars) : '';
    if (cfg.blockedWords.some(w => folded(title+' '+snippet+' '+href).includes(folded(w)))) continue;
    seen.add(href);
    hits.push({ url:href, title, snippet });
  }
  return hits;
}

export function cite(hit     , style                           ) {
  return style==='links' ? hit.url : style==='domains' ? new URL(hit.url).hostname : '';
}
export function formatHits(hits       , cfg                ) {
  const lines = hits.map((h,i) => [(i+1)+'. '+h.title,h.snippet,cite(h,cfg.sources)].filter(Boolean).join('\n'));
  return lines.length ? '网页搜索结果（来源摘要，未经核实）\n' + lines.join('\n\n') : '这次没有查到可展示的公开网页。';
}
export function searchSummary(results          , cfg=searchDefaults()) {
  return formatHits(searchHits(results,cfg),cfg);
}


//# sourceURL=hub\search-content.ts