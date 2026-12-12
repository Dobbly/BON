import { randomUUID } from 'node:crypto';

export default async (request) => {
  if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 });
  const cookies = Object.fromEntries((request.headers.get('cookie') || '')
    .split(';').map(v => v.trim()).filter(Boolean).map(v => {
      const i = v.indexOf('='); return [v.slice(0, i), v.slice(i + 1)];
    }));
  let uid = cookies.bon_uid;
  if (!uid || !/^[0-9a-f-]{36}$/i.test(uid)) uid = randomUUID();
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return new Response(JSON.stringify({ uid }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': `bon_uid=${uid}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`
    }
  });
};
