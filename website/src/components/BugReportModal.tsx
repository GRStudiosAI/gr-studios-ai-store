import React, { useState } from 'react';
import { X, Bug, Zap, Send, Terminal, AlertTriangle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { submitBugReport } from '../services/dataService';
import { useAuth } from './AuthProvider';

interface BugReportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BugReportModal = ({ isOpen, onClose }: BugReportModalProps) => {
  const { user } = useAuth();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title || !description) return;

    setIsSubmitting(true);
    try {
      await submitBugReport({
        reporterId: user.uid,
        title,
        description
      });
      setSubmitted(true);
      setTimeout(() => {
        onClose();
        setSubmitted(false);
        setTitle('');
        setDescription('');
      }, 2000);
    } catch (err) {
      console.error(err);
      alert('ANOMALY_LOG_FAILED: System rejected bug report patch.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/95 backdrop-blur-sm"
        onClick={onClose}
      />
      
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="relative w-full max-w-md bg-[var(--bg-secondary)] border border-[var(--border-primary)] shadow-[var(--shadow-medium)] overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#00f2ff] px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-black">
            <Bug size={16} />
            <h2 className="text-[10px] font-black uppercase tracking-widest leading-none">System_Anomaly_Report</h2>
          </div>
          <button onClick={onClose} className="text-black hover:rotate-90 transition-transform">
            <X size={16} />
          </button>
        </div>

        <div className="p-8">
          <AnimatePresence mode="wait">
            {submitted ? (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="py-12 text-center space-y-6"
              >
                <div className="w-20 h-20 border-2 border-[#00f2ff] mx-auto flex items-center justify-center">
                  <Terminal size={32} className="text-[#00f2ff] animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white uppercase tracking-widest mb-2">Log_Accepted</h3>
                  <p className="text-[9px] text-[var(--neon-cyan-text)]/60 leading-relaxed uppercase max-w-[240px] mx-auto">
                    Anomaly data recorded. GR Studios AI engineers will analyze the glitch vectors. Thank you, agent.
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.form 
                onSubmit={handleSubmit}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="space-y-6"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[9px] font-black text-[var(--neon-cyan-text)]/50 uppercase tracking-widest">Anomaly_Identifier</label>
                    <span className="text-[8px] font-mono text-[var(--neon-cyan-text)]/50 uppercase">Status: Unreported</span>
                  </div>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Short description of the glitch..."
                    className="w-full bg-[var(--bg-primary)] border border-[var(--border-primary)] p-4 text-[var(--text-primary)] text-[11px] uppercase font-mono focus:border-[var(--neon-cyan-text)]/50 outline-none transition-colors"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[9px] font-black text-[var(--neon-cyan-text)]/50 uppercase tracking-widest">Vector_Description</label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe how to reproduce the error or what occured during the system failure..."
                    className="w-full bg-[var(--bg-primary)] border border-[var(--border-primary)] p-4 text-[var(--text-primary)] text-[11px] uppercase font-mono h-40 focus:border-[var(--neon-cyan-text)]/50 outline-none resize-none transition-colors"
                  />
                </div>

                <div className="bg-[#00f2ff]/5 border border-[#00f2ff]/25 p-4 flex items-start gap-3">
                  <AlertTriangle size={16} className="text-[var(--neon-cyan-text)] shrink-0" />
                  <p className="text-[8px] text-[var(--neon-cyan-text)]/60 leading-relaxed font-mono uppercase">
                    Reporting false anomalies may lead to reputation decay or neural link suspension. Ensure data accuracy before transmission.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={!title || !description || isSubmitting}
                  className="w-full py-4 bg-[#00f2ff] text-zinc-950 font-black text-[11px] uppercase tracking-[0.2em] hover:bg-white disabled:opacity-30 disabled:hover:bg-[#00f2ff] transition-all shadow-[0_0_30px_rgba(0,242,255,0.2)] flex items-center justify-center gap-2 group"
                >
                  {isSubmitting ? 'TRANSMITTING...' : (
                    <>
                      Submit_Log <Zap size={14} className="group-hover:animate-bounce" />
                    </>
                  )}
                </button>
              </motion.form>
            )}
          </AnimatePresence>
        </div>

        {/* Binary Footer */}
        <div className="bg-black/50 border-t border-white/5 px-4 py-2 flex justify-between">
          <div className="text-[7px] text-white/65 font-mono">01000010 01010101 01000111</div>
          <div className="text-[7px] text-[#00f2ff]/65 font-mono">ENCRYPTED_SIGNAL_v2.0</div>
        </div>
      </motion.div>
    </div>
  );
};
