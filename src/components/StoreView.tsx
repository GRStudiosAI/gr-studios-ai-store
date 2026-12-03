import { GR_API_BASE } from '../config/api';
import React, { useState, useEffect, forwardRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShoppingCart,
  ShoppingBag,
  Filter,
  Music,
  Zap,
  ExternalLink,
  Plus,
  X,
  Camera,
  Save,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  Disc,
  Tag,
  Star,
  Activity,

  FileArchive,

  CheckCircle,
  Truck,
  Box,
  Shield,

  Edit2,
  Trash2,
  Heart,
  Loader2
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useCart } from './CartContext';
import { Product, subscribeToProducts, updateProfile } from '../services/dataService';

import { cn } from '../lib/utils';

import { ProtectedMerchImage } from './ProtectedMerchImage';

export const StoreView = forwardRef((props: { category?: string }, ref) => {
  const { category = 'All' } = props;
  const { user, profile } = useAuth();
  const { addToCart } = useCart();
  const [products, setProducts] = useState<Product[]>([]);

  const [loading, setLoading] = useState(true);
  const selectedCategory = category;
  const [searchQuery, setSearchQuery] = useState('');




  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);





  const [downloadingProductId, setDownloadingProductId] = useState<string | null>(null);






  const productImageAtWidth = (product: Product, width: number) => {
    const variants = product.imageVariantUrls || [];
    const variantWidths = [320, 640, 1200];
    const index = variantWidths.findIndex((variantWidth) => variantWidth >= width);
    return variants[index < 0 ? variants.length - 1 : index] || product.imageUrl || '';
  };





  useEffect(() => {
    const unsubProducts = subscribeToProducts((data) => {
      setProducts(data);
      setLoading(false);
    });

    return () => {
      unsubProducts();

    };
  }, [selectedCategory]);







  const handleDownloadProduct = async (product: Product) => {
    if (!user || !product.id || !product.hasDownload) return;
    setDownloadingProductId(product.id);
    try {
      const response = await fetch(`${GR_API_BASE}/store/api/store/media/download?productId=${encodeURIComponent(product.id)}`, {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not authorize this download.');
      window.location.assign(result.downloadUrl);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not start the product download.');
    } finally {
      setDownloadingProductId(null);
    }
  };



  const toggleWishlist = async (e: React.MouseEvent, productId: string) => {
    e.stopPropagation();
    if (!user || !profile) {
      alert("Please login to use the wishlist.");
      return;
    }
    const currentWishlist = profile.wishlist || [];
    const isWished = currentWishlist.includes(productId);
    const newWishlist = isWished
      ? currentWishlist.filter(id => id !== productId)
      : [...currentWishlist, productId];

    await updateProfile(user.uid, { wishlist: newWishlist });
  };

  const filteredItems = (() => {
    return products.filter(p => {
      const excludedCategories = ['Supplies', 'Subscriptions', 'Storage'];
      const matchesCategory = selectedCategory === 'All'
        ? !excludedCategories.includes(p.category)
        : p.category === selectedCategory;
      const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                           p.description.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  })();



  const initiateCheckout = async (item: Product) => {
    try {
      if (item.hasDownload && !user) {
        alert('Sign in before purchasing a digital download so access can be linked to your account.');
        return;
      }
      const stripePath = (GR_API_BASE + '/store/api/stripe/create-checkout-session');
      const body: any = {
        userId: user?.uid,
        successUrl: window.location.href + '?checkout=success',
        cancelUrl: window.location.href,
        isRecurring: false,
        planName: item.name,
        planId: item.id
      };

      if (item.stripePriceId) {
        body.priceId = item.stripePriceId;
      } else {
        body.amount = Math.round(item.price * 100);
      }
      const response = await fetch(stripePath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err) {
      console.error("Checkout failed:", err);
    }
  };

  return (
    <div className="flex-1 flex flex-col p-4 md:p-8 max-w-7xl mx-auto w-full min-h-0">
      {selectedProduct ? (
        <div className="flex-1 flex flex-col h-full overflow-hidden">
          <button
            onClick={() => setSelectedProduct(null)}
            className="flex items-center gap-2 text-neon-red hover:text-white transition-colors mb-4 md:mb-6 group w-fit flex-shrink-0"
          >
            <ArrowLeft size={14} className="group-hover:-translate-x-1 transition-transform" />
            <span className="text-[9px] font-black uppercase tracking-[0.3em]">Back_to_Supply_Matrix</span>
          </button>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex-1 flex flex-col md:flex-row bg-[#050505] border border-white/10 shadow-2xl mb-4 md:mb-0 overflow-y-auto md:overflow-visible scrollbar-hide"
          >
            {/* Visual Side */}
            <div className="w-full md:w-1/2 relative bg-zinc-950 flex flex-col items-center justify-center p-4 md:p-8 border-b md:border-b-0 md:border-r border-white/5 flex-shrink-0">
              {selectedProduct.imageUrl ? (
                <ProtectedMerchImage
                  src={productImageAtWidth(selectedProduct, 1200)}
                  alt={selectedProduct.name}
                  className="w-full h-full relative z-10"
                  objectFit="contain"
                  useCanvas={true}
                  showBadge
                />
              ) : (
                <div className="flex flex-col items-center gap-4 text-zinc-800">
                  <Box size={40} className="opacity-20" />
                  <span className="text-[10px] uppercase font-mono tracking-widest opacity-20 text-white italic">SIGNAL_LOST</span>
                </div>
              )}

              {/* Category Badge - Repositioned for clarity on mobile */}
              <div className="absolute top-2 left-2 md:top-4 md:left-4 z-20">
                <div className="flex items-center gap-1.5 md:gap-2 bg-black/90 backdrop-blur-md border border-white/10 p-1.5 md:p-2">
                  <div className="w-6 h-6 md:w-8 md:h-8 flex items-center justify-center text-neon-red bg-neon-red/10">
                    {selectedProduct.category === 'Music' ? <Disc size={12} className="md:w-4 md:h-4" /> : <Tag size={12} className="md:w-4 md:h-4" />}
                  </div>
                  <div className="flex flex-col">
                    <p className="text-[5px] md:text-[6px] font-mono text-zinc-500 uppercase tracking-widest leading-none mb-0.5">Protocol</p>
                    <p className="text-[8px] md:text-[10px] font-black text-white uppercase italic tracking-widest leading-none">{selectedProduct.category}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Info Side */}
            <div className="flex-1 p-4 md:p-12 flex flex-col min-h-0">
              <div className="mb-4 md:mb-10">
                <h2 className="text-xl md:text-6xl font-black italic uppercase tracking-tighter text-white mb-1 md:mb-4 leading-none">
                  {selectedProduct.name}
                </h2>
                <div className="flex items-center gap-4 md:gap-6 flex-wrap">
                  <div className="text-2xl md:text-5xl font-black text-[#00f2ff] italic flex items-center gap-1">
                    <span className="text-xs md:text-2xl mt-1">$</span>
                    {selectedProduct.price.toFixed(2)}
                  </div>
                  {(selectedProduct.stock === -1 || (selectedProduct.stock || 0) > 0) && (
                    <div className={cn(
                      "px-3 py-1 border font-black uppercase text-[8px] md:text-[10px] tracking-widest shadow-xl",
                      selectedProduct.stock === -1 ? "bg-cyan-500/20 text-cyan-400 border-cyan-500/40" : "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
                    )}>
                      {selectedProduct.stock === -1 ? "UNLIMITED" : `STOCK: ${selectedProduct.stock}`}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex-1 space-y-4 md:space-y-6 overflow-y-auto md:overflow-visible pr-1 md:pr-0 mb-4">
                <p className="text-[10px] md:text-sm text-zinc-400 font-mono leading-relaxed border-l-2 border-neon-red/40 pl-4 py-1.5 bg-neon-red/5">
                  {selectedProduct.description}
                </p>

                <div className="grid grid-cols-2 gap-2 md:gap-3">
                  <div className="p-2 md:p-3 bg-zinc-900/40 border border-white/5 space-y-1">
                    <div className="flex items-center gap-1.5 text-neon-red">
                      <Truck size={10} className="md:w-3.5 md:h-3.5" />
                      <span className="text-[7px] md:text-[8px] font-black uppercase tracking-widest">Relay</span>
                    </div>
                    <p className="text-[9px] md:text-[10px] text-zinc-500 font-mono italic leading-none truncate">
                      {selectedProduct.category === 'Digital' || selectedProduct.category === 'Music' ? 'Instant' : 'Global'}
                    </p>
                  </div>
                  <div className="p-2 md:p-3 bg-zinc-900/40 border border-white/5 space-y-1">
                    <div className="flex items-center gap-1.5 text-amber-500">
                      <Shield size={10} className="md:w-3.5 md:h-3.5" />
                      <span className="text-[7px] md:text-[8px] font-black uppercase tracking-widest">Vault</span>
                    </div>
                    <p className="text-[9px] md:text-[10px] text-zinc-500 font-mono italic leading-none truncate">Quantum_Enc</p>
                  </div>
                </div>
              </div>

              <div className="mt-auto space-y-2 md:space-y-3 flex-shrink-0">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-3">
                  <button
                    onClick={() => {
                      addToCart(selectedProduct);
                      // Visual feedback could go here
                    }}
                    className="w-full py-4 bg-zinc-900 border border-white/20 text-white font-black text-[10px] md:text-sm uppercase tracking-[0.2em] flex items-center justify-center gap-3 hover:bg-zinc-800 transition-all transform active:scale-[0.98] shadow-xl"
                    id="add-to-cart-btn"
                  >
                    <Plus size={18} className="md:w-5 md:h-5 text-neon-red" />
                    ADD_TO_UPLINK
                  </button>
                  <button
                    onClick={() => initiateCheckout(selectedProduct)}
                    className="w-full py-4 bg-white text-black font-black text-[10px] md:text-sm uppercase tracking-[0.3em] flex items-center justify-center gap-3 hover:bg-neon-red hover:text-white transition-all transform active:scale-[0.98] shadow-2xl"
                  >
                    <ShoppingBag size={18} className="md:w-5 md:h-5" />
                    ACQUIRE_ASSET
                  </button>
                </div>
                {selectedProduct.hasDownload && user && (
                  <button
                    type="button"
                    onClick={() => handleDownloadProduct(selectedProduct)}
                    disabled={downloadingProductId === selectedProduct.id}
                    className="w-full py-3 bg-emerald-500/10 border border-emerald-400/30 text-emerald-300 font-mono text-[9px] uppercase tracking-widest hover:bg-emerald-500/20 disabled:opacity-50 transition-colors"
                  >
                    {downloadingProductId === selectedProduct.id ? 'Preparing download…' : 'Download purchased package'}
                  </button>
                )}



              </div>
            </div>
          </motion.div>
        </div>
      ) : (
        <>
          {/* Main Store Header */}
          <div className="mb-8 md:mb-20">
            <h1 className="text-3xl md:text-8xl font-black italic uppercase tracking-tighter text-white leading-none mb-3 md:mb-6 flex flex-wrap items-baseline gap-x-4">
              Supply<span className="text-neon-red">_</span>Matrix<span className="animate-pulse text-neon-red/50">_</span>
            </h1>
            <div className="flex flex-col md:flex-row md:items-center gap-4 md:gap-8">
              <p className="text-[10px] md:text-xs font-mono text-zinc-500 uppercase tracking-[0.4em] italic border-l-2 border-neon-red/40 pl-4">
                Neural_Inventory_Synchronized // Global_Supply_Chain_Active
              </p>
              <div className="flex flex-wrap items-center gap-3">

              </div>
            </div>
          </div>

          {/* Navigation & Search */}
          <div className="flex flex-col md:flex-row gap-4 mb-8 sticky top-0 z-30 bg-[#020202]/80 backdrop-blur-xl py-3 border-b border-white/5 w-full">
            <div className="relative group w-full md:w-80 flex items-center gap-2">

          <input
            type="text"
            placeholder="Search_Inventory..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-zinc-900/50 border border-white/5 py-3 pl-4 pr-4 text-xs font-mono text-white placeholder:text-zinc-700 focus:outline-none focus:border-neon-red/50 transition-all focus:bg-zinc-900"
          />
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center py-20">
          <div className="animate-spin text-neon-red">
            <Zap size={40} />
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-32 border border-dashed border-[var(--border-primary)] bg-[var(--bg-tertiary)]">
          <ShoppingBag size={48} className="text-zinc-800 mb-6" />
          <h3 className="text-zinc-500 font-black uppercase tracking-widest text-sm italic">
            No_Inventory_Detected
          </h3>
          <p className="text-zinc-700 text-[10px] font-mono mt-2">
            Adjust your filters or neural search query.
          </p>

        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-6">
          {filteredItems.map((item: Product) => {
            const product = item;
            return (
              <motion.div
                layout
                key={product.id}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                whileHover={{ y: -8, scale: 1.02 }}
                onClick={() => setSelectedProduct(product)}
                className="group relative bg-[#0a0a0a]/65 backdrop-blur-md border border-white/[0.03] hover:border-neon-red/50 transition-all cursor-pointer overflow-hidden flex flex-col h-full shadow-[0_8px_32px_rgba(0,0,0,0.5)]"
              >
                {/* Product Visual */}
                <div className="aspect-square relative overflow-hidden bg-zinc-950 flex flex-col items-center justify-center">
                  {product.imageUrl ? (
                    <ProtectedMerchImage
                        src={productImageAtWidth(product, 640)}
                      alt={product.name}
                      className="w-full h-full"
                      objectFit="contain"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-zinc-800 gap-2">
                      <Box size={40} className="opacity-10" />
                      <span className="text-[10px] uppercase font-mono tracking-widest opacity-10 text-white">No_Signal</span>
                    </div>
                  )}

                  {/* Overlay Ambient Light */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0a] via-transparent to-black/65" />
                  <div className="absolute inset-0 bg-neon-red/5 opacity-0 group-hover:opacity-100 transition-opacity" />

                  {/* Header Actions */}
                  <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-20">
                    <div className="px-3 py-1 bg-black/65 backdrop-blur-xl text-[8px] font-black italic uppercase tracking-[0.2em] text-[#00f2ff] border border-white/5 rounded-full shadow-xl">
                      {product.category}
                    </div>

                    <div className="flex gap-2">
                      {user && (
                        <button
                          onClick={(e) => toggleWishlist(e, product.id!)}
                          className={cn(
                            "p-2 bg-white/5 backdrop-blur-xl border border-white/25 rounded-full transition-all opacity-0 group-hover:opacity-100 transform translate-y-[-10px] group-hover:translate-y-0",
                            profile?.wishlist?.includes(product.id!)
                              ? "text-rose-500 hover:text-rose-400 border-rose-500/50"
                              : "text-zinc-400 hover:text-rose-500 hover:border-rose-500/65"
                          )}
                        >
                          <Heart size={14} className={profile?.wishlist?.includes(product.id!) ? "fill-current" : ""} />
                        </button>
                      )}

                    </div>
                  </div>

                  <div className="absolute bottom-4 left-4 flex flex-col gap-1 z-20">
                     <div className="text-xl font-black text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)] flex items-center gap-1">
                        <span className="text-neon-red text-sm align-top mt-1">$</span>
                        {product.price.toFixed(2)}
                     </div>
                  </div>
                </div>

                {/* Product Info */}
                <div className="p-3 md:p-6 flex-1 flex flex-col bg-gradient-to-b from-transparent to-black/65 relative z-20">
                  <h3 className="text-[10px] md:text-sm font-bold text-white/90 uppercase tracking-tight mb-1 md:mb-2 group-hover:text-neon-red transition-colors line-clamp-1">
                    {product.name}
                  </h3>
                  <p className="text-[8px] md:text-[10px] text-zinc-500 line-clamp-1 md:line-clamp-2 mb-2 md:mb-6 font-mono leading-relaxed opacity-60">
                    {product.description}
                  </p>

                  <div className="mt-auto flex items-center justify-between pt-2 md:pt-4 border-t border-white/[0.03]">
                    <div className="flex items-center gap-2">
                      <div className={cn(
                        "w-1 h-1 rounded-full",
                        product.stock === -1 ? "bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.8)]" :
                        (product.stock || 0) > 0 ? "bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.8)]" : "bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.8)]"
                      )} />
                      <span className="text-[7px] font-mono text-zinc-600 uppercase tracking-[0.2em]">
                        {product.stock === -1 ? "UNLIMITED" :
                         (product.stock || 0) > 0 ? `STOCK [${product.stock}]` : "SOLD_OUT"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-neon-red opacity-0 group-hover:opacity-100 transition-all transform translate-x-[-8px] group-hover:translate-x-0">
                      <span className="text-[7px] font-black uppercase tracking-[0.3em]">Access</span>
                      <ArrowRight size={10} />
                    </div>
                  </div>
                </div>

                {/* Card Grain Overlay */}
                <div className="absolute inset-0 pointer-events-none opacity-[0.03] mix-blend-overlay bg-[url('https://grainy-gradients.vercel.app/noise.svg')]" />
              </motion.div>
            );
          })}
        </div>
      )}

        </>
      )}



    </div>
  );
});
