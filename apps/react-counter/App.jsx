import { useState } from "react";
import { Plus, Minus, RotateCcw } from "lucide-react";

export default function App() {
  const [n, setN] = useState(0);
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-8 bg-slate-900 text-white">
      <div className="text-8xl font-bold tabular-nums">{n}</div>
      <div className="flex gap-4">
        <button onClick={() => setN(n - 1)} className="p-5 rounded-2xl bg-slate-700"><Minus size={32} /></button>
        <button onClick={() => setN(0)} className="p-5 rounded-2xl bg-slate-700"><RotateCcw size={32} /></button>
        <button onClick={() => setN(n + 1)} className="p-5 rounded-2xl bg-orange-500"><Plus size={32} /></button>
      </div>
    </div>
  );
}
