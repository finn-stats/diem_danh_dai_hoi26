// Netlify Function: secure server-side bridge to Google Apps Script.
// Configure GAS_WEB_APP_URL and GAS_BRIDGE_KEY in Netlify environment variables.
exports.handler = async function (event) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  const respond = (statusCode, body) => ({ statusCode, headers, body: JSON.stringify(body) });

  if (event.httpMethod !== 'POST') return respond(405, { ok: false, message: 'Method not allowed.' });

  const gasUrl = process.env.GAS_WEB_APP_URL;
  const bridgeKey = process.env.GAS_BRIDGE_KEY;
  if (!gasUrl || !bridgeKey) {
    return respond(503, { ok: false, message: 'Chưa cấu hình GAS_WEB_APP_URL hoặc GAS_BRIDGE_KEY trên Netlify.' });
  }

  let payload;
  try { payload = JSON.parse(event.body || '{}'); }
  catch { return respond(400, { ok: false, message: 'Request body không phải JSON hợp lệ.' }); }

  const allowedActions = new Set(['init', 'checkin']);
  if (!allowedActions.has(payload.action)) return respond(400, { ok: false, message: 'Action không hợp lệ.' });

  try {
    const upstream = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, bridge_key: bridgeKey }),
      redirect: 'follow'
    });
    const raw = await upstream.text();
    let data;
    try { data = JSON.parse(raw); }
    catch { return respond(502, { ok: false, message: 'Apps Script trả về phản hồi không đọc được. Kiểm tra URL Web App và quyền triển khai.' }); }
    return respond(upstream.ok ? 200 : 502, data);
  } catch (error) {
    return respond(502, { ok: false, message: 'Không kết nối được Apps Script: ' + (error.message || 'unknown error') });
  }
};
