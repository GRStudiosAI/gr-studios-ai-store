import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ShoppingCart, Trash2, Plus, Minus, ArrowRight, CreditCard, Box } from 'lucide-react';
import { useCart } from './CartContext';
import { cn } from '../lib/utils';
import { ProtectedMerchImage } from './ProtectedMerchImage';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onCheckout: () => void;
}

export function CartDrawer({ isOpen, onClose, onCheckout }: CartDrawerProps) {
  const { cart, removeFromCart, updateQuantity, cartTotal, cartCount } = useCart();

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100]"
          />

          {/* Drawer */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed top-0 right-0 h-full w-full md:w-[450px] bg-zinc-950 border-l border-white/10 z-[101] flex flex-col shadow-[0_0_50px_rgba(0,0,0,0.5)]"
          >
            {/* Header */}
            <div className="p-6 border-b border-white/5 flex items-center justify-between bg-zinc-900/50">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-neon-red/10 text-neon-red border border-neon-red/20 shadow-[0_0_15px_rgba(255,0,60,0.2)]">
                  <ShoppingCart size={18} />
                </div>
                <div>
                  <h2 className="text-sm font-black text-white uppercase tracking-[0.2em] leading-none mb-1">Neural_Cargo_Hold</h2>
                  <p className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest">{cartCount} ACTIVE_SIGNALS</p>
                </div>
              </div>
              <button 
                onClick={onClose}
                className="p-2 text-zinc-500 hover:text-white transition-colors"
                id="close-cart-btn"
              >
                <X size={20} />
              </button>
            </div>

            {/* Items List */}
            <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4 scrollbar-thin scrollbar-thumb-white/10">
              {cart.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-zinc-700 space-y-4 opacity-50">
                  <Box size={48} strokeWidth={1} />
                  <p className="text-[10px] uppercase font-mono tracking-[0.3em] font-black italic">Inventory_Empty</p>
                </div>
              ) : (
                cart.map((item) => (
                  <motion.div 
                    layout
                    key={item.id}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="group bg-zinc-900/30 border border-white/5 p-3 md:p-4 flex gap-4 transition-all hover:bg-zinc-900/50"
                  >
                    <div className="w-16 h-16 md:w-20 md:h-20 bg-zinc-950 border border-white/10 flex-shrink-0 overflow-hidden">
                      {item.imageUrl ? (
                        <ProtectedMerchImage 
                          src={item.imageUrl} 
                          alt={item.name} 
                          className="w-full h-full" 
                          objectFit="cover" 
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-800">
                          <Box size={24} />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <p className="text-[8px] font-mono text-neon-red/65 uppercase tracking-widest leading-none mb-1">{item.category || 'Asset'}</p>
                          <h3 className="text-[11px] md:text-sm font-black text-white uppercase tracking-tight truncate leading-tight">{item.name}</h3>
                        </div>
                        <button 
                          onClick={() => removeFromCart(item.id)}
                          className="text-zinc-600 hover:text-neon-red transition-colors"
                          id={`remove-item-${item.id}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      <div className="flex items-center justify-between mt-2">
                        <div className="flex items-center border border-white/10 bg-black/40">
                          <button 
                            onClick={() => updateQuantity(item.id, -1)}
                            className="p-1 px-2 hover:bg-white/5 text-zinc-400 transition-colors"
                            id={`qty-minus-${item.id}`}
                          >
                            <Minus size={10} />
                          </button>
                          <span className="w-8 text-center text-[10px] font-mono text-white font-black">{item.quantity}</span>
                          <button 
                            onClick={() => updateQuantity(item.id, 1)}
                            className="p-1 px-2 hover:bg-white/5 text-zinc-400 transition-colors"
                            id={`qty-plus-${item.id}`}
                          >
                            <Plus size={10} />
                          </button>
                        </div>
                        <p className="text-xs font-black text-white">${(item.price * item.quantity).toFixed(2)}</p>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>

            {/* Footer / Summary */}
            <div className="p-6 border-t border-white/5 bg-zinc-900/30 space-y-4">
              <div className="space-y-2">
                <div className="flex justify-between items-center text-[10px] font-mono text-zinc-500 uppercase tracking-widest">
                  <span>Sub_Total</span>
                  <span className="text-white font-black italic">${cartTotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center text-[10px] font-mono text-zinc-500 uppercase tracking-widest">
                  <span>Relay_Protocol</span>
                  <span className="text-cyan-400 font-black italic">ASYNC_LINK_ENCRYPTED</span>
                </div>
                <div className="h-px bg-white/5 my-4" />
                <div className="flex justify-between items-center">
                  <span className="text-xs font-black text-white uppercase tracking-[0.2em]">Total_Liability</span>
                  <span className="text-xl md:text-2xl font-black text-[#00f2ff] italic drop-shadow-[0_0_15px_rgba(0,242,255,0.3)]">${cartTotal.toFixed(2)}</span>
                </div>
              </div>

              <button 
                disabled={cart.length === 0}
                onClick={onCheckout}
                className="w-full py-4 bg-white text-black font-black text-[11px] uppercase tracking-[0.3em] flex items-center justify-center gap-3 transition-all hover:bg-neon-red hover:text-white disabled:opacity-20 disabled:grayscale transform active:scale-[0.98] shadow-2xl group"
                id="initiate-bulk-checkout"
              >
                <div className="flex items-center gap-2">
                  <CreditCard size={18} />
                  ESTABLISH_TERMINAL_LINK
                </div>
                <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
              </button>
              <p className="text-[7px] text-center text-zinc-600 font-mono uppercase tracking-[0.2em]">All_Transactions_Final // Secure_Uplink_Confirmed</p>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
