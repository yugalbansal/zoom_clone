"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Contact, Plus, Search, UserRound, X } from "lucide-react";
import WorkplaceShell from "@/components/WorkplaceShell";
import { api, ApiError } from "@/lib/api";
import type { ContactItem } from "@/lib/types";

export default function ContactsPage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<ContactItem[]>([]);
  const [selected, setSelected] = useState<ContactItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [starredOnly, setStarredOnly] = useState(false);
  const [starred, setStarred] = useState<Record<number, boolean>>(() => { try { return JSON.parse(localStorage.getItem("zc:starred-contacts") ?? "{}") as Record<number, boolean>; } catch { return {}; } });
  useEffect(() => { void api.listContacts().then(rows => { setPeople(rows); setLoading(false); }).catch((err: unknown) => { setLoading(false); if (err instanceof ApiError && err.status === 401) router.replace(`/login?next=${encodeURIComponent("/contacts")}`); else setError(err instanceof Error ? err.message : "Could not load contacts."); }); }, [router]);
  const filtered = useMemo(() => people.filter(p => `${p.name} ${p.email}`.toLowerCase().includes(query.toLowerCase()) && (!starredOnly || starred[p.id])), [people, query, starredOnly, starred]);
  async function addContact(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !email.trim() || saving) return;
    setSaving(true); setError("");
    try { const person = await api.addContact(name.trim(), email.trim()); setPeople(current => [...current, person].sort((a,b)=>a.name.localeCompare(b.name))); setSelected(person); setName(""); setEmail(""); setAdding(false); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not save this contact."); }
    finally { setSaving(false); }
  }
  return <WorkplaceShell active="Contacts"><div className="flex h-full min-h-0">
    <aside className="w-[340px] max-w-[46%] shrink-0 border-r border-zoom-work-line p-3"><div className="flex gap-2"><label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-300 px-2 text-slate-400"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" className="min-w-0 flex-1 text-sm text-slate-800 outline-none"/></label><button aria-label="Add contact" onClick={() => setAdding(true)} className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-600 text-white"><Plus size={20}/></button></div><h2 className="px-2 pb-3 pt-6 text-sm font-semibold">My Contacts</h2><button onClick={() => setStarredOnly(v => !v)} aria-pressed={starredOnly} className={`flex w-full items-center justify-between rounded-md px-2 py-2 text-sm hover:bg-slate-50 ${starredOnly ? "bg-blue-50 text-blue-800" : ""}`}><span>› &nbsp; Starred</span><span className="text-xs text-slate-500">{people.filter(p => starred[p.id]).length}</span></button>{loading && <p role="status" className="px-2 py-3 text-sm text-slate-500">Loading contacts…</p>}{!loading && filtered.length === 0 && <p className="px-2 py-3 text-sm text-slate-500">No contacts found.</p>}{filtered.map(person=><button key={person.id} onClick={() => setSelected(person)} className={`mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-blue-50 ${selected?.id === person.id ? "bg-blue-50" : ""}`}><span className="grid size-8 place-items-center rounded-full bg-blue-100 text-xs text-blue-800">{person.name.slice(0,1).toUpperCase()}</span><span className="min-w-0 truncate">{person.name}</span></button>)}</aside>
    <section className="relative flex min-w-0 flex-1 items-center justify-center p-6 text-center">{error && <p role="alert" className="absolute left-4 right-4 top-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{selected ? <div className="w-full max-w-[420px]"><span className="mx-auto grid size-24 place-items-center rounded-2xl bg-slate-100 text-slate-400"><UserRound size={54} strokeWidth={1.2}/></span><h1 className="mt-5 text-xl font-semibold">{selected.name}</h1><p className="mt-1 text-sm text-slate-500">{selected.email}</p><div className="mt-5 flex justify-center gap-2"><button onClick={() => router.push(`/chat?to=${encodeURIComponent(selected.email)}`)} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white">Message</button><button onClick={() => { const next = { ...starred, [selected.id]: !starred[selected.id] }; setStarred(next); try { localStorage.setItem("zc:starred-contacts", JSON.stringify(next)); } catch { /* storage unavailable */ } }} className="rounded-lg border px-4 py-2 text-sm">{starred[selected.id] ? "Unstar" : "Star"}</button><button onClick={() => { if (!window.confirm(`Delete contact ${selected.name}?`)) return; void api.deleteContact(selected.id).then(() => { setPeople(current => current.filter(p => p.id !== selected.id)); setSelected(null); }).catch(err => setError(err instanceof Error ? err.message : "Could not delete contact.")); }} className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-700">Delete</button></div></div> : <div className="flex flex-col items-center"><span className="grid size-32 place-items-center rounded-2xl bg-slate-50 text-slate-300"><Contact size={68} strokeWidth={1.2}/></span><p className="mt-7 max-w-[430px] text-sm text-zoom-work-muted">View contact info by clicking a contact in the left panel</p></div>}
      {adding && <div className="absolute inset-0 z-10 flex items-start justify-center bg-black/20 p-5" onClick={() => setAdding(false)}><form onSubmit={addContact} onClick={e => e.stopPropagation()} className="mt-10 w-full max-w-[420px] rounded-xl bg-white p-5 text-left shadow-2xl"><div className="mb-5 flex items-center justify-between"><h2 className="font-semibold">Add contact</h2><button type="button" onClick={() => setAdding(false)} aria-label="Close"><X size={18}/></button></div><label className="mb-3 block text-sm">Name<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} className="mt-1 h-10 w-full rounded-lg border px-3 outline-blue-500"/></label><label className="block text-sm">Email<input required type="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} className="mt-1 h-10 w-full rounded-lg border px-3 outline-blue-500"/></label><button disabled={saving} className="mt-5 w-full rounded-lg bg-blue-600 py-2.5 text-sm text-white disabled:opacity-50">{saving ? "Saving…" : "Save contact"}</button></form></div>}
    </section>
  </div></WorkplaceShell>;
}
