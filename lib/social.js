/** Bounded, group-local induction from addressed request / bot reply pairs. */
import { createHmac, randomUUID } from 'node:crypto';

export const socialToolName = 'psyche_call_group_bot';
export const validMember = (v         )              => typeof v === 'string' && /^[\w-]{1,96}$/.test(v);
                                                          
                                                                                      
                                                                                    
                           
                   
                       
                  
                   
                   
                
                
                  
                        
 
                                            
             
                 
                      
                                                           
                     
                  
 
                             
               
                    
                          
                 
              
                
                   
                     
                          
                                           
 
export function newRoom(now        )             {
  return { salt: randomUUID(), enabledAt: now, candidates: [], seen: [], day: '', count: 0, lastCall: 0, lastStatus: '' };
}
export function digest(room            , value        ) {
  return createHmac('sha256', room.salt).update(value).digest('hex').slice(0, 24);
}

const forbidden = /设置|改名|修改|解除|重置|管理|充值|转账|发放|支付|购买|下单|兑换|红包|签到|抽奖|登录|绑定|授权|删除|撤回|踢|禁言|切换|开关|开启|关闭|启动|重启|添加|发送|调用|执行|运行|下载|上传|文件|私聊|地址|口令|密码|密钥|令牌|admin|kick|ban|mute|del|remove|clear|reset|restart|start|stop|shutdown|edit|send|post|add|bind|login|auth|token|secret|file|exec|run|cmd|set|pay|buy|give|drop|sudo|write|upload|download|install|shell|config|grant|invite|call|sign/i;
const place = /^\p{Script=Han}{2,10}$/u;
const math = /^\d{1,5}(?:[+*/-]\d{1,5}){1,3}$/;
const token = /^(?:[\/!#][a-zA-Z\p{Script=Han}]{1,16}|[a-zA-Z\p{Script=Han}]{2,12})$/u;
const weatherVerb = /^(?:[!#\/])?(?:查天气|天气预报|天气|气温|weather|tq)$/i;

// Only store fixed words and typed placeholders. Never reissue an observed
// game action: "me" and implicit account selection bind to the sender.
const gameVerb = /^(?:\/(?:今日猪猪|猪猪加抽|我的猪圈|铜钱中心|猪猪详情|看视频赚铜钱|今日运势|游戏菜单|近期随机战绩|近期排位战绩|单船数据查询|筛选船只数据|wws近期|wws单船|wws圣诞船池)|\/?wws)$/iu;
const gameWord = /^(?:me|ship|ships|recent|rank|random|overall|stats|pvp|pve|asia|eu|na|ru|cn|单船|近期|排位|随机|全局|战绩|圣诞船池)$/iu;
function observedExample(text        )                                            {
  const [verb, ...args] = text.split(/ +/);
  if ((!gameVerb.test(verb) && (!/^[!#\/]/.test(verb) || !token.test(verb) || !args.length)) ||
      args.length > 6 || args.some(v =>
    !/^[\p{Script=Han}a-zA-Z\d_-]{1,24}$/u.test(v) || /^(?:update|delete|unbind|apply|更新|领取)$/i.test(v))) return;
  const shape = args.map(v => gameWord.test(v) ? v.toLowerCase() :
    /^\d{1,3}(?:天|场)?$/u.test(v) ? '〈数量〉' : '〈参数〉').join(' ');
  return { verb, value: args.join(' '), slot: 'observed', space: shape ? ' ' : '', shape };
}

export function failedReceipt(text        ) {
  return /失败|错误|有误|无法|未找到|不存在|看不懂|不足|不支持|未知|无效|异常|拒绝|权限|缺少|超时|频繁|重试|格式|未绑定|未查询到|(?:暂无|没有|无).{0,12}(?:数据|记录|战绩)|error|unknown|failed|denied/i.test(text.slice(0, 500));
}

export function replyWindow(room            , target        ) {
  const times = room.candidates.filter(c => c.target === target).flatMap(c => c.samples)
    .filter(e => e.quoted && !e.unverified && e.latency != null).map(e => e.latency ).sort((a, b) => a - b);
  // Weak matches cannot expand their own window.
  return times.length < 4 ? 20_000 : Math.min(30_000, Math.max(12_000, times[Math.ceil(times.length * 0.9) - 1] + 4000));
}

// Discover literal verbs (including previously unseen slash commands) and the
// separator independently of the response type. Never generalize to free text.
export function parseExample(text        )                                            {
  if (text.length > 80 || forbidden.test(text) || /[\r\n]/.test(text)) return;
  const parts = text.split(' ');
  if (gameVerb.test(parts[0]) || text.length > 36 || parts.length > 2) return observedExample(text);
  if (parts[1] === '') return;
  let [verb, value = ''] = parts;
  if (!value) {
    const match = verb.match(/^([!#\/]?(?:查天气|天气预报|天气|气温|weather|tq))(\p{Script=Han}{2,10})$/iu);
    if (match) [, verb, value] = match;
  }
  if (!token.test(verb)) return;
  // Avoid collecting arbitrary conversational fragments as zero-argument verbs.
  if (!/^[!#\/]/.test(verb) && !weatherVerb.test(verb) &&
      !/^(?:帮助|菜单|指令|功能|查询|计算|算式|时间|时钟|日期|几点了|状态|延迟|help|menu|ping|status|time|calc|date)$/i.test(verb)) return;
  const slot = !value ? 'none' : math.test(value) ? 'math' : place.test(value) ? 'place' : null;
  if (!slot) return observedExample(text);
  return { verb, value, slot, space: parts.length === 2 ? ' ' : '' };
}

export function inferEffect(output        , value        , pattern          )                {
  const s = output.slice(0, 500);
  if (!s || failedReceipt(s)) return null;
  if (pattern?.slot === 'observed') {
    if (/猪猪|猪圈|铜钱|运势|抽到|猪币|图鉴|游戏菜单/.test(s)) return '游戏互动';
    if (/船池|舰船列表/.test(s)) return '船池';
    if (/单船|舰船数据|船只数据/.test(s)) return '单船数据';
    if (/胜率|战绩|场均伤害|战斗场次/.test(s)) return '战绩';
    return null;
  }
  if (forbidden.test(s.replace(/设置|登录|文件|管理|开启|关闭/g, ''))) return null;
  if (/(?:-?\d+(?:\.\d+)?\s*(?:°[cC]?|℃|摄氏度)|气温|天气预报|空气质量|相对湿度)/.test(s)) return '天气';
  if (math.test(value) && /(?:答|结果|[=＝]|^)\s*[:：]?\s*[-+]?\d+(?:\.\d+)?\s*$/u.test(s)) return '计算';
  if (/帮助|指令列表|命令列表|功能列表|使用说明|菜单|available commands/i.test(s)) return '帮助';
  if (/pong|延迟|运行时间|运行状态|在线时长|uptime/i.test(s)) return '状态';
  if (/(?:现在|当前|时间|北京时间|UTC|time).{0,10}\d{1,2}[:：]\d{2}|^\d{1,2}:\d{2}(:\d{2})?$/i.test(s)) return '时间';
  return null;
}

export function renderCommand(pattern         , value        )                     {
  if (pattern.slot === 'observed' || pattern.shape != null) return;
  const text = pattern.verb + pattern.space + value;
  const parsed = parseExample(text);
  if (!parsed || parsed.verb !== pattern.verb || parsed.slot !== pattern.slot || parsed.space !== pattern.space ||
      parsed.value !== value) return;
  return text;
}

export function describe(c           ) {
  const weights = new Map                ();
  const unverified = c.samples.filter(s => s.unverified).length;
  const images = c.samples.filter(s => s.image).length;
  const classified = c.samples.filter(s => s.visual).length;
  const pending = c.samples.filter(s => s.image && !s.effect && !s.failed).length;
  const times = c.samples.flatMap(s => s.latency == null ? [] : [s.latency]).sort((a, b) => a - b);
  const median = times.length ? Math.round(times[Math.floor((times.length - 1) / 2)] / 100) / 10 : null;
  for (const item of c.samples) {
    if (!item.effect || item.failed) continue;
    const weight = (item.quoted ? 1 : 0.4) * (item.visual ? 0.8 : 1) * (item.unverified ? 0.25 : 1);
    weights.set(item.effect, (weights.get(item.effect) ?? 0) + weight);
  }
  const [effect, support] = [...weights].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const matches = c.samples.filter(s => s.effect && s.effect === effect);
  const speakers = new Set(matches.map(s => s.actor)).size;
  const values = new Set(matches.map(s => s.value)).size;
  const quotes = matches.filter(s => s.quoted).length;
  const errors = c.samples.length - matches.length - pending;
  const confidence = !effect ? 0 : Math.round(100 * (1 + support) / (2 + support + errors * 1.5 + pending * 0.5));
  const trusted = matches.filter(s => !s.unverified && !s.visual && !s.failed);
  const verifiedSupport = trusted.reduce((sum, s) => sum + (s.quoted ? 1 : 0.4), 0);
  const verifiedScore = Math.round(100 * (1 + verifiedSupport) / (2 + verifiedSupport + errors * 1.5 + pending * 0.5));
  // A response label alone does not prove read-only semantics. Require
  // a compatible, narrowly scoped verb as well as independent human review.
  const verb = c.verb.replace(/^[\/!#]/, '');
  const allowed = effect === '天气' ? weatherVerb.test(c.verb) && c.slot !== 'math'
    : effect === '计算' ? /^(计算|算式|calc|math|calculate|jsq)$/i.test(verb) && c.slot === 'math'
    : c.slot === 'none' && (
      (effect === '帮助' && /^(帮助|菜单|指令|功能|help|menu|commands|bz)$/i.test(verb)) ||
      (effect === '状态' && /^(状态|延迟|ping|status|uptime)$/i.test(verb)) ||
      (effect === '时间' && /^(时间|时钟|日期|几点了|time|date|clock)$/i.test(verb)));
  const reason = c.slot === 'observed'
    ? /(?:^| )me(?: |$)/i.test(c.shape ?? '') ? '只观察，me 指向实际发令账号'
      : /猪|铜钱|运势|游戏/.test(c.verb) ? '只观察，可能改变游戏状态' : '只观察，账号归属或查询范围未核实'
    : !effect ? '尚未识别有效回复' : !allowed ? '只观察，未匹配只读用途'
    : new Set(trusted.map(s => s.actor)).size < 2 ? '需要两位身份明确的不同示范者'
    : trusted.length < 3 || trusted.filter(s => s.quoted).length < 2 ? '需要三次一致的文字结果，其中两次有引用'
    : c.slot !== 'none' && new Set(trusted.map(s => s.value)).size < 2 ? '还需不同的参数样本'
    : verifiedScore < 72 ? '可核实的文字证据置信度不足 72%' : '';
  const suffix = c.slot === 'observed' ? c.shape ?? '' : c.slot === 'none' ? '' : c.slot === 'place' ? '〈地名〉' : '〈算式〉';
  const syntax = c.verb + c.space + suffix;
  return { effect, syntax, suffix, speakers, values, quotes, matches: matches.length, errors, confidence, reason,
    images, classified, pending, median, unverified, total: c.samples.length };
}

export function learn(room            , pattern         , target        , sample          , now        ) {
  let item = room.candidates.find(c => c.verb === pattern.verb && c.slot === pattern.slot &&
    c.space === pattern.space && c.shape === pattern.shape && c.target === target);
  if (item?.rejected || (!item && !sample.effect && !sample.image && pattern.slot !== 'observed')) return;
  if (!item) {
    if (room.candidates.length >= 40) {
      const stale = room.candidates.filter(c => !c.approved && !c.rejected).sort((a, b) => a.updated - b.updated)[0];
      if (!stale) return;
      room.candidates.splice(room.candidates.indexOf(stale), 1);
    }
    item = { id: randomUUID(), verb: pattern.verb, slot: pattern.slot, space: pattern.space,
      target, shape: pattern.shape, samples: [], updated: now };
    room.candidates.push(item);
  }
  item.samples = [...item.samples.slice(-23), sample];
  refreshEvidence(room, item, now);
  return item;
}

export function refreshEvidence(room            , item           , now        ) {
  item.updated = Math.max(now, item.updated + 1);
  const view = describe(item);
  if (item.approved && (view.reason || item.approved.effect !== view.effect ||
      item.samples.slice(-2).every(s => s.effect !== item .approved .effect))) {
    delete item.approved;
    room.lastStatus = '回复与预期不符，已撤销该指令的授权';
  }
}


//# sourceURL=social.ts