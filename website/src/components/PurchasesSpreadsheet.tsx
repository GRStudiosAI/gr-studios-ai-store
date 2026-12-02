import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  Database, 
  Download, 
  Filter, 
  Calendar, 
  User, 
  CreditCard, 
  Activity,
  ArrowUpDown,
  RefreshCw,
  Table as TableIcon
} from 'lucide-react';
import { Purchase, subscribeToPurchases } from '../services/dataService';
import { cn } from '../lib/utils';

export const PurchasesSpreadsheet = () => {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<keyof Purchase>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  useEffect(() => {
    const unsubscribe = subscribeToPurchases((data) => {
      setPurchases(data);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const handleSort = (field: keyof Purchase) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const filteredPurchases = purchases
    .filter(p => 
      p.customerEmail?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.userId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.transactionId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.type.toLowerCase().includes(searchQuery.toLowerCase())
    )
    .sort((a, b) => {
      const valA = (a[sortField] as any)?.seconds || a[sortField] || '';
      const valB = (b[sortField] as any)?.seconds || b[sortField] || '';
      
      if (sortOrder === 'asc') return valA > valB ? 1 : -1;
      return valA < valB ? 1 : -1;
    });

  const exportCSV = () => {
    const headers = ['Date', 'User_ID', 'Email', 'Transaction_ID', 'Amount', 'Currency', 'Type', 'Status'];
    const rows = filteredPurchases.map(p => [
      new Date((p.createdAt?.seconds || 0) * 1000).toISOString(),
      p.userId,
      p.customerEmail || 'N/A',
      p.transactionId,
      p.amount,
      p.currency,
      p.type,
      p.status
    ]);
    
    const csvContent = "data:text/csv;charset=utf-8," 
      + headers.join(",") + "\n" 
      + rows.map(e => e.join(",")).join("\n");
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `nexus_purchases_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-20 text-neon-red">
        <RefreshCw className="animate-spin mb-4" size={32} />
        <span className="text-[10px] font-mono uppercase tracking-[0.3em]">Querying_Ledger...</span>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col space-y-6">
      {/* Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-zinc-950/50 border border-white/5 p-4">
        <div className="relative group flex-1 max-w-md">
          <input 
            type="text"
            placeholder="FILTER_TRANSACTIONS..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-black/65 border border-white/25 py-2 pl-3 pr-4 text-[10px] font-mono text-white focus:outline-none focus:border-neon-red/65 transition-all uppercase tracking-widest"
          />
        </div>
        
        <button 
          onClick={exportCSV}
          className="px-6 py-2 bg-zinc-900 border border-white/25 text-white text-[9px] font-black uppercase tracking-widest hover:bg-white hover:text-black transition-all flex items-center gap-2"
        >
          <Download size={14} />
          EXPORT_TELEMETRY [.CSV]
        </button>
      </div>

      {/* Table / Spreadsheet */}
      <div className="overflow-x-auto border border-white/5 bg-zinc-950">
        <table className="w-full text-left border-collapse min-w-[1000px]">
          <thead>
            <tr className="bg-zinc-900/80 border-b border-white/25">
              {[
                { label: 'TIMESTAMP', field: 'createdAt' },
                { label: 'AGENT_ID', field: 'userId' },
                { label: 'AUTH_EMAIL', field: 'customerEmail' },
                { label: 'X_ID', field: 'transactionId' },
                { label: 'VAL', field: 'amount' },
                { label: 'CURR', field: 'currency' },
                { label: 'TYPE', field: 'type' },
                { label: 'STATE', field: 'status' }
              ].map((h) => (
                <th 
                  key={h.field}
                  onClick={() => handleSort(h.field as keyof Purchase)}
                  className="px-4 py-4 text-[8px] font-black uppercase tracking-[0.2em] text-zinc-500 cursor-pointer hover:text-white transition-colors group"
                >
                  <div className="flex items-center gap-2">
                    {h.label}
                    <ArrowUpDown size={10} className={cn("opacity-0 group-hover:opacity-100 transition-opacity", sortField === h.field && "opacity-100 text-neon-red")} />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono text-[9px]">
            {filteredPurchases.map((purchase, idx) => (
              <tr 
                key={purchase.id} 
                className={cn(
                  "border-b border-white/5 hover:bg-white/5 transition-all",
                  idx % 2 === 0 ? "bg-black/65" : "bg-transparent"
                )}
              >
                <td className="px-4 py-4 text-zinc-400">
                  {new Date((purchase.createdAt?.seconds || 0) * 1000).toLocaleString()}
                </td>
                <td className="px-4 py-4 text-white/60 truncate max-w-[120px]">
                  {purchase.userId}
                </td>
                <td className="px-4 py-4 text-neon-red/60 italic">
                  {purchase.customerEmail || 'Unknown_Relay'}
                </td>
                <td className="px-4 py-4 text-[#00f2ff]/65">
                  {purchase.transactionId}
                </td>
                <td className="px-4 py-4 font-black text-white tabular-nums">
                  {purchase.amount.toFixed(2)}
                </td>
                <td className="px-4 py-4 text-zinc-600">
                  {purchase.currency.toUpperCase()}
                </td>
                <td className="px-4 py-4">
                   <span className="px-2 py-0.5 bg-white/5 border border-white/25 rounded-sm text-zinc-400">
                     {purchase.type.toUpperCase()}
                   </span>
                </td>
                <td className="px-4 py-4">
                   <div className="flex items-center gap-2">
                     <div className={cn(
                       "w-1 h-1 rounded-full",
                       purchase.status === 'completed' ? "bg-green-500" : "bg-zinc-500"
                     )} />
                     <span className={cn(
                       "uppercase tracking-widest",
                       purchase.status === 'completed' ? "text-green-500" : "text-zinc-500"
                     )}>
                       {purchase.status}
                     </span>
                   </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-[8px] font-mono text-zinc-700 uppercase tracking-widest px-4">
        <span>Ledger_Length: {filteredPurchases.length} Records</span>
        <span>Neural_Engine: V2.4.0</span>
      </div>
    </div>
  );
};
