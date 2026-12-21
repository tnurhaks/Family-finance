import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Download, Eye, FileText, KeyRound, Lock, LockKeyhole, Pencil, Plus, ScrollText, ShieldCheck, Trash2, Users, X, Check, RefreshCw } from 'lucide-react';
import { supabase } from './supabase';

/* ---------- Enkripsi sisi klien (AES-GCM, kunci dari kata sandi brankas keluarga) ---------- */
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const CHECK_TEXT = 'family-finance-vault-ok';
async function deriveKey(pass, saltB64) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(saltB64), iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encBytes(key, bytes) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes); return { iv: b64(iv), ct: new Uint8Array(ct) }; }
async function decBytes(key, ivB64, bytes) { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(ivB64) }, key, bytes)); }
async function encText(key, text) { const r = await encBytes(key, enc.encode(text)); return { iv: r.iv, ct: b64(r.ct) }; }
async function decText(key, ivB64, ctB64) { return dec.decode(await decBytes(key, ivB64, unb64(ctB64))); }

// Kunci hanya disimpan di memori selama tab terbuka; tidak pernah dikirim ke server.
let VAULT_KEY = null;

const DOC_TYPES = ['Kartu Keluarga', 'KTP', 'NPWP', 'BPKB', 'STNK', 'Sertifikat rumah / tanah', 'Akta lahir / nikah', 'Polis asuransi', 'BPJS', 'Paspor', 'Ijazah', 'Surat penting', 'Lainnya'];
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
const fmtDate = (s) => new Date(`${s}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function Modal({ title, onClose, children }) {
  useEffect(() => { const k = (e) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', k); const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.removeEventListener('keydown', k); document.body.style.overflow = o; }; }, [onClose]);
  return <div className="sheet-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><section className="sheet" role="dialog" aria-modal="true" aria-label={title}><div className="sheet-handle" /><div className="sheet-heading"><div><span className="eyebrow">FAMILY VAULT</span><h2>{title}</h2></div><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div>{children}</section></div>;
}

function useVaultMeta(householdId, isDemo) {
  const [meta, setMeta] = useState(undefined);
  const load = useCallback(async () => {
    if (isDemo || !supabase) { setMeta(null); return; }
    const { data, error } = await supabase.from('vault_meta').select('*').eq('household_id', householdId).maybeSingle();
    setMeta(error ? null : data);
  }, [householdId, isDemo]);
  useEffect(() => { load(); }, [load]);
  return [meta, load];
}

/* Buka / buat kata sandi brankas. */
function VaultGate({ householdId, meta, onReload, onUnlocked, notify }) {
  const [pass, setPass] = useState(''), [pass2, setPass2] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const setup = !meta;
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (pass.length < 8) { setErr('Use at least 8 characters.'); return; }
    if (setup && pass !== pass2) { setErr('The two passwords do not match.'); return; }
    setBusy(true);
    try {
      if (setup) {
        const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
        const key = await deriveKey(pass, salt);
        const chk = await encText(key, CHECK_TEXT);
        const { error } = await supabase.from('vault_meta').insert({ household_id: householdId, salt, check_iv: chk.iv, check_ct: chk.ct });
        if (error) throw error;
        VAULT_KEY = key; await onReload(); onUnlocked(); notify?.('Vault created. Share this password with your partner in person.');
      } else {
        const key = await deriveKey(pass, meta.salt);
        const ok = await decText(key, meta.check_iv, meta.check_ct).then((t) => t === CHECK_TEXT).catch(() => false);
        if (!ok) { setErr('Wrong password.'); setBusy(false); return; }
        VAULT_KEY = key; onUnlocked();
      }
    } catch (x) { setErr(x.message || 'Something went wrong.'); }
    setBusy(false);
  };
  return <section className="surface vault-gate">
    <div className="vault-lock"><LockKeyhole size={26} /></div>
    <h3>{setup ? 'Set up the family vault' : 'Unlock the vault'}</h3>
    <p className="muted">{setup ? 'Pick one vault password for you and your partner. Files and notes are encrypted on this phone before upload — without this password nobody can open them, including us. If it is lost, the files cannot be recovered.' : 'Enter the family vault password. It stays on this device only while the app is open.'}</p>
    <form onSubmit={submit} className="vault-form">
      <label>Vault password<input type="password" autoComplete={setup ? 'new-password' : 'current-password'} value={pass} onChange={(e) => setPass(e.target.value)} required minLength={8} /></label>
      {setup && <label>Repeat password<input type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} required minLength={8} /></label>}
      {err && <p className="form-error">{err}</p>}
      <button className="btn btn-primary full" disabled={busy}>{busy ? <RefreshCw size={16} className="spin" /> : <KeyRound size={16} />} {setup ? 'Create vault' : 'Unlock'}</button>
    </form>
  </section>;
}

function DocSheet({ existing, householdId, onClose, onSaved }) {
  const [title, setTitle] = useState(existing?.title || ''), [type, setType] = useState(existing?.doc_type || DOC_TYPES[0]);
  const [expires, setExpires] = useState(existing?.expires_on || ''), [note, setNote] = useState(existing?._note || ''), [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async (e) => {
    e.preventDefault(); setErr('');
    if (file && file.size > 15 * 1048576) { setErr('File is too big (max 15 MB).'); return; }
    setBusy(true);
    try {
      const row = { household_id: householdId, title: title.trim(), doc_type: type, expires_on: expires || null, updated_at: new Date().toISOString() };
      if (note.trim()) { const n = await encText(VAULT_KEY, note.trim()); row.note_ct = n.ct; row.note_iv = n.iv; } else { row.note_ct = null; row.note_iv = null; }
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const r = await encBytes(VAULT_KEY, bytes);
        const path = `${householdId}/${crypto.randomUUID()}`;
        const { error: upErr } = await supabase.storage.from('vault').upload(path, new Blob([r.ct], { type: 'application/octet-stream' }), { contentType: 'application/octet-stream', upsert: false });
        if (upErr) throw upErr;
        const fn = await encText(VAULT_KEY, file.name);
        Object.assign(row, { file_path: path, iv: r.iv, mime: file.type || 'application/octet-stream', size_bytes: file.size, file_name_ct: fn.ct, file_name_iv: fn.iv });
        if (existing?.file_path) await supabase.storage.from('vault').remove([existing.file_path]);
      }
      const q = existing ? supabase.from('vault_items').update(row).eq('id', existing.id) : supabase.from('vault_items').insert(row);
      const { error } = await q; if (error) throw error;
      onSaved(); onClose();
    } catch (x) { setErr(x.message || 'Could not save.'); }
    setBusy(false);
  };
  return <Modal title={existing ? 'Edit document' : 'Add document'} onClose={onClose}>
    <form className="form sheet-form" onSubmit={save}>
      <label>Name<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. BPKB Honda Vario" required maxLength={120} /></label>
      <label>Type<select value={type} onChange={(e) => setType(e.target.value)}>{DOC_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
      <label>Valid until <small className="muted">(optional — you get a reminder in Agenda)</small><input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></label>
      <label>Private note <small className="muted">(encrypted — e.g. document number, where the original is kept)</small><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></label>
      <label>{existing?.file_path ? 'Replace file' : 'File'} <small className="muted">(photo or PDF, max 15 MB, encrypted before upload)</small><input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
      {err && <p className="form-error">{err}</p>}
      <button className="btn btn-primary full" disabled={busy || !title.trim()}>{busy ? <RefreshCw size={16} className="spin" /> : <Check size={16} />} {busy ? 'Encrypting & saving…' : 'Save'}</button>
    </form>
  </Modal>;
}

function DocViewer({ item, onClose }) {
  const [url, setUrl] = useState(null), [name, setName] = useState(''), [err, setErr] = useState(''), [note, setNote] = useState(item._note || '');
  useEffect(() => {
    let u = null, alive = true;
    (async () => {
      try {
        if (item.note_ct && !item._note) setNote(await decText(VAULT_KEY, item.note_iv, item.note_ct));
        if (!item.file_path) return;
        if (item.file_name_ct) setName(await decText(VAULT_KEY, item.file_name_iv, item.file_name_ct));
        const { data, error } = await supabase.storage.from('vault').download(item.file_path);
        if (error) throw error;
        const plain = await decBytes(VAULT_KEY, item.iv, new Uint8Array(await data.arrayBuffer()));
        u = URL.createObjectURL(new Blob([plain], { type: item.mime || 'application/octet-stream' }));
        if (alive) setUrl(u);
      } catch (x) { if (alive) setErr('Could not open this file. Is the vault password the same one that saved it?'); }
    })();
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [item]);
  return <Modal title={item.title} onClose={onClose}>
    <div className="doc-view">
      <p className="muted">{item.doc_type}{item.expires_on ? ` · valid until ${fmtDate(item.expires_on)}` : ''}</p>
      {note && <div className="doc-note"><LockKeyhole size={14} /> <span>{note}</span></div>}
      {err && <p className="form-error">{err}</p>}
      {!item.file_path && <p className="muted">No file attached yet.</p>}
      {item.file_path && !url && !err && <p className="muted"><RefreshCw size={14} className="spin" /> Decrypting…</p>}
      {url && (item.mime || '').startsWith('image/') && <img className="doc-img" src={url} alt={item.title} />}
      {url && <a className="btn btn-outline full" href={url} download={name || item.title} target="_blank" rel="noreferrer"><Download size={16} /> {(item.mime || '').startsWith('image/') ? 'Download' : 'Open / download'} {name ? `“${name}”` : ''}</a>}
    </div>
  </Modal>;
}

export function VaultTab({ householdId, isDemo, notify }) {
  const [meta, reloadMeta] = useVaultMeta(householdId, isDemo);
  const [unlocked, setUnlocked] = useState(Boolean(VAULT_KEY));
  const [items, setItems] = useState([]), [sheet, setSheet] = useState(null), [view, setView] = useState(null), [sub, setSub] = useState('docs');
  const load = useCallback(async () => {
    if (!unlocked || isDemo) return;
    const { data } = await supabase.from('vault_items').select('*').eq('household_id', householdId).order('created_at');
    const list = data || [];
    for (const it of list) { if (it.note_ct) { try { it._note = await decText(VAULT_KEY, it.note_iv, it.note_ct); } catch { it._note = ''; } } }
    setItems(list);
  }, [householdId, unlocked, isDemo]);
  useEffect(() => { load(); }, [load]);
  if (isDemo) return <section className="surface vault-gate"><div className="vault-lock"><LockKeyhole size={26} /></div><h3>Family vault</h3><p className="muted">Store encrypted copies of KK, BPKB, STNK, insurance policies and birth certificates, with reminders before they expire. Not available in the demo.</p></section>;
  if (meta === undefined) return <p className="muted"><RefreshCw size={14} className="spin" /> Loading vault…</p>;
  if (!unlocked) return <VaultGate householdId={householdId} meta={meta} onReload={reloadMeta} onUnlocked={() => setUnlocked(true)} notify={notify} />;
  const del = async (it) => {
    if (!window.confirm(`Delete “${it.title}” and its file permanently?`)) return;
    if (it.file_path) await supabase.storage.from('vault').remove([it.file_path]);
    await supabase.from('vault_items').delete().eq('id', it.id); load();
  };
  const t = todayStr();
  return <div className="vault">
    <div className="vault-bar"><div className="sub-tabs" role="tablist"><button role="tab" aria-selected={sub === 'docs'} className={sub === 'docs' ? 'on' : ''} onClick={() => setSub('docs')}>Documents</button><button role="tab" aria-selected={sub === 'notes'} className={sub === 'notes' ? 'on' : ''} onClick={() => setSub('notes')}>Legacy notes</button></div>
      <button type="button" className="link-button" onClick={() => { VAULT_KEY = null; setUnlocked(false); }}><Lock size={14} /> Lock</button></div>
    <p className="vault-hint"><LockKeyhole size={13} /> Files and notes are encrypted with the family vault password before they leave this phone.</p>
    {sub === 'docs' ? <>
      <div className="vault-head"><h3>Important documents</h3><button type="button" className="link-button" onClick={() => setSheet({})}><Plus size={15} /> Add</button></div>
      <div className="vault-grid">
        {items.map((it) => { const left = it.expires_on ? daysBetween(t, it.expires_on) : null;
          return <article className="vault-card" key={it.id}>
            <button type="button" className="vault-open" onClick={() => setView(it)} aria-label={`Open ${it.title}`}><span className="vault-icon"><FileText size={20} /></span><strong>{it.title}</strong>
              <small>{it.doc_type} · {it.file_path ? `file ${kb(it.size_bytes || 0)}` : 'no file yet'}</small>
              {left !== null && <em className={left < 0 ? 'bad' : left <= 60 ? 'warn' : ''}>{left < 0 ? `expired ${-left} days ago` : left === 0 ? 'expires today' : `valid ${left} more days`}</em>}</button>
            <div className="vault-actions"><button type="button" className="link-button" onClick={() => setSheet(it)}><Pencil size={13} /> Edit</button><button type="button" className="link-button danger" onClick={() => del(it)}><Trash2 size={13} /> Delete</button></div>
          </article>; })}
        <button type="button" className="vault-card vault-add" onClick={() => setSheet({})}><Plus size={22} /><span>Add document</span></button>
      </div>
    </> : <LegacyNotes householdId={householdId} />}
    {sheet && <DocSheet existing={sheet.id ? sheet : null} householdId={householdId} onClose={() => setSheet(null)} onSaved={load} />}
    {view && <DocViewer item={view} onClose={() => setView(null)} />}
  </div>;
}

/* Catatan waris: daftar aset, akun, wasiat — terenkripsi. */
function LegacyNotes({ householdId }) {
  const [notes, setNotes] = useState([]), [edit, setEdit] = useState(null), [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('vault_notes').select('*').eq('household_id', householdId).order('created_at');
    const list = data || [];
    for (const n of list) { try { n._body = await decText(VAULT_KEY, n.body_iv, n.body_ct); } catch { n._body = '⚠︎ Cannot decrypt'; } }
    setNotes(list);
  }, [householdId]);
  useEffect(() => { load(); }, [load]);
  const del = async (n) => { if (!window.confirm(`Delete note “${n.title}” permanently?`)) return; await supabase.from('vault_notes').delete().eq('id', n.id); setOpen(null); load(); };
  return <>
    <div className="vault-head"><h3>Legacy notes</h3><button type="button" className="link-button" onClick={() => setEdit({})}><Plus size={15} /> Add</button></div>
    <p className="muted small">What your family needs to know if something happens: list of accounts & investments, insurance, debts, where documents are kept, wishes.</p>
    {notes.length === 0 && <button type="button" className="vault-card vault-add wide" onClick={() => setEdit({ title: 'Daftar aset & akun keuangan', _body: 'Bank:\n- \n\nInvestasi (Bibit, Stockbit, GORO, Gotrade, SBN):\n- \n\nAsuransi:\n- \n\nUtang / cicilan:\n- \n\nLokasi dokumen asli:\n- ' })}><ScrollText size={22} /><span>Start with a template: assets & accounts list</span></button>}
    <div className="legacy-list">{notes.map((n) => <article className="surface legacy-item" key={n.id}>
      <button type="button" className="legacy-head" onClick={() => setOpen(open === n.id ? null : n.id)} aria-expanded={open === n.id}><ScrollText size={18} /><strong>{n.title}</strong><small>updated {fmtDate(n.updated_at.slice(0, 10))}</small></button>
      {open === n.id && <><pre className="legacy-body">{n._body}</pre><div className="vault-actions"><button type="button" className="link-button" onClick={() => setEdit(n)}><Pencil size={13} /> Edit</button><button type="button" className="link-button danger" onClick={() => del(n)}><Trash2 size={13} /> Delete</button></div></>}
    </article>)}</div>
    {edit && <NoteSheet existing={edit} householdId={householdId} onClose={() => setEdit(null)} onSaved={load} />}
  </>;
}

function NoteSheet({ existing, householdId, onClose, onSaved }) {
  const [title, setTitle] = useState(existing.title || ''), [body, setBody] = useState(existing._body || ''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const b = await encText(VAULT_KEY, body);
      const row = { household_id: householdId, title: title.trim(), body_ct: b.ct, body_iv: b.iv, updated_at: new Date().toISOString() };
      const { error } = existing.id ? await supabase.from('vault_notes').update(row).eq('id', existing.id) : await supabase.from('vault_notes').insert(row);
      if (error) throw error; onSaved(); onClose();
    } catch (x) { setErr(x.message || 'Could not save.'); }
    setBusy(false);
  };
  return <Modal title={existing.id ? 'Edit note' : 'New legacy note'} onClose={onClose}>
    <form className="form sheet-form" onSubmit={save}>
      <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} /></label>
      <label>Note <small className="muted">(encrypted)</small><textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {err && <p className="form-error">{err}</p>}
      <button className="btn btn-primary full" disabled={busy || !title.trim()}><Check size={16} /> Save</button>
    </form>
  </Modal>;
}

/* ---------- Agenda: pengingat tanggal penting ---------- */
const nextOccurrence = (due, repeat, today) => {
  if (repeat === 'none' || due >= today) return due;
  const [y, m, d] = due.split('-').map(Number); const [ty, tm, td] = today.split('-').map(Number);
  const mk = (yy, mm) => { const last = new Date(yy, mm, 0).getDate(); return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; };
  if (repeat === 'yearly') { let c = mk(ty, m); if (c < today) c = mk(ty + 1, m); return c; }
  let c = mk(ty, tm); if (c < today) { const n = new Date(ty, tm, 1); c = mk(n.getFullYear(), n.getMonth() + 1); } return c;
};

export function AgendaTab({ householdId, isDemo, accounts = [], bills = [] }) {
  const [items, setItems] = useState([]), [docs, setDocs] = useState([]), [sheet, setSheet] = useState(null);
  const load = useCallback(async () => {
    if (isDemo || !supabase) return;
    const [a, v] = await Promise.all([
      supabase.from('agenda_items').select('*').eq('household_id', householdId),
      supabase.from('vault_items').select('id,title,doc_type,expires_on').eq('household_id', householdId).not('expires_on', 'is', null)
    ]);
    setItems(a.data || []); setDocs(v.data || []);
  }, [householdId, isDemo]);
  useEffect(() => { load(); }, [load]);
  const t = todayStr();
  const rows = useMemo(() => {
    const list = items.filter((i) => !(i.repeat === 'none' && i.done)).map((i) => ({ key: i.id, date: nextOccurrence(i.due_on, i.repeat, t), title: i.title, sub: i.note || (i.repeat === 'monthly' ? 'Every month' : i.repeat === 'yearly' ? 'Every year' : 'One time'), kind: 'mine', item: i }));
    docs.forEach((d) => list.push({ key: 'doc' + d.id, date: d.expires_on, title: `${d.title} expires`, sub: `${d.doc_type} · renew before this date`, kind: 'doc' }));
    accounts.filter((a) => a.kind === 'credit' && a.due_day).forEach((a) => {
      const open = bills.find((b) => b.account_id === a.id && b.due_date >= t);
      const date = open?.due_date || nextOccurrence(`${t.slice(0, 7)}-${String(a.due_day).padStart(2, '0')}`, 'monthly', t);
      list.push({ key: 'cc' + a.id, date, title: `${a.name} bill due`, sub: a.bill_payer ? `Paid by ${a.bill_payer}` : 'Credit card', kind: 'bill' });
    });
    return list.sort((x, y) => x.date.localeCompare(y.date));
  }, [items, docs, accounts, bills, t]);
  if (isDemo) return <section className="surface vault-gate"><div className="vault-lock"><CalendarDays size={26} /></div><h3>Agenda</h3><p className="muted">Reminders for bills, document renewals and family dates. Not available in the demo.</p></section>;
  const done = async (i) => { if (i.repeat === 'none') await supabase.from('agenda_items').update({ done: true }).eq('id', i.id); else { const n = nextOccurrence(i.due_on, i.repeat, t); const nd = new Date(`${n}T12:00:00`); if (i.repeat === 'monthly') nd.setMonth(nd.getMonth() + 1); else nd.setFullYear(nd.getFullYear() + 1); await supabase.from('agenda_items').update({ due_on: nd.toISOString().slice(0, 10) }).eq('id', i.id); } load(); };
  const del = async (i) => { if (!window.confirm(`Delete “${i.title}”?`)) return; await supabase.from('agenda_items').delete().eq('id', i.id); load(); };
  return <div className="agenda">
    <div className="vault-head"><h3>Upcoming</h3><button type="button" className="link-button" onClick={() => setSheet({})}><Plus size={15} /> Add reminder</button></div>
    {rows.length === 0 && <p className="muted">Nothing scheduled. Add reminders like STNK tax, school fees or anniversaries.</p>}
    <div className="agenda-list">{rows.map((r) => { const left = daysBetween(t, r.date);
      return <article className={`agenda-row ${r.kind}`} key={r.key}>
        <div className="agenda-date"><strong>{new Date(`${r.date}T12:00:00`).getDate()}</strong><span>{new Date(`${r.date}T12:00:00`).toLocaleDateString('en-GB', { month: 'short' })}</span></div>
        <div className="agenda-main"><strong>{r.title}</strong><small>{r.sub}</small></div>
        <em className={left < 0 ? 'bad' : left <= 7 ? 'warn' : ''}>{left < 0 ? `${-left}d late` : left === 0 ? 'today' : `in ${left}d`}</em>
        {r.kind === 'mine' && <div className="agenda-actions"><button type="button" className="icon-button small" aria-label={`Mark ${r.title} done`} onClick={() => done(r.item)}><Check size={15} /></button><button type="button" className="icon-button small" aria-label={`Edit ${r.title}`} onClick={() => setSheet(r.item)}><Pencil size={14} /></button><button type="button" className="icon-button small" aria-label={`Delete ${r.title}`} onClick={() => del(r.item)}><Trash2 size={14} /></button></div>}
      </article>; })}</div>
    <p className="muted small">Credit card due dates and document expiry dates appear here automatically.</p>
    {sheet && <AgendaSheet existing={sheet.id ? sheet : null} householdId={householdId} onClose={() => setSheet(null)} onSaved={load} />}
  </div>;
}

function AgendaSheet({ existing, householdId, onClose, onSaved }) {
  const [title, setTitle] = useState(existing?.title || ''), [due, setDue] = useState(existing?.due_on || todayStr()), [repeat, setRepeat] = useState(existing?.repeat || 'none'), [note, setNote] = useState(existing?.note || '');
  const [err, setErr] = useState('');
  const save = async (e) => {
    e.preventDefault();
    const row = { household_id: householdId, title: title.trim(), due_on: due, repeat, note: note.trim() || null, done: false };
    const { error } = existing ? await supabase.from('agenda_items').update(row).eq('id', existing.id) : await supabase.from('agenda_items').insert(row);
    if (error) { setErr(error.message); return; } onSaved(); onClose();
  };
  return <Modal title={existing ? 'Edit reminder' : 'New reminder'} onClose={onClose}>
    <form className="form sheet-form" onSubmit={save}>
      <label>What<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Pajak STNK motor" required maxLength={120} /></label>
      <label>Date<input type="date" value={due} onChange={(e) => setDue(e.target.value)} required /></label>
      <label>Repeat<select value={repeat} onChange={(e) => setRepeat(e.target.value)}><option value="none">One time</option><option value="monthly">Every month</option><option value="yearly">Every year</option></select></label>
      <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
      {err && <p className="form-error">{err}</p>}
      <button className="btn btn-primary full" disabled={!title.trim()}><Check size={16} /> Save</button>
    </form>
  </Modal>;
}

/* Tab bar untuk halaman Family. */
export function FamilyTabs({ tab, setTab, members, vault, agenda }) {
  const tabs = [{ id: 'members', label: 'Members', Icon: Users }, { id: 'vault', label: 'Vault', Icon: ShieldCheck }, { id: 'agenda', label: 'Agenda', Icon: CalendarDays }];
  return <div className="page-stack">
    <div className="page-intro"><div><span className="eyebrow">FAMILY SPACE</span><h2>Our household, in one place.</h2><p>Members, important documents, legacy notes and the dates that matter.</p></div></div>
    <div className="top-tabs" role="tablist">{tabs.map(({ id, label, Icon }) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}><Icon size={15} /> {label}</button>)}</div>
    {tab === 'members' ? members : tab === 'vault' ? vault : agenda}
  </div>;
}
