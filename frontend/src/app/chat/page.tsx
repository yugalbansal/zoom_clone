"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, MessageCircleMore, Plus, Search, Settings, X } from "lucide-react";
import WorkplaceShell from "@/components/WorkplaceShell";

export default function ChatPage() {
  const [newChat, setNewChat] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [activeChat, setActiveChat] = useState("");
  const [messages, setMessages] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [groups, setGroups] = useState<Record<string, boolean>>({});
  const groupNames = ["Apps", "Chats & Channels", "Starred", "Shared spaces"];
  useEffect(() => {
    const recipient = new URLSearchParams(window.location.search).get("to");
    if (recipient) setActiveChat(recipient);
  }, []);
  return <WorkplaceShell active="Chat"><div className="flex h-full min-h-0">
    <aside className="flex w-[328px] max-w-[45%] shrink-0 flex-col border-r border-zoom-work-line">
      <header className="flex h-14 items-center justify-between px-5"><button className="flex items-center gap-1 text-base font-semibold">Chat<ChevronDown size={15}/></button><button aria-label="Chat settings" className="rounded-full p-2 hover:bg-slate-100"><Settings size={17}/></button><button aria-label="New chat" onClick={() => setNewChat(true)} className="grid size-8 place-items-center rounded-full bg-blue-500 text-white hover:bg-blue-600"><Plus size={20}/></button></header>
      <div className="flex gap-2 px-4 pb-3">{["All", "@", "Chats", "•••"].map((item, i) => <button key={i} className={`grid h-8 min-w-9 place-items-center rounded-full border px-3 text-sm ${i === 0 ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 hover:bg-slate-50"}`}>{item}</button>)}</div>
      <nav className="px-4">{groupNames.map(name => <div key={name}><button onClick={() => setGroups(old => ({ ...old, [name]: !old[name] }))} className="flex w-full items-center gap-1 rounded-md px-2 py-2 text-sm text-zoom-work-muted hover:bg-slate-50">{groups[name] ? <ChevronDown size={15}/> : <ChevronRight size={15}/>} {name}</button>{groups[name] && <p className="py-2 pl-8 text-xs text-slate-400">Nothing here yet</p>}</div>)}</nav>
      {activeChat && <button onClick={() => setActiveChat("")} className="mx-4 mt-3 rounded-lg bg-blue-50 p-3 text-left text-sm text-blue-800">{activeChat}</button>}
    </aside>
    <section className="relative flex min-w-0 flex-1 items-center justify-center p-6 text-center">
      {activeChat ? <div className="relative w-full max-w-[720px] self-stretch"><header className="border-b py-3 text-left font-medium">{activeChat}</header><div className="space-y-2 pt-5">{messages.length === 0 && <p className="mt-20 text-center text-sm text-slate-500">This is the beginning of your conversation.</p>}{messages.map((message,index)=><p key={index} className="ml-auto w-fit max-w-[80%] rounded-xl bg-blue-50 px-3 py-2 text-left text-sm">{message}</p>)}</div><form onSubmit={e => { e.preventDefault(); if(draft.trim()) setMessages(current => [...current,draft.trim()]); setDraft(""); }} className="absolute bottom-6 left-0 right-0 mx-auto flex gap-2"><input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Type a message" className="flex-1 rounded-xl border px-4 py-3 outline-blue-500"/><button disabled={!draft.trim()} className="rounded-xl bg-blue-600 px-5 text-white disabled:opacity-50">Send</button></form></div> : <div className="flex flex-col items-center"><div className="mb-7 grid size-40 place-items-center rounded-full bg-blue-300 text-white shadow-lg"><MessageCircleMore size={70} strokeWidth={1.5}/></div><p className="max-w-[430px] text-base">Start chatting by clicking or creating a chat in the left sidebar.</p></div>}
      {newChat && <div className="absolute inset-0 z-10 flex items-start justify-center bg-black/20 p-6" onClick={() => setNewChat(false)}><form onSubmit={e => { e.preventDefault(); if (recipient.trim()) setActiveChat(recipient.trim()); setRecipient(""); setNewChat(false); }} onClick={e => e.stopPropagation()} className="mt-14 w-full max-w-[430px] rounded-xl bg-white p-5 text-left shadow-2xl"><div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">New chat</h2><button type="button" onClick={() => setNewChat(false)} aria-label="Close"><X size={18}/></button></div><label className="mb-2 block text-sm">To</label><div className="flex items-center gap-2 rounded-lg border px-3"><Search size={16} className="text-slate-400"/><input autoFocus value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="Name or email" className="h-11 flex-1 outline-none"/></div><button disabled={!recipient.trim()} className="mt-5 w-full rounded-lg bg-blue-600 py-2.5 text-sm text-white disabled:opacity-50">Start chat</button></form></div>}
    </section>
  </div></WorkplaceShell>;
}
