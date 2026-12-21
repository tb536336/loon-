// 机场订阅流量通知 (Loon cron script)
// 参数: {subs: [{name, url}, ...]} 由插件 [Argument] 传入
const arg = typeof $argument === 'object' ? $argument : {};
const subs = [1,2,3].map(i => ({name: arg['name'+i] || ('订阅'+i), url: arg['url'+i]})).filter(s => s.url && !/^\{/.test(s.url));

function fmt(b) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < units.length - 1) { b /= 1024; i++; }
  return b.toFixed(i >= 3 ? 1 : 0) + units[i];
}
function fmtDate(ts) {
  const d = new Date(ts * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function fetchSub(sub) {
  return new Promise(resolve => {
    $httpClient.get({
      url: sub.url,
      headers: { 'User-Agent': 'clash-verge/v2.0' },
      timeout: 15000
    }, (err, resp) => {
      if (err || !resp) return resolve(`${sub.name}: 获取失败`);
      const headers = resp.headers || {};
      let info = null;
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === 'subscription-userinfo') info = headers[k];
      }
      if (!info) return resolve(`${sub.name}: 无流量信息（订阅未返回 userinfo）`);
      const kv = {};
      info.split(';').forEach(part => {
        const m = part.trim().match(/^(\w+)=(\d+)$/);
        if (m) kv[m[1]] = parseInt(m[2], 10);
      });
      const used = (kv.upload || 0) + (kv.download || 0);
      const total = kv.total || 0;
      const remain = Math.max(total - used, 0);
      const pct = total ? (remain / total * 100).toFixed(0) : '?';
      let line = `${sub.name}: 剩余 ${fmt(remain)} / ${fmt(total)} (${pct}%)`;
      if (kv.expire) {
        const days = Math.ceil((kv.expire * 1000 - Date.now()) / 86400000);
        line += `，到期 ${fmtDate(kv.expire)}（剩 ${days} 天）`;
      }
      resolve(line);
    });
  });
}
(async () => {
  if (!subs.length) {
    $notification.post('订阅流量', '', '未配置订阅链接，请在插件参数里填写');
    return $done();
  }
  const lines = [];
  for (const sub of subs) lines.push(await fetchSub(sub));
  $notification.post('订阅流量', '', lines.join('\n'));
  $done();
})();
