import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

function getUid(request) {
  const raw = request.headers.get('cookie') || '';
  const item = raw.split(';').map(x => x.trim()).find(x => x.startsWith('bon_uid='));
  const uid = item?.slice('bon_uid='.length);
  return uid && /^[0-9a-f-]{36}$/i.test(uid) ? uid : null;
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
function fail(message, status = 400, code = 'bad_request') { return json({ error: message, code }, status); }
function validPath(v) {
  return typeof v === 'string' && v.length <= 300 && !v.startsWith('/') && !v.endsWith('/') &&
    !v.includes('..') && /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(v);
}
function access(uid, op, collection, id) {
  const parts = collection.split('/');
  const root = parts[0];
  const ownUserCollection = root === 'data' && parts[1] === 'users' && parts[2] === uid && parts.length >= 3;
  const ownUserDoc = collection === 'data/users' && id === uid;
  const ownScopedDoc = ['orders', 'pledges', 'survey', 'pocount'].includes(root) &&
    (collection === root && id === uid);

  if (ownUserCollection || ownUserDoc || ownScopedDoc) return true;
  if (['orders', 'pledges', 'survey'].includes(root)) return false; // never expose other users' private submissions
  if (root === 'pocount') return op === 'list'; // only aggregate counts are public
  if (root === 'funds') return op === 'list' || op === 'get'; // edited in Supabase Dashboard
  if (root === 'posts') {
    if (parts.length === 1) return ['list', 'get', 'set'].includes(op) || (op === 'delete' && id);
    if (parts.length === 3 && parts[2] === 'replies') return ['list', 'get', 'set'].includes(op);
    return false;
  }
  if (root === 'hugs') {
    if (['set', 'delete', 'get'].includes(op)) return typeof id === 'string' && id.endsWith(`__${uid}`);
    return op === 'list';
  }
  if (root === 'answers' || root === 'deeds') return ['list', 'get', 'set'].includes(op);
  if (root === 'evcomments') {
    if (op === 'set' || op === 'delete' || op === 'get') return typeof id === 'string' && id.includes(`__${uid}__`);
    return op === 'list';
  }
  return false;
}

export default async (request) => {
  if (request.method !== 'POST') return fail('Method Not Allowed', 405, 'method_not_allowed');
  const uid = getUid(request);
  if (!uid) return fail('Anonymous session missing. Refresh the page.', 401, 'session_missing');
  let body;
  try { body = await request.json(); } catch { return fail('Invalid JSON'); }
  const { op, collection, id, data, order, limit, insertOnly } = body || {};
  if (!['get', 'list', 'set', 'delete'].includes(op) || !validPath(collection) ||
      (op !== 'list' && (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,180}$/.test(id)))) {
    return fail('Invalid database request');
  }
  if (!access(uid, op, collection, id)) return fail('Access denied', 403, 'access_denied');
  try {
    if (op === 'get') {
      const { data: row, error } = await supabase.from('bon_documents').select('data')
        .eq('collection_path', collection).eq('doc_id', id).maybeSingle();
      if (error) throw error;
      return json({ exists: !!row, data: row?.data ?? null });
    }
    if (op === 'list') {
      const cap = Math.max(1, Math.min(Number(limit) || 1000, 1000));
      const { data: rows, error } = await supabase.from('bon_documents').select('doc_id,data')
        .eq('collection_path', collection).order('updated_at', { ascending: false }).limit(1000);
      if (error) throw error;
      let result = rows || [];
      if (Array.isArray(order) && /^[a-zA-Z0-9_]{1,64}$/.test(order[0])) {
        const [field, direction] = order;
        result.sort((a, b) => {
          const av = a.data?.[field] ?? 0, bv = b.data?.[field] ?? 0;
          return (av < bv ? -1 : av > bv ? 1 : 0) * (direction === 'desc' ? -1 : 1);
        });
      }
      result = result.slice(0, cap).map(x => ({ id: x.doc_id, data: x.data }));
      return json({ docs: result });
    }
    if (op === 'set') {
      if (!data || typeof data !== 'object' || Array.isArray(data) || JSON.stringify(data).length > 500000) {
        return fail('Invalid or oversized document');
      }
      const { data: old, error: readError } = await supabase.from('bon_documents').select('data')
        .eq('collection_path', collection).eq('doc_id', id).maybeSingle();
      if (readError) throw readError;
      if (insertOnly && old) return fail('Document already exists', 409, 'already_exists');
      if (old && (collection === 'posts' || collection.endsWith('/replies') || collection === 'answers' || collection === 'deeds') && old.data?.owner_uid !== uid) {
        return fail('Not the owner of this item', 403, 'not_owner');
      }
      const safeData = { ...data };
      if (collection === 'posts' || collection.endsWith('/replies') || collection === 'answers' || collection === 'deeds') safeData.owner_uid = uid;
      const { error } = await supabase.from('bon_documents').upsert({
        collection_path: collection, doc_id: id, data: safeData, updated_at: new Date().toISOString()
      }, { onConflict: 'collection_path,doc_id' });
      if (error) throw error;
      return json({ ok: true });
    }
    if (op === 'delete') {
      // Public feed posts and replies can only be deleted by the anonymous browser session that created them.
      if (collection === 'posts' || collection.endsWith('/replies')) {
        const { data: row, error } = await supabase.from('bon_documents').select('data')
          .eq('collection_path', collection).eq('doc_id', id).maybeSingle();
        if (error) throw error;
        if (!row || row.data?.owner_uid !== uid) return fail('Not the owner of this item', 403, 'not_owner');
      }
      if (collection === 'hugs' && !id.endsWith(`__${uid}`)) return fail('Not the owner of this hug', 403, 'not_owner');
      if (collection === 'evcomments' && !id.includes(`__${uid}__`)) return fail('Not the owner of this comment', 403, 'not_owner');
      const { error } = await supabase.from('bon_documents').delete()
        .eq('collection_path', collection).eq('doc_id', id);
      if (error) throw error;
      return json({ ok: true });
    }
  } catch (error) {
    console.error('BON API error:', error?.message || error);
    return fail('Database operation failed', 500, 'database_error');
  }
};
