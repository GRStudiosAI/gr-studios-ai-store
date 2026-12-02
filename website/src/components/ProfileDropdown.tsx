import React, { useState, useRef, useEffect } from 'react';
import { User, Settings, ChevronDown, HelpCircle, LogOut, Package, MapPin, CreditCard, Heart, Bell } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';

interface ProfileDropdownProps {
  user: any;
  profile: any;
  onNavigate: (tabId: string) => void;
  onLogout: () => void;
  onBugReport: () => void;
  onSupport: () => void;
}

export const ProfileDropdown: React.FC<ProfileDropdownProps> = ({
  user,
  profile,
  onNavigate,
  onLogout,
  onBugReport,
  onSupport,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleItemClick = (action: () => void) => {
    action();
    setIsOpen(false);
  };

  const menuItems = [
    { id: 'settings_orders', label: 'Orders', icon: Package, action: () => onNavigate('settings_orders'), visible: true },
    { id: 'settings_addresses', label: 'Addresses', icon: MapPin, action: () => onNavigate('settings_addresses'), visible: true },
    { id: 'settings_payments', label: 'Payment Methods', icon: CreditCard, action: () => onNavigate('settings_payments'), visible: true },
    { id: 'settings_wishlist', label: 'Wishlist', icon: Heart, action: () => onNavigate('settings_wishlist'), visible: true },
    { id: 'settings_notifications', label: 'Notifications', icon: Bell, action: () => onNavigate('settings_notifications'), visible: true },
    { id: 'support', label: 'Help & Support', icon: HelpCircle, action: () => onSupport(), visible: true },
  ];

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 focus:outline-none focus:ring-2 focus:ring-zinc-200 dark:focus:ring-zinc-700 rounded-full transition-all group cursor-pointer"
        aria-label="User menu"
        aria-expanded={isOpen}
      >
        <div className="w-9 h-9 rounded-full border border-zinc-200 dark:border-zinc-700 overflow-hidden flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 transition-colors">
          {profile?.photoURL || user?.photoURL ? (
            <img
              src={profile?.photoURL || user?.photoURL || ''}
              className="w-full h-full object-cover select-none"
              alt="Avatar"
              referrerPolicy="no-referrer"
            />
          ) : (
            <User size={16} className="text-zinc-500 dark:text-zinc-400" />
          )}
        </div>
        <ChevronDown size={14} className="text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-800 dark:group-hover:text-zinc-200 transition-colors hidden sm:block" />
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.1, ease: 'easeOut' }}
            className="absolute right-0 mt-2 w-72 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-[0_8px_30px_rgb(0,0,0,0.12)] z-[80] overflow-hidden"
          >
            <div className="p-4 flex items-center gap-3">
              <div className="w-12 h-12 rounded-full border border-zinc-200 dark:border-zinc-700 overflow-hidden flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 shrink-0">
                {profile?.photoURL || user?.photoURL ? (
                  <img
                    src={profile?.photoURL || user?.photoURL || ''}
                    className="w-full h-full object-cover"
                    alt="Avatar"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <User size={20} className="text-zinc-500 dark:text-zinc-400" />
                )}
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                  {profile?.displayName || user?.displayName || 'Logged in user'}
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {user?.email || 'authenticated'}
                </span>
              </div>
            </div>

            <div className="border-t border-zinc-100 dark:border-zinc-800" />

            <div className="p-2 space-y-1">
              {menuItems.filter(item => item.visible).map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleItemClick(item.action)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors text-left"
                >
                  <item.icon size={18} className="shrink-0 text-zinc-400 dark:text-zinc-500" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="border-t border-zinc-100 dark:border-zinc-800" />

            <div className="p-2">
              <button
                onClick={() =>
                  handleItemClick(async () => {
                    await onLogout();
                    onNavigate('store');
                  })
                }
                className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors text-left"
              >
                <LogOut size={18} className="shrink-0 text-red-500" />
                <span>Logout</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
