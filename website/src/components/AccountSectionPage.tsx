import { GR_API_BASE } from '../config/api';
import React, { useState, useEffect } from 'react';
import { useAuth } from './AuthProvider';
import { Package, MapPin, CreditCard, Heart, Bell, Settings, Trash2, Plus, Edit2, X } from 'lucide-react';
import { updateProfile, subscribeToNotifications, markNotificationAsRead, deleteNotification, getProduct, getCustomerPurchases } from '../services/dataService';
import { Check } from 'lucide-react';
import { ProtectedMerchImage } from './ProtectedMerchImage';

export const AccountSectionPage = ({ tab }: { tab: string }) => {
  const { user, profile } = useAuth();
  
  const [orders, setOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [wishlistItems, setWishlistItems] = useState<any[]>([]);
  const [loadingWishlist, setLoadingWishlist] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState(false);

  // Address modal and form states
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [editingAddressIdx, setEditingAddressIdx] = useState<number | null>(null);
  const [formName, setFormName] = useState('');
  const [formLine1, setFormLine1] = useState('');
  const [formLine2, setFormLine2] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formState, setFormState] = useState('');
  const [formPostalCode, setFormPostalCode] = useState('');
  const [formCountry, setFormCountry] = useState('US');
  const [isSavingAddress, setIsSavingAddress] = useState(false);

  const sectionId = tab === 'settings' ? 'profile' : tab.replace('settings_', '');

  const sections: Record<string, { label: string, icon: React.ElementType }> = {
    addresses: { label: 'Addresses', icon: MapPin },
    payments: { label: 'Payment Methods', icon: CreditCard },
    orders: { label: 'Orders', icon: Package },
    wishlist: { label: 'Wishlist', icon: Heart },
    notifications: { label: 'Notifications', icon: Bell },
  };

  const currentSection = sections[sectionId] || Object.values(sections)[0];

  useEffect(() => {
    if (sectionId === 'orders' && user) {
      setLoadingOrders(true);
      const fetchOrders = async () => {
        try {
          const fetchedOrders = await getCustomerPurchases();
          setOrders(fetchedOrders);
        } catch (e) {
          console.error("Failed to fetch orders:", e);
        } finally {
          setLoadingOrders(false);
        }
      };
      fetchOrders();
    } else if (sectionId === 'wishlist' && profile?.wishlist) {
      setLoadingWishlist(true);
      const fetchWishlist = async () => {
        try {
          const items = [];
          for (const id of profile.wishlist!) {
            const product = await getProduct(id);
            if (product) {
              items.push({ ...product, id });
            }
          }
          setWishlistItems(items);
        } catch (e) {
          console.error("Failed to fetch wishlist:", e);
        } finally {
          setLoadingWishlist(false);
        }
      };
      fetchWishlist();
    } else if (sectionId === 'notifications' && user) {
      setLoadingNotifications(true);
      const unsubscribe = subscribeToNotifications(user.uid, (updated) => {
        setNotifications(updated);
        setLoadingNotifications(false);
      });
      return () => unsubscribe();
    }
  }, [sectionId, user, profile?.wishlist]);

  const handleDeleteAddress = async (index: number) => {
    if (!user || !profile || !profile.shippingAddresses) return;
    if (confirm('Delete this address?')) {
      const newAddresses = [...profile.shippingAddresses];
      newAddresses.splice(index, 1);
      await updateProfile(user.uid, { shippingAddresses: newAddresses });
      
      // Sync remaining primary address to stripe if possible
      if (newAddresses.length > 0) {
        try {
          await fetch((GR_API_BASE + '/store/api/stripe/update-customer-shipping'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: user.uid,
              shippingAddress: newAddresses[0]
            })
          });
        } catch (err) {
          console.error("Failed to sync deleted address change to stripe", err);
        }
      }
    }
  };

  const openAddAddressModal = () => {
    setEditingAddressIdx(null);
    setFormName('');
    setFormLine1('');
    setFormLine2('');
    setFormCity('');
    setFormState('');
    setFormPostalCode('');
    setFormCountry('US');
    setIsAddressModalOpen(true);
  };

  const openEditAddressModal = (idx: number, addr: any) => {
    setEditingAddressIdx(idx);
    setFormName(addr.name || '');
    setFormLine1(addr.address?.line1 || '');
    setFormLine2(addr.address?.line2 || '');
    setFormCity(addr.address?.city || '');
    setFormState(addr.address?.state || '');
    setFormPostalCode(addr.address?.postal_code || '');
    setFormCountry(addr.address?.country || 'US');
    setIsAddressModalOpen(true);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    setIsSavingAddress(true);
    const newAddressObj = {
      name: formName,
      address: {
        line1: formLine1,
        line2: formLine2,
        city: formCity,
        state: formState,
        postal_code: formPostalCode,
        country: formCountry
      }
    };

    let updatedAddresses = [...(profile.shippingAddresses || [])];
    if (editingAddressIdx !== null) {
      updatedAddresses[editingAddressIdx] = newAddressObj;
    } else {
      updatedAddresses.push(newAddressObj);
    }

    try {
      await updateProfile(user.uid, { shippingAddresses: updatedAddresses });

      // Sync updated/new address to Stripe customer profile
      await fetch((GR_API_BASE + '/store/api/stripe/update-customer-shipping'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.uid,
          shippingAddress: newAddressObj
        })
      });

      setIsAddressModalOpen(false);
    } catch (err) {
      console.error(err);
      alert("Failed to save address details.");
    } finally {
      setIsSavingAddress(false);
    }
  };

  const removeFromWishlist = async (productId: string) => {
    if (!user || !profile || !profile.wishlist) return;
    const newWishlist = profile.wishlist.filter(id => id !== productId);
    await updateProfile(user.uid, { wishlist: newWishlist });
  };

  const openStripePortal = async () => {
    try {
      const response = await fetch((GR_API_BASE + '/store/api/stripe/create-portal-session'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user?.uid,
          returnUrl: window.location.href
        })
      });
      const data = await response.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        alert(data.error || "Failed to open portal");
      }
    } catch (e) {
      console.error(e);
      alert("Failed to connect to billing portal");
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto w-full min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <div className="flex items-center gap-3 mb-8">
        <currentSection.icon size={24} className="text-neon-red" />
        <h1 className="text-xl font-black uppercase tracking-tighter italic">{currentSection.label}</h1>
      </div>

      <div className="bg-zinc-950 border border-white/5 p-6 md:p-8">
        {sectionId === 'addresses' ? (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <h3 className="text-sm font-black uppercase tracking-[0.2em]">Saved Shipping Addresses</h3>
              <div className="flex flex-wrap gap-2">
                <button 
                  onClick={openAddAddressModal}
                  className="text-[10px] uppercase font-mono tracking-widest text-white hover:text-black bg-neon-red hover:bg-white px-4 py-2 border border-neon-red hover:border-white transition-all flex items-center gap-1.5"
                >
                  <Plus size={12} /> Add New Address
                </button>
                <button 
                  onClick={openStripePortal}
                  className="text-[10px] uppercase font-mono tracking-widest text-zinc-400 hover:text-white transition-colors bg-white/5 hover:bg-neon-red px-4 py-2 border border-white/10 hover:border-neon-red"
                >
                  Manage Synced Addresses
                </button>
              </div>
            </div>
            {profile?.shippingAddresses && profile.shippingAddresses.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {profile.shippingAddresses.map((addr: any, idx: number) => (
                  <div key={idx} className="p-4 border border-white/10 bg-white/5 flex justify-between items-start group relative">
                    <div className="text-xs text-white/70 space-y-1">
                      <div className="font-bold text-white text-sm mb-2">{addr.name}</div>
                      <div>{addr.address?.line1}</div>
                      {addr.address?.line2 && <div>{addr.address.line2}</div>}
                      <div>{addr.address?.city}, {addr.address?.state} {addr.address?.postal_code}</div>
                      <div>{addr.address?.country}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button 
                        onClick={() => openEditAddressModal(idx, addr)}
                        className="text-white/30 hover:text-neon-red transition-colors p-2"
                        title="Edit Address"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button 
                        onClick={() => handleDeleteAddress(idx)}
                        className="text-white/30 hover:text-red-500 transition-colors p-2"
                        title="Delete Address"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-zinc-600 uppercase font-mono">No addresses saved. Checkout or click Add New Address to establish an address.</div>
            )}
          </div>
        ) : sectionId === 'orders' ? (
          <div className="space-y-6">
            <h3 className="text-sm font-black uppercase tracking-[0.2em] mb-4">Order History</h3>
            {loadingOrders ? (
              <div className="text-[10px] text-zinc-600 uppercase font-mono animate-pulse">Syncing orders...</div>
            ) : orders.length > 0 ? (
              <div className="space-y-4">
                {orders.map((order, idx) => (
                  <div key={idx} className="p-4 border border-white/10 bg-white/5 flex flex-col md:flex-row justify-between md:items-center gap-4">
                    <div>
                      <div className="text-xs font-mono text-zinc-400 mb-1">ID: {order.transactionId}</div>
                      <div className="text-sm font-black text-white">{order.type === 'store_purchase' ? 'Store Purchase' : order.type}</div>
                      {order.shippingDetails && (
                        <div className="text-[10px] text-zinc-500 mt-2">Shipped to: {order.shippingDetails.name}</div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-black text-neon-red">${order.amount?.toFixed(2)}</div>
                      <div className="text-[10px] text-zinc-500 uppercase">{order.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-zinc-600 uppercase font-mono">No orders found.</div>
            )}
          </div>
        ) : sectionId === 'wishlist' ? (
          <div className="space-y-6">
            <h3 className="text-sm font-black uppercase tracking-[0.2em] mb-4">Saved Neural Artifacts</h3>
            {loadingWishlist ? (
              <div className="text-[10px] text-zinc-600 uppercase font-mono animate-pulse">Syncing artifacts...</div>
            ) : wishlistItems.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {wishlistItems.map((item, idx) => (
                  <div key={idx} className="p-4 border border-white/10 bg-white/5 relative group flex flex-col h-full justify-between">
                    <div>
                      {item.imageUrl && (
                        <div className="aspect-square mb-4 bg-zinc-950 overflow-hidden relative">
                          <ProtectedMerchImage 
                            src={item.imageUrl} 
                            alt={item.name} 
                            className="w-full h-full" 
                            objectFit="cover" 
                          />
                        </div>
                      )}
                      <div className="font-bold text-white text-sm mb-1">{item.name}</div>
                      <div className="text-neon-red text-xs font-black">${item.price?.toFixed(2)}</div>
                    </div>
                    
                    <button 
                      onClick={() => removeFromWishlist(item.id)}
                      className="absolute top-2 right-2 p-2 bg-black/50 backdrop-blur-md rounded-full text-rose-500 hover:text-white hover:bg-rose-500 transition-colors opacity-0 group-hover:opacity-100"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-zinc-600 uppercase font-mono">No artifacts saved in wishlist.</div>
            )}
          </div>
        ) : sectionId === 'payments' ? (
          <div className="space-y-6">
            <h3 className="text-sm font-black uppercase tracking-[0.2em] mb-4">Payment Methods</h3>
            <div className="p-6 border border-white/10 bg-white/5 text-center flex flex-col items-center">
              <CreditCard size={48} className="text-zinc-600 mb-4" />
              <p className="text-xs text-zinc-400 mb-6 max-w-sm">
                Manage your payment methods, view invoices, and update billing information securely through our billing portal.
              </p>
              <button 
                onClick={openStripePortal}
                className="w-full md:w-auto px-8 py-3 bg-white text-black font-black uppercase tracking-widest text-xs hover:bg-neon-red hover:text-white transition-colors"
              >
                Open Billing Portal
              </button>
            </div>
          </div>
        ) : sectionId === 'notifications' ? (
          <div className="space-y-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-sm font-black uppercase tracking-[0.2em]">Neural Relays</h3>
              {notifications.some(n => !n.read) && (
                <button
                  onClick={async () => {
                    const unread = notifications.filter(n => !n.read);
                    await Promise.all(unread.map(n => markNotificationAsRead(n.id)));
                  }}
                  className="text-[10px] uppercase font-mono tracking-widest text-zinc-400 hover:text-neon-red transition-colors bg-white/5 px-3 py-1 border border-white/10"
                >
                  Mark All Read
                </button>
              )}
            </div>
            
            {loadingNotifications ? (
              <div className="text-[10px] text-zinc-600 uppercase font-mono animate-pulse">Establishing relay link...</div>
            ) : notifications.length > 0 ? (
              <div className="space-y-3">
                {notifications.map((notif) => (
                  <div 
                    key={notif.id} 
                    className={`p-4 border transition-all flex justify-between items-start gap-4 ${
                      notif.read ? 'border-white/5 bg-white/2' : 'border-neon-red/30 bg-neon-red/5'
                    }`}
                  >
                    <div className="space-y-1 flex-1">
                      <div className="flex items-center gap-2">
                        {!notif.read && (
                          <span className="w-1.5 h-1.5 rounded-full bg-neon-red inline-block shadow-[0_0_8px_#ff003c]" />
                        )}
                        <span className={`text-xs font-black uppercase tracking-wider ${notif.read ? 'text-zinc-400' : 'text-white'}`}>
                          {notif.title}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 leading-relaxed">{notif.message}</p>
                      <div className="text-[9px] text-zinc-500 font-mono uppercase">
                        Relay_Time: {
                          notif.createdAt?.toDate 
                            ? notif.createdAt.toDate().toLocaleString() 
                            : (notif.createdAt ? new Date(notif.createdAt).toLocaleString() : '00:00:00')
                        }
                      </div>
                    </div>
                    
                    <div className="flex gap-2 shrink-0">
                      {!notif.read && (
                        <button
                          onClick={() => markNotificationAsRead(notif.id)}
                          className="p-1.5 bg-white/5 hover:bg-neon-red hover:text-white rounded text-zinc-400 hover:scale-105 transition-all"
                          title="Mark as Read"
                        >
                          <Check size={14} />
                        </button>
                      )}
                      <button
                        onClick={() => deleteNotification(notif.id)}
                        className="p-1.5 bg-white/5 hover:bg-rose-500 hover:text-white rounded text-zinc-400 hover:scale-105 transition-all"
                        title="Purge Relay"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-zinc-600 uppercase font-mono">No active neural relays found.</div>
            )}
          </div>
        ) : (
          <div className="text-[10px] text-zinc-600 uppercase font-mono">Module_Under_Construction: {currentSection.label.toUpperCase()}...</div>
        )}
      </div>

      {isAddressModalOpen && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-zinc-950 border border-white/10 max-w-md w-full p-6 relative shadow-2xl">
            <button 
              onClick={() => setIsAddressModalOpen(false)}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white transition-colors p-1"
            >
              <X size={18} />
            </button>
            <h3 className="text-sm font-black uppercase tracking-[0.2em] mb-6 text-white flex items-center gap-2">
              <MapPin size={16} className="text-neon-red animate-pulse" />
              {editingAddressIdx !== null ? 'Modify Synced Address' : 'Establish Saved Address'}
            </h3>
            
            <form onSubmit={handleSaveAddress} className="space-y-4">
              <div>
                <label className="block text-[10px] uppercase font-mono tracking-wider text-zinc-400 mb-1">Recipient Name</label>
                <input 
                  type="text" 
                  value={formName} 
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-neon-red transition-all"
                  placeholder="e.g. John Doe"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-mono tracking-wider text-zinc-400 mb-1">Address Line 1</label>
                <input 
                  type="text" 
                  value={formLine1} 
                  onChange={(e) => setFormLine1(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-neon-red transition-all"
                  placeholder="e.g. 123 Cyber Way"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-mono tracking-wider text-zinc-400 mb-1">Address Line 2 (Optional)</label>
                <input 
                  type="text" 
                  value={formLine2} 
                  onChange={(e) => setFormLine2(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-neon-red transition-all"
                  placeholder="e.g. Apt 4B"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] uppercase font-mono tracking-wider text-zinc-400 mb-1">City</label>
                  <input 
                    type="text" 
                    value={formCity} 
                    onChange={(e) => setFormCity(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-neon-red transition-all"
                    placeholder="e.g. Neo-Tokyo"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono tracking-wider text-zinc-400 mb-1">State / Region</label>
                  <input 
                    type="text" 
                    value={formState} 
                    onChange={(e) => setFormState(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-neon-red transition-all"
                    placeholder="e.g. Kanto"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] uppercase font-mono tracking-wider text-zinc-400 mb-1">Postal / ZIP Code</label>
                  <input 
                    type="text" 
                    value={formPostalCode} 
                    onChange={(e) => setFormPostalCode(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-neon-red transition-all"
                    placeholder="e.g. 100-0001"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono tracking-wider text-zinc-400 mb-1">Country</label>
                  <select 
                    value={formCountry} 
                    onChange={(e) => setFormCountry(e.target.value)}
                    className="w-full bg-zinc-900 border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-neon-red transition-all"
                  >
                    <option value="US">United States (US)</option>
                    <option value="CA">Canada (CA)</option>
                    <option value="GB">United Kingdom (GB)</option>
                    <option value="AU">Australia (AU)</option>
                    <option value="DE">Germany (DE)</option>
                    <option value="FR">France (FR)</option>
                    <option value="IT">Italy (IT)</option>
                    <option value="ES">Spain (ES)</option>
                    <option value="JP">Japan (JP)</option>
                    <option value="IN">India (IN)</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-2 pt-4">
                <button 
                  type="button" 
                  onClick={() => setIsAddressModalOpen(false)}
                  className="flex-1 bg-white/5 hover:bg-white/10 border border-white/10 p-3 text-xs text-white font-mono uppercase tracking-wider transition-all"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={isSavingAddress}
                  className="flex-1 bg-neon-red hover:bg-white hover:text-black p-3 text-xs text-white font-mono uppercase tracking-widest transition-all disabled:opacity-50 font-black"
                >
                  {isSavingAddress ? 'SYNCHRONIZING...' : 'SAVE & SYNC'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
