// 拼多多百亿补贴会员自动打卡，Egern 版
// 由 Quantumult X 脚本迁移，使用 Egern Script API

const NAME = "拼多多打卡";
const STATE_KEY = "pdd_egern_state_v1";
const API_BASE = "https://m.pinduoduo.net/proxy/api/api";
const DEFAULT_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Model/iPhone15,3 phh_ios_version/8.35.0 phh_ios_build/202612071710 pversion/0";
const PAGE_URL = "https://m.pinduoduo.net/tandy_vase.html?__rp_name=xbrand_points_landing&_pdd_fs=1&_pdd_tc=ffffff&_pdd_sbs=1&access_from=home&anchor_module=point_sign_module";

function load(ctx) {
  try { return ctx.storage.getJSON(STATE_KEY) || {}; } catch (_) { return {}; }
}
function save(ctx, state) {
  ctx.storage.setJSON(STATE_KEY, state);
}
function notify(ctx, title, body) {
  ctx.notify({ title: NAME + "：" + title, body: body || "" });
}
function log(ctx, message) {
  console.log("[" + NAME + "] " + message);
}
function header(headers, name) {
  try { return String(headers.get(name) || "").trim(); }
  catch (_) {
    const keys = Object.keys(headers || {});
    const key = keys.find(k => k.toLowerCase() === name.toLowerCase());
    return key ? String(headers[key] || "").trim() : "";
  }
}
function parseCookie(str) {
  const map = {};
  String(str || "").split(";").forEach(part => {
    const i = part.indexOf("=");
    if (i <= 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) map[k] = v;
  });
  return map;
}
function mergeCookies(dst, src) {
  let changed = false;
  Object.keys(src || {}).forEach(k => {
    const v = String(src[k] || "");
    if (v && dst[k] !== v) { dst[k] = v; changed = true; }
  });
  return changed;
}
function capture(ctx) {
  if (ctx.env && ctx.env.AUTO_CAPTURE === "false") return;

  const req = ctx.request;
  if (!req) return;
    notify(ctx, "调试", "捕获入口已触发：" + req.url);
  const url = String(req.url || "");
  const h = req.headers;
  const st = load(ctx);
  const apiHost = /^https?:\/\/api\.pinduoduo\.com\//i.test(url);
  const bucket = apiHost ? "apiCookies" : "cookies";
  if (!st[bucket]) st[bucket] = {};
  let dirty = mergeCookies(st[bucket], parseCookie(header(h, "cookie")));

  const oldToken = st.token || "";
  const web = st.cookies || {};
  const token = header(h, "accesstoken");
  if (token && token !== oldToken) {
    st.token = token;
    st.cookies = st.cookies || {};
    st.cookies.PDDAccessToken = token;
    dirty = true;
  } else if (!oldToken && web.PDDAccessToken) {
    st.token = web.PDDAccessToken;
    dirty = true;
  }

  const uidMatch = url.match(/[?&]pdduid=(\d+)/);
  const uid = (uidMatch && uidMatch[1] !== "0" ? uidMatch[1] : "") ||
    (web.pdd_user_id && web.pdd_user_id !== "0" ? web.pdd_user_id : "");
  if (uid && uid !== st.uid) { st.uid = uid; dirty = true; }
  if (web.pdd_user_uin && web.pdd_user_uin !== st.uin) { st.uin = web.pdd_user_uin; dirty = true; }

  const anti = header(h, "anti-token");
  if (anti && anti.length >= 20 && anti !== st.antiToken) { st.antiToken = anti; dirty = true; }

  const ua = header(h, "user-agent");
  if (ua && !apiHost && /iPhone|iPad|Android/i.test(ua) && ua !== st.ua) { st.ua = ua; dirty = true; }
  const referer = header(h, "referer");
  if (referer && /xbrand_points_landing|tandy_vase/i.test(referer) && referer !== st.pageUrl) {
    st.pageUrl = referer; dirty = true;
  }

  
if (dirty) {
  st.updatedAt = Date.now();
  save(ctx, st);
}

// 首次确认 Token 和用户 ID 均已获取时通知一次
if (st.token && st.uid && !st.captureNotified) {
  st.captureNotified = true;
  save(ctx, st);
  notify(ctx, "CK 获取成功", "AccessToken 和用户 ID 已获取并保存，每日自动打卡已就绪");
}

// Token 真正发生变化时通知更新
else if (st.token && st.token !== oldToken) {
  notify(ctx, "CK 已更新", "已捕获新的登录凭证");
}

}
function cookieLine(st) {
  const map = Object.assign({}, st.cookies || {});
  if (st.token) map.PDDAccessToken = st.token;
  if (st.uid) map.pdd_user_id = st.uid;
  if (st.uin) map.pdd_user_uin = st.uin;
  return Object.keys(map).filter(k => map[k] !== undefined && map[k] !== "")
    .map(k => k + "=" + map[k]).join("; ");
}
async function post(ctx, st, path, payload) {
  const url = API_BASE + path + (path.includes("?") ? "&" : "?") +
    "pdduid=" + encodeURIComponent(st.uid || "0");
  const headers = {
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh-Hans;q=0.9",
    "Content-Type": "application/json;charset=UTF-8",
    "Origin": "https://m.pinduoduo.net",
    "Referer": st.pageUrl || PAGE_URL,
    "User-Agent": st.ua || DEFAULT_UA,
    "Cookie": cookieLine(st),
    "p-mode": "1"
  };
  if (st.antiToken) headers["anti-token"] = st.antiToken;
  const resp = await ctx.http.post(url, {
    headers,
    body: JSON.stringify(payload || {}),
    timeout: 20000
  });
  const body = await resp.text();
  let json = null;
  try { json = JSON.parse(body); } catch (_) {}
  return { status: resp.status, json, body };
}
function codeOf(j) {
  if (!j || typeof j !== "object") return null;
  const n = j.error_code !== undefined ? Number(j.error_code) :
    (j.errorCode !== undefined ? Number(j.errorCode) : NaN);
  return Number.isFinite(n) ? n : null;
}
function messageOf(j) {
  return j && typeof j === "object" ?
    String(j.error_msg || j.errorMsg || j.message || j.toast || "") : "";
}
function authFail(j) { return [40001, 40003, 43058].includes(codeOf(j)); }
function risk(j) {
  return [54001, 54002, 54003, 43042, 10018].includes(codeOf(j)) ||
    /风控|验证|拦截|频繁|异常|anti/i.test(messageOf(j));
}
function analyze(j) {
  const root = (j && (j.result || j.data)) || {};
  const si = root.signIn || root.sign_in || {};
  const raw = si.sevenSignItemList || si.seven_sign_item_list || [];
  const list = Array.isArray(raw) ? raw : [];
  const btn = Number(si.signBtnStatus !== undefined ? si.signBtnStatus : si.sign_btn_status);
  let today = list.find(x => x && (x.todayItem === true || x.today_item === true));
  if (!today) today = list.find(x => x && [0, 3].includes(Number(x.status)));
  const status = today ? Number(today.status) : -1;
  const draw = !!(today && (today.isDraw === true || today.is_draw === true));
  let state = "unknown";
  if (draw) state = "draw";
  else if (today && status === 0) state = "can";
  else if (today && [1, 3].includes(status)) state = "signed";
  else if (!today && btn === 0) state = "can";
  else if (!today && btn > 0) state = "signed";
  else if (status === 4) state = "notSign";
  const d = si.signInStatus !== undefined ? si.signInStatus : si.sign_in_status;
  const p = root.point !== undefined ? root.point : root.userPoint;
  return {
    state, status, btn, isDraw: draw,
    days: d !== undefined && d !== null && d !== "" && Number.isFinite(Number(d)) ? Number(d) : null,
    point: p !== undefined && p !== null && p !== "" && Number.isFinite(Number(p)) ? Number(p) : null,
    hasSignModule: !!(root.signIn || root.sign_in)
  };
}
function summary(i) {
  const a = [];
  if (i.point !== null) a.push("积分：" + i.point);
  if (i.days !== null) a.push("连续打卡：" + i.days + " 天");
  return a.join("\n");
}
function today() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
async function runCheckin(ctx) {
  const st = load(ctx);
  if (!st.token && !st.uid) {
    notify(ctx, "未获取到 CK", "请先打开拼多多 App 的百亿补贴会员打卡页一次，自动获取登录凭证");
    return;
  }
  if (!st.token || !st.uid) {
    notify(ctx, "CK 不完整", "缺少 " + (!st.token ? "PDDAccessToken" : "pdd_user_id") + "，请打开拼多多百亿补贴会员打卡页一次");
    return;
  }

  let index;
  try {
    index = await post(ctx, st, "/brand-burberry/bybt_point/index",
      { access_from: "home", isPostRisk: true });
  } catch (e) {
    notify(ctx, "打卡失败", "网络请求失败：" + String(e));
    return;
  }
  if (authFail(index.json)) {
    notify(ctx, "CK 已失效", "请打开拼多多 App 或打卡页一次，重新捕获登录凭证");
    return;
  }
  if (!index.json || index.json.success === false) {
    const msg = messageOf(index.json) || ("HTTP " + index.status);
    notify(ctx, risk(index.json) ? "打卡被风控" : "打卡失败",
      (codeOf(index.json) !== null ? "错误码：" + codeOf(index.json) + "\n" : "") + msg);
    return;
  }

  const before = analyze(index.json);
  if (before.state === "signed") {
    notify(ctx, "今日已打卡", summary(before) || "明日可继续打卡");
    st.lastRunDate = today(); st.lastResult = "signed"; save(ctx, st);
    return;
  }
  if (before.state === "draw") {
    notify(ctx, "今日为打卡抽奖日", "已跳过，不自动抽奖" + (summary(before) ? "\n" + summary(before) : ""));
    st.lastRunDate = today(); st.lastResult = "draw"; save(ctx, st);
    return;
  }
  if (before.state !== "can") {
    notify(ctx, "今日暂不可打卡",
      (before.hasSignModule ? "未找到可打卡状态" : "页面未返回打卡模块") +
      (summary(before) ? "\n" + summary(before) : ""));
    st.lastRunDate = today(); st.lastResult = "unknown"; save(ctx, st);
    return;
  }

  let sign;
  try {
    sign = await post(ctx, st, "/brand-burberry/bybt_point/manual_sign",
      { is_draw: false, isPostRisk: true });
  } catch (e) {
    notify(ctx, "打卡失败", "签到请求失败：" + String(e));
    return;
  }
  if (authFail(sign.json)) {
    notify(ctx, "CK 已失效", "请打开拼多多 App 或打卡页一次，重新捕获登录凭证");
    return;
  }
  if (!sign.json || sign.json.success === false) {
    const msg = messageOf(sign.json) || ("HTTP " + sign.status);
    if (/已打卡|已签到|已签|重复/.test(msg)) {
      notify(ctx, "今日已打卡", (summary(before) ? summary(before) + "\n" : "") + msg);
      return;
    }
    notify(ctx, risk(sign.json) ? "打卡被风控" : "打卡失败",
      (codeOf(sign.json) !== null ? "错误码：" + codeOf(sign.json) + "\n" : "") + msg);
    return;
  }

  const result = sign.json.result || {};
  const toast = String(result.toast || sign.json.toast || "").trim();
  await new Promise(resolve => setTimeout(resolve, 1000));
  let after = before;
  try {
    const again = await post(ctx, st, "/brand-burberry/bybt_point/index",
      { access_from: "home", isPostRisk: true });
    if (again.json && again.json.success !== false && !authFail(again.json)) after = analyze(again.json);
  } catch (e) { log(ctx, "复查失败：" + String(e)); }

  const lines = [];
  if (toast) lines.push(toast);
  if (after.point !== null && before.point !== null && after.point !== before.point)
    lines.push("积分：" + before.point + " → " + after.point + "（+" + (after.point - before.point) + "）");
  else if (after.point !== null) lines.push("积分：" + after.point);
  if (after.days !== null) lines.push("连续打卡：" + after.days + " 天");
  notify(ctx, "打卡成功", lines.join("\n") || "打卡完成");
  st.lastRunDate = today(); st.lastResult = "signed"; save(ctx, st);
}

export default async function(ctx) {
  // 同一脚本分别由请求捕获和定时任务调用
  if (ctx.request) {
    try { capture(ctx); }
    catch (e) { log(ctx, "捕获异常：" + String(e)); }
    return;
  }
  try { await runCheckin(ctx); }
  catch (e) {
    log(ctx, "任务异常：" + String(e));
    notify(ctx, "打卡异常", String(e));
  }
}
