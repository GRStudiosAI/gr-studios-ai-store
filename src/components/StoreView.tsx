import { GR_API_BASE } from '../config/api';
import React, { useState, useEffect, forwardRef, useImperativeHandle } from 'react';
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
  Gift,
  FileArchive,
  CreditCard,
  CheckCircle,
  Truck,
  Box,
  Shield,
  Crown,
  Edit2,
  Trash2,
  Heart,
  Loader2
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useCart } from './CartContext';
import { 
  Product, 
  subscribeToProducts, 
  createProduct, 
  updateProduct, 
  deleteProduct,
  Purchase,
  SubscriptionPlan,
  subscribeToSubscriptionPlans,
  createSubscriptionPlan,
  updateSubscriptionPlan,
  deleteSubscriptionPlan,
  updateProfile
} from '../services/dataService';
import { uploadStoreMedia } from '../services/storeMedia';
import { cn } from '../lib/utils';
import { PurchasesSpreadsheet } from './PurchasesSpreadsheet';
import { ProtectedMerchImage } from './ProtectedMerchImage';

export const StoreView = forwardRef((props: { isManagementView?: boolean, category?: string }, ref) => {
  const { isManagementView, category = 'All' } = props;
  const { user, profile } = useAuth();
  const { addToCart } = useCart();
  const [products, setProducts] = useState<Product[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const selectedCategory = category;
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [isAdminTabActive, setIsAdminTabActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string>('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [downloadingProductId, setDownloadingProductId] = useState<string | null>(null);
  
  useImperativeHandle(ref, () => ({
    openUploadModal: () => {
      setEditingProduct(null);
      setEditingPlan(null);
      setIsAddModalOpen(true);
    }
  }));
  
  // Admin Check
  const isAdmin = Boolean(
    user && (
      user.uid === 'To3u7iFmjIQ0adPbSrOqHGLDcor1' ||
      user.email?.toLowerCase().trim() === 'batmanbeyond349@gmail.com'
    )
  );
  const canManageInventory = isAdmin && Boolean(isManagementView);

  const productImageAtWidth = (product: Product, width: number) => {
    const variants = product.imageVariantUrls || [];
    const variantWidths = [320, 640, 1200];
    const index = variantWidths.findIndex((variantWidth) => variantWidth >= width);
    return variants[index < 0 ? variants.length - 1 : index] || product.imageUrl || '';
  };

  useEffect(() => {
    if (!canManageInventory) setIsAdminTabActive(false);
  }, [canManageInventory]);
  
  const donateAmounts = [5, 10, 25, 50, 100];

  useEffect(() => {
    const unsubProducts = subscribeToProducts((data) => {
      setProducts(data);
      if (selectedCategory !== 'Subscriptions') setLoading(false);
    });

    const unsubPlans = subscribeToSubscriptionPlans((data) => {
      setSubscriptionPlans(data);
      setLoading(false);
    });

    return () => {
      unsubProducts();
      unsubPlans();
    };
  }, [selectedCategory]);

  const handleOpenEditModal = (e: React.MouseEvent, item: Product | SubscriptionPlan) => {
    e.stopPropagation();
    setSaveError(null);
    setSaveWarning(null);
    setSelectedProduct(null);
    setSelectedPlan(null);
    if ('interval' in item) {
      setEditingPlan(item as SubscriptionPlan);
      // setSelectedCategory('Subscriptions'); // Need to handle this differently if category is controlled from App
    } else {
      setEditingProduct(item as Product);
    }
    setIsAddModalOpen(true);
  };

  const handleModalClose = () => {
    setIsAddModalOpen(false);
    setEditingProduct(null);
    setEditingPlan(null);
    setUploadProgress('');
    setSaveError(null);
    setSaveWarning(null);
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!isAdmin || !user || !product.id || !confirm('Remove this product from the store?')) return;
    try {
      if (product.stripeProductId) {
        const response = await fetch((GR_API_BASE + '/store/api/stripe/delete-product'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ stripeProductId: product.stripeProductId })
        });
        if (!response.ok) throw new Error('Stripe could not archive this product. The store record was kept.');
      }
      await deleteProduct(product.id);
      if (selectedProduct?.id === product.id) setSelectedProduct(null);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not remove the product.');
    }
  };

  const handleDownloadProduct = async (product: Product) => {
    if (!user || !product.id || !product.downloadObjectKey) return;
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

  const handleDeletePlan = async (plan: SubscriptionPlan) => {
    if (!isAdmin || !user || !plan.id || !confirm('Remove this subscription plan from the store?')) return;
    try {
      if (plan.stripeProductId) {
        const response = await fetch((GR_API_BASE + '/store/api/stripe/delete-product'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ stripeProductId: plan.stripeProductId })
        });
        if (!response.ok) throw new Error('Stripe could not archive this plan. The store record was kept.');
      }
      await deleteSubscriptionPlan(plan.id);
      if (selectedPlan?.id === plan.id) setSelectedPlan(null);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not remove the subscription plan.');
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
    if (selectedCategory === 'Subscriptions') {
      return subscriptionPlans.filter(p => 
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) &&
        (user || p.type === 'donation')
      );
    }
    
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

  const handleCreateOrUpdate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isAdmin || !user) {
      setSaveError('An authorized store administrator must be signed in to save changes.');
      return;
    }

    setLoading(true);
    setSaveError(null);
    setSaveWarning(null);
    setUploadProgress('');
    const formData = new FormData(e.currentTarget);
    try {
      if (selectedCategory === 'Subscriptions') {
        const name = String(formData.get('name') || '').trim();
        const description = String(formData.get('description') || '').trim();
        const price = Number(formData.get('price'));
        if (!name || !Number.isFinite(price) || price < 0) throw new Error('Enter a plan name and a valid non-negative price.');

        const rawInterval = String(formData.get('interval') || 'month');
        let interval: 'month' | 'year' = 'month';
        let type: 'recurring' | 'one-time' | 'donation' = 'recurring';
        if (rawInterval === 'year') interval = 'year';
        else if (rawInterval === 'one-time') type = 'one-time';
        else if (rawInterval === 'donation') type = 'donation';

        const imageFile = formData.get('image') as File;
        let imageUrl = editingPlan?.imageUrl || '';
        if (imageFile?.size && user) {
          const upload = await uploadStoreMedia(imageFile, (progress) => setUploadProgress(`Uploading plan image: ${progress}%`));
          imageUrl = upload.publicUrl || imageUrl;
        }

        let stripeData = { stripeProductId: editingPlan?.stripeProductId, stripePriceId: editingPlan?.stripePriceId };
        let stripeWarning: string | null = null;
        try {
          const syncRes = await fetch((GR_API_BASE + '/store/api/stripe/sync-product'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
            body: JSON.stringify({ stripeProductId: editingPlan?.stripeProductId, name, description, price, isRecurring: type === 'recurring', interval, imageUrl })
          });
          const stripeResult = await syncRes.json();
          if (!syncRes.ok || !stripeResult.success) throw new Error(stripeResult.error || 'Stripe could not sync this plan.');
          stripeData = { stripeProductId: stripeResult.stripeProductId, stripePriceId: stripeResult.stripePriceId };
        } catch (error) {
          stripeWarning = error instanceof Error ? error.message : 'Stripe sync did not complete.';
        }

        const planData = { name, description, price, interval, type, isVIP: formData.get('isVIP') === 'on', imageUrl, ...stripeData };
        if (editingPlan?.id) await updateSubscriptionPlan(editingPlan.id, planData);
        else await createSubscriptionPlan(planData);
        setSaveWarning(stripeWarning);
      } else {
        const name = String(formData.get('name') || '').trim();
        const description = String(formData.get('description') || '').trim();
        const price = Number(formData.get('price'));
        const category = String(formData.get('category') || 'Music');
        const externalUrl = String(formData.get('externalUrl') || '').trim();
        const zipUrlInput = String(formData.get('zipUrl') || '').trim();
        if (!name || !Number.isFinite(price) || price < 0) throw new Error('Enter a product name and a valid non-negative price.');

        const isUnlimited = formData.get('isUnlimited') === 'on';
        const productData: any = {
          name,
          description,
          price,
          currency: 'USD',
          category,
          stock: isUnlimited ? -1 : (Number.parseInt(String(formData.get('stock') || '0'), 10) || 0),
          authorId: user.uid,
          authorEmail: user.email,
          externalUrl,
          zipUrl: zipUrlInput || editingProduct?.zipUrl || '',
          imageUrl: editingProduct?.imageUrl || '',
          imageObjectKey: editingProduct?.imageObjectKey || '',
          imageVariantUrls: editingProduct?.imageVariantUrls || [],
          imageVariantObjectKeys: editingProduct?.imageVariantObjectKeys || [],
          downloadObjectKey: editingProduct?.downloadObjectKey || '',
          stripeProductId: editingProduct?.stripeProductId,
          stripePriceId: editingProduct?.stripePriceId,
        };

        const storageCapacityGB = formData.get('storageCapacityGB');
        if (storageCapacityGB) productData.storageCapacityGB = Number.parseInt(String(storageCapacityGB), 10);

        const imageFile = formData.get('image') as File;
        if (imageFile?.size) {
          const uploadedImage = await uploadStoreMedia(imageFile, (progress) => setUploadProgress(`Uploading product image: ${progress}%`));
          if (uploadedImage.publicUrl) productData.imageUrl = uploadedImage.publicUrl;
          productData.imageObjectKey = uploadedImage.objectKey;
          productData.imageVariantUrls = uploadedImage.variantUrls || [];
          productData.imageVariantObjectKeys = uploadedImage.variantObjectKeys || [];
        }

        const zipFile = formData.get('zipFile') as File;
        if (category !== 'Storage' && zipFile?.size) {
          const uploadedZip = await uploadStoreMedia(zipFile, (progress) => setUploadProgress(`Uploading digital package: ${progress}%`));
          productData.downloadObjectKey = uploadedZip.objectKey;
          productData.zipUrl = '';
        }

        let stripeWarning: string | null = null;
        try {
          const stripeSyncRes = await fetch((GR_API_BASE + '/store/api/stripe/sync-product'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
            body: JSON.stringify({
              stripeProductId: productData.stripeProductId,
              name,
              description,
              price,
              imageUrl: productData.imageUrl,
              zipUrl: productData.zipUrl,
              isRecurring: false
            })
          });
          const stripeResult = await stripeSyncRes.json();
          if (!stripeSyncRes.ok || !stripeResult.success) throw new Error(stripeResult.error || 'Stripe could not sync this product.');
          productData.stripeProductId = stripeResult.stripeProductId;
          productData.stripePriceId = stripeResult.stripePriceId;
        } catch (error) {
          stripeWarning = error instanceof Error ? error.message : 'Stripe sync did not complete.';
        }

        if (editingProduct?.id) await updateProduct(editingProduct.id, productData);
        else await createProduct(productData);
        setSaveWarning(stripeWarning);
      }

      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
        handleModalClose();
      }, 1800);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save these changes. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const initiateCheckout = async (item: Product | SubscriptionPlan, isPlan: boolean) => {
    try {
      if (!isPlan && (item as Product).downloadObjectKey && !user) {
        alert('Sign in before purchasing a digital download so access can be linked to your account.');
        return;
      }
      const stripePath = (GR_API_BASE + '/store/api/stripe/create-checkout-session');
      const body: any = {
        userId: user?.uid,
        successUrl: window.location.href + '?checkout=success',
        cancelUrl: window.location.href,
        isRecurring: isPlan,
        planName: item.name,
        planId: item.id
      };

      if (isPlan) {
        const plan = item as SubscriptionPlan;
        body.priceId = plan.stripePriceId;
        body.interval = plan.interval;
        body.amount = Math.round(plan.price * 100);
      } else {
        const product = item as Product;
        if (product.stripePriceId) {
          body.priceId = product.stripePriceId;
        } else {
          body.amount = Math.round(product.price * 100);
        }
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
      {/* Detail View for Plans */}
      {selectedPlan ? (
        <div className="flex-1 flex flex-col">
          <button 
            onClick={() => setSelectedPlan(null)}
            className="flex items-center gap-2 text-neon-red hover:text-white transition-colors mb-6 group w-fit"
          >
            <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
            <span className="text-[10px] font-black uppercase tracking-[0.3em]">Back_to_Supply_Matrix</span>
          </button>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className={cn(
              "flex flex-col md:flex-row bg-[#050505] border shadow-2xl mb-8 md:mb-0",
              selectedPlan.isVIP ? "border-amber-500/50" : "border-white/10"
            )}
          >
            {/* Visual Side */}
            <div className="w-full md:w-5/12 h-[20vh] md:h-auto relative bg-zinc-950 flex flex-col items-center justify-center p-4 border-b md:border-b-0 md:border-r border-white/5">
              {selectedPlan.imageUrl ? (
                <ProtectedMerchImage 
                  src={selectedPlan.imageUrl} 
                  alt={selectedPlan.name} 
                  className="w-full h-full" 
                  objectFit="cover" 
                  showBadge 
                />
              ) : (
                <div className={cn(
                  "p-6 border rounded-full", 
                  selectedPlan.isVIP ? "border-amber-500/65 bg-amber-500/25 text-amber-500" : "border-neon-red/65 bg-neon-red/25 text-neon-red"
                )}>
                  {selectedPlan.isVIP ? <Crown size={40} /> : <Zap size={40} />}
                </div>
              )}
              {selectedPlan.isVIP && (
                <div className="absolute top-4 left-4">
                  <span className="px-2 py-0.5 bg-amber-500 text-black text-[7px] font-black uppercase tracking-[0.3em]">VIP_UPLINK</span>
                </div>
              )}
            </div>

            {/* Info Side */}
            <div className="flex-1 p-5 md:p-12 flex flex-col">
              <div className="mb-4">
                <p className="text-[7px] md:text-[10px] font-mono text-zinc-500 uppercase tracking-[0.4em] mb-1 italic leading-none">Neural_Node_Active</p>
                <h2 className="text-2xl md:text-5xl font-black italic uppercase tracking-tighter text-white leading-none">
                  {selectedPlan.name}
                </h2>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl md:text-4xl font-black text-white">${selectedPlan.price}</span>
                  <span className="text-[10px] md:text-sm font-mono text-zinc-500 uppercase tracking-widest italic">/ {selectedPlan.interval}</span>
                </div>
              </div>

              <div className="space-y-4 flex-1">
                <p className="text-[10px] md:text-sm text-zinc-400 font-mono leading-relaxed border-l-2 border-white/20 pl-4 py-1">
                  {selectedPlan.description}
                </p>

                <div className="grid grid-cols-1 gap-2">
                  <div className="p-3 bg-zinc-900/40 border border-white/5 space-y-1">
                    <h4 className="text-[8px] font-black text-cyan-400 uppercase tracking-widest flex items-center gap-2">
                      <Shield size={10} /> SECURITY
                    </h4>
                    <ul className="space-y-0.5">
                      <li className="text-[8px] font-mono text-zinc-500 uppercase tracking-widest flex items-center gap-1.5">
                        <CheckCircle size={8} className="text-cyan-500" /> INSTANT_ACCESS
                      </li>
                    </ul>
                  </div>
                </div>
              </div>

              <div className="mt-6 md:mt-12 space-y-3">
                {canManageInventory && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlan(selectedPlan);
                      setEditingProduct(null);
                      setSelectedPlan(null);
                      setSaveError(null);
                      setSaveWarning(null);
                      setIsAddModalOpen(true);
                    }}
                    className="w-full py-3 border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 font-black text-xs uppercase tracking-widest hover:bg-cyan-500/20 transition-all"
                  >
                    Edit_Plan_Details
                  </button>
                )}
                <button 
                  onClick={() => initiateCheckout(selectedPlan, true)}
                  className={cn(
                    "w-full py-5 font-black text-xs md:text-sm uppercase tracking-[0.3em] flex items-center justify-center gap-3 transition-all transform hover:scale-[1.01] active:scale-[0.99] shadow-2xl",
                    selectedPlan.isVIP 
                      ? "bg-amber-500 text-black hover:bg-amber-400" 
                      : "bg-neon-red text-white hover:bg-neon-red/90"
                  )}
                >
                  <CreditCard size={20} />
                  ACTIVATE_UPLINK
                </button>
                <p className="text-[8px] text-center text-zinc-700 font-mono uppercase tracking-[0.4em]">
                  RECURRING_CHARGE // NO_REFUNDS // CANCEL_TERMINATION_ANYTIME
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      ) : selectedProduct ? (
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
                    onClick={() => initiateCheckout(selectedProduct, false)}
                    className="w-full py-4 bg-white text-black font-black text-[10px] md:text-sm uppercase tracking-[0.3em] flex items-center justify-center gap-3 hover:bg-neon-red hover:text-white transition-all transform active:scale-[0.98] shadow-2xl"
                  >
                    <ShoppingBag size={18} className="md:w-5 md:h-5" />
                    ACQUIRE_ASSET
                  </button>
                </div>
                {selectedProduct.downloadObjectKey && user && (
                  <button
                    type="button"
                    onClick={() => handleDownloadProduct(selectedProduct)}
                    disabled={downloadingProductId === selectedProduct.id}
                    className="w-full py-3 bg-emerald-500/10 border border-emerald-400/30 text-emerald-300 font-mono text-[9px] uppercase tracking-widest hover:bg-emerald-500/20 disabled:opacity-50 transition-colors"
                  >
                    {downloadingProductId === selectedProduct.id ? 'Preparing download…' : 'Download purchased package'}
                  </button>
                )}
                
                {canManageInventory && (
                  <button 
                    onClick={() => handleDeleteProduct(selectedProduct)}
                    type="button"
                    className="w-full py-2 bg-transparent text-zinc-700 font-mono text-[8px] uppercase tracking-widest hover:text-rose-500 transition-all"
                  >
                    [TERMINATE_INVENTORY_RECORD]
                  </button>
                )}
                {canManageInventory && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(selectedProduct);
                      setEditingPlan(null);
                      setSelectedProduct(null);
                      setSaveError(null);
                      setSaveWarning(null);
                      setIsAddModalOpen(true);
                    }}
                    className="w-full py-3 bg-cyan-500/10 border border-cyan-400/30 text-cyan-300 font-mono text-[9px] uppercase tracking-widest hover:bg-cyan-500/20 transition-all"
                  >
                    Edit_Product_Details
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      ) : isAdminTabActive ? (
        <div className="flex-1 flex flex-col">
          <button 
            onClick={() => setIsAdminTabActive(false)}
            className="flex items-center gap-2 text-neon-red hover:text-white transition-colors mb-6 group w-fit"
          >
            <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
            <span className="text-[10px] font-black uppercase tracking-[0.3em]">Back_to_Supply_Matrix</span>
          </button>
          <PurchasesSpreadsheet />
        </div>
      ) : selectedCategory === 'Donations' ? (
        <div className="flex-1 space-y-12">
          <div className="grid grid-cols-1 gap-8 max-w-2xl mx-auto">
            <div className="bg-[var(--card-bg)] border border-neon-red/25 p-8 space-y-6">
              <div className="flex items-center gap-4">
                 <div className="p-3 bg-neon-red/25 text-neon-red border border-neon-red/65">
                    <Gift size={24} />
                 </div>
                 <h3 className="text-2xl font-black italic uppercase tracking-tighter text-white">Direct_Grant</h3>
              </div>
              <p className="text-xs text-white/65 font-mono italic leading-relaxed">
                Empower the Neural GR Studios AI core by providing direct energy fragments. All grants are allocated to bandwidth expansion and storage artifact acquisition.
              </p>
              
              <div className="grid grid-cols-3 gap-3">
                {donateAmounts.map(amt => (
                  <button 
                    key={amt}
                    onClick={() => initiateCheckout({ name: `Donation: $${amt}`, price: amt, id: 'donation' } as any, false)}
                    className="py-3 bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] font-black text-[10px] hover:border-neon-red transition-all"
                  >
                    ${amt}
                  </button>
                ))}
              </div>

            </div>
          </div>
          
          <div className="border border-neon-red/65 bg-neon-red/5 p-6 text-center">
             <p className="text-[8px] md:text-[10px] text-neon-red uppercase font-black tracking-[0.5em] italic">Gratitude_Protocol_Engaged // Standing_By</p>
          </div>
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
                {canManageInventory && (
                  <div className="flex items-center gap-2">
                    {user?.email?.toLowerCase() === 'batmanbeyond349@gmail.com' && (
                      <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-sm">
                        <div className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                        <span className="text-[7px] font-mono text-amber-500 uppercase tracking-widest leading-none">ROOT_ADMIN: {user.email}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsAdminTabActive(true)}
                      className="px-3 py-2 text-[9px] font-black uppercase tracking-widest border border-white/10 bg-white/5 text-zinc-300 hover:border-neon-red/50 hover:text-white transition-colors"
                    >
                      Purchases_&_Orders
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Navigation & Search */}
          <div className="flex flex-col md:flex-row gap-4 mb-8 sticky top-0 z-30 bg-[#020202]/80 backdrop-blur-xl py-3 border-b border-white/5 w-full">
            <div className="relative group w-full md:w-80 flex items-center gap-2">
          {canManageInventory && (
            <button 
              onClick={() => setIsAddModalOpen(true)}
                type="button"
              className="bg-neon-red text-white py-3 px-4 text-[10px] font-black uppercase tracking-widest hover:bg-white hover:text-black flex items-center gap-2 whitespace-nowrap"
            >
              <Plus size={14} />
              Add_Asset
            </button>
          )}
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
            {selectedCategory === 'Subscriptions' ? 'No_Elite_Access_Plans_Detected' : 'No_Inventory_Detected'}
          </h3>
          <p className="text-zinc-700 text-[10px] font-mono mt-2">
            {selectedCategory === 'Subscriptions' ? 'Initialize new elite access protocols to begin VIP logic.' : 'Adjust your filters or neural search query.'}
          </p>
          {canManageInventory && selectedCategory === 'Subscriptions' && (
            <div className="mt-8 p-4 bg-zinc-900/50 border border-white/5 font-mono text-[9px] uppercase tracking-widest text-zinc-600 animate-pulse">
               Awaiting_Neural_Broadcast...
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-6">
          {filteredItems.map((item: any) => {
            const isPlan = 'interval' in item;
            
            if (isPlan) {
              const plan = item as SubscriptionPlan;
              return (
                <motion.div
                  layout
                  key={plan.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  whileHover={{ y: -8, scale: 1.02 }}
                  onClick={() => setSelectedPlan(plan)}
                  className={cn(
                    "group relative bg-[#0a0a0a]/65 backdrop-blur-md border border-white/[0.03] transition-all cursor-pointer overflow-hidden flex flex-col h-full shadow-[0_8px_32px_rgba(0,0,0,0.5)]",
                    plan.isVIP ? "hover:border-amber-500/50" : "hover:border-neon-red/50"
                  )}
                >
                  <div className="aspect-[4/5] relative overflow-hidden bg-zinc-950 flex flex-col items-center justify-center">
                    {plan.imageUrl ? (
                      <ProtectedMerchImage 
                        src={plan.imageUrl} 
                        alt={plan.name} 
                        className="w-full h-full" 
                        objectFit="cover" 
                      />
                    ) : (
                      <div className={cn(
                        "p-4 md:p-8 bg-zinc-900/50 rounded-full border border-white/5 shadow-inner transition-all group-hover:scale-110",
                        plan.isVIP ? "text-amber-500" : "text-neon-red"
                      )}>
                        {plan.isVIP ? <Crown size={32} className="md:w-12 md:h-12" /> : <Zap size={32} className="md:w-12 md:h-12" />}
                      </div>
                    )}
  
                    {plan.isVIP && (
                      <div className="absolute top-4 left-4">
                         <span className="px-2 py-0.5 bg-amber-500 text-black text-[7px] font-black uppercase tracking-widest">VIP_ACCESS</span>
                      </div>
                    )}
  
                    <div className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-all z-20">
                       {canManageInventory && (
                         <>
                           <button 
                             onClick={(e) => handleOpenEditModal(e, plan)}
                             type="button"
                             aria-label={`Edit ${plan.name}`}
                             className={`p-2 bg-white/5 rounded-full hover:bg-white/25 text-white transition-all border border-white/5 ${canManageInventory ? 'opacity-100 translate-y-0' : 'opacity-0 group-hover:opacity-100'}`}
                           >
                             <Edit2 size={12} />
                           </button>
                           <button 
                             onClick={(e) => {
                               e.stopPropagation();
                               handleDeletePlan(plan);
                             }}
                             type="button"
                             aria-label={`Delete ${plan.name}`}
                             className="p-2 bg-white/5 rounded-full hover:bg-red-500/65 text-zinc-300 hover:text-red-300 transition-all border border-white/5 opacity-100"
                           >
                             <Trash2 size={12} />
                           </button>
                         </>
                       )}
                    </div>
  
                    <div className="absolute bottom-6 left-6 right-6">
                      <div className="flex flex-col gap-1">
                         <span className="text-[7px] font-mono text-zinc-500 uppercase tracking-widest">Neural_Uplink</span>
                         <h3 className="text-lg font-black text-white uppercase italic tracking-tighter truncate">{plan.name}</h3>
                      </div>
                    </div>
                  </div>
  
                  <div className="p-3 md:p-6 flex flex-col gap-2 md:gap-4 mt-auto">
                     <div className="flex items-baseline gap-1">
                        <span className="text-lg md:text-2xl font-black text-white">${plan.price}</span>
                        <span className="text-[7px] md:text-[8px] font-mono text-zinc-600 uppercase tracking-widest">/ {plan.interval}</span>
                     </div>
                     <p className="text-[8px] md:text-[9px] text-zinc-500 font-mono uppercase tracking-widest line-clamp-2 h-6 md:h-8">
                       {plan.description}
                     </p>
                     
                     <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPlan(plan);
                        }}
                        className={cn(
                          "w-full py-3 mt-2 font-black text-[9px] uppercase tracking-widest flex items-center justify-center gap-2 transition-all",
                          plan.isVIP ? "bg-amber-500 text-black" : "bg-neon-red text-white"
                        )}
                     >
                        Connect_Uplink
                        <ArrowRight size={12} />
                     </button>

                     <div className="pt-4 border-t border-white/[0.03] flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                           <div className="w-1 h-1 rounded-full bg-cyan-400 shadow-[0_0_8px_cyan]" />
                           <span className="text-[7px] font-black text-cyan-400 uppercase tracking-widest">Active_Protocol</span>
                        </div>
                     </div>
                  </div>
                </motion.div>
              );
            }

            const product = item as Product;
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
                      {canManageInventory && (
                        <>
                          <button 
                            onClick={(e) => handleOpenEditModal(e, product)}
                            type="button"
                            aria-label={`Edit ${product.name}`}
                            className="p-2 bg-white/5 backdrop-blur-xl border border-white/25 rounded-full text-white hover:text-neon-red hover:border-neon-red/65 hover:bg-neon-red/5 transition-all opacity-100 transform translate-y-0"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteProduct(product);
                            }}
                            type="button"
                            aria-label={`Delete ${product.name}`}
                            className="p-2 bg-white/5 backdrop-blur-xl border border-white/25 rounded-full text-white hover:text-rose-300 hover:border-rose-500/65 hover:bg-rose-500/5 transition-all opacity-100 transform translate-y-0"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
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

      {/* Add Product Modal (Admin Only) */}
      <AnimatePresence>
        {isAddModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAddModalOpen(false)}
              className="absolute inset-0 bg-black/95 backdrop-blur-xl"
            />
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="relative w-full max-w-xl bg-[#080808] border border-white/25 p-6 md:p-8 shadow-2xl flex flex-col max-h-[95vh] rounded-2xl"
            >
              <div className="flex items-center justify-between mb-8 pb-4 border-b border-white/5 flex-shrink-0">
                <div>
                   <h2 className="text-xl md:text-2xl font-black italic uppercase tracking-tighter text-white">
                     {editingProduct ? 'Update_Inventory' : 
                      editingPlan ? 'Update_Subscription' : 
                      selectedCategory === 'Subscriptions' ? 'Provision_Neural_Uplink' : 'Stock_Matrix_Provisioning'}
                   </h2>
                   <p className="text-zinc-600 font-mono text-[9px] md:text-[10px] uppercase tracking-widest mt-1">
                     {editingProduct || editingPlan ? `Modifying_ID: ${(editingProduct?.id || editingPlan?.id)?.slice(0, 8)}` : 'Entry_Creation_Protocol'}
                   </p>
                </div>
                <button onClick={handleModalClose} className="text-zinc-500 hover:text-white p-2">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleCreateOrUpdate} className="space-y-6 overflow-y-auto flex-1 no-scrollbar">
                {saveError && <p role="alert" className="border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs font-mono text-rose-200">{saveError}</p>}
                {saveWarning && <p role="status" className="border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs font-mono text-amber-200">Store changes were saved, but the Stripe sync needs attention: {saveWarning}</p>}
                {selectedCategory === 'Subscriptions' ? (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                       <div className="space-y-1.5">
                          <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Plan_Signature</label>
                          <input 
                            name="name" 
                            required 
                            defaultValue={editingPlan?.name}
                            className="w-full bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono" 
                            placeholder="ELITE_ENCRYPTOR"
                          />
                       </div>
                       <div className="space-y-1.5">
                          <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Price_Matrix [USD]</label>
                          <input 
                            name="price" 
                            type="number" 
                            step="0.01" 
                            required 
                            defaultValue={editingPlan?.price}
                            className="w-full bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono" 
                            placeholder="9.99"
                          />
                       </div>
                       <div className="space-y-1.5">
                          <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Cycle_Interval_Type</label>
                          <select 
                            name="interval" 
                            required 
                            defaultValue={editingPlan?.interval || "month"}
                            className="w-full bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono"
                          >
                            <option value="month">Monthly_Subscription</option>
                            <option value="year">Annual_Subscription</option>
                            <option value="one-time">One_Time_Payment</option>
                            <option value="donation">Donation</option>
                          </select>
                       </div>
                       <div className="flex items-center gap-4 px-2 h-full pt-6">
                          <input 
                            type="checkbox" 
                            id="isVIP" 
                            name="isVIP" 
                            defaultChecked={editingPlan?.isVIP}
                            className="w-5 h-5 rounded border-white/25 bg-zinc-900 text-amber-500 focus:ring-amber-500/50"
                          />
                          <label htmlFor="isVIP" className="text-[10px] font-black text-amber-500 uppercase tracking-widest cursor-pointer flex items-center gap-2">
                             <Crown size={14} />
                             VIP_Privileges_Active
                          </label>
                       </div>
                    </div>

                   <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Plan_Description</label>
                      <textarea 
                        name="description" 
                        required 
                        rows={4}
                        defaultValue={editingPlan?.description}
                        className="w-full bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono resize-none" 
                        placeholder="List rewards and perks for this tier..."
                      />
                   </div>

                   <div className="space-y-4 pt-4 border-t border-white/5">
                      <h4 className="text-[10px] font-black text-neon-red uppercase tracking-[0.2em]">Visual_Signature</h4>
                      <div className="space-y-1.5 flex flex-col">
                       <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">
                         {editingPlan?.imageUrl ? "Replace_Visual_Data [Image]" : "Visual_Data [Image_Input]"}
                       </label>
                       <div className="relative group">
                         <input 
                           type="file" 
                           name="image" 
                           accept="image/*"
                           className="absolute inset-0 opacity-0 cursor-pointer z-10" 
                         />
                         <div className="bg-zinc-900 border border-dashed border-white/25 p-4 flex flex-col items-center justify-center gap-2 group-hover:border-neon-red/65 transition-colors">
                           <Camera size={20} className="text-zinc-600 group-hover:text-neon-red" />
                           <span className="text-[9px] font-mono text-zinc-600">
                             {editingPlan?.imageUrl ? "Select_New_Artifact" : "Select_Insignia_Artifact"}
                           </span>
                         </div>
                       </div>
                     </div>
                   </div>
                  </div>
                ) : (
                  <div className="space-y-6">

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                      <div className="space-y-1.5 flex flex-col">
                        <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Category</label>
                        <select 
                          name="category" 
                          required 
                          defaultValue={editingProduct?.category || "Music"}
                          onChange={(e) => {
                            const isDigital = e.target.value === 'Digital' || e.target.value === 'Music' || e.target.value === 'VIP';
                            const checkbox = document.getElementById('isUnlimited') as HTMLInputElement;
                            const stockInput = document.getElementsByName('stock')[0] as HTMLInputElement;
                            if (checkbox) {
                              checkbox.checked = isDigital;
                              if (stockInput) {
                                stockInput.disabled = isDigital;
                                if (isDigital) stockInput.value = '';
                              }
                            }
                          }}
                          className="bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono"
                        >
                          <option value="Music">Music</option>
                          <option value="Merch">Merch</option>
                          <option value="Digital">Pictures</option>
                          <option value="VIP">Movies</option>
                        </select>
                      </div>
                      <div className="space-y-1.5 flex flex-col">
                        <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Product_Designation</label>
                        <input 
                          name="name" 
                          required 
                          defaultValue={editingProduct?.name}
                          className="bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono" 
                          placeholder="Protocol_X_Album"
                        />
                      </div>
                      <div className="space-y-1.5 flex flex-col">
                        <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Price [USD]</label>
                        <input 
                          name="price" 
                          type="number" 
                          step="0.01" 
                          required 
                          defaultValue={editingProduct?.price}
                          className="bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono" 
                          placeholder="19.99"
                        />
                      </div>

                      <div className="space-y-4">
                        <div className="space-y-1.5 flex flex-col">
                          <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Available_Units</label>
                          <input 
                            name="stock" 
                            type="number" 
                            disabled={editingProduct ? editingProduct.stock === -1 : true}
                            defaultValue={editingProduct?.stock !== -1 ? editingProduct?.stock : ''}
                            className="bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono disabled:opacity-50" 
                            placeholder="100"
                          />
                        </div>
                        <div className="flex items-center gap-3 px-2">
                           <input 
                             type="checkbox" 
                             id="isUnlimited" 
                             name="isUnlimited" 
                             defaultChecked={editingProduct ? editingProduct.stock === -1 : true}
                             onChange={(e) => {
                               const stockInput = document.getElementsByName('stock')[0] as HTMLInputElement;
                               if (stockInput) {
                                 stockInput.disabled = e.target.checked;
                                 if (e.target.checked) stockInput.value = '';
                               }
                             }}
                             className="w-4 h-4 rounded border-white/25 bg-zinc-900 text-neon-red focus:ring-neon-red/50"
                           />
                           <label htmlFor="isUnlimited" className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest cursor-pointer">
                             Unlimited_Digital_Supply
                           </label>
                        </div>

                      </div>
                    </div>

                    <div className="space-y-1.5 flex flex-col">
                      <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">Description_Payload</label>
                      <textarea 
                        name="description" 
                        rows={3}
                        defaultValue={editingProduct?.description}
                        className="bg-zinc-900 border border-white/5 p-3 text-xs text-white focus:border-neon-red/65 outline-none font-mono resize-none" 
                        placeholder="Provide technical specifications..."
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-white/5">
                      {/* Visual Signature */}
                      <div className="space-y-4">
                        <h4 className="text-[10px] font-black text-neon-red uppercase tracking-[0.2em]">Visual_Signature</h4>
                        <div className="space-y-1.5 flex flex-col">
                          <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">
                            {editingProduct?.imageUrl ? "Replace_Visual_Data [Image]" : "Visual_Data [Image_Input]"}
                          </label>
                          <div className="relative group">
                            <input 
                              type="file" 
                              name="image" 
                              accept="image/*"
                              className="absolute inset-0 opacity-0 cursor-pointer z-10" 
                            />
                            <div className="bg-zinc-900 border border-dashed border-white/25 p-4 flex flex-col items-center justify-center gap-2 group-hover:border-neon-red/65 transition-colors">
                              <Camera size={20} className="text-zinc-600 group-hover:text-neon-red" />
                              <span className="text-[9px] font-mono text-zinc-600">
                                {editingProduct?.imageUrl ? "Select_New_Artifact" : "Select_Insignia_Artifact"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Digital Relay Config */}
                      {selectedCategory !== 'Storage' && (
                        <div className="space-y-4">
                          <h4 className="text-[10px] font-black text-cyan-500 uppercase tracking-[0.2em]">Digital_Relay_Config</h4>
                          <div className="space-y-1.5 flex flex-col">
                            <label className="text-[9px] font-black uppercase tracking-widest text-zinc-500 ml-1">
                              {editingProduct?.zipUrl ? "Replace_Neural_Package [ZIP]" : "Neural_Package [ZIP_Upload]"}
                            </label>
                            <div className="relative group">
                              <input 
                                type="file" 
                                name="zipFile" 
                                accept=".zip"
                                className="absolute inset-0 opacity-0 cursor-pointer z-10" 
                              />
                              <div className="bg-zinc-900 border border-dashed border-white/25 p-4 flex items-center justify-center gap-3 group-hover:border-cyan-500/65 transition-colors">
                                <FileArchive size={18} className="text-zinc-600 group-hover:text-cyan-500" />
                                <span className="text-[9px] font-mono text-zinc-600">
                                  {editingProduct?.zipUrl ? "Select_New_Package" : "Select_Archive_Payload"}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="sticky bottom-0 bg-[#080808] pt-6 pb-2 border-t border-white/5 z-20">
                  {loading && uploadProgress && (
                    <div className="text-[10px] text-neon-red font-mono animate-pulse uppercase tracking-widest text-center mb-2">
                      {uploadProgress}
                    </div>
                  )}
                  <button 
                    type="submit"
                    disabled={loading || saveSuccess}
                    className={cn(
                      "w-full py-4 font-black text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-3 shadow-[0_0_30px_rgba(255,0,60,0.2)] hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50",
                      saveSuccess ? "bg-emerald-500 text-white shadow-[0_0_30px_rgba(16,185,129,0.4)]" : "bg-neon-red text-white"
                    )}
                  >
                    {loading ? (
                      <div className="animate-spin"><Zap size={18} /></div>
                    ) : saveSuccess ? (
                      <CheckCircle size={18} />
                    ) : (
                      <Save size={18} />
                    )}
                    {saveSuccess ? 'SYNC_COMPLETE' : 
                     (editingProduct || editingPlan ? 'SYNCHRONIZE_CHANGES' : 'COMMIT_TO_INVENTORY')}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
});
